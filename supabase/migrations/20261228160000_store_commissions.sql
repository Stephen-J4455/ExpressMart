-- Keep negotiated terms separate from public seller profiles and public defaults.
create table public.express_store_commissions (
  seller_id uuid primary key references public.express_sellers(id) on delete cascade,
  service_fee_percentage numeric(5,2) not null check (service_fee_percentage between 0 and 100),
  commission_threshold numeric(10,2) not null check (commission_threshold between 0 and 99999999.99),
  default_commission_amount numeric(10,2) not null check (default_commission_amount between 0 and commission_threshold),
  check ((commission_threshold = 0) = (default_commission_amount = 0))
);
alter table public.express_store_commissions enable row level security;
revoke all on public.express_store_commissions from public, anon, authenticated;
grant select,insert,update,delete on public.express_store_commissions to authenticated;
grant select on public.express_store_commissions to service_role;
create policy commission_admin on public.express_store_commissions for all to authenticated
  using ((select tagit_private.service_admin())) with check ((select tagit_private.service_admin()));
create policy commission_owner on public.express_store_commissions for select to authenticated
  using (tagit_private.service_owner(seller_id));

-- Do not reinterpret old default_commission_rate percentages as cedi amounts.
insert into public.express_settings (key,value) values
  ('commission_threshold','0'::jsonb), ('default_commission_amount','0'::jsonb)
on conflict (key) do nothing;
