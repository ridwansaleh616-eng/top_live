-- TOP LIVE V0.8: isolated test schema, all value is simulated.
create table if not exists tl8_members (
 id text primary key, name text not null, bio text not null default '', rate int not null default 1000 check(rate between 100 and 100000),
 age_ok boolean not null default false, host_status text not null default 'none' check(host_status in ('none','pending','approved','rejected')),
 banned boolean not null default false, balance bigint not null default 10000 check(balance>=0), earnings bigint not null default 0 check(earnings>=0),
 created timestamptz not null default now()
);
create table if not exists tl8_rooms (
 id uuid primary key default gen_random_uuid(), owner text not null unique references tl8_members(id), rate int not null check(rate between 100 and 100000),
 title text not null, expires timestamptz not null
);
create table if not exists tl8_watch (
 room uuid not null references tl8_rooms(id) on delete cascade, viewer text not null references tl8_members(id),
 free_left int not null default 120000 check(free_left between 0 and 120000),
 paid_left int not null default 0 check(paid_left between 0 and 60000), paid_rate int not null default 0,
 last_tick timestamptz not null default now(), primary key(room,viewer)
);
create table if not exists tl8_links (
 id uuid primary key default gen_random_uuid(), room uuid not null references tl8_rooms(id) on delete cascade,
 viewer text not null unique references tl8_members(id), expires timestamptz not null,
 host_ready timestamptz, viewer_ready timestamptz
);
create table if not exists tl8_signals (
 seq bigint generated always as identity primary key, msg uuid not null,sender text not null, receiver text not null,
 link uuid not null references tl8_links(id) on delete cascade,payload jsonb not null,
 expires timestamptz not null default now()+interval '2 minutes',unique(sender,msg)
);
create index if not exists tl8_signals_receiver on tl8_signals(receiver,seq);
create table if not exists tl8_ledger (
 id bigint generated always as identity primary key, actor text not null, host text, kind text not null,
 amount bigint not null check(amount>=0), host_amount bigint not null default 0, platform_amount bigint not null default 0,
 created timestamptz not null default now(), ref uuid
);
create table if not exists tl8_requests (
 id uuid primary key default gen_random_uuid(), member text not null references tl8_members(id),kind text not null check(kind in ('topup','withdraw')),
 amount bigint not null check(amount between 1000 and 1000000),state text not null default 'pending' check(state in ('pending','approved','rejected')),
 ref text unique,created timestamptz not null default now(),decided timestamptz
);
create unique index if not exists tl8_one_pending on tl8_requests(member,kind) where state='pending';
create table if not exists tl8_actions (
 member text not null, id uuid not null, op text not null,result jsonb not null,created timestamptz not null default now(),primary key(member,id)
);
create table if not exists tl8_chat (
 id bigint generated always as identity primary key,room uuid not null references tl8_rooms(id) on delete cascade,
 sender text not null references tl8_members(id),message text not null check(length(message) between 1 and 280),created timestamptz not null default now()
);
create table if not exists tl8_follows (
 follower text not null references tl8_members(id),host text not null references tl8_members(id),primary key(follower,host),check(follower<>host)
);
create table if not exists tl8_reports (
 id uuid primary key default gen_random_uuid(),from_id text not null references tl8_members(id),target text not null references tl8_members(id),
 room_id uuid,reason text not null check(length(reason) between 1 and 280),state text not null default 'open',created timestamptz not null default now()
);
create table if not exists tl8_blocks (
 member text not null references tl8_members(id),target text not null references tl8_members(id),primary key(member,target),check(member<>target)
);
create or replace function tl8_settle(r uuid,v text) returns void language plpgsql as $$
declare w tl8_watch%rowtype; h text; cost bigint; hp bigint;
begin
 select * into w from tl8_watch where room=r and viewer=v for update;
 if not found or w.paid_rate=0 then return; end if;
 select owner into h from tl8_rooms where id=r;
 cost:=ceil(w.paid_rate::numeric*(60000-w.paid_left)/60000)::bigint;
 hp:=round(cost::numeric*0.7)::bigint;
 update tl8_members set balance=balance+w.paid_rate-cost where id=v;
 update tl8_members set earnings=earnings+hp where id=h;
 insert into tl8_ledger(actor,host,kind,amount,host_amount,platform_amount) values(v,h,'minute',cost,hp,cost-hp);
 update tl8_watch set paid_left=0,paid_rate=0,last_tick=now() where room=r and viewer=v;
end $$;
create or replace function tl8_end_link(lid uuid) returns void language plpgsql as $$
declare l tl8_links%rowtype;
begin
 select * into l from tl8_links where id=lid;
 if found then perform tl8_settle(l.room,l.viewer); delete from tl8_links where id=lid; end if;
end $$;
create or replace function tl8_end_room(rid uuid) returns void language plpgsql as $$
declare l record;
begin
 for l in select viewer from tl8_watch where room=rid loop perform tl8_settle(rid,l.viewer); end loop;
 delete from tl8_rooms where id=rid;
end $$;
create or replace function tl8_state(rid uuid,vid text) returns jsonb language sql stable as $$
 select jsonb_build_object('mode',case when w.paid_left>0 then 'paid' when w.free_left>0 then 'free' else 'locked' end,
 'remaining',case when w.paid_left>0 then w.paid_left else w.free_left end,'balance',m.balance,'rate',r.rate)
 from tl8_watch w join tl8_members m on m.id=w.viewer join tl8_rooms r on r.id=w.room where w.room=rid and w.viewer=vid
$$;
create or replace function tl8_dispatch(c text,op text,i jsonb,admin boolean default false) returns jsonb language plpgsql as $$
declare m tl8_members%rowtype; r tl8_rooms%rowtype; l tl8_links%rowtype; w tl8_watch%rowtype; q tl8_requests%rowtype;
 x record; msg jsonb; rid uuid; lid uuid; aid uuid; rec text; typ text; txt text; dest text; amt bigint; hp bigint; dt int; old jsonb; result jsonb; ack bigint;
begin
 if c !~ '^[a-f0-9]{64}$' then return jsonb_build_object('ok',false,'error','Akun tidak valid'); end if;
 perform pg_advisory_xact_lock(673048);
 for x in select id from tl8_links where expires<now() loop perform tl8_end_link(x.id); end loop;
 for x in select id from tl8_rooms where expires<now() loop perform tl8_end_room(x.id); end loop;
 delete from tl8_signals where expires<now();
 if admin then
  if op='adminOverview' then
   return jsonb_build_object('ok',true,'members',coalesce((select jsonb_agg(to_jsonb(t)) from (select id,name,host_status,age_ok,banned,balance,earnings from tl8_members order by created desc limit 100)t),'[]'::jsonb),
    'requests',coalesce((select jsonb_agg(to_jsonb(t)) from (select rq.*,mb.name from tl8_requests rq join tl8_members mb on mb.id=rq.member order by rq.created desc limit 100)t),'[]'::jsonb),
    'reports',coalesce((select jsonb_agg(to_jsonb(t)) from (select a.*,mb.name as target_name from tl8_reports a join tl8_members mb on mb.id=a.target order by a.created desc limit 100)t),'[]'::jsonb),
    'stats',jsonb_build_object('rooms',(select count(*) from tl8_rooms),'viewers',(select count(*) from tl8_links),'host',coalesce((select sum(host_amount) from tl8_ledger),0),'platform',coalesce((select sum(platform_amount) from tl8_ledger),0)));
  elsif op='adminHost' then
   dest:=i->>'member';txt:=i->>'status';
   if txt not in ('approved','rejected') then return jsonb_build_object('ok',false,'error','Status tidak valid'); end if;
   update tl8_members set host_status=txt where id=dest and age_ok and not banned;
   if not found then return jsonb_build_object('ok',false,'error','Anggota tidak valid');end if;
   if txt='rejected' then for x in select id from tl8_rooms where owner=dest loop perform tl8_end_room(x.id);end loop;end if;
   return jsonb_build_object('ok',true);
  elsif op='adminBan' then
   dest:=i->>'member';update tl8_members set banned=(i->>'banned')::boolean where id=dest;
   if not found then return jsonb_build_object('ok',false,'error','Anggota tidak ditemukan');end if;
   if (i->>'banned')::boolean then
    for x in select id from tl8_rooms where owner=dest loop perform tl8_end_room(x.id);end loop;
    for x in select id from tl8_links where viewer=dest loop perform tl8_end_link(x.id);end loop;
   end if;
   return jsonb_build_object('ok',true);
  elsif op='adminRequest' then
   select * into q from tl8_requests where id=(i->>'id')::uuid;
   if not found then return jsonb_build_object('ok',false,'error','Permintaan tidak ditemukan');end if;
   if q.state<>'pending' then return jsonb_build_object('ok',true,'state',q.state);end if;
   txt:=i->>'decision';
   if txt not in ('approved','rejected') then return jsonb_build_object('ok',false,'error','Keputusan tidak valid');end if;
   if txt='approved' then
    rec:=btrim(coalesce(i->>'ref',''));
    if length(rec) not between 4 and 80 or exists(select 1 from tl8_requests where ref=rec) then return jsonb_build_object('ok',false,'error','Referensi uji wajib unik');end if;
    if q.kind='topup' then update tl8_members set balance=balance+q.amount where id=q.member;
    else update tl8_members set earnings=earnings-q.amount where id=q.member and earnings>=q.amount;if not found then return jsonb_build_object('ok',false,'error','Penghasilan tidak cukup');end if;end if;
    insert into tl8_ledger(actor,kind,amount,ref) values(q.member,q.kind,q.amount,q.id);
   end if;
   update tl8_requests set state=txt,ref=case when txt='approved' then rec else null end,decided=now() where id=q.id;
   return jsonb_build_object('ok',true,'state',txt);
  elsif op='adminReport' then
   update tl8_reports set state='closed' where id=(i->>'id')::uuid;
   return jsonb_build_object('ok',true);
  end if;
  return jsonb_build_object('ok',false,'error','Operasi admin tidak valid');
 end if;
 insert into tl8_members(id,name) values(c,left(coalesce(nullif(btrim(i->>'claimName'),''),'Pengguna TOP LIVE'),45)) on conflict do nothing;
 select * into m from tl8_members where id=c;
 if m.banned then return jsonb_build_object('ok',false,'error','Akun diblokir admin');end if;
 if op='profile' then return jsonb_build_object('ok',true,'profile',jsonb_build_object('id',c,'displayName',m.name,'bio',m.bio,'rate',m.rate,'ageOk',m.age_ok,'hostStatus',m.host_status,'balance',m.balance,'earnings',m.earnings));end if;
 if op='age' then
  if i->>'confirm' is distinct from 'true' then return jsonb_build_object('ok',false,'error','TOP LIVE hanya untuk usia 18 tahun ke atas');end if;
  update tl8_members set age_ok=true where id=c;return jsonb_build_object('ok',true);
 end if;
 if not m.age_ok then return jsonb_build_object('ok',false,'error','Konfirmasi usia dan aturan terlebih dahulu');end if;
 if op='updateProfile' then
  txt:=btrim(coalesce(i->>'displayName',''));rec:=btrim(coalesce(i->>'bio',''));amt:=(i->>'rate')::int;
  if length(txt) not between 1 and 45 or length(rec)>160 or amt not between 100 and 100000 then return jsonb_build_object('ok',false,'error','Profil tidak valid');end if;
  update tl8_members set name=txt,bio=rec,rate=amt where id=c;
  return jsonb_build_object('ok',true,'profile',jsonb_build_object('id',c,'displayName',txt,'bio',rec,'rate',amt,'ageOk',true,'hostStatus',m.host_status,'balance',m.balance,'earnings',m.earnings));
 elsif op='hostApply' then
  if m.host_status in ('none','rejected') then update tl8_members set host_status='pending' where id=c;end if;return jsonb_build_object('ok',true);
 elsif op='wallet' then
  return jsonb_build_object('ok',true,'balance',m.balance,'earnings',m.earnings,'requests',coalesce((select jsonb_agg(to_jsonb(t)) from (select id,kind,amount,state,created from tl8_requests where member=c order by created desc limit 30)t),'[]'::jsonb),
   'history',coalesce((select jsonb_agg(to_jsonb(t)) from (select kind,amount,host_amount,platform_amount,created,case when actor=c then 'out' else 'in' end as direction from tl8_ledger where actor=c or host=c order by id desc limit 30)t),'[]'::jsonb));
 elsif op='request' then
  typ:=i->>'kind';amt:=(i->>'amount')::bigint;
  if typ not in ('topup','withdraw') or amt not between 1000 and 1000000 or (typ='withdraw' and amt>m.earnings) then return jsonb_build_object('ok',false,'error','Nominal tidak valid atau penghasilan kurang');end if;
  if exists(select 1 from tl8_requests where member=c and kind=typ and state='pending') then return jsonb_build_object('ok',false,'error','Masih ada pengajuan tertunda');end if;
  insert into tl8_requests(member,kind,amount) values(c,typ,amt) returning id into aid;
  return jsonb_build_object('ok',true,'id',aid);
 elsif op='host' then
  if m.host_status<>'approved' then return jsonb_build_object('ok',false,'error','Host belum disetujui admin');end if;
  amt:=(i->>'rate')::int;txt:=left(btrim(coalesce(i->>'title','Live TOP LIVE')),80);
  if amt not between 100 and 100000 or length(txt)<1 or (select count(*) from tl8_rooms where owner<>c)>=8 then return jsonb_build_object('ok',false,'error','Tarif atau kapasitas tidak valid');end if;
  for x in select id from tl8_links where viewer=c loop perform tl8_end_link(x.id);end loop;
  for x in select id from tl8_rooms where owner=c loop perform tl8_end_room(x.id);end loop;
  insert into tl8_rooms(owner,rate,title,expires) values(c,amt,txt,now()+interval '20 seconds') returning id into rid;return jsonb_build_object('ok',true,'id',rid);
 elsif op='join' then
  rid:=(i->>'room')::uuid;
  select * into r from tl8_rooms where id=rid and owner<>c;
  if not found or exists(select 1 from tl8_blocks where (member=c and target=r.owner) or (member=r.owner and target=c)) then return jsonb_build_object('ok',false,'error','Room tidak tersedia');end if;
  if exists(select 1 from tl8_rooms where owner=c) then return jsonb_build_object('ok',false,'error','Akhiri live dulu');end if;
  if (select count(*) from tl8_links where room=rid and viewer<>c)>=4 then return jsonb_build_object('ok',false,'error','Room penuh (4 penonton uji)');end if;
  for x in select id from tl8_links where viewer=c loop perform tl8_end_link(x.id);end loop;
  insert into tl8_watch(room,viewer) values(rid,c) on conflict(room,viewer) do update set last_tick=now();
  insert into tl8_links(room,viewer,expires) values(rid,c,now()+interval '20 seconds') returning id into lid;
  return jsonb_build_object('ok',true,'peer',lid,'state',tl8_state(rid,c));
 elsif op='stop' then
  for x in select id from tl8_rooms where owner=c loop perform tl8_end_room(x.id);end loop;return jsonb_build_object('ok',true);
 elsif op='leave' or op='kick' then
  lid:=(i->>'peer')::uuid;
  if exists(select 1 from tl8_links l2 join tl8_rooms r2 on r2.id=l2.room where l2.id=lid and ((op='leave' and l2.viewer=c) or (op='kick' and r2.owner=c))) then perform tl8_end_link(lid);end if;return jsonb_build_object('ok',true);
 elsif op in ('extend','gift') then
  aid:=(i->>'requestId')::uuid; if aid is null then return jsonb_build_object('ok',false,'error','Referensi wajib');end if;
  select a.result into old from tl8_actions a where member=c and id=aid;if found then return old;end if;
  select * into l from tl8_links where viewer=c and id=(i->>'peer')::uuid;
  if not found or l.host_ready is null or l.viewer_ready is null or least(l.host_ready,l.viewer_ready)<now()-interval '4 seconds' then return jsonb_build_object('ok',false,'error','Video belum tersambung');end if;
  select * into r from tl8_rooms where id=l.room;select * into w from tl8_watch where room=l.room and viewer=c;
  if op='extend' then
   if w.free_left>0 or w.paid_left>0 or m.balance<r.rate then return jsonb_build_object('ok',false,'error','Durasi masih aktif atau saldo kurang');end if;
   update tl8_members set balance=balance-r.rate where id=c;
   update tl8_watch set paid_left=60000,paid_rate=r.rate,last_tick=now() where room=r.id and viewer=c;
  else
   if w.free_left+w.paid_left<=0 or m.balance<500 then return jsonb_build_object('ok',false,'error','Saldo atau durasi tidak cukup');end if;
   hp:=350;update tl8_members set balance=balance-500 where id=c;update tl8_members set earnings=earnings+hp where id=r.owner;
   insert into tl8_ledger(actor,host,kind,amount,host_amount,platform_amount,ref) values(c,r.owner,'gift',500,hp,150,aid);
  end if;
  result:=jsonb_build_object('ok',true,'state',tl8_state(r.id,c));insert into tl8_actions(member,id,op,result) values(c,aid,op,result);return result;
 elsif op in ('chat','follow','report','block') then
  rid:=(i->>'room')::uuid;select * into r from tl8_rooms where id=rid;
  if not found or not(r.owner=c or exists(select 1 from tl8_links where room=rid and viewer=c)) then return jsonb_build_object('ok',false,'error','Tidak berada di room');end if;
  if op='chat' then
   txt:=btrim(coalesce(i->>'message',''));
   if length(txt) not between 1 and 280 or (select count(*) from tl8_chat where sender=c and created>now()-interval '10 seconds')>=5 then return jsonb_build_object('ok',false,'error','Pesan kosong atau terlalu cepat');end if;
   insert into tl8_chat(room,sender,message) values(rid,c,txt);return jsonb_build_object('ok',true);
  end if;
  dest:=case when r.owner=c then i->>'target' else r.owner end;
  if dest is null or dest=c or not exists(select 1 from tl8_members where id=dest) or (r.owner=c and not exists(select 1 from tl8_links where room=rid and viewer=dest)) then return jsonb_build_object('ok',false,'error','Target tidak valid');end if;
  if op='follow' then insert into tl8_follows values(c,dest) on conflict do nothing;
  elsif op='block' then
   insert into tl8_blocks values(c,dest) on conflict do nothing;
   for x in select id from tl8_links where room=rid and viewer=case when r.owner=c then dest else c end loop perform tl8_end_link(x.id);end loop;
  else
   txt:=btrim(coalesce(i->>'reason',''));
   if length(txt) not between 1 and 280 or (select count(*) from tl8_reports where from_id=c and created>now()-interval '1 hour')>=5 then return jsonb_build_object('ok',false,'error','Alasan wajib atau terlalu banyak laporan');end if;
   insert into tl8_reports(from_id,target,room_id,reason) values(c,dest,rid,txt);
  end if;return jsonb_build_object('ok',true);
 elsif op='poll' then
  update tl8_rooms set expires=now()+interval '20 seconds' where owner=c;
  update tl8_links set expires=now()+interval '20 seconds',viewer_ready=case when i->>'viewerReady'='true' then now() else null end where viewer=c;
  update tl8_links q2 set host_ready=case when coalesce(i->'hostReady','[]'::jsonb) ? q2.id::text then now() else null end from tl8_rooms r2 where q2.room=r2.id and r2.owner=c;
  for l in select q2.* from tl8_links q2 join tl8_rooms r2 on r2.id=q2.room where q2.viewer=c or r2.owner=c loop
   select * into w from tl8_watch where room=l.room and viewer=l.viewer;
   dt:=case when l.host_ready is not null and l.viewer_ready is not null and least(l.host_ready,l.viewer_ready)>=now()-interval '4 seconds' and now()-w.last_tick<=interval '4 seconds' then greatest(0,least(4000,floor(extract(epoch from now()-w.last_tick)*1000)::int)) else 0 end;
   update tl8_watch set last_tick=now(),free_left=greatest(0,free_left-case when paid_rate=0 then dt else 0 end),paid_left=greatest(0,paid_left-case when paid_rate>0 then dt else 0 end) where room=l.room and viewer=l.viewer;
   if w.paid_rate>0 and w.paid_left<=dt then perform tl8_settle(l.room,l.viewer);end if;
  end loop;
  ack:=greatest(0,coalesce((i->>'ack')::bigint,0));delete from tl8_signals where receiver=c and seq<=ack;
  if jsonb_typeof(i->'messages')='array' and jsonb_array_length(i->'messages')<=30 then
   for msg in select value from jsonb_array_elements(i->'messages') loop
    if jsonb_typeof(msg->'data') is distinct from 'object' or length((msg->'data')::text)>90000 or coalesce(msg->>'peer','')!~'^[0-9a-f-]{36}$' or coalesce(msg->>'id','')!~'^[0-9a-f-]{36}$' then continue;end if;
    select * into l from tl8_links where id=(msg->>'peer')::uuid;if not found then continue;end if;
    select * into r from tl8_rooms where id=l.room;typ:=msg->'data'->>'type';
    if c=r.owner and typ in ('ice','offer','answer','roomInfo','cohostEnd','cohostAccepted','cohostRejected') then rec:=l.viewer;
    elsif c=l.viewer and typ in ('hello','ice','offer','answer','cohostAsk','cohostEnd') then rec:=r.owner;
    else continue;end if;
    if (select count(*) from tl8_signals where receiver=rec)>=160 then continue;end if;
    if typ='hello' then msg:=jsonb_set(msg,'{data,device}',to_jsonb(c));end if;
    insert into tl8_signals(msg,sender,receiver,link,payload) values((msg->>'id')::uuid,c,rec,l.id,msg->'data') on conflict on constraint tl8_signals_sender_msg_key do nothing;
   end loop;
  end if;
  select * into m from tl8_members where id=c;
  return jsonb_build_object('ok',true,'balance',m.balance,'earnings',m.earnings,'hostStatus',m.host_status,
   'rooms',coalesce((select jsonb_agg(to_jsonb(t)) from (select r3.id,r3.owner,mm.name,r3.rate,mm.bio,r3.title,exists(select 1 from tl8_follows f where f.follower=c and f.host=r3.owner) as following,(select count(*) from tl8_links where room=r3.id) as viewers from tl8_rooms r3 join tl8_members mm on mm.id=r3.owner where r3.owner<>c and not mm.banned and not exists(select 1 from tl8_blocks b where (b.member=c and b.target=r3.owner) or (b.target=c and b.member=r3.owner)) order by following desc,r3.id limit 8)t),'[]'::jsonb),
   'links',coalesce((select jsonb_agg(jsonb_build_object('id',q3.id,'room',q3.room,'incoming',r3.owner=c,'viewer',q3.viewer,'name',mm.name,'state',tl8_state(q3.room,q3.viewer))) from tl8_links q3 join tl8_rooms r3 on r3.id=q3.room join tl8_members mm on mm.id=q3.viewer where q3.viewer=c or r3.owner=c),'[]'::jsonb),
   'messages',coalesce((select jsonb_agg(jsonb_build_object('seq',t.seq,'peer',t.link,'data',t.payload) order by t.seq) from (select seq,link,payload from tl8_signals where receiver=c order by seq limit 80)t),'[]'::jsonb),
   'chat',coalesce((select jsonb_agg(to_jsonb(t) order by t.id) from (select a.id,a.sender,mm.name,a.message from tl8_chat a join tl8_members mm on mm.id=a.sender where (exists(select 1 from tl8_links z where z.viewer=c and z.room=a.room) or exists(select 1 from tl8_rooms z where z.owner=c and z.id=a.room)) and not exists(select 1 from tl8_blocks b where b.member=c and b.target=a.sender) order by a.id desc limit 30)t),'[]'::jsonb));
 end if;
 return jsonb_build_object('ok',false,'error','Operasi tidak valid');
exception when invalid_text_representation or numeric_value_out_of_range or check_violation or not_null_violation or unique_violation then return jsonb_build_object('ok',false,'error','Permintaan tidak valid');
end $$;
