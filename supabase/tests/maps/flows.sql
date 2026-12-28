-- Disposable services fixture with order and address tables only.
begin;
insert into express_profiles(id,role) values
('00000000-0000-0000-0000-000000000001','seller'),
('00000000-0000-0000-0000-000000000002','customer'),
('00000000-0000-0000-0000-000000000003','admin'),
('00000000-0000-0000-0000-000000000004','customer');
insert into express_sellers(id,user_id) values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001');
insert into express_orders(id,user_id,seller_id,status) values ('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','shipped');
set local role authenticated;
do $$
declare
seller text:='00000000-0000-0000-0000-000000000001';
buyer text:='00000000-0000-0000-0000-000000000002';
rider text:='00000000-0000-0000-0000-000000000004';
store uuid:='10000000-0000-0000-0000-000000000001';
job uuid:='20000000-0000-0000-0000-000000000001';
code uuid;
begin
 perform set_config('test.uid',seller,true);
 insert into express_store_maps(seller_id,latitude,longitude,delivery_per_km) values(store,5,-1,2);
 assert (select count(*)=1 from nearby_places(5,-1,5));
 assert (select count(*)=0 from nearby_places(0,0,5));
 code:=(trip_action('invite',job)->>'code')::uuid;
 perform set_config('test.uid',rider,true);
 assert (trip_action('join',code)->>'job')::uuid=job;
 assert jsonb_array_length(trip_action('assignments',null))=1;
 perform trip_action('send',job,'order',5,-1);
 assert (trip_action('eta',job)->'origin'->>'latitude')::numeric=5;
 perform set_config('test.uid',buyer,true);
 assert (select count(*)=1 from express_trip_points);
 begin perform trip_action('send',job,'order',5,-1);raise exception 'unexpected';exception when raise_exception then assert sqlerrm like 'This trip%';end;
 perform set_config('test.uid','00000000-0000-0000-0000-000000000003',true);
 assert (select count(*)=0 from express_trip_points);
 perform map_moderate(store,true);
 perform set_config('test.uid',buyer,true);
 assert (select count(*)=0 from express_store_maps);
 perform set_config('test.uid',seller,true);
 perform trip_action('revoke',job);
 assert (select count(*)=0 from express_trip_points);
end $$;
reset role;
do $$
declare
store uuid:='10000000-0000-0000-0000-000000000001';
buyer uuid:='00000000-0000-0000-0000-000000000002';
q uuid;
pin jsonb:='{"latitude":5,"longitude":-1}';
totals jsonb:=jsonb_build_object(store,100);
begin
 update express_store_maps set blocked=false;
 insert into express_route_quotes(user_id,destination,routes) values(buyer,pin,jsonb_build_object(store,'{"fee":16,"rate":2,"meters":8000,"origin":[5,-1],"free":false,"settings":[0,0,0,false]}'::jsonb)) returning id into q;
 assert (delivery_routes(buyer,null,totals,q,pin)->store::text->>'fee')::numeric=16;
 begin perform delivery_routes(buyer,null,totals,q,'{}'); raise exception 'unexpected';exception when raise_exception then assert sqlerrm='Refresh your delivery estimate';end;
 update express_store_maps set delivery_per_km=3;
 begin perform delivery_routes(buyer,null,totals,q,pin); raise exception 'unexpected';exception when raise_exception then assert sqlerrm='Refresh your delivery estimate';end;
end $$;
do $$
declare
 seller text:='00000000-0000-0000-0000-000000000001';
 buyer uuid:='00000000-0000-0000-0000-000000000002';
 store uuid:='10000000-0000-0000-0000-000000000001';
 pin jsonb:='{"latitude":5,"longitude":-1}';
 sid uuid; q uuid; bid uuid; req jsonb;
begin
 update express_store_maps set visit_per_km=3;
 perform set_config('test.uid',seller,true);
 sid:=(service_action('save','{"seller_id":"10000000-0000-0000-0000-000000000001","title":"Portraits","description":"Studio photos","pricing":"fixed","price":100,"duration":60,"deposit":20,"modes":["Home visit"],"location":"Accra","radius":0,"category":"Creative Services","opens":480,"closes":1020,"days":[0,1,2,3,4,5,6]}')->>'id')::uuid;
 update express_services set status='active' where id=sid;
 perform set_config('test.uid',buyer::text,true);
 req:=jsonb_build_object('service_id',sid,'starts_at',(select min(t) from service_slots(sid,current_date+1) t),'visit_pin',pin,'mode','Home visit');
 begin perform service_action('book',req);raise exception 'unexpected';exception when raise_exception then assert sqlerrm='Refresh your travel estimate';end;
 insert into express_route_quotes(user_id,service_id,destination,routes) values(buyer,sid,pin,jsonb_build_object(store,'{"fee":24,"rate":3,"meters":8000,"origin":[5,-1]}'::jsonb)) returning id into q;
 bid:=(service_action('book',req||jsonb_build_object('quote_id',q))->>'id')::uuid;
 assert (select travel_fee=24 and amount=124 from express_service_bookings where id=bid);
 perform set_config('test.uid',seller,true);
 perform service_action('confirm',jsonb_build_object('booking_id',bid));
 assert (select amount=124 from express_service_bookings where id=bid);
end $$;
-- One road-priced store and one store retaining its per-item shipping.
do $$
declare
 buyer uuid:='00000000-0000-0000-0000-000000000002';
 store uuid:='10000000-0000-0000-0000-000000000001';
 other uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); cart uuid:=gen_random_uuid();
 product uuid:=gen_random_uuid(); second uuid:=gen_random_uuid(); q uuid; items jsonb; response jsonb;
begin
 insert into express_sellers(id) values(other);
 insert into express_addresses(id,user_id,latitude,longitude) values(a,buyer,5,-1);
 insert into express_carts(id,user_id) values(cart,buyer);
 insert into express_products(id,seller_id,price,shipping_fee) values(product,store,20,4),(second,other,10,3);
 insert into express_cart_items(cart_id,product_id,quantity) values(cart,product,2),(cart,second,2);
 select jsonb_agg(to_jsonb(i)) into items from express_cart_items i;
 insert into express_route_quotes(user_id,address_id,destination,routes)
 select buyer,a,to_jsonb(addr),jsonb_build_object(store,'{"fee":24,"rate":3,"meters":8000,"origin":[5,-1],"free":false,"settings":[0,0,0,false]}'::jsonb)
 from express_addresses addr where id=a returning id into q;
 response:=place_pay_on_delivery_order(buyer,a,'cod_example123456',items,1,null,q);
 assert (response->>'shipping')::numeric=30 and (response->>'total')::numeric=90;
 response:=place_pay_on_delivery_order(buyer,a,'cod_example123456',items,90,null,q);
 assert jsonb_array_length(response->'orders')=2 and (response->>'total')::numeric=90;
 assert (select shipping_fee=24 from express_orders where seller_id=store and payment_reference='cod_example123456');
 assert (select shipping_fee=6 from express_orders where seller_id=other);
 assert (place_pay_on_delivery_order(buyer,a,'cod_example123456',items,90,null,q)->>'idempotent')::boolean;
end $$;
rollback;
