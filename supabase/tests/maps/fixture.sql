-- Disposable only, after services fixture and both services migrations.
alter table express_sellers add column name text,add column rating numeric;
create table express_addresses(id uuid primary key,user_id uuid,phone text,full_name text);
create table express_orders(id uuid primary key,user_id uuid,seller_id uuid,status text,shipping_address jsonb);
create table express_coupons(id uuid primary key);
create function public.place_pay_on_delivery_order(uuid,uuid,text,jsonb,numeric,uuid) returns void language sql as 'select';
alter table express_profiles add column email text;
alter table express_orders alter column id set default gen_random_uuid(),add column order_number serial,
 add column total numeric,add column payment_reference text,add column payment_method text,add column vendor text,
 add column subtotal numeric,add column shipping_fee numeric,add column discount_amount numeric,
 add column service_fee numeric,add column service_fee_pct numeric,add column currency text,add column customer jsonb,add column payment_status text;
alter table express_coupons add column seller_ids uuid[],add column seller_id uuid,add column category_id uuid,add column max_product_price numeric;
create table express_carts(id uuid primary key,user_id uuid,created_at timestamptz default now());
create table express_cart_items(id uuid default gen_random_uuid(),cart_id uuid,product_id uuid,size text,color text,variant_id text,quantity int);
create table express_products(id uuid primary key,seller_id uuid,status text default 'active',allow_pay_on_delivery boolean default true,
 track_inventory boolean,allow_backorder boolean,is_preorder boolean,quantity int,title text,sku text,thumbnail text,thumbnails text[],
 category_id uuid,category text,shipping_fee numeric,price numeric,discount numeric);
create table express_flash_sales(id uuid,product_id uuid,is_active boolean,start_time timestamptz,end_time timestamptz,flash_price numeric,max_quantity int,sold_quantity int);
create table express_categories(id uuid,name text);
create table express_order_items(order_id uuid,product_id uuid,seller_id uuid,title text,sku text,thumbnail text,quantity int,price numeric,total numeric,size text,color text,shipping_fee numeric,variant_data jsonb);
