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
