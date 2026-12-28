begin;
create schema if not exists tagit_private;
revoke all on schema tagit_private from public;
grant usage on schema tagit_private to authenticated, service_role;

create table public.express_service_categories (
 name text primary key, examples text not null
);
insert into public.express_service_categories values
 ('Beauty & Personal Care','Barber, hair styling, makeup, nails'),
 ('Home Services','Cleaning, plumbing, electrical work'),
 ('Technology','Phone repair, computers, CCTV'),
 ('Creative Services','Photography, graphic design, videography'),
 ('Automotive','Mechanic, car washing, diagnostics'),
 ('Fashion','Tailoring, alterations, styling'),
 ('Education','Tutoring, music lessons, training'),
 ('Events','Catering, decoration, MCs, DJs'),
 ('Digital Services','Websites, social media, software'),
 ('Health & Fitness','Personal training, fitness coaching');

create table public.express_services (
 id uuid primary key default gen_random_uuid(),
 seller_id uuid not null references public.express_sellers,
 title text not null check(length(btrim(title)) between 3 and 120),
 description text not null check(length(btrim(description)) between 5 and 4000),
 category text not null references public.express_service_categories,
 specialty text not null default '',
 pricing text not null check(pricing in ('fixed','starting','hourly','daily','quote','packages')),
 price numeric(12,2) not null check(price<>'NaN'::numeric and price>=0 and (pricing in ('packages','quote') or price>0)),
 duration integer not null check(duration between 15 and 720),
 requirements text not null default '',
 deposit integer not null default 0 check(deposit between 0 and 100),
 media text[] not null default '{}' check(cardinality(media)<=8),
 video text check(video like 'https://%'),
 status text not null default 'pending' check(status in ('pending','active','paused','blocked')),
 featured_until timestamptz, sponsored_until timestamptz,
 updated_at timestamptz not null default now()
);
create index on public.express_services(seller_id);
create index on public.express_services(status, updated_at desc);
create table public.express_service_packages (
 id uuid primary key default gen_random_uuid(), service_id uuid not null references public.express_services on delete cascade,
 label text not null check(length(btrim(label)) between 1 and 80), price numeric(12,2) not null check(price>0 and price<>'NaN'::numeric),
 unique(service_id,label)
);
create table public.express_service_areas (
 service_id uuid primary key references public.express_services on delete cascade,
 location text not null, radius integer not null check(radius between 0 and 1000),
 modes text[] not null check(cardinality(modes)>0 and modes <@ array['Online','Home visit','On site']),
 latitude double precision check(latitude between -90 and 90), longitude double precision check(longitude between -180 and 180),
 check((latitude is null)=(longitude is null)),
 check(modes = array['Online'] or length(trim(location))>0)
);
create table public.express_service_availability (
 service_id uuid not null references public.express_services on delete cascade,
 weekday integer not null check(weekday between 0 and 6),
 opens integer not null check(opens>=0), closes integer not null check(closes<=1440 and closes>opens),
 primary key(service_id,weekday)
);
create table public.express_service_plans (
 seller_id uuid primary key references public.express_sellers,
 premium_until timestamptz, verification text not null default 'none' check(verification in ('none','requested','approved','rejected'))
);
create table public.express_service_settings (
 singleton boolean primary key default true check(singleton), commission numeric(5,2) not null default 0 check(commission between 0 and 99),
 featured numeric(10,2) not null default 0 check(featured>=0),
 sponsored numeric(10,2) not null default 0 check(sponsored>=0),
 premium numeric(10,2) not null default 0 check(premium>=0),
 verification numeric(10,2) not null default 0 check(verification>=0)
);
insert into public.express_service_settings default values;
create table public.express_service_bookings (
 id uuid primary key default gen_random_uuid(), service_id uuid not null references public.express_services,
 seller_id uuid not null references public.express_sellers, customer_id uuid not null references public.express_profiles,
 conversation_id uuid not null references public.express_chat_conversations,
 title text not null, package text, mode text not null, notes text not null default '' check(length(notes)<=3000),
 photos text[] not null default '{}' check(cardinality(photos)<=4),
 starts_at timestamptz not null, ends_at timestamptz not null check(ends_at>starts_at),
 status text not null check(status in ('requested','negotiating','confirmed','delivered','completed','cancelled','declined','disputed')),
 amount numeric(12,2) check(amount>0 and amount<>'NaN'::numeric), deposit integer not null, commission numeric(5,2) not null,
 paid numeric(12,2) not null default 0 check(paid>=0 and paid<=amount),
 dispute text, resolution text, created_at timestamptz not null default now()
);
create index on public.express_service_bookings(seller_id,starts_at);
create index on public.express_service_bookings(customer_id,created_at desc);
create index on public.express_service_bookings(service_id);
create table public.express_service_quotes (
 id uuid primary key default gen_random_uuid(), booking_id uuid not null references public.express_service_bookings,
 author_id uuid not null references public.express_profiles, amount numeric(12,2) not null check(amount>0 and amount<>'NaN'::numeric),
 note text check(length(note)<=1500), created_at timestamptz not null default clock_timestamp()
);
create index on public.express_service_quotes(booking_id,created_at desc);
create table public.express_service_reviews (
 booking_id uuid primary key references public.express_service_bookings,
 service_id uuid not null references public.express_services,
 rating integer not null check(rating between 1 and 5), comment text not null check(length(comment)<=1500),
 hidden boolean not null default false, created_at timestamptz default now()
);
create index on public.express_service_reviews(service_id);
create table public.express_service_payments (
 reference text primary key default 'svc-'||gen_random_uuid()::text,
 payer uuid not null references public.express_profiles, service_id uuid not null references public.express_services,
 booking_id uuid references public.express_service_bookings,
 purpose text not null check(purpose in ('booking','featured','sponsored','premium','verification')),
 amount numeric(12,2) not null check(amount>0 and amount<>'NaN'::numeric), fee numeric(12,2) not null default 0,
 subaccount text, checkout_url text, status text not null default 'pending'
 check(status in ('pending','paid','refund_pending','refunded','failed')),
 created_at timestamptz default now(), paid_at timestamptz, refund_id text
);
create index on public.express_service_payments(payer);
create index on public.express_service_payments(service_id);
create unique index on public.express_service_payments(booking_id) where status='pending';
create unique index on public.express_service_payments(service_id,purpose) where status='pending' and booking_id is null;

create function tagit_private.service_admin() returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from public.express_profiles where id=auth.uid() and role='admin' and is_active) $$;
create function tagit_private.service_owner(sid uuid) returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from public.express_sellers where id=sid and user_id=auth.uid() and is_active) $$;
revoke all on function tagit_private.service_admin(),tagit_private.service_owner(uuid) from public;
grant execute on function tagit_private.service_admin(),tagit_private.service_owner(uuid) to authenticated;

do $$
declare t text;
begin
 foreach t in array array['services','service_categories','service_packages','service_availability','service_areas','service_plans','service_settings','service_bookings','service_quotes','service_reviews','service_payments'] loop
 execute format('alter table public.express_%I enable row level security',t);
 execute format('revoke all on public.express_%I from public,anon,authenticated',t);
 execute format('grant select on public.express_%I to authenticated',t);
 execute format('grant all on public.express_%I to service_role',t);
 if t not in ('service_bookings','service_quotes','service_payments','service_settings') then
 execute format('grant select on public.express_%I to anon',t);
 end if;
 end loop;
end $$;
create policy categories on public.express_service_categories for select using(true);
create policy rates on public.express_service_settings for select to authenticated using(true);
create policy plans on public.express_service_plans for select using(true);
create policy visible on public.express_services for select using(status='active' and exists(select 1 from public.express_sellers e where e.id=seller_id and e.is_active));
create policy own on public.express_services for select to authenticated using(tagit_private.service_owner(seller_id) or tagit_private.service_admin());
create policy areas on public.express_service_areas for select using(exists(select from public.express_services where id=service_id));
create policy hours on public.express_service_availability for select using(exists(select from public.express_services where id=service_id));
create policy packages on public.express_service_packages for select using(exists(select from public.express_services where id=service_id));
create policy reviews on public.express_service_reviews for select using(not hidden and exists(select from public.express_services where id=service_id));
create policy review_admin on public.express_service_reviews for select to authenticated using(tagit_private.service_admin());
create policy parties on public.express_service_bookings for select to authenticated using(customer_id=(select auth.uid()) or tagit_private.service_owner(seller_id) or tagit_private.service_admin());
create policy quotes on public.express_service_quotes for select to authenticated using(exists(select from public.express_service_bookings where id=booking_id));
create policy payments on public.express_service_payments for select to authenticated using(payer=(select auth.uid()) or tagit_private.service_admin());

-- Accra has a single UTC calendar. Return free start times only, never client identities.
create function tagit_private.service_slots(sid uuid, day date) returns setof timestamptz
language sql stable security definer set search_path='' as $$
 select t from public.express_services s
 join public.express_service_availability h on h.service_id=s.id and h.weekday=extract(dow from day)
 cross join lateral generate_series((day::timestamp at time zone 'Africa/Accra')+make_interval(mins=>h.opens),
 (day::timestamp at time zone 'Africa/Accra')+make_interval(mins=>h.closes-s.duration),
 make_interval(mins=>s.duration)) t
 where s.id=sid and s.status='active' and t>now() and t<now()+interval '91 days'
 and exists(select from public.express_sellers e where e.id=s.seller_id and e.is_active)
 and not exists(select from public.express_service_bookings b where b.seller_id=s.seller_id
 and b.status in ('confirmed','delivered','completed','disputed') and b.starts_at<t+make_interval(mins=>s.duration) and b.ends_at>t)
$$;
revoke all on function tagit_private.service_slots(uuid,date) from public;
grant usage on schema tagit_private to anon;
grant execute on function tagit_private.service_slots(uuid,date) to anon,authenticated;
create function public.service_slots(sid uuid, day date) returns setof timestamptz language sql stable security invoker set search_path=''
as $$select * from tagit_private.service_slots(sid,day)$$;
revoke all on function public.service_slots(uuid,date) from public;
grant execute on function public.service_slots(uuid,date) to anon,authenticated;

create function tagit_private.service_action(op text, p jsonb) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
 u uuid:=auth.uid(); admin boolean:=tagit_private.service_admin();
 sid uuid:=(p->>'service_id')::uuid; bid uuid:=(p->>'booking_id')::uuid;
 s express_services; b express_service_bookings; q express_service_quotes; cfg express_service_settings;
 seller uuid; own boolean; customer boolean; cid uuid; ts timestamptz; cost numeric(12,2); pack text;
 offer boolean; msg text; pay express_service_payments; purpose text; acct text;
begin
 if u is null or not exists(select from express_profiles where id=u and is_active) then raise exception 'Sign in required'; end if;
 select * into cfg from express_service_settings;
 if op='rates' and admin then
 update express_service_settings set commission=(p->>'commission')::numeric,featured=(p->>'featured')::numeric,
 sponsored=(p->>'sponsored')::numeric,premium=(p->>'premium')::numeric,verification=(p->>'verification')::numeric;
 return '{}'::jsonb;
 elsif op='verify_provider' and admin and p->>'decision' in ('approved','rejected') then
 update express_service_plans set verification=p->>'decision' where seller_id=(p->>'seller_id')::uuid;
 return '{}'::jsonb;
 elsif op='moderate_review' and admin then
 update express_service_reviews set hidden=(p->>'hidden')::boolean where booking_id=bid;
 return '{}'::jsonb;
 end if;
 if bid is not null then
 select * into strict b from express_service_bookings where id=bid for update;
 sid:=b.service_id;
 end if;
 if sid is not null then
 select * into strict s from express_services where id=sid for update;
 seller:=s.seller_id;
 else seller:=(p->>'seller_id')::uuid; end if;
 own:=tagit_private.service_owner(seller);
 customer:=coalesce(b.customer_id=u,false);
 if op='moderate' and admin and p->>'status' in ('active','blocked') then
 update express_services set status=p->>'status',updated_at=now() where id=sid;
 return '{}'::jsonb;
 elsif op='pause' and own and s.status in ('paused','active') then
 update express_services set status=case status when 'active' then 'paused' else 'active' end where id=sid;
 return '{}'::jsonb;
 elsif op='save' and own then
 if exists(select from jsonb_array_elements_text(p->'media') m where m not like 'https://%') then raise exception 'Invalid media'; end if;
 if s.status='blocked' then raise exception 'Contact support about this listing'; end if;
 insert into express_services as l(id,seller_id,title,description,category,specialty,pricing,price,duration,requirements,deposit,media,video)
 values(coalesce(sid,gen_random_uuid()),seller,trim(p->>'title'),p->>'description',p->>'category',coalesce(p->>'specialty',''),
 p->>'pricing',case when p->>'pricing' in ('quote','packages') then 0 else (p->>'price')::numeric end,
 case when p->>'pricing'='hourly' then 60 else (p->>'duration')::int end,coalesce(p->>'requirements',''),
 (p->>'deposit')::int,array(select jsonb_array_elements_text(p->'media')),nullif(p->>'video',''))
 on conflict(id) do update set title=excluded.title,description=excluded.description,category=excluded.category,specialty=excluded.specialty,
 pricing=excluded.pricing,price=excluded.price,duration=excluded.duration,requirements=excluded.requirements,
 deposit=excluded.deposit,media=excluded.media,video=excluded.video,status='pending',updated_at=now()
 where l.seller_id=excluded.seller_id returning id into strict sid;
 delete from express_service_packages where service_id=sid;
 if p->>'pricing'='packages' then
 insert into express_service_packages(service_id,label,price) select sid,x->>'label',(x->>'price')::numeric from jsonb_array_elements(p->'packages') x;
 if not found then raise exception 'Add a package'; end if;
 update express_services set price=(select min(price) from express_service_packages where service_id=sid) where id=sid;
 end if;
 delete from express_service_areas where service_id=sid;
 insert into express_service_areas values(sid,trim(p->>'location'),(p->>'radius')::int,array(select jsonb_array_elements_text(p->'modes')),
 nullif(p->>'latitude','')::float,nullif(p->>'longitude','')::float);
 delete from express_service_availability where service_id=sid;
 insert into express_service_availability select sid,d::int,(p->>'opens')::int,(p->>'closes')::int from jsonb_array_elements_text(p->'days') d;
 if not found or not exists(select from express_service_availability h join express_services l on l.id=h.service_id where l.id=sid and h.closes-h.opens>=l.duration)
 then raise exception 'Choose working days and hours long enough for an appointment'; end if;
 return jsonb_build_object('id',sid);
 elsif op='checkout' then
 purpose:=p->>'purpose';
 if purpose='booking' and customer and b.status in ('confirmed','delivered') then
 cost:=case when b.paid=0 and b.deposit>0 then round(b.amount*b.deposit/100,2) else b.amount-b.paid end;
 select payment_account into acct from express_sellers where id=seller and is_active;
 if acct is null or acct not like 'ACCT_%' then raise exception 'Provider must connect Paystack first'; end if;
 elsif own and bid is null and s.status='active' and purpose in ('featured','sponsored','premium','verification') then
 cost:=(to_jsonb(cfg)->>purpose)::numeric;
 if purpose='verification' and exists(select from express_service_plans where seller_id=seller and verification in ('requested','approved')) then raise exception 'Verification already submitted'; end if;
 else raise exception 'Checkout unavailable'; end if;
 if cost is null or cost<=0 or cost='NaN'::numeric then raise exception 'No amount due'; end if;
 select * into pay from express_service_payments where service_id=sid and payer=u and booking_id is not distinct from bid and express_service_payments.purpose=p->>'purpose' and status='pending';
 if not found then
 insert into express_service_payments(payer,service_id,booking_id,purpose,amount,fee,subaccount)
 values(u,sid,bid,purpose,cost,coalesce(round(cost*b.commission/100,2),0),acct) returning * into pay;
 end if;
 return to_jsonb(pay);
 elsif op in ('book','request_quote') and not own and s.status='active' and bid is null then
 if exists(select from jsonb_array_elements_text(p->'photos') f where split_part(f,'/',1)<>u::text) then raise exception 'Invalid attachment'; end if;
 ts:=(p->>'starts_at')::timestamptz;
 if not exists(select 1 from tagit_private.service_slots(sid,(ts at time zone 'Africa/Accra')::date) t where t=ts)
 then raise exception 'Choose an available time'; end if;
 if not exists(select from express_service_areas where service_id=sid and p->>'mode'=any(modes)) then raise exception 'Choose a service mode'; end if;
 offer:=op='request_quote' or s.pricing in ('quote','starting');
 cost:=s.price;
 if s.pricing='packages' then
 select label,price into strict pack,cost from express_service_packages where id=(p->>'package_id')::uuid and service_id=sid;
 end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text||seller::text,0));
 if exists(select from express_service_bookings where customer_id=u and service_id=sid and starts_at=ts and status not in ('declined','cancelled')) then raise exception 'Request already sent'; end if;
 select id into cid from express_chat_conversations where user_id=u and seller_id=seller limit 1;
 if cid is null then insert into express_chat_conversations(user_id,seller_id) values(u,seller) returning id into cid; end if;
 insert into express_service_bookings(service_id,seller_id,customer_id,conversation_id,title,package,mode,notes,photos,starts_at,ends_at,status,amount,deposit,commission)
 values(sid,seller,u,cid,s.title,pack,p->>'mode',coalesce(p->>'notes',''),array(select jsonb_array_elements_text(p->'photos')),ts,ts+make_interval(mins=>s.duration),
 case when offer then 'negotiating' else 'requested' end,case when not offer then cost end,s.deposit,cfg.commission) returning * into b;
 msg:=case when offer then 'Quote requested' else 'Booking requested' end;
 else
 if bid is null or not (customer or own or admin) then raise exception 'Access denied'; end if;
 select * into q from express_service_quotes where booking_id=bid order by created_at desc limit 1;
 if op in ('quote','confirm') then
 if s.status<>'active' or b.starts_at<=now() or not exists(select from express_sellers where id=seller and is_active) then raise exception 'This appointment is no longer available'; end if;
 if b.status='negotiating' and (q.id is distinct from (p->>'quote_id')::uuid or q.author_id=u) then raise exception 'Refresh for the latest offer'; end if;
 end if;
 if op='quote' and b.status='negotiating' and (own or (customer and q.id is not null)) then
 insert into express_service_quotes(booking_id,author_id,amount,note) values(bid,u,(p->>'amount')::numeric,p->>'note') returning * into q;
 msg:='Offer GH₵'||q.amount;
 elsif op='confirm' and ((own and b.status='requested') or ((own or customer) and b.status='negotiating' and q.id is not null)) then
 perform pg_advisory_xact_lock(hashtextextended(seller::text,0));
 if not exists(select from tagit_private.service_slots(sid,(b.starts_at at time zone 'Africa/Accra')::date) t where t=b.starts_at)
 or b.ends_at<>b.starts_at+make_interval(mins=>s.duration)
 or exists(select from express_service_bookings where seller_id=seller and status in ('confirmed','delivered','completed','disputed') and starts_at<b.ends_at and ends_at>b.starts_at)
 then raise exception 'Time already taken'; end if;
 b.status:='confirmed'; b.amount:=coalesce(q.amount,b.amount); msg:='Booking confirmed';
 elsif op='cancel' and (own or customer) and b.status in ('requested','negotiating','confirmed') and b.paid=0
 and not exists(select from express_service_payments where booking_id=bid and status='pending') then
 b.status:=case when own then 'declined' else 'cancelled' end; msg:=b.status;
 elsif op='deliver' and own and b.status='confirmed' and now()>=b.starts_at and b.paid>=round(b.amount*b.deposit/100,2) then
 b.status:='delivered'; msg:='Service delivered';
 elsif op='complete' and customer and b.status='delivered' and b.paid=b.amount then
 b.status:='completed'; msg:='Service completed';
 elsif op='review' and customer and b.status='completed' then
 insert into express_service_reviews(booking_id,service_id,rating,comment) values(bid,sid,(p->>'rating')::int,coalesce(p->>'comment',''));
 return '{}'::jsonb;
 elsif op='dispute' and (own or customer) and b.status in ('confirmed','delivered','completed') and length(trim(p->>'reason'))>=5 then
 b.status:='disputed'; b.dispute:=p->>'reason'; msg:='Dispute opened';
 elsif op='resolve' and admin and b.status='disputed' and p->>'status' in ('confirmed','cancelled','completed') and length(trim(p->>'reason'))>=5 then
 if exists(select from express_service_payments where booking_id=bid and status='refund_pending') then raise exception 'Refund in progress'; end if;
 if (p->>'status'='completed' and b.paid<>b.amount) or (p->>'status'='cancelled' and (b.paid>0 or exists(select from express_service_payments where booking_id=bid and status in ('pending','refund_pending')))) then raise exception 'Resolve outstanding payments first'; end if;
 b.status:=p->>'status'; b.resolution:=p->>'reason'; update express_service_bookings set status=b.status,resolution=b.resolution where id=bid; return '{}'::jsonb;
 else raise exception 'Action unavailable'; end if;
 update express_service_bookings set status=b.status,amount=b.amount,dispute=b.dispute,resolution=b.resolution where id=bid;
 end if;
 insert into express_chat_messages(conversation_id,sender_id,sender_type,message)
 values(b.conversation_id,u,case when own then 'seller' else 'user' end,'SERVICE_BOOKING:'||b.id::text);
 update express_chat_conversations set last_message=msg||' · '||b.title,last_message_at=now(),updated_at=now() where id=b.conversation_id;
 return jsonb_build_object('id',b.id);
end $$;
revoke all on function tagit_private.service_action(text,jsonb) from public;
grant execute on function tagit_private.service_action(text,jsonb) to authenticated;
create function public.service_action(op text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select tagit_private.service_action(op,p)$$;
revoke all on function public.service_action(text,jsonb) from public;
grant execute on function public.service_action(text,jsonb) to authenticated;

-- Only the payment function can acknowledge verified Paystack events.
create function public.service_settle(ref text, event text) returns text language plpgsql security invoker set search_path=public,pg_temp as $$
declare r express_service_payments; seller uuid;
begin
 select * into strict r from express_service_payments where reference=ref;
 select seller_id into strict seller from express_services where id=r.service_id for update;
 select * into strict r from express_service_payments where reference=ref for update;
 if r.status=event then return event; end if;
 if event='paid' and r.status='pending' then
 update express_service_payments set status='paid',paid_at=now() where reference=ref;
 if r.purpose='booking' then
 update express_service_bookings set paid=paid+r.amount where id=r.booking_id and status in ('confirmed','delivered','disputed');
 if not found then raise exception 'Booking needs reconciliation'; end if;
 elsif r.purpose='featured' then
 update express_services set featured_until=greatest(now(),featured_until)+interval '7 days' where id=r.service_id;
 elsif r.purpose='sponsored' then
 update express_services set sponsored_until=greatest(now(),sponsored_until)+interval '7 days' where id=r.service_id;
 elsif r.purpose='premium' then
 insert into express_service_plans(seller_id,premium_until) values(seller,now()+interval '30 days')
 on conflict(seller_id) do update set premium_until=greatest(now(),express_service_plans.premium_until)+interval '30 days';
 elsif r.purpose='verification' then
 insert into express_service_plans(seller_id,verification) values(seller,'requested')
 on conflict(seller_id) do update set verification='requested';
 end if;
 elsif event='refunded' and r.status='refund_pending' and r.booking_id is not null then
 update express_service_bookings set paid=paid-r.amount where id=r.booking_id and status='disputed';
 if not found then raise exception 'Refund needs reconciliation'; end if;
 update express_service_payments set status=event where reference=ref;
 else raise exception 'Invalid payment transition'; end if;
 return event;
end $$;
revoke all on function public.service_settle(text,text) from public,anon,authenticated;
grant execute on function public.service_settle(text,text) to service_role;
create function public.service_reserve_refund(ref text) returns void language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 perform 1 from express_service_bookings where id=(select booking_id from express_service_payments where reference=ref) and status='disputed' for update;
 if not found then raise exception 'Open a dispute first'; end if;
 update express_service_payments set status='refund_pending' where reference=ref and status='paid';
 if not found then raise exception 'Charge already reserved'; end if;
end $$;
revoke all on function public.service_reserve_refund(text) from public,anon,authenticated;
grant execute on function public.service_reserve_refund(text) to service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values
 ('service-requests','service-requests',false,8388608,array['image/jpeg','image/png','image/webp']);
create policy service_photo_insert on storage.objects for insert to authenticated
 with check(bucket_id='service-requests' and split_part(name,'/',1)=(select auth.uid())::text);
create policy service_photo_read on storage.objects for select to authenticated
 using(bucket_id='service-requests' and (split_part(name,'/',1)=(select auth.uid())::text or
 exists(select from public.express_service_bookings b where storage.objects.name=any(b.photos) and split_part(storage.objects.name,'/',1)=b.customer_id::text)));

create function public.service_metrics() returns jsonb language sql stable security invoker set search_path=public,pg_temp as $$
 select jsonb_build_object(
 'Active_listings',(select count(*) from express_services where status='active'),
 'Bookings',(select count(*) from express_service_bookings),
 'Completed',(select count(*) from express_service_bookings where status='completed'),
 'Open_disputes',(select count(*) from express_service_bookings where status='disputed'),
 'Confirmed_payments_GHS',coalesce(sum(amount) filter(where status='paid' and purpose='booking'),0),
 'Provider_share_GHS',coalesce(sum(amount-fee) filter(where status='paid' and purpose='booking'),0),
 'Commission_GHS',coalesce(sum(fee) filter(where status='paid'),0),
 'Upgrades_GHS',coalesce(sum(amount) filter(where status='paid' and purpose<>'booking'),0),
 'Refunded_GHS',coalesce(sum(amount) filter(where status='refunded'),0)
 ) from express_service_payments having tagit_private.service_admin()
$$;
revoke all on function public.service_metrics() from public,anon;
grant execute on function public.service_metrics() to authenticated;
commit;
