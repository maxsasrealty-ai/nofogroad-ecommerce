alter table public.orders
  add column if not exists payment_environment text,
  add column if not exists paid_at timestamptz,
  add column if not exists payment_failure_code text,
  add column if not exists payment_failure_reason text,
  add column if not exists guest_checkout_token_hash text,
  add column if not exists checkout_payload_hash text,
  add column if not exists razorpay_order_creation_state text not null default 'not_started',
  add column if not exists razorpay_order_creation_updated_at timestamptz;

alter table public.orders
  add constraint orders_payment_environment_check
    check (payment_environment is null or payment_environment in ('test', 'live')),
  add constraint orders_guest_checkout_token_hash_check
    check (guest_checkout_token_hash is null or guest_checkout_token_hash ~ '^[0-9a-f]{64}$'),
  add constraint orders_checkout_payload_hash_check
    check (checkout_payload_hash is null or checkout_payload_hash ~ '^[0-9a-f]{64}$'),
  add constraint orders_razorpay_creation_state_check
    check (razorpay_order_creation_state in ('not_started', 'creating', 'reconciling', 'ready', 'unknown', 'failed')),
  add constraint orders_razorpay_payment_method_requirements
    check (
      payment_method <> 'razorpay'
      or (
        payment_environment is not null
        and guest_checkout_token_hash is not null
        and checkout_payload_hash is not null
      )
    );

create table if not exists public.razorpay_webhook_events (
  event_id text primary key check (length(event_id) between 1 and 128),
  event_type text not null check (event_type in ('payment.captured', 'payment.failed', 'order.paid')),
  payload_sha256 text not null check (payload_sha256 ~ '^[0-9a-f]{64}$'),
  payment_environment text not null check (payment_environment in ('test', 'live')),
  razorpay_order_id text,
  razorpay_payment_id text,
  order_id uuid references public.orders(id) on delete set null,
  processing_result text not null default 'received'
    check (processing_result in ('received', 'paid', 'failed', 'pending', 'unmatched', 'rejected')),
  received_at timestamptz not null default now(),
  processed_at timestamptz
);

create index if not exists razorpay_webhook_events_order_id_idx
  on public.razorpay_webhook_events (order_id, received_at desc);
create index if not exists orders_razorpay_creation_state_idx
  on public.orders (razorpay_order_creation_state, razorpay_order_creation_updated_at)
  where payment_method = 'razorpay';

alter table public.razorpay_webhook_events enable row level security;
revoke all on table public.razorpay_webhook_events from public, anon, authenticated;

create or replace function public.touch_payment_rate_limit(p_rate_limit_key text, p_limit integer)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_count integer;
begin
  if p_rate_limit_key is null
    or p_rate_limit_key !~ '^[0-9a-f]{64}$'
    or p_limit < 1
    or p_limit > 100 then
    return false;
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
  returning request_count into v_count;
  return v_count <= p_limit;
end;
$$;

create or replace function public.create_razorpay_local_order(
  p_customer jsonb,
  p_items jsonb,
  p_checkout_request_id uuid,
  p_guest_token_hash text,
  p_payload_hash text,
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
    or coalesce(p_guest_token_hash !~ '^[0-9a-f]{64}$', true)
    or coalesce(p_payload_hash !~ '^[0-9a-f]{64}$', true)
    or coalesce(p_rate_limit_key !~ '^[0-9a-f]{64}$', true)
    or p_customer is null
    or jsonb_typeof(p_customer) <> 'object'
    or p_items is null
    or jsonb_typeof(p_items) <> 'array' then
    return jsonb_build_object('error', 'invalid_order');
  end if;
  if jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 20 then
    return jsonb_build_object('error', 'invalid_order');
  end if;

  perform pg_advisory_xact_lock(hashtextextended('order:' || p_checkout_request_id::text, 0));
  select * into v_existing
  from public.orders
  where checkout_request_id = p_checkout_request_id
  for update;

  if found then
    if v_existing.payment_method <> 'razorpay'
      or v_existing.guest_checkout_token_hash <> p_guest_token_hash
      or v_existing.checkout_payload_hash <> p_payload_hash then
      return jsonb_build_object('error', 'idempotency_conflict');
    end if;
    return jsonb_build_object(
      'order_id', v_existing.id,
      'order_number', v_existing.order_number,
      'amount', v_existing.total_amount_paise,
      'currency', v_existing.currency,
      'payment_status', v_existing.payment_status,
      'order_status', v_existing.order_status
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
  if v_rate_count > 6 then
    return jsonb_build_object('error', 'rate_limited');
  end if;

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
    return jsonb_build_object('error', 'invalid_order');
  end if;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    if jsonb_typeof(v_item) <> 'object'
      or coalesce(v_item->>'product_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      or coalesce(v_item->>'quantity', '') !~ '^[0-9]{1,2}$' then
      return jsonb_build_object('error', 'invalid_order');
    end if;
    v_product_id := (v_item->>'product_id')::uuid;
    v_quantity := (v_item->>'quantity')::integer;
    if v_quantity < 1 or v_quantity > 99 or v_product_id = any(v_seen_ids) then
      return jsonb_build_object('error', 'invalid_order');
    end if;
    v_seen_ids := array_append(v_seen_ids, v_product_id);

    select name, variant, color, price_paise, stock_quantity
      into v_name, v_variant, v_color, v_price, v_stock
    from public.products
    where id = v_product_id and is_active = true
    for update;
    if not found or (v_stock is not null and v_stock < v_quantity) then
      return jsonb_build_object('error', 'product_unavailable');
    end if;
    v_subtotal := v_subtotal + v_price * v_quantity;
  end loop;

  v_order_number := 'CS-' || to_char(now() at time zone 'UTC', 'YYYYMMDD') || '-' ||
    lpad(nextval('public.order_number_seq')::text, 8, '0');

  insert into public.orders (
    order_number, checkout_request_id, customer_name, customer_email, customer_phone,
    address_line_1, address_line_2, landmark, city, state, pincode, country,
    subtotal_paise, shipping_fee_paise, discount_paise, total_amount_paise,
    currency, payment_method, payment_status, order_status,
    payment_environment, guest_checkout_token_hash, checkout_payload_hash
  ) values (
    v_order_number, p_checkout_request_id, v_customer_name, v_customer_email, v_customer_phone,
    v_address_line_1, v_address_line_2, v_landmark, v_city, v_state, v_pincode, 'India',
    v_subtotal, 0, 0, v_subtotal, 'INR', 'razorpay', 'pending', 'pending_confirmation',
    'test', p_guest_token_hash, p_payload_hash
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
    'order_id', v_order_id,
    'order_number', v_order_number,
    'amount', v_subtotal,
    'currency', 'INR',
    'payment_status', 'pending',
    'order_status', 'pending_confirmation'
  );
end;
$$;

create or replace function public.claim_razorpay_order_creation(p_order_id uuid, p_guest_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_order public.orders%rowtype;
  v_action text;
begin
  select * into v_order
  from public.orders
  where id = p_order_id
    and payment_method = 'razorpay'
    and guest_checkout_token_hash = p_guest_token_hash
  for update;
  if not found then return jsonb_build_object('error', 'unauthorized'); end if;

  if v_order.payment_status = 'paid' then
    v_action := 'paid';
  elsif v_order.razorpay_order_id is not null then
    v_action := 'ready';
  elsif v_order.razorpay_order_creation_state = 'not_started' then
    update public.orders
    set razorpay_order_creation_state = 'creating',
        razorpay_order_creation_updated_at = now()
    where id = p_order_id;
    v_action := 'create';
  elsif v_order.razorpay_order_creation_state in ('creating', 'reconciling')
    and v_order.razorpay_order_creation_updated_at > now() - interval '45 seconds' then
    v_action := 'in_progress';
  elsif v_order.razorpay_order_creation_state = 'failed' then
    v_action := 'failed';
  else
    update public.orders
    set razorpay_order_creation_state = 'reconciling',
        razorpay_order_creation_updated_at = now()
    where id = p_order_id;
    v_action := 'reconcile';
  end if;

  return jsonb_build_object(
    'action', v_action,
    'order_id', v_order.id,
    'order_number', v_order.order_number,
    'amount', v_order.total_amount_paise,
    'currency', v_order.currency,
    'payment_status', v_order.payment_status,
    'razorpay_order_id', v_order.razorpay_order_id,
    'order_status', v_order.order_status
  );
end;
$$;

create or replace function public.save_razorpay_order(
  p_order_id uuid,
  p_guest_token_hash text,
  p_razorpay_order_id text
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_updated integer;
begin
  update public.orders
  set razorpay_order_id = p_razorpay_order_id,
      razorpay_order_creation_state = 'ready',
      razorpay_order_creation_updated_at = now()
  where id = p_order_id
    and payment_method = 'razorpay'
    and guest_checkout_token_hash = p_guest_token_hash
    and (razorpay_order_id is null or razorpay_order_id = p_razorpay_order_id);
  get diagnostics v_updated = row_count;
  return v_updated = 1;
end;
$$;

create or replace function public.mark_razorpay_order_creation(
  p_order_id uuid,
  p_guest_token_hash text,
  p_state text
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_updated integer;
begin
  if p_state not in ('unknown', 'failed') then return false; end if;
  update public.orders
  set razorpay_order_creation_state = p_state,
      razorpay_order_creation_updated_at = now()
  where id = p_order_id
    and payment_method = 'razorpay'
    and guest_checkout_token_hash = p_guest_token_hash
    and razorpay_order_id is null
    and razorpay_order_creation_state in ('creating', 'reconciling', 'unknown');
  get diagnostics v_updated = row_count;
  return v_updated = 1;
end;
$$;

create or replace function public.update_razorpay_payment(
  p_checkout_request_id uuid,
  p_guest_token_hash text,
  p_razorpay_order_id text,
  p_razorpay_payment_id text,
  p_amount bigint,
  p_currency text,
  p_payment_status text,
  p_failure_code text,
  p_failure_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_order public.orders%rowtype;
begin
  select * into v_order
  from public.orders
  where checkout_request_id = p_checkout_request_id
    and payment_method = 'razorpay'
    and guest_checkout_token_hash = p_guest_token_hash
  for update;
  if not found then return jsonb_build_object('error', 'unauthorized'); end if;

  if v_order.razorpay_order_id is distinct from p_razorpay_order_id
    or v_order.total_amount_paise <> p_amount
    or v_order.currency <> p_currency then
    return jsonb_build_object('error', 'payment_mismatch');
  end if;

  if v_order.payment_status = 'paid' then
    return jsonb_build_object(
      'status', 'paid',
      'order_number', v_order.order_number,
      'total_amount_paise', v_order.total_amount_paise,
      'payment_status', 'paid',
      'payment_method', 'razorpay',
      'order_status', v_order.order_status
    );
  end if;

  if p_payment_status = 'captured' then
    update public.orders
    set razorpay_payment_id = p_razorpay_payment_id,
        payment_status = 'paid',
        order_status = 'confirmed',
        paid_at = coalesce(paid_at, now()),
        payment_failure_code = null,
        payment_failure_reason = null
    where id = v_order.id;
  elsif p_payment_status = 'authorized' then
    update public.orders
    set razorpay_payment_id = p_razorpay_payment_id,
        payment_status = 'pending'
    where id = v_order.id;
  elsif p_payment_status = 'failed' then
    update public.orders
    set razorpay_payment_id = p_razorpay_payment_id,
        payment_status = 'failed',
        payment_failure_code = left(p_failure_code, 100),
        payment_failure_reason = left(p_failure_reason, 500)
    where id = v_order.id;
  else
    return jsonb_build_object('error', 'unsupported_payment_status');
  end if;

  return jsonb_build_object(
    'status', case when p_payment_status = 'captured' then 'paid' else 'pending' end,
    'order_number', v_order.order_number,
    'total_amount_paise', v_order.total_amount_paise,
    'payment_status', case when p_payment_status = 'captured' then 'paid' else 'pending' end,
    'payment_method', 'razorpay',
    'order_status', case when p_payment_status = 'captured' then 'confirmed' else v_order.order_status end
  );
end;
$$;

create or replace function public.process_razorpay_webhook(
  p_event_id text,
  p_event_type text,
  p_payload_sha256 text,
  p_payment_environment text,
  p_razorpay_order_id text,
  p_razorpay_payment_id text,
  p_receipt text,
  p_amount bigint,
  p_currency text,
  p_payment_status text,
  p_failure_code text,
  p_failure_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_order public.orders%rowtype;
  v_inserted integer;
  v_result text := 'unmatched';
begin
  if p_event_id is null or length(p_event_id) not between 1 and 128
    or p_event_type not in ('payment.captured', 'payment.failed', 'order.paid')
    or p_payload_sha256 !~ '^[0-9a-f]{64}$'
    or p_payment_environment <> 'test'
    or p_razorpay_order_id is null
    or p_razorpay_payment_id is null
    or p_amount is null
    or p_currency is null then
    return jsonb_build_object('error', 'invalid_event');
  end if;

  insert into public.razorpay_webhook_events (
    event_id, event_type, payload_sha256, payment_environment,
    razorpay_order_id, razorpay_payment_id
  ) values (
    p_event_id, p_event_type, p_payload_sha256, p_payment_environment,
    p_razorpay_order_id, p_razorpay_payment_id
  ) on conflict (event_id) do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then return jsonb_build_object('status', 'duplicate'); end if;

  select * into v_order
  from public.orders
  where payment_method = 'razorpay'
    and payment_environment = p_payment_environment
    and (
      razorpay_order_id = p_razorpay_order_id
      or (razorpay_order_id is null and order_number = p_receipt)
    )
  for update;

  if not found then
    update public.razorpay_webhook_events
    set processing_result = 'unmatched', processed_at = now()
    where event_id = p_event_id;
    return jsonb_build_object('status', 'unmatched');
  end if;

  update public.razorpay_webhook_events
  set order_id = v_order.id
  where event_id = p_event_id;

  if v_order.razorpay_order_id is null
    and p_receipt = v_order.order_number
    and v_order.total_amount_paise = p_amount
    and v_order.currency = p_currency then
    update public.orders
    set razorpay_order_id = p_razorpay_order_id,
        razorpay_order_creation_state = 'ready',
        razorpay_order_creation_updated_at = now()
    where id = v_order.id;
    v_order.razorpay_order_id := p_razorpay_order_id;
  end if;

  if v_order.razorpay_order_id is distinct from p_razorpay_order_id
    or v_order.total_amount_paise <> p_amount
    or v_order.currency <> p_currency then
    v_result := 'rejected';
  elsif v_order.payment_status = 'paid' then
    v_result := 'paid';
  elsif p_payment_status = 'captured' then
    update public.orders
    set razorpay_payment_id = p_razorpay_payment_id,
        payment_status = 'paid',
        order_status = 'confirmed',
        paid_at = coalesce(paid_at, now()),
        payment_failure_code = null,
        payment_failure_reason = null
    where id = v_order.id;
    v_result := 'paid';
  elsif p_payment_status = 'failed' and p_event_type = 'payment.failed' then
    update public.orders
    set razorpay_payment_id = p_razorpay_payment_id,
        payment_status = 'failed',
        payment_failure_code = left(p_failure_code, 100),
        payment_failure_reason = left(p_failure_reason, 500)
    where id = v_order.id
      and payment_status <> 'paid';
    v_result := 'failed';
  else
    v_result := 'pending';
  end if;

  update public.razorpay_webhook_events
  set processing_result = v_result, processed_at = now()
  where event_id = p_event_id;

  return jsonb_build_object('status', v_result);
end;
$$;

revoke all on function public.create_razorpay_local_order(jsonb, jsonb, uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.touch_payment_rate_limit(text, integer) from public, anon, authenticated;
revoke all on function public.claim_razorpay_order_creation(uuid, text) from public, anon, authenticated;
revoke all on function public.save_razorpay_order(uuid, text, text) from public, anon, authenticated;
revoke all on function public.mark_razorpay_order_creation(uuid, text, text) from public, anon, authenticated;
revoke all on function public.update_razorpay_payment(uuid, text, text, text, bigint, text, text, text, text) from public, anon, authenticated;
revoke all on function public.process_razorpay_webhook(text, text, text, text, text, text, text, bigint, text, text, text, text) from public, anon, authenticated;
grant execute on function public.create_razorpay_local_order(jsonb, jsonb, uuid, text, text, text) to service_role;
grant execute on function public.touch_payment_rate_limit(text, integer) to service_role;
grant execute on function public.claim_razorpay_order_creation(uuid, text) to service_role;
grant execute on function public.save_razorpay_order(uuid, text, text) to service_role;
grant execute on function public.mark_razorpay_order_creation(uuid, text, text) to service_role;
grant execute on function public.update_razorpay_payment(uuid, text, text, text, bigint, text, text, text, text) to service_role;
grant execute on function public.process_razorpay_webhook(text, text, text, text, text, text, text, bigint, text, text, text, text) to service_role;
