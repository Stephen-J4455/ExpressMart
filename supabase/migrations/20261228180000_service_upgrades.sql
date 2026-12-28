-- Administrative grants are independent of paid checkout and never create payments.
create function tagit_private.manage_service_upgrade(
  listing uuid, benefit text, enable boolean, expected_until timestamptz
) returns void language plpgsql security definer set search_path='' as $$
declare
  provider_id uuid;
  previous_until timestamptz;
  new_until timestamptz;
begin
  if not tagit_private.service_admin() then raise exception 'Access denied'; end if;
  if benefit is null or benefit not in ('featured','sponsored','premium') or enable is null then
    raise exception 'Invalid upgrade';
  end if;
  select seller_id, case benefit when 'featured' then featured_until else sponsored_until end
    into provider_id, previous_until from public.express_services
    where id=listing and status='active' for update;
  if not found then raise exception 'Choose an active listing'; end if;
  if benefit='premium' then
    insert into public.express_service_plans(seller_id) values(provider_id) on conflict do nothing;
    select premium_until into previous_until from public.express_service_plans
      where seller_id=provider_id for update;
  end if;
  if previous_until is distinct from expected_until then
    raise exception 'Upgrade changed. Refresh before trying again.';
  end if;
  if enable then
    new_until := greatest(now(),previous_until) +
      case when benefit='premium' then interval '30 days' else interval '7 days' end;
  end if;
  if benefit='premium' then
    update public.express_service_plans set premium_until=new_until where seller_id=provider_id;
  elsif benefit='featured' then
    update public.express_services set featured_until=new_until where id=listing;
  else
    update public.express_services set sponsored_until=new_until where id=listing;
  end if;
end $$;
create function public.manage_service_upgrade(
  listing uuid, benefit text, enable boolean, expected_until timestamptz
) returns void language sql security invoker set search_path='' as $$
  select tagit_private.manage_service_upgrade(listing,benefit,enable,expected_until)
$$;
revoke all on function tagit_private.manage_service_upgrade(uuid,text,boolean,timestamptz),
 public.manage_service_upgrade(uuid,text,boolean,timestamptz) from public, anon;
grant execute on function tagit_private.manage_service_upgrade(uuid,text,boolean,timestamptz),
 public.manage_service_upgrade(uuid,text,boolean,timestamptz) to authenticated;
