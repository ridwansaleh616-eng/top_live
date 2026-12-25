do $$
declare v text:=encode(sha256(gen_random_uuid()::text::bytea),'hex');h1 text:=encode(sha256(gen_random_uuid()::text::bytea),'hex');h2 text:=encode(sha256(gen_random_uuid()::text::bytea),'hex');h3 text:=encode(sha256(gen_random_uuid()::text::bytea),'hex');a text:=encode(sha256(gen_random_uuid()::text::bytea),'hex');
 h text;r1 uuid;r2 uuid;r3 uuid;z jsonb;n int:=0;
begin
 perform tl8_dispatch(v,'profile','{"claimName":"UJI-viewer"}');perform tl8_dispatch(v,'age','{"confirm":true}');
 foreach h in array array[h1,h2,h3] loop
  perform tl8_dispatch(h,'profile','{"claimName":"UJI-host"}');perform tl8_dispatch(h,'age','{"confirm":true}');
  perform tl8_dispatch(h,'hostApply','{}');perform tl8_dispatch(a,'adminHost',jsonb_build_object('member',h,'status','approved'),true);
 end loop;
 z:=tl8_dispatch(h1,'host','{"rate":1000,"title":"UJI dekat","shareLocation":true,"latitude":-8.8404236,"longitude":121.6528689}');assert z->>'ok'='true';r1:=(z->>'id')::uuid;n:=n+1;
 assert (select approx_lat=-8.85 and approx_lon=121.65 from tl8_rooms where id=r1);n:=n+1;
 z:=tl8_dispatch(h2,'host','{"rate":1000,"title":"UJI jauh","shareLocation":true,"latitude":-6.2,"longitude":106.8}');assert z->>'ok'='true';r2:=(z->>'id')::uuid;n:=n+1;
 z:=tl8_dispatch(h3,'host','{"rate":1000,"title":"UJI privat","shareLocation":false,"latitude":-8.84,"longitude":121.65}');assert z->>'ok'='true';r3:=(z->>'id')::uuid;n:=n+1;
 assert (select approx_lat is null and approx_lon is null from tl8_rooms where id=r3);n:=n+1;
 update tl8_rooms set created_at=now()-interval '2 minutes' where id=r1;update tl8_rooms set created_at=now()-interval '1 minute' where id=r2;
 z:=tl8_dispatch(v,'poll','{"filter":"latest"}');assert z->'rooms'->0->>'id'=r3::text;n:=n+1;
 assert not (z::text like '%approx_lat%' or z::text like '%approx_lon%' or z::text like '%121.65%');n:=n+1;
 z:=tl8_dispatch(v,'poll','{"filter":"nearby","nearbyLat":-8.8404236,"nearbyLon":121.6528689,"radius":50}');
 assert jsonb_array_length(z->'rooms')=1 and z->'rooms'->0->>'id'=r1::text;n:=n+1;
 assert z->'rooms'->0->>'distance_km'='5';n:=n+1;
 assert not (z::text like '%approx_lat%' or z::text like '%approx_lon%' or z::text like '%121.65%');n:=n+1;
 z:=tl8_dispatch(v,'poll','{"filter":"nearby","nearbyLat":1000,"nearbyLon":0,"radius":50}');assert jsonb_array_length(z->'rooms')=0;n:=n+1;
 z:=tl8_dispatch(v,'poll','{"filter":"following"}');assert jsonb_array_length(z->'rooms')=0;n:=n+1;
 perform tl8_dispatch(v,'join',jsonb_build_object('room',r2));perform tl8_dispatch(v,'follow',jsonb_build_object('room',r2));
 z:=tl8_dispatch(v,'poll','{"filter":"following"}');assert jsonb_array_length(z->'rooms')=1 and z->'rooms'->0->>'id'=r2::text;n:=n+1;
 z:=tl8_dispatch(v,'poll','{"filter":"nearby","nearbyLat":-8.85,"nearbyLon":121.65,"radius":50}');assert jsonb_array_length(z->'links')=1 and z->'rooms'->0->>'id'=r1::text;n:=n+1;
 perform tl8_dispatch(h1,'stop','{}');assert not exists(select 1 from tl8_rooms where id=r1);n:=n+1;
 perform tl8_dispatch(h2,'stop','{}');perform tl8_dispatch(h3,'stop','{}');
 raise notice 'PASS % discovery checks',n;
end $$;
