create table if not exists tl7_rooms (
 id uuid primary key default gen_random_uuid(), owner text not null unique,
 name text not null check(length(name) between 1 and 45), rate int not null check(rate between 100 and 100000),
 expires timestamptz not null
);
-- statement
create table if not exists tl7_links (
 id uuid primary key default gen_random_uuid(), room uuid not null references tl7_rooms(id) on delete cascade,
 viewer text not null unique, expires timestamptz not null
);
-- statement
create table if not exists tl7_messages (
 seq bigint generated always as identity primary key,
 client_msg uuid not null, sender text not null, receiver text not null,
 link uuid not null references tl7_links(id) on delete cascade, payload jsonb not null,
 expires timestamptz not null default now()+interval '2 minutes', unique(sender,client_msg)
);
-- statement
create index if not exists tl7_inbox_idx on tl7_messages(receiver,seq);
-- statement
create table if not exists tl7_profiles (
 user_id text primary key, display_name text not null check(length(display_name) between 1 and 45),
 bio text not null default '' check(length(bio)<=160), rate int not null default 1000 check(rate between 100 and 100000),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
-- statement
create or replace function tl7_dispatch(client text, op text, input jsonb)
returns jsonb language plpgsql as $$
declare
 result jsonb; rid uuid; lid uuid; r tl7_rooms%rowtype; l tl7_links%rowtype;
 msg jsonb; rec text; typ text; amount int; room_name text; n int; ack bigint;
begin
 if client !~ '^[a-f0-9]{64}$' then return jsonb_build_object('ok',false,'error','invalid client'); end if;
 -- This serialized control plane is intentionally capped for a private test.
 perform pg_advisory_xact_lock(673047);
 delete from tl7_messages where expires < now();
 delete from tl7_links where expires < now();
 delete from tl7_rooms where expires < now();
 if op='host' then
  room_name := btrim(coalesce(input->>'name',''));
  amount := (input->>'rate')::int;
  if length(room_name) not between 1 and 45 or amount not between 100 and 100000 then
   return jsonb_build_object('ok',false,'error','invalid room'); end if;
  if (select count(*) from tl7_rooms where owner<>client)>=8 then
   return jsonb_build_object('ok',false,'error','room limit'); end if;
  delete from tl7_links where viewer=client;
  delete from tl7_rooms where owner=client;
  insert into tl7_rooms(owner,name,rate,expires) values(client,room_name,amount,now()+interval '35 seconds') returning id into rid;
  return jsonb_build_object('ok',true,'id',rid);
 elsif op='join' then
  rid := (input->>'room')::uuid;
  select * into r from tl7_rooms where id=rid and owner<>client;
  if not found then return jsonb_build_object('ok',false,'error','room offline'); end if;
  if exists(select 1 from tl7_rooms where owner=client) then return jsonb_build_object('ok',false,'error','stop own room first');end if;
  if (select count(*) from tl7_links where room=rid and viewer<>client)>=4 then return jsonb_build_object('ok',false,'error','room full');end if;
  delete from tl7_links where viewer=client;
  insert into tl7_links(room,viewer,expires) values(rid,client,now()+interval '35 seconds') returning id into lid;
  return jsonb_build_object('ok',true,'peer',lid,'room',jsonb_build_object('id',r.id,'name',r.name,'rate',r.rate));
 elsif op='stop' then
  delete from tl7_rooms where owner=client;
  return jsonb_build_object('ok',true);
 elsif op='leave' then
  delete from tl7_links where viewer=client and id=(input->>'peer')::uuid;
  return jsonb_build_object('ok',true);
 elsif op='kick' then
  delete from tl7_links q using tl7_rooms t where q.room=t.id and t.owner=client and q.id=(input->>'peer')::uuid;
  return jsonb_build_object('ok',true);
 elsif op='poll' then
  update tl7_rooms set expires=now()+interval '35 seconds' where owner=client;
  update tl7_links set expires=now()+interval '35 seconds' where viewer=client;
  ack := greatest(0,coalesce((input->>'ack')::bigint,0));
  delete from tl7_messages where receiver=client and seq<=ack;
  if jsonb_typeof(input->'messages')='array' and jsonb_array_length(input->'messages')<=30 then
   for msg in select value from jsonb_array_elements(input->'messages') loop
    if jsonb_typeof(msg->'data') is distinct from 'object' or length((msg->'data')::text)>90000
       or coalesce(msg->>'peer','') !~ '^[0-9a-f-]{36}$' or coalesce(msg->>'id','') !~ '^[0-9a-f-]{36}$' then continue; end if;
    select * into l from tl7_links where id=(msg->>'peer')::uuid;
    if not found then continue; end if;
    select * into r from tl7_rooms where id=l.room;
    if not found then continue; end if;
    typ := msg->'data'->>'type';
    if client=r.owner and typ in ('ice','offer','answer','roomInfo','state','cohostEnd','cohostAccepted','cohostRejected') then rec:=l.viewer;
    elsif client=l.viewer and typ in ('hello','ice','offer','answer','extend','topup','gift','cohostAsk','cohostEnd') then rec:=r.owner;
    else continue; end if;
    if (select count(*) from tl7_messages where receiver=rec)>=160 then continue;end if;
    if typ='hello' then msg:=jsonb_set(msg,'{data,device}',to_jsonb(client));end if;
    insert into tl7_messages(client_msg,sender,receiver,link,payload) values((msg->>'id')::uuid,client,rec,l.id,msg->'data') on conflict(sender,client_msg) do nothing;
   end loop;
  end if;
  result:=jsonb_build_object('ok',true,
   'rooms',coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'name',x.name,'rate',x.rate,'bio',x.bio)) from (select rr.id,rr.name,rr.rate,coalesce(pp.bio,'') as bio from tl7_rooms rr left join tl7_profiles pp on pp.user_id=rr.owner where rr.owner<>client order by rr.id limit 8)x),'[]'::jsonb),
   'links',coalesce((select jsonb_agg(jsonb_build_object('id',q.id,'room',q.room,'incoming',t.owner=client)) from tl7_links q join tl7_rooms t on t.id=q.room where q.viewer=client or t.owner=client),'[]'::jsonb),
   'messages',coalesce((select jsonb_agg(jsonb_build_object('seq',x.seq,'peer',x.link,'data',x.payload) order by x.seq) from (select seq,link,payload from tl7_messages where receiver=client order by seq limit 80)x),'[]'::jsonb)
  );
  return result;
 end if;
 return jsonb_build_object('ok',false,'error','invalid operation');
exception when invalid_text_representation or numeric_value_out_of_range then return jsonb_build_object('ok',false,'error','invalid request');
end $$;

