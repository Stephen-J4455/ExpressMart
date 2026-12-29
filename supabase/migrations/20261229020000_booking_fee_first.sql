begin;
-- A private checkout has no provider conversation or reserved slot.
alter table public.express_service_bookings
 alter column conversation_id drop not null,
 drop constraint express_service_bookings_status_check,
 add constraint express_service_bookings_status_check check(status in
 ('awaiting_payment','requested','negotiating','confirmed','delivered','completed','cancelled','declined','disputed')),
 add constraint service_checkout_state check(
 (conversation_id is not null and status <> 'awaiting_payment') or
 (conversation_id is null and fee_only and paid=0 and status in ('awaiting_payment','cancelled')));

alter policy parties on public.express_service_bookings using (
 customer_id=(select auth.uid()) or
 (conversation_id is not null and (tagit_private.service_owner(seller_id) or tagit_private.service_admin()))
);

-- Keep all existing slot, travel, fee snapshot and payment checks.
do $patch$
declare
 base text:=pg_get_functiondef('tagit_private.service_action_base(text,jsonb)'::regprocedure);
 settle text:=pg_get_functiondef('public.service_settle(text,text)'::regprocedure);
 old_part text; new_part text;
begin
 for old_part,new_part in select * from (values
 ($a$select id into cid from express_chat_conversations$a$,
  $b$if s.pricing <> 'after_service' then
 select id into cid from express_chat_conversations$b$),
 ($a$returning id into cid; end if;$a$,$b$returning id into cid; end if;
 end if;$b$),
 ($a$case when offer then 'negotiating' else 'requested' end$a$,
  $b$case when s.pricing='after_service' then 'awaiting_payment' when offer then 'negotiating' else 'requested' end$b$),
 ($a$msg:=case when offer then 'Quote requested'$a$,
  $b$if b.fee_only then return jsonb_build_object('id',b.id,'checkout',true); end if;
 msg:=case when offer then 'Quote requested'$b$),
 ($a$customer and b.status in ('confirmed','delivered') then$a$,
  $b$customer and b.status in ('awaiting_payment','confirmed','delivered') then
 if b.status='awaiting_payment' and not exists(select from express_service_payments where booking_id=bid and status='pending')
 and (s.status<>'active' or not exists(select from tagit_private.service_slots(sid,(b.starts_at at time zone 'Africa/Accra')::date) t where t=b.starts_at))
 then raise exception 'Time unavailable. Choose another appointment.'; end if;$b$),
 ($a$elsif op='cancel' and (own or customer)$a$,
  $b$elsif op='cancel' and customer and b.status='awaiting_payment'
 and not exists(select from express_service_payments where booking_id=bid and status='pending') then
 update express_service_bookings set status='cancelled' where id=bid;
 return jsonb_build_object('id',bid);
 elsif op='cancel' and (own or customer)$b$),
 ($a$own and b.fee_only and b.status='confirmed' and b.paid=b.amount$a$,
  $b$own and b.fee_only and b.status in ('requested','confirmed') and b.paid=b.amount$b$)
 ) parts(a,b) loop
 if array_length(string_to_array(base,old_part),1) is distinct from 2 then raise exception 'Unexpected service function at %',old_part; end if;
 base:=replace(base,old_part,new_part);
 end loop;
 execute base;
 old_part:=$a$where id=r.booking_id and status in ('confirmed','delivered','disputed')$a$;
 if strpos(settle,old_part)=0 then raise exception 'Unexpected settlement function'; end if;
 execute replace(settle,old_part,$b$where id=r.booking_id and (status in ('confirmed','delivered','disputed')
 or (status='awaiting_payment' and fee_only and customer_id=r.payer and amount=r.amount and r.fee=r.amount))$b$);
end $patch$;

-- Only a verified settlement can update paid. Emit the request atomically, once.
create function tagit_private.submit_paid_request() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.paid<>new.amount or new.paid<=0 then raise exception 'Full booking fee required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(new.customer_id::text||new.seller_id::text,0));
 select id into new.conversation_id from public.express_chat_conversations
 where user_id=new.customer_id and seller_id=new.seller_id limit 1;
 if new.conversation_id is null then
 insert into public.express_chat_conversations(user_id,seller_id) values(new.customer_id,new.seller_id)
 returning id into new.conversation_id;
 end if;
 new.status:='requested';
 insert into public.express_chat_messages(conversation_id,sender_id,sender_type,message)
 values(new.conversation_id,new.customer_id,'user','SERVICE_BOOKING:'||new.id::text);
 update public.express_chat_conversations set last_message='Booking requested · '||new.title,
 last_message_at=now(),updated_at=now() where id=new.conversation_id;
 return new;
end $$;
revoke all on function tagit_private.submit_paid_request() from public,anon,authenticated;
create trigger submit_paid_request before update of paid on public.express_service_bookings
 for each row when(old.status='awaiting_payment' and new.paid>0) execute function tagit_private.submit_paid_request();
commit;
