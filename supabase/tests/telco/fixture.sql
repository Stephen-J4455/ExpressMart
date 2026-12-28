-- Disposable test database, after the services fixture.
alter table express_sellers add column name text, add column enterprise_enabled boolean;
create table express_orders(id uuid default gen_random_uuid(),user_id uuid,seller_id uuid,vendor text,status text,subtotal numeric,shipping_fee numeric,service_fee numeric,service_fee_pct numeric,total numeric,currency text,customer jsonb,shipping_address jsonb,payment_method text,payment_status text,payment_reference text,paid_at timestamptz,payment_data jsonb);
create table express_order_items(order_id uuid,seller_id uuid,product_id uuid,title text,thumbnail text,quantity int,price numeric,shipping_fee numeric,total numeric,size text,color text);
create table express_payments(order_id uuid,user_id uuid,seller_id uuid,amount numeric,currency text,provider text,reference text unique,channel text,status text,payment_type text,paid_at timestamptz,service_fee_amount numeric,platform_commission numeric,seller_amount numeric,platform_amount numeric,metadata jsonb);
create table express_cart_items(id uuid,cart_id uuid,quantity int);
grant all on all tables in schema public to service_role;
