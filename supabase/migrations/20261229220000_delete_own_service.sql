begin;
-- Retain the parent record for booking, payment and review references.
alter table public.express_services add column deleted_at timestamptz,
  add constraint deleted_service_hidden check (deleted_at is null or status = 'blocked');

create policy exclude_deleted_services on public.express_services
  as restrictive for select to anon, authenticated using (deleted_at is null);

create function public.delete_own_service(listing_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.express_services s
    where s.id = listing_id and s.deleted_at is null
      and tagit_private.service_owner(s.seller_id)
    for update;
  if not found then
    raise exception 'Service unavailable or already deleted';
  end if;

  if exists (select from public.express_service_bookings b
      where b.service_id = listing_id and b.status not in ('completed','cancelled','declined','awaiting_payment')) then
    raise exception 'Resolve open requests and bookings before deleting this service.';
  end if;
  if exists (select from public.express_service_payments p
      where p.service_id = listing_id and p.status in ('pending','refund_pending')) then
    raise exception 'Resolve pending payments and refunds before deleting this service.';
  end if;

  update public.express_services set status = 'blocked', deleted_at = now(), updated_at = now()
    where id = listing_id;
end;
$$;
revoke all on function public.delete_own_service(uuid) from public, anon;
grant execute on function public.delete_own_service(uuid) to authenticated;
commit;
