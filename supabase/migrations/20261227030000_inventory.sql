-- stock_quantity is available-to-sell. A null quantity remains unlimited.
alter table public.orders
  add column allocation text not null default 'legacy'
    check (allocation in ('legacy','held','released','sold','review','restocked')),
  add column hold_until timestamptz;
alter table public.order_items add column stock_taken boolean not null default false;
create index pending_stock_expiry on public.orders(hold_until) where allocation='held';
create unique index unique_gateway_payment on public.orders(razorpay_payment_id)
  where razorpay_payment_id is not null;

-- Callers lock the order first. Validate the whole basket before moving any units.
create function public.move_stock(oid uuid,take_stock boolean) returns boolean
language plpgsql set search_path=pg_catalog,public as $$
declare line record;
begin
  for line in select p.id,p.stock_quantity,p.is_active,i.quantity from public.order_items i
    join public.products p on p.id=i.product_id where i.order_id=oid order by p.id for update of p
  loop
    if take_stock and (not line.is_active or line.stock_quantity<line.quantity) then return false; end if;
  end loop;
  if not found then return false; end if;
  if take_stock then
    update public.order_items i set stock_taken=p.stock_quantity is not null
      from public.products p where i.order_id=oid and p.id=i.product_id;
  end if;
  update public.products p set stock_quantity=p.stock_quantity +
    case when take_stock then -i.quantity else i.quantity end
    from public.order_items i where i.order_id=oid and i.product_id=p.id and i.stock_taken;
  if not take_stock then update public.order_items set stock_taken=false where order_id=oid and stock_taken; end if;
  return true;
end $$;

create function public.expire_stock_holds() returns integer
language plpgsql security definer set search_path=pg_catalog,public as $$
declare oid uuid; n integer:=0;
begin
  for oid in select id from public.orders where allocation='held' and hold_until<=now()
    and payment_status<>'paid' order by hold_until limit 100 for update skip locked
  loop
    perform public.move_stock(oid,false);
    update public.orders set allocation='released',hold_until=null where id=oid;
    n:=n+1;
  end loop;
  return n;
end $$;

alter function public.create_razorpay_local_order(jsonb,jsonb,uuid,text,text,text) rename to prepare_local_order;
revoke all on function public.prepare_local_order(jsonb,jsonb,uuid,text,text,text) from public,anon,authenticated,service_role;
create function public.create_razorpay_local_order(p_customer jsonb,p_items jsonb,p_checkout_request_id uuid,
  p_guest_token_hash text,p_payload_hash text,p_rate_limit_key text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
declare response jsonb; o public.orders%rowtype;
begin
  response:=public.prepare_local_order(p_customer,p_items,p_checkout_request_id,p_guest_token_hash,p_payload_hash,p_rate_limit_key);
  if response ? 'error' then return response; end if;
  select * into strict o from public.orders where id=(response->>'order_id')::uuid for update;
  if o.payment_status='paid' then return response; end if;
  if o.order_status='cancelled' or o.payment_status='refunded' or o.razorpay_order_creation_state='failed'
    or (o.allocation='held' and o.hold_until<=now()) then
    return jsonb_build_object('error','checkout_expired');
  end if;
  if o.allocation='held' and exists(select from public.order_items i join public.products p on p.id=i.product_id
      where i.order_id=o.id and (not p.is_active or i.unit_price_paise<>p.price_paise)) then
    perform public.move_stock(o.id,false);
    update public.orders set allocation='released',hold_until=null where id=o.id;
    return jsonb_build_object('error','checkout_expired');
  end if;
  if o.allocation in ('legacy','released') then
    if exists(select from public.order_items i join public.products p on p.id=i.product_id
      where i.order_id=o.id and i.unit_price_paise<>p.price_paise) then
      return jsonb_build_object('error','checkout_expired');
    end if;
    if not public.move_stock(o.id,true) then return jsonb_build_object('error','product_unavailable'); end if;
    update public.orders set allocation='held',hold_until=now()+interval '15 minutes' where id=o.id;
  end if;
  return response;
end $$;

create function public.sync_payment_stock() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if old.payment_method<>'razorpay' then return new; end if;
  if old.payment_status='refunded' and new.payment_status<>'refunded' then raise exception 'already_refunded'; end if;
  if new.payment_status='paid' and old.payment_status<>'paid' then
    new.hold_until:=null;
    if old.order_status='cancelled' then
      new.allocation:='review'; new.order_status:='cancelled';
    elsif old.allocation='held' then new.allocation:='sold';
    elsif public.move_stock(old.id,true) then new.allocation:='sold';
    else new.allocation:='review'; new.order_status:='pending_confirmation';
    end if;
  elsif new.order_status='cancelled' and old.allocation in ('held','sold') then
    perform public.move_stock(old.id,false);
    new.allocation:='restocked'; new.hold_until:=null;
  elsif old.allocation='held' and (new.payment_status='failed' or new.razorpay_order_creation_state='failed') then
    perform public.move_stock(old.id,false);
    new.allocation:='released'; new.hold_until:=null;
  elsif new.order_status in ('confirmed','processing','packed','shipped','delivered') and
    (new.payment_status<>'paid' or new.allocation='review') then
    raise exception 'payment_or_stock_review_required';
  end if;
  return new;
end $$;
create trigger sync_gateway_stock before update of payment_status,order_status,razorpay_order_creation_state
  on public.orders for each row execute function public.sync_payment_stock();

create function public.admin_inventory() returns jsonb language plpgsql security definer
set search_path=pg_catalog,public as $$
begin
  if not public.is_active_admin() then raise exception 'admin_access_required'; end if;
  return jsonb_build_object('items',(select coalesce(jsonb_agg(to_jsonb(t) order by t.name),'[]') from (
    select p.id,p.name,p.color,p.variant,p.sku,p.stock_quantity,p.updated_at,p.is_active,
      coalesce((select sum(i.quantity) from public.order_items i join public.orders o on o.id=i.order_id
        where i.product_id=p.id and o.allocation='held'),0) reserved from public.products p
  ) t),'alerts',(select coalesce(jsonb_agg(to_jsonb(a)),'[]') from (
    select id,order_number,payment_status,order_status,allocation,payment_environment,total_amount_paise
    from public.orders where allocation='review' or (order_status='cancelled' and payment_status='paid')
      or (payment_method='razorpay' and payment_status='pending' and allocation='released')
    order by created_at desc limit 100
  ) a));
end $$;
create function public.admin_stock(p_id uuid,p_updated timestamptz,p_qty integer) returns void
language plpgsql security definer set search_path=pg_catalog,public as $$
declare current_qty integer;
begin
  if not public.is_active_admin() then raise exception 'admin_access_required'; end if;
  select stock_quantity into current_qty from public.products where id=p_id and updated_at=p_updated for update;
  if not found then raise exception 'stale_stock'; end if;
  if (current_qty is null)<>(p_qty is null) and exists(
    select from public.order_items i join public.orders o on o.id=i.order_id
    where i.product_id=p_id and o.allocation='held') then raise exception 'open_holds'; end if;
  update public.products set stock_quantity=p_qty where id=p_id;
end $$;
create function public.admin_retry_allocation(p_id uuid) returns void
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if not public.is_active_admin() then raise exception 'admin_access_required'; end if;
  perform 1 from public.orders where id=p_id and allocation='review' and payment_status='paid'
    and order_status='pending_confirmation' for update;
  if not found then raise exception 'invalid_review'; end if;
  if not public.move_stock(p_id,true) then raise exception 'insufficient_stock'; end if;
  update public.orders set allocation='sold',order_status='confirmed' where id=p_id;
end $$;

revoke all on function public.move_stock(uuid,boolean),public.sync_payment_stock(),public.expire_stock_holds(),
  public.create_razorpay_local_order(jsonb,jsonb,uuid,text,text,text),public.admin_inventory(),
  public.admin_stock(uuid,timestamptz,integer),public.admin_retry_allocation(uuid) from public,anon,authenticated;
grant execute on function public.expire_stock_holds(),public.create_razorpay_local_order(jsonb,jsonb,uuid,text,text,text) to service_role;
grant execute on function public.admin_inventory(),public.admin_stock(uuid,timestamptz,integer),
  public.admin_retry_allocation(uuid) to authenticated;

-- The original verification RPC assumes every capture means confirmed.
-- Return the actual state chosen by the stock trigger, including late payments.
alter function public.update_razorpay_payment(uuid,text,text,text,bigint,text,text,text,text) rename to record_gateway_result;
revoke all on function public.record_gateway_result(uuid,text,text,text,bigint,text,text,text,text)
  from public,anon,authenticated,service_role;
create function public.update_razorpay_payment(p_checkout_request_id uuid,p_guest_token_hash text,
 p_razorpay_order_id text,p_razorpay_payment_id text,p_amount bigint,p_currency text,
 p_payment_status text,p_failure_code text,p_failure_reason text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare result jsonb;
begin
 result:=public.record_gateway_result(p_checkout_request_id,p_guest_token_hash,p_razorpay_order_id,
   p_razorpay_payment_id,p_amount,p_currency,p_payment_status,p_failure_code,p_failure_reason);
 if result->>'status'='paid' then
   result:=result||jsonb_build_object('order_status',(select order_status from public.orders where checkout_request_id=p_checkout_request_id));
 end if;
 return result;
end $$;
revoke all on function public.update_razorpay_payment(uuid,text,text,text,bigint,text,text,text,text) from public,anon,authenticated;
grant execute on function public.update_razorpay_payment(uuid,text,text,text,bigint,text,text,text,text) to service_role;
