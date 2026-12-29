-- Disposable database only, after fixture.sql and service migrations.
begin;
do $$
declare
  owner_id uuid := gen_random_uuid();
  other_id uuid := gen_random_uuid();
  store uuid := gen_random_uuid();
  listing uuid := gen_random_uuid();
  conversation uuid := gen_random_uuid();
begin
  assert not has_function_privilege('anon','public.delete_own_service(uuid)','execute');
  insert into express_profiles(id,role) values(owner_id,'seller'),(other_id,'customer');
  insert into express_sellers(id,user_id) values(store,owner_id);
  insert into express_services(id,seller_id,title,description,category,pricing,price,duration,status)
    values(listing,store,'Repair','Phone repair','Technology','fixed',50,60,'active');
  perform set_config('test.uid',other_id::text,true);
  set local role authenticated;
  begin
    perform delete_own_service(listing);
    assert false;
  exception when raise_exception then assert sqlerrm like 'Service unavailable%'; end;
  reset role;
  perform set_config('test.uid',owner_id::text,true);
  insert into express_chat_conversations(id,user_id,seller_id) values(conversation,other_id,store);
  insert into express_service_bookings(service_id,seller_id,customer_id,conversation_id,title,mode,starts_at,ends_at,status,deposit,commission)
    values(listing,store,other_id,conversation,'Repair','remote',now(),now()+interval '1 hour','confirmed',0,0);
  begin
    perform delete_own_service(listing);
    assert false;
  exception when raise_exception then assert sqlerrm like 'Resolve open%'; end;
  update express_service_bookings set status='completed' where service_id=listing;
  insert into express_service_payments(payer,service_id,purpose,amount) values(owner_id,listing,'featured',10);
  begin
    perform delete_own_service(listing);
    assert false;
  exception when raise_exception then assert sqlerrm like 'Resolve pending%'; end;
  update express_service_payments set status='paid' where service_id=listing;
  set local role authenticated;
  perform delete_own_service(listing);
  assert not exists(select from express_services where id=listing);
  reset role;
  assert exists(select from express_services where id=listing and deleted_at is not null and status='blocked');
  assert exists(select from express_service_bookings where service_id=listing);
  assert exists(select from express_service_payments where service_id=listing);
end $$;
rollback;
