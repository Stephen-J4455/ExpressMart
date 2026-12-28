-- Disposable PostgreSQL database only
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
grant usage on schema auth to authenticated;
create table express_profiles(id uuid primary key,role text,is_active boolean default true);
create table express_sellers(id uuid primary key,user_id uuid,is_active boolean default true,payment_account text);
grant select on express_sellers to anon,authenticated;
create table express_chat_conversations(id uuid primary key default gen_random_uuid(),user_id uuid,seller_id uuid,last_message text,last_message_at timestamptz,updated_at timestamptz);
create table express_chat_messages(id uuid primary key default gen_random_uuid(),conversation_id uuid,sender_id uuid,sender_type text,message text);
create schema storage;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(bucket_id text,name text);
alter table storage.objects enable row level security;
