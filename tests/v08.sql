do $$
declare h text:=repeat('1',64);v text:=repeat('2',64);o text:=repeat('3',64);a text:=repeat('4',64);r uuid;l uuid;z jsonb;u uuid;g uuid;req uuid; n int:=0; bal bigint; earn bigint; q uuid;
begin
 -- all fixtures confined to sandbox.
 z:=tl8_dispatch(h,'profile','{"claimName":"UJI-host"}'); assert z->'profile'->>'ageOk'='false'; n:=n+1;
 assert (tl8_dispatch(h,'age','{}')->>'ok')='false'; n:=n+1;
 assert (tl8_dispatch(h,'host','{"rate":1000}')->>'ok')='false';n:=n+1;
 assert (tl8_dispatch(h,'age','{"confirm":true}')->>'ok')='true';n:=n+1;
 assert (tl8_dispatch(h,'host','{"rate":1000}')->>'ok')='false';n:=n+1;
 assert (tl8_dispatch(h,'hostApply','{}')->>'ok')='true';n:=n+1;
 assert (tl8_dispatch(v,'adminOverview','{}')->>'ok')='false';n:=n+1;
 assert (tl8_dispatch(a,'adminHost',jsonb_build_object('member',h,'status','approved'),true)->>'ok')='true';n:=n+1;
 z:=tl8_dispatch(h,'host','{"rate":1000,"title":"UJI"}');assert z->>'ok'='true';r:=(z->>'id')::uuid;n:=n+1;
 assert (tl8_dispatch(v,'join',jsonb_build_object('room',r))->>'ok')='false';n:=n+1;
 perform tl8_dispatch(v,'profile','{"claimName":"UJI-viewer"}');perform tl8_dispatch(v,'age','{"confirm":true}');
 perform tl8_dispatch(o,'profile','{"claimName":"UJI-outsider"}');perform tl8_dispatch(o,'age','{"confirm":true}');
 z:=tl8_dispatch(v,'join',jsonb_build_object('room',r));assert z->>'ok'='true' and z->'state'->>'remaining'='120000';l:=(z->>'peer')::uuid;n:=n+1;
 assert (tl8_dispatch(v,'extend',jsonb_build_object('peer',l,'requestId',gen_random_uuid()))->>'ok')='false';n:=n+1;
 update tl8_watch set last_tick=now()-interval '2 seconds' where room=r and viewer=v;
 perform tl8_dispatch(v,'poll','{"viewerReady":true}');
 assert (select free_left from tl8_watch where room=r and viewer=v)=120000;n:=n+1;
 perform tl8_dispatch(h,'poll',jsonb_build_object('hostReady',jsonb_build_array(l::text)));
 update tl8_watch set last_tick=now()-interval '2 seconds' where room=r and viewer=v;
 z:=tl8_dispatch(v,'poll','{"viewerReady":true}');assert (select free_left from tl8_watch where room=r and viewer=v)=118000;n:=n+1;
 assert (tl8_dispatch(v,'extend',jsonb_build_object('peer',l,'requestId',gen_random_uuid()))->>'ok')='false';n:=n+1;
 -- Gift: server fixed 500, ignore caller amount; replay idempotent.
 g:=gen_random_uuid();z:=tl8_dispatch(v,'gift',jsonb_build_object('peer',l,'requestId',g,'amount',1));assert z->>'ok'='true';n:=n+1;
 perform tl8_dispatch(v,'gift',jsonb_build_object('peer',l,'requestId',g));assert (select balance from tl8_members where id=v)=9500 and (select earnings from tl8_members where id=h)=350;n:=n+1;
 assert (select platform_amount from tl8_ledger where ref=g)=150;n:=n+1;
 -- locked after free, 1 minute only after explicit request; duplicate id and different request denied.
 update tl8_watch set free_left=0,last_tick=now() where room=r and viewer=v;
 u:=gen_random_uuid();z:=tl8_dispatch(v,'extend',jsonb_build_object('peer',l,'requestId',u,'amount',1));assert z->>'ok'='true' and z->'state'->>'remaining'='60000';n:=n+1;
 assert (select balance from tl8_members where id=v)=8500;n:=n+1;
 perform tl8_dispatch(v,'extend',jsonb_build_object('peer',l,'requestId',u));assert (select balance from tl8_members where id=v)=8500;n:=n+1;
 assert (tl8_dispatch(v,'extend',jsonb_build_object('peer',l,'requestId',gen_random_uuid()))->>'ok')='false';n:=n+1;
 update tl8_watch set last_tick=now()-interval '2 seconds' where room=r and viewer=v;
 perform tl8_dispatch(v,'poll','{"viewerReady":true}');assert (select paid_left from tl8_watch where room=r and viewer=v)=58000;n:=n+1;
 update tl8_watch set last_tick=now()-interval '2 seconds' where room=r and viewer=v;
 perform tl8_dispatch(v,'poll','{"viewerReady":false}');assert (select paid_left from tl8_watch where room=r and viewer=v)=58000;n:=n+1;
 -- Simulate 30 sec already consumed; leave refunds 500, settles 350:150.
 update tl8_watch set paid_left=30000 where room=r and viewer=v;
 assert (tl8_dispatch(v,'leave',jsonb_build_object('peer',l))->>'ok')='true';n:=n+1;
 assert (select balance from tl8_members where id=v)=9000 and (select earnings from tl8_members where id=h)=700;n:=n+1;
 assert (select amount from tl8_ledger where actor=v and kind='minute' order by id desc limit 1)=500;n:=n+1;
 z:=tl8_dispatch(v,'join',jsonb_build_object('room',r));l:=(z->>'peer')::uuid;assert z->'state'->>'mode'='locked';n:=n+1;
 -- signaling isolation
 z:=tl8_dispatch(o,'poll',jsonb_build_object('messages',jsonb_build_array(jsonb_build_object('peer',l,'id',gen_random_uuid(),'data',jsonb_build_object('type','hello')))));assert z->>'ok'='true' and not exists(select 1 from tl8_signals where sender=o);n:=n+1;
 z:=tl8_dispatch(v,'poll',jsonb_build_object('messages',jsonb_build_array(jsonb_build_object('peer',l,'id',gen_random_uuid(),'data',jsonb_build_object('type','hello')))));assert exists(select 1 from tl8_signals where sender=v and receiver=h);n:=n+1;
 z:=tl8_dispatch(h,'poll',jsonb_build_object('messages',jsonb_build_array(jsonb_build_object('peer',l,'id',gen_random_uuid(),'data',jsonb_build_object('type','state','balance',999999)))));assert not exists(select 1 from tl8_signals where sender=h and payload->>'type'='state');n:=n+1;
 assert (tl8_dispatch(o,'chat',jsonb_build_object('room',r,'message','outside'))->>'ok')='false';n:=n+1;
 assert (tl8_dispatch(v,'chat',jsonb_build_object('room',r,'message','Halo'))->>'ok')='true';n:=n+1;
 assert (tl8_dispatch(v,'follow',jsonb_build_object('room',r))->>'ok')='true';n:=n+1;
 z:=tl8_dispatch(v,'poll','{}');assert z->'rooms'->0->>'following'='true' and z->'chat'->0->>'message'='Halo';n:=n+1;
 assert (tl8_dispatch(v,'report',jsonb_build_object('room',r,'reason','UJI laporan'))->>'ok')='true';n:=n+1;
 z:=tl8_dispatch(a,'adminOverview','{}',true);assert z->>'ok'='true' and jsonb_array_length(z->'reports')>=1;n:=n+1;
 select id into q from tl8_reports where from_id=v and target=h;
 assert (tl8_dispatch(a,'adminReport',jsonb_build_object('id',q),true)->>'ok')='true';n:=n+1;
 z:=tl8_dispatch(v,'request','{"kind":"topup","amount":10000}');assert z->>'ok'='true';req:=(z->>'id')::uuid;n:=n+1;
 assert (tl8_dispatch(v,'request','{"kind":"topup","amount":10000}')->>'ok')='false';n:=n+1;
 assert (tl8_dispatch(a,'adminRequest',jsonb_build_object('id',req,'decision','approved','ref','UJI-'||req::text),true)->>'ok')='true';n:=n+1;
 perform tl8_dispatch(a,'adminRequest',jsonb_build_object('id',req,'decision','approved','ref','UJI-'||req::text),true);assert (select balance from tl8_members where id=v)=19000;n:=n+1;
 assert (tl8_dispatch(h,'request','{"kind":"withdraw","amount":1000}')->>'ok')='false';n:=n+1;
 assert (tl8_dispatch(v,'block',jsonb_build_object('room',r))->>'ok')='true';n:=n+1;
 assert (tl8_dispatch(v,'join',jsonb_build_object('room',r))->>'ok')='false';n:=n+1;
 assert (tl8_dispatch(a,'adminBan',jsonb_build_object('member',h,'banned',true),true)->>'ok')='true';n:=n+1;
 assert not exists(select 1 from tl8_rooms where owner=h) and (tl8_dispatch(h,'profile','{}')->>'ok')='false';n:=n+1;
 raise notice 'PASS % checks',n;
end $$;
