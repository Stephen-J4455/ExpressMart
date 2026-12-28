begin;
insert into express_profiles(id,role) values
('00000000-0000-0000-0000-000000000001','seller'),
('00000000-0000-0000-0000-000000000002','customer'),
('00000000-0000-0000-0000-000000000003','admin'),
('00000000-0000-0000-0000-000000000004','customer');
insert into express_sellers values('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001',true,'ACCT_fixture');
set local role authenticated;
do $$
declare
a text:='00000000-0000-0000-0000-000000000001';
c text:='00000000-0000-0000-0000-000000000002';
adm text:='00000000-0000-0000-0000-000000000003';
other text:='00000000-0000-0000-0000-000000000004';
l jsonb; req jsonb; req2 jsonb; slot timestamptz; q uuid; pay jsonb;
begin
 perform set_config('test.uid',a,true);
 l:=service_action('save','{"seller_id":"10000000-0000-0000-0000-000000000001","title":"Portraits","description":"Studio photos","pricing":"fixed","price":100,"duration":60,"deposit":20,"modes":["Online"],"location":"","radius":0,"category":"Creative Services","opens":480,"closes":1020,"days":[0,1,2,3,4,5,6]}');
 l:=jsonb_build_object('service_id',l->>'id','status','active');
 perform set_config('test.uid',c,true);
 assert (select count(*)=0 from express_services);
 begin perform service_action('moderate',l); raise exception 'moderation bypass'; exception when raise_exception then assert sqlerrm='Access denied'; end;
 perform set_config('test.uid',adm,true);
 perform service_action('moderate',l);
 perform service_action('rates','{"commission":10,"premium":15,"featured":20,"sponsored":10,"verification":30}');
 assert (select commission=10 and premium=15 and featured=20 and sponsored=10 and verification=30
         from express_service_settings where singleton is true);
 perform set_config('test.uid',c,true);
 select min(t) into slot from service_slots((l->>'service_id')::uuid,current_date+1) t;
 assert slot is not null;
 l:=l||jsonb_build_object('starts_at',slot,'mode','Online');
 req:=jsonb_build_object('booking_id',service_action('request_quote',l)->>'id');
 perform set_config('test.uid',other,true);
 assert (select count(*)=0 from express_service_bookings);
 req2:=jsonb_build_object('booking_id',service_action('book',l)->>'id');
 perform set_config('test.uid',a,true);
 perform service_action('quote',req||'{"amount":100}'::jsonb);
 select id into q from express_service_quotes;
 perform set_config('test.uid',c,true);
 perform service_action('quote',req||jsonb_build_object('amount',80,'quote_id',q));
 perform set_config('test.uid',a,true);
 select id into q from express_service_quotes order by created_at desc limit 1;
 perform service_action('confirm',req||jsonb_build_object('quote_id',q));
 begin perform service_action('confirm',req2); raise exception 'overbooked'; exception when raise_exception then assert sqlerrm='Time already taken'; end;
 perform set_config('test.uid',c,true);
 pay:=service_action('checkout',req||'{"purpose":"booking","amount":1}'::jsonb);
 assert (pay->>'amount')::numeric=16 and (pay->>'fee')::numeric=1.60;
 assert pay=service_action('checkout',req||'{"purpose":"booking"}'::jsonb);
end $$;
reset role;
set local role service_role;
select service_settle(reference,'paid') from express_service_payments;
select service_settle(reference,'paid') from express_service_payments;
reset role;
do $$ begin assert (select sum(paid)=16 from express_service_bookings); end $$;
-- Fast-forward this isolated appointment so delivery and final payment can run.
update express_service_bookings set starts_at=now()-interval '2 hours',ends_at=now()-interval '1 hour' where status='confirmed';
set local role authenticated;
do $$
declare req jsonb; pay jsonb; l jsonb; kind text;
begin
 select jsonb_build_object('booking_id',id),jsonb_build_object('service_id',service_id) into strict req,l from express_service_bookings where status='confirmed';
 begin perform service_action('review',req||'{"rating":5}'::jsonb); raise exception 'early review'; exception when raise_exception then assert sqlerrm='Action unavailable'; end;
 perform set_config('test.uid','00000000-0000-0000-0000-000000000001',true);
 perform service_action('deliver',req);
 foreach kind in array array['premium','featured','sponsored','verification'] loop
 pay:=service_action('checkout',l||jsonb_build_object('purpose',kind));
 assert pay->>'purpose'=kind;
 end loop;
 perform set_config('test.uid','00000000-0000-0000-0000-000000000002',true);
 pay:=service_action('checkout',req||'{"purpose":"booking"}'::jsonb);
 assert (pay->>'amount')::numeric=64;
 assert service_metrics() is null;
end $$;
reset role;
set local role service_role;
select service_settle(reference,'paid') from express_service_payments where status='pending';
reset role;
set local role authenticated;
do $$
declare req jsonb;
begin
 select jsonb_build_object('booking_id',id) into strict req from express_service_bookings where status='delivered';
 perform service_action('complete',req);
 perform service_action('review',req||'{"rating":5,"comment":"Great"}'::jsonb);
 assert (select count(*)=1 from express_service_reviews);
 perform service_action('dispute',req||'{"reason":"Test issue"}'::jsonb);
 perform set_config('test.uid','00000000-0000-0000-0000-000000000003',true);
 assert (service_metrics()->>'Commission_GHS')::numeric=8;
 assert (service_metrics()->>'Upgrades_GHS')::numeric=75;
 assert (select count(*)=1 from express_service_plans where premium_until>now() and verification='requested');
 declare
   item uuid := (select id from express_services where status='active' limit 1);
   original timestamptz := (select featured_until from express_services where id=item);
 begin
   perform manage_service_upgrade(item,'featured',true,original);
   assert (select featured_until=original+interval '7 days' from express_services where id=item);
   begin
     perform manage_service_upgrade(item,'featured',false,original);
     raise exception 'Stale update allowed';
   exception when raise_exception then assert sqlerrm='Upgrade changed. Refresh before trying again.';
   end;
   perform manage_service_upgrade(item,'sponsored',false,(select sponsored_until from express_services where id=item));
   assert (select sponsored_until is null from express_services where id=item);
   perform manage_service_upgrade(item,'sponsored',true,null);
   assert (select sponsored_until=now()+interval '7 days' from express_services where id=item);
   perform manage_service_upgrade(item,'premium',true,(select premium_until from express_service_plans));
   assert (select premium_until=now()+interval '60 days' and verification='requested' from express_service_plans);
   assert (service_metrics()->>'Upgrades_GHS')::numeric=75;
   begin
     perform set_config('test.uid','00000000-0000-0000-0000-000000000002',true);
     perform manage_service_upgrade(item,'premium',true,null);
     raise exception 'Non-admin grant allowed';
   exception when raise_exception then assert sqlerrm='Access denied';
   end;
 end;
 perform service_action('moderate_review',req||'{"hidden":true}'::jsonb);
 perform service_action('verify_provider','{"seller_id":"10000000-0000-0000-0000-000000000001","decision":"approved"}');
end $$;
reset role;
set local role service_role;
select service_reserve_refund(reference) from express_service_payments where purpose='booking';
select service_settle(reference,'refunded') from express_service_payments where purpose='booking';
reset role;
set local role authenticated;
select service_action('resolve',jsonb_build_object('booking_id',id,'status','cancelled','reason','Refund completed')) from express_service_bookings where status='disputed';
do $$ begin
 assert (select count(*)=1 from express_service_bookings where status='cancelled' and paid=0);
 assert not has_function_privilege('authenticated','public.service_settle(text,text)','execute');
 assert not has_table_privilege('authenticated','public.express_service_payments','update');
end $$;
reset role;
set local role anon;
do $$ begin
 assert (select count(*)=1 from express_services);
 assert (select count(*)=0 from express_service_reviews);
 assert not has_table_privilege('anon','public.express_service_bookings','select');
 assert not has_function_privilege('anon','public.service_action(text,jsonb)','execute');
end $$;
rollback;
