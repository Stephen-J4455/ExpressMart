begin;
create schema if not exists extensions;
create extension if not exists postgis with schema extensions;
set local search_path = public, extensions, pg_catalog;
grant usage on schema extensions to anon, authenticated, service_role;

alter table public.express_addresses add column if not exists ghana_post_gps text,
 add column if not exists latitude double precision, add column if not exists longitude double precision,
 add column if not exists delivery_notes text;
alter table public.express_service_bookings
 add column visit_pin jsonb, add column travel_fee numeric(12,2) not null default 0;

-- Only intentional business pins are discoverable. Personal addresses never feed this index.
create table public.express_store_maps (
 seller_id uuid primary key references public.express_sellers on delete cascade,
 latitude double precision not null check (latitude between -90 and 90),
 longitude double precision not null check (longitude between -180 and 180),
 label text not null default '' check(length(label)<=220),
 radius_km int not null default 0 check(radius_km between 0 and 1000),
 delivery_per_km numeric(8,2) not null default 0 check(delivery_per_km between 0 and 10000),
 visit_per_km numeric(8,2) not null default 0 check(visit_per_km between 0 and 10000),
 base_fee numeric(10,2) not null default 0 check(base_fee>=0),
 free_over numeric(10,2) not null default 0 check(free_over>=0),
 pickup boolean not null default false,
 published boolean not null default true, blocked boolean not null default false
);
create index store_pin_gist on public.express_store_maps using gist
 ((st_setsrid(st_makepoint(longitude,latitude),4326)::geography));
create index service_pin_gist on public.express_service_areas using gist
 ((st_setsrid(st_makepoint(longitude,latitude),4326)::geography)) where latitude is not null;
alter table public.express_store_maps enable row level security;
revoke all on public.express_store_maps from public, anon, authenticated;
grant select on public.express_store_maps to anon,authenticated;
grant all on public.express_store_maps to service_role;
grant insert(seller_id,latitude,longitude,label,radius_km,delivery_per_km,visit_per_km,base_fee,free_over,pickup,published),
 update(latitude,longitude,label,radius_km,delivery_per_km,visit_per_km,base_fee,free_over,pickup,published) on public.express_store_maps to authenticated;
create policy map_public on public.express_store_maps for select using
 (published and not blocked and exists(select from public.express_sellers s where s.id=seller_id and s.is_active));
create policy map_manage on public.express_store_maps for select to authenticated using
 (tagit_private.service_owner(seller_id) or tagit_private.service_admin());
create policy map_insert on public.express_store_maps for insert to authenticated with check(tagit_private.service_owner(seller_id));
create policy map_edit on public.express_store_maps for update to authenticated using(tagit_private.service_owner(seller_id)) with check(tagit_private.service_owner(seller_id));

create function tagit_private.map_moderate(store uuid, hide boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not tagit_private.service_admin() then raise exception 'Admin required'; end if;
 update public.express_store_maps set blocked=hide where seller_id=store;
end $$;
create function public.map_moderate(store uuid, hide boolean) returns void language sql security invoker set search_path='' as $$
 select tagit_private.map_moderate(store,hide)
$$;

create function public.nearby_places(lat float8,lng float8,km int)
returns table(kind text,place_id uuid,store_id uuid,title text,latitude float8,longitude float8,distance_km float8,radius_km int,category text,stars float8,available_today boolean)
language sql stable security invoker set search_path=pg_catalog,extensions as $$
 with origin as (select st_setsrid(st_makepoint(lng,lat),4326)::geography as pin where lat between -90 and 90 and lng between -180 and 180 and km in (1,5,10,25,50))
 select * from (
 (select 'store',s.id,s.id,s.name::text,m.latitude,m.longitude,st_distance(st_setsrid(st_makepoint(m.longitude,m.latitude),4326)::geography,o.pin)/1000 as d,m.radius_km,m.label,s.rating::float8,false
 from origin o,public.express_store_maps m join public.express_sellers s on m.seller_id=s.id
 where s.is_active and m.published and not m.blocked and st_dwithin(st_setsrid(st_makepoint(m.longitude,m.latitude),4326)::geography,o.pin,km*1000)
 order by d limit 150)
 union all
 (select 'service',v.id,v.seller_id,v.title::text,a.latitude,a.longitude,st_distance(st_setsrid(st_makepoint(a.longitude,a.latitude),4326)::geography,o.pin)/1000 as d,a.radius,v.category,(select avg(r.rating)::float8 from public.express_service_reviews r where r.service_id=v.id and not r.hidden),exists(select from public.service_slots(v.id,(now() at time zone 'Africa/Accra')::date))
 from origin o,public.express_service_areas a join public.express_services v on v.id=a.service_id join public.express_sellers s on s.id=v.seller_id
 where s.is_active and v.status='active' and a.latitude is not null and st_dwithin(st_setsrid(st_makepoint(a.longitude,a.latitude),4326)::geography,o.pin,km*1000)
 order by d limit 150)
 ) nearby order by d
$$;
revoke all on function public.nearby_places(float8,float8,int) from public;
grant execute on function public.nearby_places(float8,float8,int) to anon,authenticated;

-- Server-priced routes expire before checkout. Verified payments use the price locked at initialization.
create table public.express_route_quotes(
 id uuid primary key default gen_random_uuid(), user_id uuid not null references public.express_profiles on delete cascade,
 address_id uuid,service_id uuid, destination jsonb not null, routes jsonb not null,
 created_at timestamptz not null default now(), check(num_nonnulls(address_id,service_id)<=1)
);
create index route_quotes_user on public.express_route_quotes(user_id,created_at desc);
alter table public.express_route_quotes enable row level security;
revoke all on public.express_route_quotes from public,anon,authenticated;
grant all on public.express_route_quotes to service_role;

-- No route history: a single point per job, readable only by its participants while active.
create table public.express_trip_points(
 job_id uuid primary key, kind text not null check(kind in ('order','visit')),
 sender uuid not null, latitude float8 not null check(latitude between -90 and 90),
 longitude float8 not null check(longitude between -180 and 180), updated_at timestamptz not null default now()
);
create table tagit_private.rider_assignment(
 order_id uuid primary key references public.express_orders on delete cascade,
 invitation uuid unique default gen_random_uuid(), rider uuid references public.express_profiles on delete cascade,
 valid_until timestamptz not null default now()+interval '15 minutes'
);
revoke all on tagit_private.rider_assignment from public,anon,authenticated;
create index rider_jobs on tagit_private.rider_assignment(rider);
alter table public.express_trip_points enable row level security;
revoke all on public.express_trip_points from public,anon,authenticated;
grant select on public.express_trip_points to authenticated;
grant all on public.express_trip_points to service_role;

create function tagit_private.trip_role(job uuid,kind text) returns text language sql stable security definer set search_path='' as $$
 select case when kind='order' then (
 select case when o.user_id=auth.uid() then 'customer' when s.user_id=auth.uid() then 'provider'
 when a.rider=auth.uid() and a.valid_until>now() then 'rider' end
 from public.express_orders o join public.express_sellers s on s.id=o.seller_id
 left join tagit_private.rider_assignment a on a.order_id=o.id
 where o.id=job and o.status::text='shipped' and (o.shipping_address->>'pickup') is distinct from 'true' and s.is_active)
 when kind='visit' then (
 select case when b.customer_id=auth.uid() then 'customer' when s.user_id=auth.uid() then 'provider' end
 from public.express_service_bookings b join public.express_sellers s on s.id=b.seller_id
 where b.id=job and b.status='confirmed' and b.mode='Home visit' and s.is_active and now() between b.starts_at-interval '2 hours' and b.ends_at+interval '2 hours')
 end
$$;
create policy trip_read on public.express_trip_points for select to authenticated using
 (updated_at>now()-interval '2 minutes' and tagit_private.trip_role(job_id,kind) is not null);

create function tagit_private.trip_action(op text,job uuid,subject text,lat float8,lng float8) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); member text:=tagit_private.trip_role(job,subject); code uuid; assigned uuid;
begin
 if u is null then raise exception 'Sign in required'; end if;
 if op='assignments' then
 return (select coalesce(jsonb_agg(jsonb_build_object('job',o.id,'destination',jsonb_build_object(
   'latitude',o.shipping_address->'latitude','longitude',o.shipping_address->'longitude'))),'[]'::jsonb)
 from tagit_private.rider_assignment a join public.express_orders o on o.id=a.order_id
 where a.rider=u and tagit_private.trip_role(o.id,'order')='rider');
 elsif op='eta' and member is not null then
 return (select jsonb_build_object('origin',jsonb_build_object('latitude',t.latitude,'longitude',t.longitude),
  'destination',case when subject='visit' then (select visit_pin from public.express_service_bookings where id=job)
   else (select jsonb_build_object('latitude',shipping_address->'latitude','longitude',shipping_address->'longitude') from public.express_orders where id=job) end)
 from public.express_trip_points t where t.job_id=job and t.kind=subject and t.updated_at>now()-interval '2 minutes');
 elsif op='join' then
 update tagit_private.rider_assignment set rider=u,invitation=null,valid_until=now()+interval '8 hours'
 where invitation=job and rider is null and valid_until>now() returning order_id into assigned;
 if assigned is null or tagit_private.trip_role(assigned,'order') is distinct from 'rider' then raise exception 'Invitation unavailable'; end if;
 return jsonb_build_object('job',assigned,'destination',(select jsonb_build_object('latitude',shipping_address->'latitude','longitude',shipping_address->'longitude') from public.express_orders where id=assigned));
 elsif op='stop' then
 delete from public.express_trip_points where job_id=job and sender=u;
 elsif op in ('invite','revoke') and member='provider' and subject='order' then
 delete from tagit_private.rider_assignment where order_id=job;
 delete from public.express_trip_points where job_id=job;
 if op='invite' then
 insert into tagit_private.rider_assignment(order_id) values(job) returning invitation into code;
 return jsonb_build_object('code',code);
 end if;
 elsif op='send' and member in ('provider','rider') then
 if member='provider' and subject='order' and exists(select from tagit_private.rider_assignment where order_id=job and rider is not null and valid_until>now())
 then raise exception 'Revoke the assigned rider before sharing your own location'; end if;
 insert into public.express_trip_points(job_id,kind,sender,latitude,longitude) values(job,subject,u,lat,lng)
 on conflict(job_id) do update set sender=u,latitude=lat,longitude=lng,updated_at=now();
 else raise exception 'This trip is unavailable or outside the tracking window'; end if;
 return '{}'::jsonb;
end $$;
create function public.trip_action(op text,job uuid,subject text default 'order',lat float8 default null,lng float8 default null)
returns jsonb language sql security invoker set search_path='' as $$select tagit_private.trip_action(op,job,subject,lat,lng)$$;
revoke all on function tagit_private.map_moderate(uuid,boolean),public.map_moderate(uuid,boolean),tagit_private.trip_role(uuid,text),
 tagit_private.trip_action(text,uuid,text,float8,float8),public.trip_action(text,uuid,text,float8,float8) from public,anon;
grant execute on function tagit_private.map_moderate(uuid,boolean),public.map_moderate(uuid,boolean),tagit_private.trip_role(uuid,text),
 tagit_private.trip_action(text,uuid,text,float8,float8),public.trip_action(text,uuid,text,float8,float8) to authenticated;
do $$ begin
 if exists(select from pg_publication where pubname='supabase_realtime') then
 alter publication supabase_realtime add table public.express_trip_points;
 end if;
end $$;

-- Add visit pricing to the existing booking state machine, keeping its checks.
alter function tagit_private.service_action(text,jsonb) rename to service_action_base;
revoke all on function tagit_private.service_action_base(text,jsonb) from authenticated,anon,public;
create function tagit_private.service_action(op text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare v jsonb; q public.express_route_quotes; rate numeric; store uuid; origin jsonb; coverage int; surcharge numeric:=0; pin jsonb; uid uuid:=auth.uid();
begin
 if uid is null then raise exception 'Sign in required'; end if;
 if op in ('book','request_quote') and p->>'mode'='Home visit' then
  select v1.seller_id,m.visit_per_km,jsonb_build_array(m.latitude,m.longitude),m.radius_km into store,rate,origin,coverage from public.express_services v1
  left join public.express_store_maps m on m.seller_id=v1.seller_id and m.published and not m.blocked where v1.id=(p->>'service_id')::uuid;
  pin:=p->'visit_pin';
  if pin is null or not coalesce((pin->>'latitude')::float8 between -90 and 90 and (pin->>'longitude')::float8 between -180 and 180,false) then raise exception 'Invalid visit pin'; end if;
  if rate>0 or coverage>0 then
   select * into q from public.express_route_quotes where id=(p->>'quote_id')::uuid and user_id=uid
   and service_id=(p->>'service_id')::uuid and destination=pin and created_at>now()-interval '15 minutes';
   if not found or (q.routes->store::text->>'rate')::numeric is distinct from rate
   or q.routes->store::text->'origin' is distinct from origin
   or (coverage>0 and (q.routes->store::text->>'meters')::int>coverage*1000) then raise exception 'Refresh your travel estimate'; end if;
   surcharge:=(q.routes->store::text->>'fee')::numeric;
  end if;
 end if;
 v:=tagit_private.service_action_base(op,p);
 if op in ('book','request_quote') and pin is not null then
  update public.express_service_bookings set visit_pin=pin,travel_fee=surcharge,amount=amount+surcharge where id=(v->>'id')::uuid;
 elsif op='confirm' and p->>'quote_id' is not null then
  update public.express_service_bookings b set amount=b.amount+b.travel_fee where b.id=(p->>'booking_id')::uuid
   and exists(select from public.express_service_quotes z where z.booking_id=b.id);
 end if;
 return v;
end $$;
revoke all on function tagit_private.service_action(text,jsonb) from public,anon;
grant execute on function tagit_private.service_action(text,jsonb) to authenticated;
create or replace function public.service_action(op text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select tagit_private.service_action(op,p)$$;

-- A seller's road charge is added once per order, never per item.
create function public.delivery_routes(buyer uuid,address uuid,totals jsonb,quote uuid,pin jsonb) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare q public.express_route_quotes; m public.express_store_maps; fees jsonb:='{}'; r jsonb; is_pickup boolean:=false;
begin
 if quote is not null then
  select * into q from public.express_route_quotes where user_id=buyer and id=quote and service_id is null
    and address_id is not distinct from address and created_at>now()-interval '15 minutes';
  is_pickup:=q.destination='{}'::jsonb;
  if q.id is null or (not is_pickup and q.destination is distinct from case when address is null then pin else
    (select to_jsonb(a) from public.express_addresses a where a.id=address and a.user_id=buyer) end)
    then raise exception 'Refresh your delivery estimate'; end if;
 end if;
 for m in select * from public.express_store_maps where totals ? seller_id::text and published and not blocked
  and (is_pickup or delivery_per_km>0 or radius_km>0 or base_fee>0 or free_over>0) loop
  r:=q.routes->m.seller_id::text;
  if (r->>'rate')::numeric is distinct from m.delivery_per_km
   or r->'origin' is distinct from jsonb_build_array(m.latitude,m.longitude)
   or r->'settings' is distinct from jsonb_build_array(m.base_fee,m.free_over,m.radius_km,m.pickup)
   or (r->>'free')::boolean is distinct from (m.free_over>0 and (totals->>m.seller_id::text)::numeric>=m.free_over)
   or (is_pickup and not m.pickup)
   or (m.radius_km>0 and (r->>'meters')::int>m.radius_km*1000)
   then raise exception 'Refresh your delivery estimate'; end if;
  fees:=fees||jsonb_build_object(m.seller_id::text,r);
 end loop;
 if (is_pickup and not fees ?& array(select jsonb_object_keys(totals))) or (quote is not null and fees<>q.routes)
  then raise exception 'Refresh your delivery estimate'; end if;
 return fees;
end $$;
revoke all on function public.delivery_routes(uuid,uuid,jsonb,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.delivery_routes(uuid,uuid,jsonb,uuid,jsonb) to service_role;

-- Remove completed trips and old points even when a client disappears.
create function tagit_private.clear_trip() returns trigger language plpgsql security definer set search_path='' as $$
begin
 delete from public.express_trip_points where job_id=old.id;
 if tg_table_name='express_orders' then delete from tagit_private.rider_assignment where order_id=old.id; end if;
 return new;
end $$;
revoke all on function tagit_private.clear_trip() from public,anon,authenticated;
create trigger finish_order_trip after update of status on public.express_orders for each row when(old.status is distinct from new.status) execute function tagit_private.clear_trip();
create trigger finish_visit_trip after update of status on public.express_service_bookings for each row when(old.status is distinct from new.status) execute function tagit_private.clear_trip();

-- Each user gets a bounded share of billable map lookups.
create table tagit_private.map_limits (account uuid primary key, minute timestamptz not null, hits int not null);
-- Remove stale, abandoned points on the next map request even after a client crash.
create index trip_updated on public.express_trip_points(updated_at);
create function public.map_allow(account_id uuid) returns boolean language sql security invoker set search_path='' as $$
 delete from public.express_trip_points where updated_at<now()-interval '2 minutes';
 insert into tagit_private.map_limits as l values(account_id,date_trunc('minute',now()),1)
 on conflict(account) do update set minute=excluded.minute,hits=case when l.minute=excluded.minute then l.hits+1 else 1 end returning hits<=45
$$;
grant all on tagit_private.map_limits to service_role;
revoke all on function public.map_allow(uuid) from public,anon,authenticated;
grant execute on function public.map_allow(uuid) to service_role;

-- Keep stock reservation, coupon validation and route pricing in the same transaction.
drop function public.place_pay_on_delivery_order(uuid,uuid,text,jsonb,numeric,uuid);
create or replace function public.place_pay_on_delivery_order(
  p_user_id uuid, p_address_id uuid, p_reference text, p_items jsonb,
  p_expected_total numeric, p_coupon_id uuid default null, p_route_quote uuid default null
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_routes jsonb;
  v_cart_id uuid;
  v_address public.express_addresses%rowtype;
  v_coupon public.express_coupons%rowtype;
  v_lines jsonb;
  v_orders jsonb;
  v_order public.express_orders%rowtype;
  v_seller record;
  v_subtotal numeric;
  v_shipping numeric;
  v_eligible numeric;
  v_discount numeric := 0;
  v_seller_discount numeric;
  v_total numeric;
begin
  if p_user_id is null or p_reference is null or p_reference !~ '^cod_[A-Za-z0-9_-]{10,100}$' then
    raise exception 'Invalid checkout reference';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('cod:' || p_user_id::text, 0));
  select jsonb_agg(to_jsonb(o) order by o.order_number), sum(o.total)
    into v_orders, v_total
  from public.express_orders o
  where o.user_id = p_user_id and o.payment_reference = p_reference
    and o.payment_method = 'pay_on_delivery';
  if v_orders is not null then
    return jsonb_build_object('orders', v_orders, 'total', v_total, 'idempotent', true);
  end if;

  select * into v_address from public.express_addresses
  where id = p_address_id and user_id = p_user_id for share;
  if not found then raise exception 'Choose a valid delivery address'; end if;

  select id into v_cart_id from public.express_carts
  where user_id = p_user_id order by created_at desc, id desc limit 1 for update;
  if not found then raise exception 'Your cart is empty'; end if;

  perform 1 from public.express_cart_items where cart_id = v_cart_id order by id for update;
  if not found then raise exception 'Your cart is empty'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Invalid cart details';
  end if;
  if jsonb_array_length(p_items) > 200 then
    raise exception 'Invalid cart details';
  end if;

  if exists (
    with current_lines as (
      select product_id, size, color, sum(quantity) as quantity
      from public.express_cart_items where cart_id = v_cart_id group by product_id, size, color
    ), expected_lines as (
      select product_id, size, color, sum(quantity) as quantity
      from jsonb_to_recordset(p_items) as i(product_id uuid, size text, color text, quantity integer)
      group by product_id, size, color
    )
    (select * from current_lines except select * from expected_lines)
    union all
    (select * from expected_lines except select * from current_lines)
  ) then
    raise exception 'Your cart changed. Refresh your cart and try again';
  end if;

  perform 1 from public.express_products p
  where p.id in (select product_id from public.express_cart_items where cart_id = v_cart_id)
  order by p.id for update;

  perform 1 from public.express_sellers s where s.id in (
    select p.seller_id from public.express_cart_items ci
    join public.express_products p on p.id = ci.product_id
    where ci.cart_id = v_cart_id
  ) order by s.id for share;

  if exists (
    select 1 from public.express_cart_items ci
    left join public.express_products p on p.id = ci.product_id
    left join public.express_sellers s on s.id = p.seller_id
    where ci.cart_id = v_cart_id
      and (p.allow_pay_on_delivery is not true or p.status is distinct from 'active'
        or s.is_active is distinct from true or ci.quantity <= 0)
  ) then
    raise exception 'Pay on delivery is unavailable for one or more items in your cart';
  end if;

  if exists (
    select 1 from public.express_cart_items ci
    join public.express_products p on p.id = ci.product_id
    where ci.cart_id = v_cart_id and p.track_inventory is true
      and p.allow_backorder is not true and p.is_preorder is not true
    group by p.id, p.quantity having sum(ci.quantity) > coalesce(p.quantity, 0)
  ) then
    raise exception 'One or more items no longer have enough stock';
  end if;

  if p_coupon_id is not null then
    select * into v_coupon from public.express_coupons where id = p_coupon_id for update;
    if not found or v_coupon.is_active is not true or v_coupon.valid_from > now()
      or coalesce(v_coupon.valid_until, v_coupon.expires_at) < now()
      or coalesce(v_coupon.current_uses, v_coupon.usage_count, 0) >=
        coalesce(v_coupon.max_uses, v_coupon.usage_limit, 2147483647)
      or (coalesce(v_coupon.user_limit, 1) > 0 and (
        select count(*) from public.express_coupon_redemptions
        where coupon_id = p_coupon_id and user_id = p_user_id
      ) >= coalesce(v_coupon.user_limit, 1)) then
      raise exception 'This promo code is no longer available. Remove it or use another code';
    end if;
  end if;

  perform 1 from public.express_flash_sales f
  where f.product_id in (select product_id from public.express_cart_items where cart_id = v_cart_id)
    and f.is_active and f.start_time <= now() and f.end_time > now()
  order by f.id for update;

  with lines as (
    select ci.id, ci.product_id, ci.quantity, ci.size, ci.color, ci.variant_id,
      p.seller_id, p.title, p.sku, coalesce(p.thumbnail, p.thumbnails[1]) as thumbnail,
      p.category_id, p.category, greatest(coalesce(p.shipping_fee, 0), 0) as shipping_fee,
      coalesce(f.flash_price, p.price * (1 - coalesce(p.discount, 0) / 100)) as price,
      f.id as flash_sale_id,
      p.track_inventory is true as tracked,
      case when p.track_inventory is true then least(ci.quantity, greatest(
        coalesce(p.quantity, 0) - coalesce(sum(ci.quantity) over (
          partition by p.id order by ci.id rows between unbounded preceding and 1 preceding
        ), 0), 0)) else 0 end as reserved
    from public.express_cart_items ci
    join public.express_products p on p.id = ci.product_id
    left join lateral (
      select fs.id, fs.flash_price from public.express_flash_sales fs
      where fs.product_id = p.id and fs.is_active
        and fs.start_time <= now() and fs.end_time > now()
        and (fs.max_quantity is null or fs.max_quantity - coalesce(fs.sold_quantity, 0) >= (
          select sum(cart_line.quantity) from public.express_cart_items cart_line
          where cart_line.cart_id = v_cart_id and cart_line.product_id = p.id
        ))
      order by fs.start_time desc, fs.id limit 1
    ) f on true
    where ci.cart_id = v_cart_id
  ), priced as (
    select l.*, l.price * l.quantity as subtotal,
      case when p_coupon_id is not null
        and (cardinality(v_coupon.seller_ids) > 0 and l.seller_id = any(v_coupon.seller_ids)
          or coalesce(cardinality(v_coupon.seller_ids),0) = 0
            and (v_coupon.seller_id is null or l.seller_id = v_coupon.seller_id))
        and (v_coupon.category_id is null or l.category_id = v_coupon.category_id or exists (
          select 1 from public.express_categories cat where cat.id = v_coupon.category_id
            and lower(cat.name) = lower(l.category)))
        and (v_coupon.max_product_price is null or l.price <= v_coupon.max_product_price)
        then l.price * l.quantity else 0 end as eligible
    from lines l
  )
  select jsonb_agg(to_jsonb(priced)), sum(subtotal), sum(shipping_fee * quantity), sum(eligible)
    into v_lines, v_subtotal, v_shipping, v_eligible from priced;

  if p_coupon_id is not null then
    if v_eligible <= 0 or v_subtotal < coalesce(v_coupon.min_order_amount, 0) then
      raise exception 'This promo code does not apply to your current cart';
    end if;
    v_discount := case when v_coupon.discount_type = 'percentage'
      then v_eligible * v_coupon.discount_value / 100 else v_coupon.discount_value end;
    if v_coupon.max_discount_amount > 0 then
      v_discount := least(v_discount, v_coupon.max_discount_amount);
    end if;
    v_discount := round(greatest(0, least(v_discount, v_eligible)), 2);
  end if;

  -- Quote the authoritative amount before committing a changed price.
  select public.delivery_routes(p_user_id,p_address_id,jsonb_object_agg(seller_id,cost),p_route_quote,null)
  into v_routes from (select seller_id,sum(subtotal) cost from jsonb_to_recordset(v_lines)
   as l(seller_id uuid,subtotal numeric) group by seller_id) stores;
  select sum(coalesce((v_routes->seller_id::text->>'fee')::numeric,shipping)) into v_shipping
  from (select seller_id,sum(shipping_fee*quantity) shipping from jsonb_to_recordset(v_lines)
    as l(seller_id uuid,shipping_fee numeric,quantity integer) group by seller_id) stores;
  v_total := round(v_subtotal + v_shipping - v_discount, 2);
  if p_expected_total is distinct from v_total then
    return jsonb_build_object('price_changed', true, 'total', v_total,
      'subtotal', round(v_subtotal, 2), 'shipping', round(v_shipping, 2), 'discount', v_discount);
  end if;

  v_orders := '[]'::jsonb;
  for v_seller in
    with totals as (
      select seller_id, sum(subtotal) as subtotal, coalesce((v_routes->seller_id::text->>'fee')::numeric,sum(shipping_fee * quantity)) as shipping,
        sum(eligible) as eligible
      from jsonb_to_recordset(v_lines) as l(seller_id uuid, subtotal numeric, eligible numeric, shipping_fee numeric, quantity integer)
      group by seller_id
    )
    select totals.*, sum(eligible) over(order by seller_id) as eligible_so_far,
      sum(subtotal + shipping) over(order by seller_id) as gross_so_far
    from totals order by seller_id
  loop
    v_seller_discount := 0;
    if v_eligible > 0 then
      v_seller_discount := round(v_discount * v_seller.eligible_so_far / v_eligible, 2)
        - round(v_discount * (v_seller.eligible_so_far - v_seller.eligible) / v_eligible, 2);
    end if;

    insert into public.express_orders (
      user_id, seller_id, vendor, status, subtotal, shipping_fee, discount_amount,
      service_fee, service_fee_pct, total, currency, customer, shipping_address,
      payment_method, payment_status, payment_reference
    ) values (
      p_user_id, v_seller.seller_id,
      (select name from public.express_sellers where id = v_seller.seller_id),
      'processing', round(v_seller.subtotal, 2), round(v_seller.shipping, 2), v_seller_discount,
      0, 0,
      round(v_seller.gross_so_far, 2) - round(v_seller.gross_so_far - v_seller.subtotal - v_seller.shipping, 2) - v_seller_discount,
      'GHS', jsonb_build_object('name', v_address.full_name, 'phone', v_address.phone,
        'email', (select email from public.express_profiles where id = p_user_id)),
      case when (v_routes->v_seller.seller_id::text->>'pickup')::boolean
       then jsonb_build_object('pickup',true,'phone',v_address.phone,'full_name',v_address.full_name)
       else to_jsonb(v_address) end, 'pay_on_delivery', 'pending', p_reference
    ) returning * into v_order;

    insert into public.express_order_items (
      order_id, product_id, seller_id, title, sku, thumbnail, quantity, price, total,
      size, color, shipping_fee, variant_data
    )
    select v_order.id, l.product_id, l.seller_id, l.title, l.sku, l.thumbnail, l.quantity,
      l.price, round(l.subtotal, 2), l.size, l.color, l.shipping_fee,
      jsonb_build_object('variant_id', l.variant_id, 'cod_reserved', l.reserved,
        'cod_tracked', l.tracked, 'cod_flash_sale_id', l.flash_sale_id)
    from jsonb_to_recordset(v_lines) as l(
      id uuid, product_id uuid, seller_id uuid, title text, sku text, thumbnail text, quantity integer,
      price numeric, subtotal numeric, size text, color text, shipping_fee numeric, variant_id text, reserved integer, tracked boolean, flash_sale_id uuid
    ) where l.seller_id = v_seller.seller_id
    order by l.id;

    v_orders := v_orders || jsonb_build_array(to_jsonb(v_order));
  end loop;

  update public.express_flash_sales f
  set sold_quantity = coalesce(f.sold_quantity, 0) + sold.quantity
  from (
    select flash_sale_id, sum(quantity)::integer as quantity
    from jsonb_to_recordset(v_lines) as l(flash_sale_id uuid, quantity integer)
    where flash_sale_id is not null group by flash_sale_id
  ) sold where f.id = sold.flash_sale_id;

  if p_coupon_id is not null then
    update public.express_coupons
    set current_uses = coalesce(current_uses, usage_count, 0) + 1,
        usage_count = coalesce(usage_count, current_uses, 0) + 1
    where id = p_coupon_id;
    insert into public.express_coupon_redemptions (coupon_id, user_id, reference)
    values (p_coupon_id, p_user_id, p_reference);
  end if;

  delete from public.express_cart_items ci
  where ci.cart_id = v_cart_id and ci.id in (
    select l.id from jsonb_to_recordset(v_lines) as l(id uuid)
  );
  return jsonb_build_object('orders', v_orders, 'total', v_total, 'idempotent', false);
end;
$$;

revoke all on function public.place_pay_on_delivery_order(uuid, uuid, text, jsonb, numeric, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.place_pay_on_delivery_order(uuid, uuid, text, jsonb, numeric, uuid, uuid)
  to service_role;


commit;
