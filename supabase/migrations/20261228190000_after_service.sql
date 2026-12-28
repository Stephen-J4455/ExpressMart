-- Zero disables new bookings globally, including overrides.
alter table public.express_service_settings add column booking_fee numeric(10,2) not null default 0 check(booking_fee between 0 and 99999999.99);
alter table public.express_service_bookings add column fee_only boolean not null default false,
 add column provider_cancelled boolean not null default false;
alter table public.express_services drop constraint express_services_pricing_check,
 add constraint express_services_pricing_check check(pricing in ('fixed','starting','hourly','daily','quote','packages','after_service'));
do $$
declare c name;
begin
 select conname into strict c from pg_constraint where conrelid='public.express_services'::regclass
 and contype='c' and pg_get_constraintdef(oid) like '%NaN%price%';
 execute format('alter table public.express_services drop constraint %I',c);
end $$;
alter table public.express_services add constraint service_price_valid check(price<>'NaN'::numeric and price>=0 and (pricing in ('packages','quote','after_service') or price>0));

create table public.express_booking_fees(
 seller_id uuid unique references public.express_sellers on delete cascade,
 category text unique references public.express_service_categories on delete cascade,
 booking_fee numeric(10,2) not null check(booking_fee between 0.01 and 99999999.99),
 check(num_nonnulls(seller_id,category)=1)
);
alter table public.express_booking_fees enable row level security;
revoke all on public.express_booking_fees from public,anon,authenticated;
grant select,insert,update,delete on public.express_booking_fees to authenticated;
create policy admins on public.express_booking_fees for all to authenticated
 using(tagit_private.service_admin()) with check(tagit_private.service_admin());

create function tagit_private.booking_fee(listing uuid) returns numeric language sql stable security definer set search_path='' as $$
 select case when cfg.booking_fee>0 then coalesce(provider.booking_fee,category.booking_fee,cfg.booking_fee) else 0 end
 from public.express_services s cross join public.express_service_settings cfg
 left join public.express_booking_fees provider on provider.seller_id=s.seller_id
 left join public.express_booking_fees category on category.category=s.category
 where s.id=listing and s.status='active' and s.pricing='after_service'
$$;
create function public.booking_fee(listing uuid) returns numeric language sql stable security invoker set search_path='' as $$
 select tagit_private.booking_fee(listing)
$$;
revoke all on function tagit_private.booking_fee(uuid),public.booking_fee(uuid) from public,anon;
grant execute on function tagit_private.booking_fee(uuid),public.booking_fee(uuid) to authenticated;

-- Preserve existing booking and maps checks. Fail closed on unexpected deployed definitions.
do $patch$
declare
 base text:=pg_get_functiondef('tagit_private.service_action_base(text,jsonb)'::regprocedure);
 maps text:=pg_get_functiondef('tagit_private.service_action(text,jsonb)'::regprocedure);
 old_part text; new_part text;
begin
 for old_part,new_part in select * from (values
 ($a$set commission=(p->>'commission')$a$,$b$set booking_fee=coalesce((p->>'booking_fee')::numeric,booking_fee),commission=(p->>'commission')$b$),
 ($a$elsif op='save' and own then$a$,$b$elsif op='save' and own then
 if p->>'pricing'='after_service' then
  if cfg.booking_fee<=0 then raise exception 'Price after service is disabled'; end if;
  p:=p||'{"price":0,"deposit":0}'::jsonb;
 end if;$b$),
 ($a$select payment_account into acct$a$,$b$if b.fee_only then
 if b.paid<>0 then raise exception 'Booking fee already paid'; end if;
 else
 select payment_account into acct$b$),
 ($a$'Provider must connect Paystack first'; end if;$a$,$b$'Provider must connect Paystack first'; end if; end if;$b$),
 ($a$cost,coalesce(round(cost*b.commission/100,2),0),acct$a$,$b$cost,case when b.fee_only then cost else coalesce(round(cost*b.commission/100,2),0) end,acct$b$),
 ($a$cost:=s.price;$a$,$b$cost:=s.price;
 if s.pricing='after_service' then
  cost:=tagit_private.booking_fee(sid);
  if offer or coalesce(cost,0)<=0 or cost is distinct from (p->>'booking_fee')::numeric then
   raise exception 'Booking fee unavailable or changed. Refresh the listing.';
  end if;
 end if;$b$),
 ($a$status,amount,deposit,commission)$a$,$b$status,amount,deposit,commission,fee_only)$b$),
 ($a$then cost end,s.deposit,cfg.commission)$a$,$b$then cost end,case when s.pricing='after_service' then 100 else s.deposit end,
 case when s.pricing='after_service' then 0 else cfg.commission end,s.pricing='after_service')$b$),
 ($a$elsif op='cancel' and (own or customer)$a$,$b$elsif op='cancel_paid_visit' and own and b.fee_only and b.status='confirmed' and b.paid=b.amount then
 update express_service_bookings set provider_cancelled=true where id=bid;
 b.status:='disputed'; b.dispute:='Provider cancelled. Booking fee refund due.'; msg:=b.dispute;
 elsif op='cancel' and (own or customer)$b$),
 ($a$if exists(select from express_service_payments where booking_id=bid and status='refund_pending')$a$,$b$if b.provider_cancelled and p->>'status'<>'cancelled' then raise exception 'Refund required'; end if;
 if exists(select from express_service_payments where booking_id=bid and status='refund_pending')$b$)
 ) parts(a,b) loop
  if array_length(string_to_array(base,old_part),1) is distinct from 2 then raise exception 'Unexpected service function at %',old_part; end if;
  base:=replace(base,old_part,new_part);
 end loop;
 execute base;
 if strpos(maps,'amount=amount+surcharge')=0 then raise exception 'Unexpected maps wrapper'; end if;
 execute replace(maps,'amount=amount+surcharge','amount=case when fee_only then amount else amount+surcharge end');
end $patch$;

create function tagit_private.finish_provider_cancel() returns trigger language plpgsql set search_path='' as $$
begin
 if new.provider_cancelled and new.paid=0 and old.paid>0 then
  new.status:='cancelled'; new.resolution:='Booking fee refunded';
 end if;
 return new;
end $$;
create trigger finish_provider_cancel before update of paid on public.express_service_bookings
 for each row execute function tagit_private.finish_provider_cancel();
