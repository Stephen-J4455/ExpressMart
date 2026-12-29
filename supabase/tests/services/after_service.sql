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
 perform set_config('test.uid',adm,true);
 perform service_action('rates','{"commission":10,"premium":15,"featured":20,"sponsored":10,"verification":30,"booking_fee":10}');
 perform set_config('test.uid',a,true);
 l:=service_action('save','{"seller_id":"10000000-0000-0000-0000-000000000001","title":"Portraits","description":"Studio photos","pricing":"after_service","price":100,"duration":60,"deposit":20,"modes":["Online"],"location":"","radius":0,"category":"Creative Services","opens":480,"closes":1020,"days":[0,1,2,3,4,5,6]}');
 l:=jsonb_build_object('service_id',l->>'id','status','active');
 perform set_config('test.uid',c,true);
 assert (select count(*)=0 from express_services);
 begin perform service_action('moderate',l); raise exception 'moderation bypass'; exception when raise_exception then assert sqlerrm='Access denied'; end;
 perform set_config('test.uid',adm,true);
 perform service_action('moderate',l);
 assert booking_fee((l->>'service_id')::uuid)=10;
 insert into express_booking_fees(category,booking_fee) values('Creative Services',12);
 assert booking_fee((l->>'service_id')::uuid)=12;
 insert into express_booking_fees(seller_id,booking_fee) values('10000000-0000-0000-0000-000000000001',15);
 perform set_config('test.uid',c,true);
 assert booking_fee((l->>'service_id')::uuid)=15;
 select min(t) into slot from service_slots((l->>'service_id')::uuid,current_date+1) t;
 l:=l||jsonb_build_object('starts_at',slot,'mode','Online');
 begin perform service_action('book',l||'{"booking_fee":1}'::jsonb);
 raise exception 'Fee bypass'; exception when raise_exception then assert sqlerrm like 'Booking fee unavailable%'; end;
 req:=jsonb_build_object('booking_id',service_action('book',l||'{"booking_fee":15}'::jsonb)->>'id');
 perform set_config('test.uid',adm,true);
 delete from express_booking_fees where seller_id is not null;
 perform set_config('test.uid',a,true);
 assert not exists(select from express_service_bookings);
 begin perform service_action('confirm',req); raise exception 'Unpaid confirmation';
 exception when raise_exception then assert sqlerrm='Action unavailable'; end;
 perform set_config('test.uid',c,true);
 assert (select status='awaiting_payment' and conversation_id is null from express_service_bookings);
 pay:=service_action('checkout',req||'{"purpose":"booking"}'::jsonb);
 assert (pay->>'amount')::numeric=15 and (pay->>'fee')::numeric=15 and pay->>'subaccount' is null;
end $$;
reset role;
do $$ begin assert not exists(select from express_chat_messages); end $$;
set local role service_role;
select service_settle(reference,'paid') from express_service_payments;
select service_settle(reference,'paid') from express_service_payments;
reset role;
do $$ begin
 assert (select count(*)=1 from express_chat_messages);
 assert (select status='requested' and paid=15 and conversation_id is not null from express_service_bookings);
end $$;
set local role authenticated;
select set_config('test.uid','00000000-0000-0000-0000-000000000003',true);
do $$ begin
 assert (service_metrics()->>'Commission_GHS')::numeric=15;
 assert (service_metrics()->>'Provider_share_GHS')::numeric=0;
end $$;
select set_config('test.uid','00000000-0000-0000-0000-000000000001',true);
select service_action('cancel_paid_visit',jsonb_build_object('booking_id',id)) from express_service_bookings;
reset role;
set local role service_role;
select service_reserve_refund(reference) from express_service_payments;
select service_settle(reference,'refunded') from express_service_payments;
do $$ begin
 assert (select paid=0 and status='cancelled' from express_service_bookings);
end $$;
rollback;
