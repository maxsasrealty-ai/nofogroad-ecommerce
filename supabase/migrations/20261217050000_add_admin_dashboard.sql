create table public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.admin_users enable row level security;
revoke all on table public.admin_users from public, anon, authenticated;

alter table public.orders
  drop constraint if exists orders_order_status_check,
  add constraint orders_order_status_check
    check (order_status in (
      'pending_confirmation', 'confirmed', 'processing', 'packed',
      'shipped', 'delivered', 'cancelled', 'returned'
    ));

create or replace function public.is_active_admin()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.admin_users
    where user_id = auth.uid()
      and is_active = true
  );
$$;

create or replace function public.admin_dashboard_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  if not public.is_active_admin() then
    raise exception using errcode = '42501', message = 'admin_access_required';
  end if;

  return (
    select jsonb_build_object(
      'total_orders', count(*),
      'pending_orders', count(*) filter (where order_status = 'pending_confirmation'),
      'confirmed_orders', count(*) filter (where order_status = 'confirmed'),
      'paid_revenue_paise', coalesce(sum(total_amount_paise) filter (
        where payment_status = 'paid'
          and (payment_method <> 'razorpay' or payment_environment is distinct from 'test')
      ), 0)
    )
    from public.orders
  );
end;
$$;

create or replace function public.admin_list_orders(
  p_search text default '',
  p_payment_status text default null,
  p_order_status text default null,
  p_environment text default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_search text := left(btrim(coalesce(p_search, '')), 120);
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_result jsonb;
begin
  if not public.is_active_admin() then
    raise exception using errcode = '42501', message = 'admin_access_required';
  end if;
  if p_payment_status is not null
    and p_payment_status not in ('unpaid', 'pending', 'paid', 'failed', 'refunded') then
    raise exception using errcode = '22023', message = 'invalid_payment_status';
  end if;
  if p_order_status is not null
    and p_order_status not in (
      'pending_confirmation', 'confirmed', 'processing', 'packed',
      'shipped', 'delivered', 'cancelled', 'returned'
    ) then
    raise exception using errcode = '22023', message = 'invalid_order_status';
  end if;
  if p_environment is not null and p_environment not in ('test', 'live') then
    raise exception using errcode = '22023', message = 'invalid_payment_environment';
  end if;

  with filtered as (
    select o.*
    from public.orders o
    where (p_payment_status is null or o.payment_status = p_payment_status)
      and (p_order_status is null or o.order_status = p_order_status)
      and (p_environment is null or o.payment_environment = p_environment)
      and (
        v_search = ''
        or o.order_number ilike '%' || v_search || '%'
        or o.customer_name ilike '%' || v_search || '%'
        or o.customer_phone ilike '%' || v_search || '%'
      )
  ),
  page as (
    select *
    from filtered
    order by created_at desc, id desc
    limit v_limit offset v_offset
  )
  select jsonb_build_object(
    'total_count', (select count(*) from filtered),
    'orders', coalesce(
      (select jsonb_agg(to_jsonb(page) - 'guest_checkout_token_hash' - 'checkout_payload_hash')
       from page),
      '[]'::jsonb
    )
  ) into v_result;
  return v_result;
end;
$$;

create or replace function public.admin_order_details(p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_result jsonb;
begin
  if not public.is_active_admin() then
    raise exception using errcode = '42501', message = 'admin_access_required';
  end if;

  select jsonb_build_object(
    'order', to_jsonb(o) - 'guest_checkout_token_hash' - 'checkout_payload_hash',
    'items', coalesce((
      select jsonb_agg(to_jsonb(i) order by i.id)
      from public.order_items i
      where i.order_id = o.id
    ), '[]'::jsonb)
  )
  into v_result
  from public.orders o
  where o.id = p_order_id;

  if v_result is null then
    raise exception using errcode = 'P0002', message = 'order_not_found';
  end if;
  return v_result;
end;
$$;

create or replace function public.admin_update_order_fulfillment(
  p_order_id uuid,
  p_order_status text,
  p_courier_name text,
  p_tracking_number text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_order public.orders%rowtype;
  v_courier text := nullif(btrim(coalesce(p_courier_name, '')), '');
  v_tracking text := nullif(btrim(coalesce(p_tracking_number, '')), '');
  v_transition_allowed boolean;
begin
  if not public.is_active_admin() then
    raise exception using errcode = '42501', message = 'admin_access_required';
  end if;
  if p_order_status is null or p_order_status not in (
    'pending_confirmation', 'confirmed', 'processing', 'packed',
    'shipped', 'delivered', 'cancelled', 'returned'
  ) then
    raise exception using errcode = '22023', message = 'invalid_order_status';
  end if;
  if coalesce(length(v_courier), 0) > 120 or coalesce(length(v_tracking), 0) > 120 then
    raise exception using errcode = '22023', message = 'invalid_shipping_details';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'order_not_found';
  end if;

  v_transition_allowed := p_order_status = v_order.order_status
    or (v_order.order_status = 'pending_confirmation' and p_order_status in ('confirmed', 'cancelled'))
    or (v_order.order_status = 'confirmed' and p_order_status in ('processing', 'cancelled'))
    or (v_order.order_status = 'processing' and p_order_status in ('packed', 'shipped', 'cancelled'))
    or (v_order.order_status = 'packed' and p_order_status in ('shipped', 'cancelled'))
    or (v_order.order_status = 'shipped' and p_order_status in ('delivered', 'returned'))
    or (v_order.order_status = 'delivered' and p_order_status = 'returned');
  if not v_transition_allowed then
    raise exception using errcode = '22023', message = 'invalid_order_status_transition';
  end if;

  update public.orders
  set order_status = p_order_status,
      courier_name = v_courier,
      tracking_number = v_tracking
  where id = p_order_id
  returning * into v_order;

  return jsonb_build_object(
    'id', v_order.id,
    'order_status', v_order.order_status,
    'courier_name', v_order.courier_name,
    'tracking_number', v_order.tracking_number,
    'updated_at', v_order.updated_at
  );
end;
$$;

revoke all on function public.is_active_admin() from public, anon;
revoke all on function public.admin_dashboard_summary() from public, anon;
revoke all on function public.admin_list_orders(text, text, text, text, integer, integer) from public, anon;
revoke all on function public.admin_order_details(uuid) from public, anon;
revoke all on function public.admin_update_order_fulfillment(uuid, text, text, text) from public, anon;

grant execute on function public.is_active_admin() to authenticated;
grant execute on function public.admin_dashboard_summary() to authenticated;
grant execute on function public.admin_list_orders(text, text, text, text, integer, integer) to authenticated;
grant execute on function public.admin_order_details(uuid) to authenticated;
grant execute on function public.admin_update_order_fulfillment(uuid, text, text, text) to authenticated;
