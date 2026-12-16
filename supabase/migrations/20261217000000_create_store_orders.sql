create sequence if not exists public.order_number_seq;

create table if not exists public.products (
  id uuid primary key,
  sku text not null unique check (length(trim(sku)) between 1 and 80),
  name text not null check (length(trim(name)) between 1 and 160),
  description text not null default '',
  variant text not null check (length(trim(variant)) between 1 and 120),
  color text not null check (length(trim(color)) between 1 and 120),
  price_paise bigint not null check (price_paise >= 0 and price_paise <= 1000000000),
  original_price_paise bigint not null check (original_price_paise >= price_paise and original_price_paise <= 1000000000),
  stock_quantity integer check (stock_quantity is null or stock_quantity >= 0),
  image_url text not null check (length(trim(image_url)) between 1 and 500),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  checkout_request_id uuid not null unique,
  customer_name text not null check (length(trim(customer_name)) between 2 and 120),
  customer_email text not null check (length(trim(customer_email)) between 3 and 254),
  customer_phone text not null check (customer_phone ~ '^\+91[6-9][0-9]{9}$'),
  address_line_1 text not null check (length(trim(address_line_1)) between 1 and 120),
  address_line_2 text not null check (length(trim(address_line_2)) between 1 and 120),
  landmark text not null default '' check (length(landmark) <= 120),
  city text not null check (length(trim(city)) between 1 and 80),
  state text not null check (length(trim(state)) between 1 and 80),
  pincode text not null check (pincode ~ '^[0-9]{6}$'),
  country text not null default 'India' check (country = 'India'),
  subtotal_paise bigint not null check (subtotal_paise >= 0),
  shipping_fee_paise bigint not null default 0 check (shipping_fee_paise >= 0),
  discount_paise bigint not null default 0 check (discount_paise >= 0 and discount_paise <= subtotal_paise),
  total_amount_paise bigint not null check (total_amount_paise = subtotal_paise + shipping_fee_paise - discount_paise),
  currency text not null default 'INR' check (currency = 'INR'),
  payment_method text not null check (payment_method in ('cash_on_delivery', 'razorpay')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'pending', 'paid', 'failed', 'refunded')),
  order_status text not null default 'pending_confirmation' check (order_status in ('pending_confirmation', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled', 'returned')),
  razorpay_order_id text unique,
  razorpay_payment_id text unique,
  tracking_number text,
  courier_name text,
  customer_notes text not null default '' check (length(customer_notes) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  product_id uuid not null references public.products(id) on delete restrict,
  product_name text not null check (length(trim(product_name)) between 1 and 160),
  product_variant text not null check (length(trim(product_variant)) between 1 and 120),
  product_color text not null check (length(trim(product_color)) between 1 and 120),
  quantity integer not null check (quantity between 1 and 99),
  unit_price_paise bigint not null check (unit_price_paise >= 0),
  total_price_paise bigint not null check (total_price_paise = unit_price_paise * quantity)
);

create table if not exists public.order_rate_limits (
  rate_key text primary key check (rate_key ~ '^[0-9a-f]{64}$'),
  window_started_at timestamptz not null,
  request_count integer not null check (request_count > 0)
);

create index if not exists orders_created_at_idx on public.orders (created_at desc);
create index if not exists orders_status_created_at_idx on public.orders (order_status, created_at desc);
create index if not exists order_items_order_id_idx on public.order_items (order_id);
create index if not exists order_items_product_id_idx on public.order_items (product_id);
create index if not exists order_rate_limits_window_started_at_idx on public.order_rate_limits (window_started_at);

alter table public.products enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_rate_limits enable row level security;

revoke all on table public.products from public, anon, authenticated;
revoke all on table public.orders from public, anon, authenticated;
revoke all on table public.order_items from public, anon, authenticated;
revoke all on table public.order_rate_limits from public, anon, authenticated;
revoke all on sequence public.order_number_seq from public, anon, authenticated;
grant select on table public.products to anon, authenticated;

create policy products_public_read_active
  on public.products for select
  to anon, authenticated
  using (is_active = true);

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function public.touch_updated_at() from public, anon, authenticated;

create trigger products_touch_updated_at
  before update on public.products
  for each row execute function public.touch_updated_at();

create trigger orders_touch_updated_at
  before update on public.orders
  for each row execute function public.touch_updated_at();

create or replace function public.create_cod_order(
  p_customer jsonb,
  p_items jsonb,
  p_checkout_request_id uuid,
  p_rate_limit_key text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_existing public.orders%rowtype;
  v_order_id uuid;
  v_order_number text;
  v_customer_name text;
  v_customer_email text;
  v_customer_phone text;
  v_address_line_1 text;
  v_address_line_2 text;
  v_landmark text;
  v_city text;
  v_state text;
  v_pincode text;
  v_item jsonb;
  v_product_id uuid;
  v_quantity integer;
  v_price bigint;
  v_name text;
  v_variant text;
  v_color text;
  v_stock integer;
  v_subtotal bigint := 0;
  v_rate_count integer;
  v_seen_ids uuid[] := array[]::uuid[];
begin
  if p_checkout_request_id is null
    or p_rate_limit_key is null
    or p_rate_limit_key !~ '^[0-9a-f]{64}$'
    or p_customer is null
    or jsonb_typeof(p_customer) <> 'object'
    or p_items is null
    or jsonb_typeof(p_items) <> 'array' then
    raise exception using errcode = 'P0001', message = 'invalid_order';
  end if;
  if jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 20 then
    raise exception using errcode = 'P0001', message = 'invalid_order';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('order:' || p_checkout_request_id::text, 0));

  select * into v_existing
  from public.orders
  where checkout_request_id = p_checkout_request_id;
  if found then
    return jsonb_build_object(
      'order_number', v_existing.order_number,
      'total_amount_paise', v_existing.total_amount_paise,
      'currency', v_existing.currency,
      'order_status', v_existing.order_status,
      'payment_status', v_existing.payment_status
    );
  end if;

  insert into public.order_rate_limits (rate_key, window_started_at, request_count)
  values (p_rate_limit_key, now(), 1)
  on conflict (rate_key) do update
  set request_count = case
        when public.order_rate_limits.window_started_at <= now() - interval '10 minutes' then 1
        else public.order_rate_limits.request_count + 1
      end,
      window_started_at = case
        when public.order_rate_limits.window_started_at <= now() - interval '10 minutes' then now()
        else public.order_rate_limits.window_started_at
      end
  returning request_count into v_rate_count;

  if v_rate_count > 5 then
    raise exception using errcode = 'P0001', message = 'rate_limited';
  end if;

  delete from public.order_rate_limits
  where window_started_at < now() - interval '1 day';

  v_customer_name := btrim(p_customer->>'customer_name');
  v_customer_email := lower(btrim(p_customer->>'customer_email'));
  v_customer_phone := p_customer->>'customer_phone';
  v_address_line_1 := btrim(p_customer->>'address_line_1');
  v_address_line_2 := btrim(p_customer->>'address_line_2');
  v_landmark := coalesce(btrim(p_customer->>'landmark'), '');
  v_city := btrim(p_customer->>'city');
  v_state := btrim(p_customer->>'state');
  v_pincode := p_customer->>'pincode';

  if coalesce(length(v_customer_name), 0) not between 2 and 120
    or coalesce(length(v_customer_email), 0) not between 3 and 254
    or coalesce(v_customer_email !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$', true)
    or coalesce(v_customer_phone !~ '^\+91[6-9][0-9]{9}$', true)
    or coalesce(length(v_address_line_1), 0) not between 1 and 120
    or coalesce(length(v_address_line_2), 0) not between 1 and 120
    or length(v_landmark) > 120
    or coalesce(length(v_city), 0) not between 1 and 80
    or coalesce(length(v_state), 0) not between 1 and 80
    or coalesce(v_pincode !~ '^[0-9]{6}$', true)
    or p_customer->>'country' is distinct from 'India' then
    raise exception using errcode = 'P0001', message = 'invalid_order';
  end if;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    if jsonb_typeof(v_item) <> 'object'
      or coalesce(v_item->>'product_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      or coalesce(v_item->>'quantity', '') !~ '^[0-9]{1,2}$' then
      raise exception using errcode = 'P0001', message = 'invalid_order';
    end if;

    v_product_id := (v_item->>'product_id')::uuid;
    v_quantity := (v_item->>'quantity')::integer;
    if v_quantity < 1 or v_quantity > 99 or v_product_id = any(v_seen_ids) then
      raise exception using errcode = 'P0001', message = 'invalid_order';
    end if;
    v_seen_ids := array_append(v_seen_ids, v_product_id);

    select name, variant, color, price_paise, stock_quantity
      into v_name, v_variant, v_color, v_price, v_stock
    from public.products
    where id = v_product_id and is_active = true
    for update;
    if not found or (v_stock is not null and v_stock < v_quantity) then
      raise exception using errcode = 'P0001', message = 'product_unavailable';
    end if;

    v_subtotal := v_subtotal + v_price * v_quantity;
    if v_stock is not null then
      update public.products set stock_quantity = v_stock - v_quantity where id = v_product_id;
    end if;
  end loop;

  v_order_number := 'CS-' || to_char(now() at time zone 'UTC', 'YYYYMMDD') || '-' ||
    lpad(nextval('public.order_number_seq')::text, 8, '0');

  insert into public.orders (
    order_number, checkout_request_id, customer_name, customer_email, customer_phone,
    address_line_1, address_line_2, landmark, city, state, pincode, country,
    subtotal_paise, shipping_fee_paise, discount_paise, total_amount_paise,
    currency, payment_method, payment_status, order_status
  ) values (
    v_order_number, p_checkout_request_id, v_customer_name, v_customer_email, v_customer_phone,
    v_address_line_1, v_address_line_2, v_landmark, v_city, v_state, v_pincode, 'India',
    v_subtotal, 0, 0, v_subtotal, 'INR', 'cash_on_delivery', 'unpaid', 'pending_confirmation'
  ) returning id into v_order_id;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_product_id := (v_item->>'product_id')::uuid;
    v_quantity := (v_item->>'quantity')::integer;
    select name, variant, color, price_paise
      into v_name, v_variant, v_color, v_price
    from public.products
    where id = v_product_id;

    insert into public.order_items (
      order_id, product_id, product_name, product_variant, product_color,
      quantity, unit_price_paise, total_price_paise
    ) values (
      v_order_id, v_product_id, v_name, v_variant, v_color,
      v_quantity, v_price, v_price * v_quantity
    );
  end loop;

  return jsonb_build_object(
    'order_number', v_order_number,
    'total_amount_paise', v_subtotal,
    'currency', 'INR',
    'order_status', 'pending_confirmation',
    'payment_status', 'unpaid'
  );
end;
$$;

revoke all on function public.create_cod_order(jsonb, jsonb, uuid, text) from public, anon, authenticated;
grant execute on function public.create_cod_order(jsonb, jsonb, uuid, text) to service_role;

insert into public.products (
  id, sku, name, description, variant, color, price_paise, original_price_paise, image_url, is_active
) values
  (
    '5a7738ba-0ddb-4ef0-9d8b-1e9f4f6b0001', 'NOFOG-SINGLE-ORANGE',
    'Solo mask', '1 breath deflector · pick your colour', 'Solo mask',
    'Ember orange', 104900, 149900, 'images/img_main/3.jpg', true
  ),
  (
    '5a7738ba-0ddb-4ef0-9d8b-1e9f4f6b0002', 'NOFOG-SINGLE-BLACK',
    'Solo mask', '1 breath deflector · pick your colour', 'Solo mask',
    'Graphite black', 104900, 149900, 'images/img_main/5.jpg', true
  ),
  (
    '5a7738ba-0ddb-4ef0-9d8b-1e9f4f6b0003', 'NOFOG-WINTER-KIT',
    'Winter kit', '2 deflectors + 1 thermal balaclava', 'Winter kit',
    'Orange + graphite', 159900, 249900, 'images/img_main/2.jpg', true
  )
on conflict (id) do update set
  sku = excluded.sku,
  name = excluded.name,
  description = excluded.description,
  variant = excluded.variant,
  color = excluded.color,
  price_paise = excluded.price_paise,
  original_price_paise = excluded.original_price_paise,
  image_url = excluded.image_url,
  is_active = excluded.is_active;
