alter table public.product_pages drop constraint product_pages_template_check,
  add constraint template_key check(template ~ '^[a-z][a-z0-9-]{0,48}$'),
  add column sections jsonb not null default '[]' check(jsonb_typeof(sections)='array' and jsonb_array_length(sections)<=40 and octet_length(sections::text)<=80000),
  add column challenger text check(challenger ~ '^[a-z][a-z0-9-]{0,48}$' and challenger<>template);

create table public.page_options (
  slug text references public.product_pages(slug) not null,
  product_id uuid primary key references public.products(id),
  position integer not null
);
alter table public.page_options enable row level security;
revoke all on public.page_options from public,anon,authenticated;
grant select on public.page_options to anon,authenticated;
create policy active_options on public.page_options for select using
  (exists(select from public.products p where p.id=product_id and p.is_active));

alter function public.admin_save_page(text,jsonb) rename to save_page_core;
revoke all on function public.save_page_core(text,jsonb) from public,anon,authenticated;
create function public.admin_save_page(p_action text,p_page jsonb) returns void
language plpgsql security definer set search_path=pg_catalog,public as $$
declare
  s text := p_page->>'slug';
  opt jsonb;
  pid uuid;
  ids uuid[] := '{}';
  price bigint;
  opts jsonb := coalesce(p_page->'options','[]');
begin
  if not public.is_active_admin() then raise exception 'admin_access_required'; end if;
  if p_action='edit' and not (p_page ?& array['options','sections']) then raise exception 'refresh_editor'; end if;
  -- Clear the old challenger before changing the primary layout.
  if p_action='edit' then update public.product_pages set challenger=null where slug=s; end if;
  perform public.save_page_core(p_action,p_page);
  if p_action in ('publish','unpublish') then
    update public.products set is_active=(p_action='publish')
      where id in (select product_id from public.page_options where slug=s);
    return;
  end if;
  update public.product_pages set sections=coalesce(p_page->'sections','[]'),
    challenger=nullif(p_page->>'challenger','') where slug=s;
  if jsonb_array_length(opts)>50 then raise exception 'too_many_options'; end if;
  for opt in select value from jsonb_array_elements(opts) loop
    price := (opt->>'price_paise')::bigint;
    if price<100 or price%100<>0 then raise exception 'invalid_price'; end if;
    pid := (opt->>'id')::uuid;
    if pid is null then
      pid := gen_random_uuid();
      insert into public.products(id,sku,name,description,variant,color,price_paise,original_price_paise,image_url,is_active)
        values(pid,'opt-'||pid,p_page->>'name',p_page->>'description',opt->>'variant',opt->>'color',
          price,price,p_page->>'image_url',false);
      insert into public.page_options values(s,pid,cardinality(ids));
    else
      update public.page_options set position=cardinality(ids) where slug=s and product_id=pid;
      if not found or pid=any(ids) then raise exception 'invalid_option'; end if;
      update public.products set name=p_page->>'name',description=p_page->>'description',
        variant=opt->>'variant',color=opt->>'color',price_paise=price,original_price_paise=price,
        image_url=p_page->>'image_url' where id=pid;
    end if;
    ids := array_append(ids,pid);
  end loop;
  delete from public.page_options where slug=s and not(product_id=any(ids));
end $$;
revoke all on function public.admin_save_page(text,jsonb) from public,anon;
grant execute on function public.admin_save_page(text,jsonb) to authenticated;

create table public.layout_counts (
 slug text references public.product_pages(slug), revision integer, layout text,
 views bigint not null default 0, clicks bigint not null default 0,
 primary key(slug,revision,layout)
);
alter table public.layout_counts enable row level security;
revoke all on public.layout_counts from public,anon,authenticated;
create function public.layout_event(p_slug text,p_revision integer,p_layout text,p_click boolean)
returns void language sql security definer set search_path=pg_catalog,public as $$
  insert into public.layout_counts
    select l.slug,l.revision,p_layout,case when p_click then 0 else 1 end,case when p_click then 1 else 0 end
    from public.product_pages l join public.products p on p.id=l.product_id
    where l.slug=p_slug and l.revision=p_revision and l.challenger is not null
      and p_layout in (l.template,l.challenger) and p.is_active
    on conflict(slug,revision,layout) do update set
      views=layout_counts.views+excluded.views, clicks=layout_counts.clicks+excluded.clicks;
$$;
revoke all on function public.layout_event(text,integer,text,boolean) from public;
grant execute on function public.layout_event(text,integer,text,boolean) to anon,authenticated;

create or replace function public.admin_product_pages() returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if not public.is_active_admin() then raise exception 'admin_access_required'; end if;
  return coalesce((select jsonb_agg(to_jsonb(p)||to_jsonb(l)||jsonb_build_object(
    'options',coalesce((select jsonb_agg(to_jsonb(v) order by x.position)
      from public.page_options x join public.products v on v.id=x.product_id where x.slug=l.slug),'[]'),
    'results',coalesce((select jsonb_agg(to_jsonb(c) order by c.revision desc)
      from public.layout_counts c where c.slug=l.slug),'[]')) order by p.updated_at desc)
    from public.product_pages l join public.products p on p.id=l.product_id),'[]'::jsonb);
end $$;

create index order_items_sku_order on public.order_items(product_id,order_id);
create function public.admin_sku_metrics() returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if not public.is_active_admin() then raise exception 'admin_access_required'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(t) order by t.name),'[]') from (
    select p.id,p.name,p.variant,p.color,p.sku,coalesce(sum(i.quantity),0) units,
      coalesce(sum(i.total_price_paise),0) revenue
    from public.products p left join (select oi.* from public.order_items oi join public.orders o on o.id=oi.order_id
      where o.payment_status='paid' and o.order_status='delivered' and o.payment_environment='live') i
    on p.id=i.product_id group by p.id
  ) t);
end $$;
revoke all on function public.admin_sku_metrics() from public,anon;
grant execute on function public.admin_sku_metrics() to authenticated;
create or replace function public.admin_orders_by_sku(
  p_sku uuid,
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
    where exists(select from public.order_items i where i.order_id=o.id and i.product_id=p_sku)
      and (p_payment_status is null or o.payment_status = p_payment_status)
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

revoke all on function public.admin_orders_by_sku(uuid,text,text,text,text,integer,integer) from public,anon;
grant execute on function public.admin_orders_by_sku(uuid,text,text,text,text,integer,integer) to authenticated;
