-- Run on a disposable migrated DB as authenticated with an active admin fixture.
begin;
select public.admin_save_page('create','{"slug":"test-page","name":"Test","template":"studio","variant":"L","color":"Red","price_paise":25000,"image_url":"https://example.org/item.jpg","description":"Sample"}');
do $$ begin
  if not public.admin_product_pages() @> '[{"slug":"test-page","is_active":false}]' then raise exception 'draft missing'; end if;
end $$;
set local role anon;
do $$ begin
  if exists(select from public.product_pages where slug='test-page') then raise exception 'draft visible'; end if;
  begin perform public.admin_product_pages(); raise exception 'admin data exposed';
  exception when insufficient_privilege then null; end;
end $$;
set local role authenticated;
select public.admin_save_page('publish','{"slug":"test-page","revision":1}');
set local role anon;
do $$ begin
  if not exists(select from public.product_pages l join public.products p on p.id=l.product_id where slug='test-page' and price_paise=25000) then raise exception 'publish failed'; end if;
end $$;
set local role authenticated;
select public.admin_save_page('unpublish','{"slug":"test-page","revision":2}');
do $$ begin
  begin perform public.admin_save_page('publish','{"slug":"test-page","revision":2}');
    raise exception 'stale publish accepted';
  exception when others then if sqlerrm <> 'stale_page' then raise; end if; end;
end $$;
rollback;

begin;
select public.admin_save_page('create','{"slug":"test-options","name":"Shirt","template":"studio","challenger":"editorial","variant":"L","color":"Red","price_paise":25000,"image_url":"https://example.org/item.jpg","description":"Sample","options":[{"variant":"XL","color":"Blue","price_paise":35000}],"sections":[{"kind":"text","text":"Fit"}]}');
select public.admin_save_page('publish','{"slug":"test-options","revision":1}');
set local role anon;
do $$ begin
 if not exists(select from public.page_options x join public.products p on p.id=x.product_id where x.slug='test-options' and p.price_paise=35000)
 then raise exception 'variant unavailable'; end if;
 perform public.layout_event('test-options',2,'studio',false);
 perform public.layout_event('test-options',2,'studio',true);
 perform public.layout_event('test-options',2,'unknown',true);
end $$;
set local role authenticated;
do $$ declare page jsonb; begin
 select value into page from jsonb_array_elements(public.admin_product_pages()) where value->>'slug'='test-options';
 if jsonb_array_length(page->'results')<>1 or page#>>'{results,0,clicks}'<>'1' then raise exception 'invalid layout metrics'; end if;
 perform public.admin_orders_by_sku((page->>'product_id')::uuid);
 perform public.admin_sku_metrics();
 perform public.admin_save_page('unpublish',page);
 perform public.admin_save_page('edit',page||'{"revision":3,"template":"editorial","challenger":"studio"}');
end $$;
set local role anon;
do $$ begin
 if exists(select from public.page_options where slug='test-options') then raise exception 'options leaked'; end if;
end $$;
rollback;
