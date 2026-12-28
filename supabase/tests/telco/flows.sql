begin;
insert into express_profiles(id,role) values
('00000000-0000-0000-0000-000000000001','seller'),
('00000000-0000-0000-0000-000000000002','customer'),
('00000000-0000-0000-0000-000000000003','admin');
insert into express_sellers(id,user_id,is_active) values
('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001',true),
('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001',true);
set local role authenticated;
do $$ begin
 perform set_config('test.uid','00000000-0000-0000-0000-000000000002',true);
 update express_gateway_routes set telcopay=true where purpose='order';
 assert not found;
 assert not has_function_privilege('authenticated','public.finish_telco_charge(uuid,text)','execute');
 assert not has_table_privilege('authenticated','express_telco_shares','insert');
 perform set_config('test.uid','00000000-0000-0000-0000-000000000003',true);
 update express_gateway_routes set telcopay=true where purpose='order';
 assert found;
end $$;
reset role;
set local role service_role;
do $$
declare c uuid; sh uuid; a uuid:='00000000-0000-0000-0000-000000000003';
begin
 insert into express_telco_charges(payer,amount,purpose,provider_ref,snapshot)
 values('00000000-0000-0000-0000-000000000002',320,'order','COL-1','{
 "breakdown":{"10000000-0000-0000-0000-000000000001":{"subtotal":200,"shippingFee":20,"serviceFee":10},"10000000-0000-0000-0000-000000000002":{"subtotal":100,"shippingFee":0,"serviceFee":5}},
 "items":[{"seller_id":"10000000-0000-0000-0000-000000000001","price":100,"quantity":2},{"seller_id":"10000000-0000-0000-0000-000000000002","price":100,"quantity":1}],
 "shares":{"10000000-0000-0000-0000-000000000001":210,"10000000-0000-0000-0000-000000000002":95}}') returning id into c;
 perform finish_telco_charge(c,'paid');
 perform finish_telco_charge(c,'paid');
 assert (select count(*)=2 and sum(amount)=305 from express_telco_shares);
 assert (select sum(platform_amount)=15 and sum(amount)=320 from express_payments);
 select id into sh from express_telco_shares limit 1;
 begin perform reserve_telco_share(sh,'{}',a); raise exception 'Early release'; exception when raise_exception then assert sqlerrm like 'Delivery%'; end;
 update express_orders set status='delivered' where payment_reference='tc-'||c;
 perform reserve_telco_share(sh,'{}',a);
 begin perform reserve_telco_share(sh,'{}',a); raise exception 'Duplicate release'; exception when no_data_found then null; end;
 insert into express_telco_charges(payer,seller_id,amount,purpose,provider_ref)
 values('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',40,'enterprise_upgrade','COL-3') returning id into c;
 perform finish_telco_charge(c,'paid');
 assert (select enterprise_enabled from express_sellers where id='10000000-0000-0000-0000-000000000001');
 assert (select count(*)=1 from express_payments where payment_type='enterprise_upgrade');
end $$;
rollback;
