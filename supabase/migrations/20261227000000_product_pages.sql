-- One independently managed SKU per page. Existing riding SKUs stay untouched.
create table public.product_pages (
  slug text primary key check (length(slug) <= 80 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  product_id uuid not null unique references public.products(id),
  template text not null check (template in ('studio','editorial')),
  revision integer not null default 1
);
alter table public.product_pages enable row level security;
revoke all on public.product_pages from public, anon, authenticated;
grant select on public.product_pages to anon, authenticated;
create policy visible_pages on public.product_pages for select
  using (exists (select 1 from public.products p where p.id = product_id and p.is_active));

create function public.admin_product_pages() returns jsonb
language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if not public.is_active_admin() then raise exception 'admin_access_required'; end if;
  return coalesce((select jsonb_agg(to_jsonb(p) || to_jsonb(l) order by p.updated_at desc)
    from public.product_pages l join public.products p on p.id = l.product_id), '[]'::jsonb);
end $$;

create function public.admin_save_page(p_action text, p_page jsonb) returns void
language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_slug text := p_page->>'slug';
  v_id uuid;
  v_price bigint;
  v_active boolean;
begin
  if not public.is_active_admin() then raise exception 'admin_access_required'; end if;
  if p_action = 'create' then
    v_id := gen_random_uuid();
    insert into public.products(id,sku,name,variant,color,price_paise,original_price_paise,image_url,is_active)
      values(v_id,'page-' || v_id,'Draft','Standard','Standard',0,0,'draft',false);
    insert into public.product_pages values(v_slug,v_id,p_page->>'template',1);
  else
    select l.product_id,p.is_active into v_id,v_active
      from public.product_pages l join public.products p on p.id=l.product_id
      where l.slug=v_slug and l.revision=(p_page->>'revision')::integer for update;
    if not found then raise exception 'stale_page'; end if;
    update public.product_pages set revision=revision+1 where slug=v_slug;
    if p_action in ('publish','unpublish') then
      update public.products set is_active=(p_action='publish') where id=v_id;
      return;
    end if;
    if p_action is distinct from 'edit' or v_active then raise exception 'draft_required'; end if;
  end if;
  v_price := (p_page->>'price_paise')::bigint;
  if v_price < 100 or v_price % 100 <> 0 or length(p_page->>'description') > 3000
     or (p_page->>'image_url') !~ '^https://[^/[:space:]]+(/[^[:space:]]*)?$'
    then raise exception 'invalid_page'; end if;
  update public.products set name=trim(p_page->>'name'),description=p_page->>'description',
    variant=trim(p_page->>'variant'),color=trim(p_page->>'color'),image_url=p_page->>'image_url',
    price_paise=v_price,original_price_paise=v_price where id=v_id;
  update public.product_pages set template=p_page->>'template' where slug=v_slug;
end $$;

revoke all on function public.admin_product_pages(), public.admin_save_page(text,jsonb) from public, anon;
grant execute on function public.admin_product_pages(), public.admin_save_page(text,jsonb) to authenticated;
