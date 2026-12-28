-- Paystack remains the default. Only verified TelcoPay collections create seller shares.
create table public.express_gateway_routes (
 purpose text primary key check(purpose in ('order','service','store_registration','enterprise_upgrade','featured','sponsored','premium','verification','booking')),
 telcopay boolean not null default false
);
insert into public.express_gateway_routes(purpose)
 select unnest(array['order','service','store_registration','enterprise_upgrade','featured','sponsored','premium','verification','booking']);
alter table public.express_gateway_routes enable row level security;
revoke all on public.express_gateway_routes from public,anon,authenticated;
grant select,update(telcopay) on public.express_gateway_routes to authenticated;
grant select on public.express_gateway_routes to service_role;
create policy gateway_admin on public.express_gateway_routes for all to authenticated
 using (tagit_private.service_admin()) with check(tagit_private.service_admin());

alter table public.express_service_payments add column gateway text check(gateway in ('paystack','telcopay'));
update public.express_service_payments set gateway='paystack' where gateway is null;
create table public.express_telco_charges (
 id uuid primary key default gen_random_uuid(),
 payer uuid not null references public.express_profiles,
 purpose text not null references public.express_gateway_routes,
 service_ref text unique references public.express_service_payments(reference),
 seller_id uuid references public.express_sellers,
 amount numeric(12,2) not null check(amount>0 and amount<'Infinity'::numeric),
 provider_ref text unique,
 status text not null default 'pending' check(status in ('pending','paid','failed','review','refunded')),
 request_data jsonb,
 created_at timestamptz not null default now(),
 snapshot jsonb, fulfilled boolean not null default false,
 check((purpose in ('order','store_registration','enterprise_upgrade'))=(service_ref is null))
);
create unique index one_direct_charge on public.express_telco_charges(payer,purpose)
 where purpose in ('enterprise_upgrade','store_registration') and status in ('pending','paid','review');
alter table public.express_telco_charges enable row level security;
revoke all on public.express_telco_charges from public,anon,authenticated;
grant select,insert,update on public.express_telco_charges to service_role;
grant select(id,purpose,amount,status,provider_ref,service_ref,created_at) on public.express_telco_charges to authenticated;
create policy admin_charge_history on public.express_telco_charges for select to authenticated using(tagit_private.service_admin());

create unique index one_cart_collection on public.express_telco_charges(payer)
 where purpose='order' and status in ('pending','paid','review') and not fulfilled;
create unique index one_telco_order on public.express_orders(payment_reference,seller_id)
 where payment_method='telcopay';
create table public.express_telco_shares(
 id uuid primary key default gen_random_uuid(),
 charge uuid not null references public.express_telco_charges,
 seller_id uuid not null references public.express_sellers,
 amount numeric(12,2) not null check(amount>0 and amount<'Infinity'::numeric),
 status text not null default 'held' check(status in ('held','sending','paid','failed','review','void')),
 provider_ref text unique, destination jsonb, released_by uuid, created_at timestamptz default now(),
 unique(charge,seller_id)
);
alter table public.express_telco_shares enable row level security;
revoke all on public.express_telco_shares from public,anon,authenticated;
grant select,insert,update on public.express_telco_shares to service_role;
grant select on public.express_telco_shares to authenticated;
create policy admin_shares on public.express_telco_shares for select to authenticated using(tagit_private.service_admin());

create function public.finish_telco_charge(charge uuid, result text) returns text
language plpgsql security invoker set search_path=public,pg_temp as $$
declare c express_telco_charges; g jsonb; sid uuid; oid uuid; gross numeric; fee numeric; total numeric:=0;
begin
 select * into strict c from express_telco_charges where id=charge for update;
 if c.status=result then return result; end if;
 if result='review' then
   update express_telco_charges set status='review' where id=charge;
   return 'review';
 end if;
 if c.status<>'pending' or c.provider_ref is null or result not in ('paid','failed') then raise exception 'Charge requires reconciliation'; end if;
 if c.service_ref is not null then
   perform 1 from express_service_payments where reference=c.service_ref and gateway='telcopay' and payer=c.payer
     and purpose=case when c.purpose='service' then 'booking' else c.purpose end and amount=c.amount and status='pending'
     and (c.purpose='service' or (subaccount is null and (purpose<>'booking' or express_service_payments.fee=amount)));
   if not found then raise exception 'Service payment mismatch'; end if;
   if c.purpose='service' and not exists(
     select 1 from express_service_payments p join express_service_bookings b on b.id=p.booking_id
     where p.reference=c.service_ref and p.subaccount is not null
     and c.snapshot->'shares'=jsonb_build_object(b.seller_id::text,p.amount-p.fee)
   ) then raise exception 'Service allocation mismatch'; end if;
   if result='paid' then perform service_settle(c.service_ref,'paid');
   else update express_service_payments set status='failed' where reference=c.service_ref and status='pending'; end if;
 elsif result='paid' and c.purpose<>'order' then
   if c.purpose='enterprise_upgrade' then
     update express_sellers set enterprise_enabled=true where id=c.seller_id and user_id=c.payer;
     if not found then raise exception 'Seller mismatch'; end if;
   end if;
   insert into express_payments(user_id,seller_id,amount,currency,provider,reference,channel,status,payment_type,metadata,paid_at)
   values(c.payer,c.seller_id,c.amount,'GHS','telcopay','tc-'||c.id,'mobile_money','success',c.purpose,
     jsonb_build_object('provider_reference',c.provider_ref,'type',c.purpose),now());
 end if;
 if result='paid' and c.purpose='order' then
   for sid,g in select key::uuid,value from jsonb_each(c.snapshot->'breakdown') loop
     gross:=round((g->>'subtotal')::numeric+(g->>'shippingFee')::numeric,2);
     fee:=(g->>'serviceFee')::numeric;
     if fee<0 or gross-fee is distinct from (c.snapshot->'shares'->>sid::text)::numeric then raise exception 'Split mismatch'; end if;
     total:=total+gross;
     insert into express_orders(user_id,seller_id,vendor,status,subtotal,shipping_fee,service_fee,service_fee_pct,total,currency,customer,shipping_address,payment_method,payment_status,payment_reference,paid_at,payment_data)
     values(c.payer,sid,(select name from express_sellers where id=sid),'processing',(g->>'subtotal')::numeric,(g->>'shippingFee')::numeric,fee,(g->'rule'->>'rate')::numeric,gross,'GHS',c.snapshot->'customer',c.snapshot->'address','telcopay','success','tc-'||c.id,now(),jsonb_build_object('reference',c.provider_ref)) returning id into oid;
     insert into express_order_items(order_id,seller_id,product_id,title,thumbnail,quantity,price,shipping_fee,total,size,color)
     select oid,sid,(i->>'product_id')::uuid,i->>'title',i->>'thumbnail',(i->>'quantity')::int,(i->>'price')::numeric,(i->>'shipping_fee')::numeric,
      round((i->>'quantity')::int*(i->>'price')::numeric,2),i->>'size',i->>'color'
     from jsonb_array_elements(c.snapshot->'items') i where i->>'seller_id'=sid::text;
     if (select sum(t.total) from express_order_items t where t.order_id=oid) is distinct from round((g->>'subtotal')::numeric,2) then raise exception 'Item mismatch'; end if;
     insert into express_payments(order_id,user_id,seller_id,amount,currency,provider,reference,channel,status,payment_type,paid_at,service_fee_amount,platform_commission,seller_amount,platform_amount,metadata)
     values(oid,c.payer,sid,gross,'GHS','telcopay','tc-'||c.id||'_'||oid,'mobile_money','success','order',now(),
       fee-coalesce((g->>'flatFee')::numeric,0),coalesce((g->>'flatFee')::numeric,0),gross-fee,fee,jsonb_build_object('provider_reference',c.provider_ref));
   end loop;
   if exists(select from jsonb_object_keys(c.snapshot->'shares') k where not (c.snapshot->'breakdown' ? k)) then raise exception 'Unexpected recipient'; end if;
   if total<>c.amount then raise exception 'Order total mismatch'; end if;
   delete from express_cart_items t using jsonb_array_elements(c.snapshot->'items') i
    where t.id=(i->>'id')::uuid and t.cart_id=(c.snapshot->>'cart_id')::uuid and t.quantity=(i->>'quantity')::int;
   update express_telco_charges set fulfilled=true where id=charge;
 end if;
 if result='paid' and c.purpose in ('order','service') then
   if not exists(select from jsonb_each(c.snapshot->'shares')) or
    (select sum(value::numeric) from jsonb_each_text(c.snapshot->'shares'))>c.amount then raise exception 'Invalid allocation'; end if;
   insert into express_telco_shares(charge,seller_id,amount)
    select c.id,key::uuid,value::numeric from jsonb_each_text(c.snapshot->'shares') where value::numeric>0;
 end if;
 update express_telco_charges set status=result,request_data=null where id=charge;
 return result;
end $$;
revoke all on function public.finish_telco_charge(uuid,text) from public,anon,authenticated;
grant execute on function public.finish_telco_charge(uuid,text) to service_role;

-- External refunds require an admin-confirmed receipt. Never initiate a second transfer here.
alter table public.express_telco_charges add column refund_receipt text unique, add column refunded_by uuid;
create function public.record_telco_refund(charge uuid, receipt text, actor uuid) returns void
language plpgsql security invoker set search_path=public,pg_temp as $$
declare c express_telco_charges;
begin
 if not exists(select from express_profiles where id=actor and role='admin' and is_active)
 or coalesce(length(trim(receipt)),0)<6 then raise exception 'Admin and refund receipt required'; end if;
 select * into strict c from express_telco_charges where id=charge and status='paid' and purpose in ('booking','service') for update;
 update express_telco_shares set status='void' where express_telco_shares.charge=c.id and status='held';
 if exists(select from express_telco_shares where express_telco_shares.charge=c.id and status<>'void') then raise exception 'Reconcile payout first'; end if;
 perform service_reserve_refund(c.service_ref);
 perform service_settle(c.service_ref,'refunded');
 update express_telco_charges set status='refunded',refund_receipt=trim(receipt),refunded_by=actor where id=charge;
end $$;
revoke all on function public.record_telco_refund(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.record_telco_refund(uuid,text,uuid) to service_role;

create function public.reserve_telco_share(share uuid, recipient jsonb, actor uuid) returns public.express_telco_shares
language plpgsql security invoker set search_path=public,pg_temp as $$
declare r express_telco_shares; c express_telco_charges;
begin
 if not exists(select from express_profiles where id=actor and role='admin' and is_active) then raise exception 'Admin required'; end if;
 select * into strict c from express_telco_charges where id=(select charge from express_telco_shares where id=share) and status='paid' for update;
 select * into strict r from express_telco_shares where id=share and status='held' and amount<=10000 for update;
 if c.purpose='order' then
   perform 1 from express_orders where payment_method='telcopay' and payment_reference='tc-'||c.id and user_id=c.payer
    and seller_id=r.seller_id and status='delivered' and payment_status='success' and c.fulfilled for update;
 else
   perform 1 from express_service_bookings b join express_service_payments p on p.booking_id=b.id
    where p.reference=c.service_ref and b.seller_id=r.seller_id and b.status='completed' and p.status='paid' for update;
 end if;
 if not found then raise exception 'Delivery or service completion required'; end if;
 update express_telco_shares set status='sending',destination=recipient,released_by=actor where id=share returning * into r;
 return r;
end $$;
revoke all on function public.reserve_telco_share(uuid,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.reserve_telco_share(uuid,jsonb,uuid) to service_role;

create function public.dismiss_telco_charge(charge uuid, owner uuid) returns void
language plpgsql security invoker set search_path=public,pg_temp as $$
declare c express_telco_charges;
begin
 select * into strict c from express_telco_charges where id=charge and payer=owner and request_data is null
  and provider_ref is null and status='pending' for update;
 update express_telco_charges set status='failed' where id=charge;
 if c.service_ref is not null then
   update express_service_payments set status='failed' where reference=c.service_ref and status='pending' and gateway='telcopay';
 end if;
end $$;
revoke all on function public.dismiss_telco_charge(uuid,uuid) from public,anon,authenticated;
grant execute on function public.dismiss_telco_charge(uuid,uuid) to service_role;
