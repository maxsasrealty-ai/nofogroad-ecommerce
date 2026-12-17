alter table public.orders
  add column if not exists meta_email_hash text,
  add column if not exists meta_phone_hash text,
  add column if not exists meta_fbp text,
  add column if not exists meta_fbc text,
  add column if not exists meta_client_user_agent text,
  add column if not exists meta_event_source_url text,
  add column if not exists meta_marketing_consent_at timestamptz;

alter table public.orders
  add constraint orders_meta_email_hash_check
    check (meta_email_hash is null or meta_email_hash ~ '^[0-9a-f]{64}$'),
  add constraint orders_meta_phone_hash_check
    check (meta_phone_hash is null or meta_phone_hash ~ '^[0-9a-f]{64}$');

create table if not exists public.meta_capi_events (
  event_id text primary key check (length(event_id) between 1 and 180),
  order_id uuid not null unique references public.orders(id) on delete restrict,
  event_time bigint not null,
  status text not null default 'pending'
    check (status in ('pending', 'sending', 'sent', 'failed')),
  attempts integer not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz not null default now(),
  last_attempt_at timestamptz,
  delivered_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists meta_capi_events_retry_idx
  on public.meta_capi_events(status, next_attempt_at);

alter table public.meta_capi_events enable row level security;
revoke all on table public.meta_capi_events from public, anon, authenticated;

create or replace function public.claim_meta_capi_event(p_event_id text)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_claimed boolean;
begin
  update public.meta_capi_events
  set status = 'sending',
      attempts = attempts + 1,
      last_attempt_at = now(),
      next_attempt_at = now() + interval '5 minutes',
      updated_at = now()
  where event_id = p_event_id
    and (
      status = 'pending'
      or (status = 'failed' and next_attempt_at <= now())
      or (status = 'sending' and next_attempt_at <= now())
    )
  returning true into v_claimed;
  return coalesce(v_claimed, false);
end;
$$;

revoke all on function public.claim_meta_capi_event(text) from public, anon, authenticated;

create or replace function public.complete_meta_capi_event(p_event_id text)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  update public.meta_capi_events
  set status = 'sent',
      delivered_at = now(),
      last_error = null,
      updated_at = now()
  where event_id = p_event_id;
  return found;
end;
$$;

revoke all on function public.complete_meta_capi_event(text) from public, anon, authenticated;

create or replace function public.fail_meta_capi_event(p_event_id text, p_error text)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_attempts integer;
begin
  update public.meta_capi_events
  set status = 'failed',
      last_error = left(coalesce(p_error, 'meta_request_failed'), 300),
      next_attempt_at = now() + interval '5 minutes',
      updated_at = now()
  where event_id = p_event_id
  returning attempts into v_attempts;
  return found;
end;
$$;

revoke all on function public.fail_meta_capi_event(text, text) from public, anon, authenticated;

create or replace function public.cleanup_meta_capi_events()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_deleted integer;
begin
  delete from public.meta_capi_events
  where created_at < now() - interval '90 days';
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke all on function public.cleanup_meta_capi_events() from public, anon, authenticated;

create or replace function public.store_meta_attribution(
  p_order_id uuid,
  p_guest_token_hash text,
  p_attribution jsonb
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if p_order_id is null
    or p_guest_token_hash is null
    or p_guest_token_hash !~ '^[0-9a-f]{64}$'
    or p_attribution is null
    or jsonb_typeof(p_attribution) <> 'object'
  then
    return false;
  end if;

  update public.orders
  set meta_email_hash = nullif(p_attribution->>'meta_email_hash', ''),
      meta_phone_hash = nullif(p_attribution->>'meta_phone_hash', ''),
      meta_fbp = nullif(p_attribution->>'fbp', ''),
      meta_fbc = nullif(p_attribution->>'fbc', ''),
      meta_client_user_agent = nullif(p_attribution->>'client_user_agent', ''),
      meta_event_source_url = nullif(p_attribution->>'event_source_url', ''),
      meta_marketing_consent_at = now()
  where id = p_order_id
    and guest_checkout_token_hash = p_guest_token_hash;
  return found;
end;
$$;

revoke all on function public.store_meta_attribution(uuid, text, jsonb) from public, anon, authenticated;

create or replace function public.create_cod_order(
  p_customer jsonb,
  p_items jsonb,
  p_checkout_request_id uuid,
  p_rate_limit_key text,
  p_attribution jsonb default '{}'::jsonb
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
  v_meta_email_hash text := nullif(p_attribution->>'meta_email_hash', '');
  v_meta_phone_hash text := nullif(p_attribution->>'meta_phone_hash', '');
  v_meta_fbp text := nullif(p_attribution->>'fbp', '');
  v_meta_fbc text := nullif(p_attribution->>'fbc', '');
  v_meta_client_user_agent text := nullif(p_attribution->>'client_user_agent', '');
  v_meta_event_source_url text := nullif(p_attribution->>'event_source_url', '');
begin
  if p_checkout_request_id is null
    or p_rate_limit_key is null or p_rate_limit_key !~ '^[0-9a-f]{64}$'
    or p_customer is null or jsonb_typeof(p_customer) <> 'object'
    or p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception using errcode = 'P0001', message = 'invalid_order';
  end if;
  if jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 20 then
    raise exception using errcode = 'P0001', message = 'invalid_order';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('order:' || p_checkout_request_id::text, 0));
  select * into v_existing from public.orders where checkout_request_id = p_checkout_request_id;
  if found then
    return jsonb_build_object(
      'order_id', v_existing.id,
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
  if v_rate_count > 5 then raise exception using errcode = 'P0001', message = 'rate_limited'; end if;
  delete from public.order_rate_limits where window_started_at < now() - interval '1 day';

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
    or p_customer->>'country' is distinct from 'India'
  then raise exception using errcode = 'P0001', message = 'invalid_order'; end if;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    if jsonb_typeof(v_item) <> 'object'
      or coalesce(v_item->>'product_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      or coalesce(v_item->>'quantity', '') !~ '^[0-9]{1,2}$'
    then raise exception using errcode = 'P0001', message = 'invalid_order'; end if;
    v_product_id := (v_item->>'product_id')::uuid;
    v_quantity := (v_item->>'quantity')::integer;
    if v_quantity < 1 or v_quantity > 99 or v_product_id = any(v_seen_ids)
    then raise exception using errcode = 'P0001', message = 'invalid_order'; end if;
    v_seen_ids := array_append(v_seen_ids, v_product_id);
    select name, variant, color, price_paise, stock_quantity
      into v_name, v_variant, v_color, v_price, v_stock
    from public.products where id = v_product_id and is_active = true for update;
    if not found or (v_stock is not null and v_stock < v_quantity)
    then raise exception using errcode = 'P0001', message = 'product_unavailable'; end if;
    v_subtotal := v_subtotal + v_price * v_quantity;
    if v_stock is not null then update public.products set stock_quantity = v_stock - v_quantity where id = v_product_id; end if;
  end loop;

  v_order_number := 'CS-' || to_char(now() at time zone 'UTC', 'YYYYMMDD') || '-' ||
    lpad(nextval('public.order_number_seq')::text, 8, '0');

  insert into public.orders (
    order_number, checkout_request_id, customer_name, customer_email, customer_phone,
    address_line_1, address_line_2, landmark, city, state, pincode, country,
    subtotal_paise, shipping_fee_paise, discount_paise, total_amount_paise,
    currency, payment_method, payment_status, order_status,
    meta_email_hash, meta_phone_hash, meta_fbp, meta_fbc,
    meta_client_user_agent, meta_event_source_url, meta_marketing_consent_at
  ) values (
    v_order_number, p_checkout_request_id, v_customer_name, v_customer_email, v_customer_phone,
    v_address_line_1, v_address_line_2, v_landmark, v_city, v_state, v_pincode, 'India',
    v_subtotal, 0, 0, v_subtotal, 'INR', 'cash_on_delivery', 'unpaid', 'pending_confirmation',
    v_meta_email_hash, v_meta_phone_hash, v_meta_fbp, v_meta_fbc,
    v_meta_client_user_agent, v_meta_event_source_url,
    case when v_meta_email_hash is not null or v_meta_phone_hash is not null or v_meta_fbp is not null or v_meta_fbc is not null then now() end
  ) returning id into v_order_id;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_product_id := (v_item->>'product_id')::uuid;
    v_quantity := (v_item->>'quantity')::integer;
    select name, variant, color, price_paise
      into v_name, v_variant, v_color, v_price
    from public.products where id = v_product_id;
    insert into public.order_items (
      order_id, product_id, product_name, product_variant, product_color,
      quantity, unit_price_paise, total_price_paise
    ) values (
      v_order_id, v_product_id, v_name, v_variant, v_color,
      v_quantity, v_price, v_price * v_quantity
    );
  end loop;

  return jsonb_build_object(
    'order_id', v_order_id,
    'order_number', v_order_number,
    'total_amount_paise', v_subtotal,
    'currency', 'INR',
    'order_status', 'pending_confirmation',
    'payment_status', 'unpaid'
  );
end;
$$;
