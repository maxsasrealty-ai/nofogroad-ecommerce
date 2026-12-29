-- Keep unpublished payloads outside the public catalogue, including when a page is live.
create table public.page_history (
 slug text references public.product_pages(slug), revision integer,
 saved_at timestamptz not null default now(), saved_by uuid, body jsonb not null,
 primary key(slug,revision)
);
create table public.page_drafts (
 slug text primary key references public.product_pages(slug), token uuid not null default gen_random_uuid(),
 body jsonb not null
);
alter table public.page_history enable row level security;
alter table public.page_drafts enable row level security;
revoke all on public.page_history,public.page_drafts from public,anon,authenticated;

create function public.page_snapshot(s text) returns jsonb language sql stable set search_path=pg_catalog,public as $$
  select jsonb_build_object('slug',l.slug,'template',l.template,'challenger',l.challenger,'sections',l.sections,
    'name',p.name,'variant',p.variant,'color',p.color,'price_paise',p.price_paise,
    'image_url',p.image_url,'description',p.description,'options',coalesce((
      select jsonb_agg(jsonb_build_object('id',v.id,'variant',v.variant,'color',v.color,'price_paise',v.price_paise)
        order by x.position) from public.page_options x join public.products v on v.id=x.product_id
        where x.slug=s),'[]'))
    from public.product_pages l join public.products p on p.id=l.product_id where l.slug=s
$$;
revoke all on function public.page_snapshot(text) from public,anon,authenticated;
insert into public.page_history(slug,revision,body)
 select l.slug,l.revision,public.page_snapshot(l.slug) from public.product_pages l
 join public.products p on p.id=l.product_id where p.is_active;

alter function public.admin_save_page(text,jsonb) rename to apply_page;
revoke all on function public.apply_page(text,jsonb) from public,anon,authenticated;
create function public.admin_workspace() returns jsonb language plpgsql security definer
set search_path=pg_catalog,public as $$
begin
  if not public.is_active_admin() then raise exception 'admin_access_required'; end if;
  return (select coalesce(jsonb_agg(j||jsonb_build_object('draft',d.body,'token',d.token,
    'history',coalesce((select jsonb_agg(jsonb_build_object('revision',h.revision,'saved_at',h.saved_at)
      order by h.revision desc) from public.page_history h where h.slug=j->>'slug'),'[]'))),'[]')
    from jsonb_array_elements(public.admin_product_pages()) j left join public.page_drafts d on d.slug=j->>'slug');
end $$;

create function public.admin_save_page(p_action text,p_page jsonb) returns void
language plpgsql security definer set search_path=pg_catalog,public as $$
declare
 s text:=p_page->>'slug'; rev integer; live boolean; draft public.page_drafts%rowtype;
 content jsonb; opt jsonb; pid uuid;
begin
 if not public.is_active_admin() then raise exception 'admin_access_required'; end if;
 if p_action='create' then perform public.apply_page('create',p_page); return; end if;
 select l.revision,p.is_active into rev,live from public.product_pages l
 join public.products p on p.id=l.product_id where l.slug=s for update of l;
 if not found or rev is distinct from (p_page->>'revision')::integer then raise exception 'stale_page'; end if;
 select * into draft from public.page_drafts where slug=s;
 if draft.token is distinct from (p_page->>'token')::uuid then raise exception 'stale_page'; end if;
 if p_action in ('stage','restore') then
   if p_action='restore' then
     select body into strict content from public.page_history where slug=s and revision=(p_page->>'restore')::integer;
   else
     content:=p_page-array['draft','results','history','token','revision','restore','stock_quantity','is_active'];
   end if;
   if octet_length(content::text)>250000 then raise exception 'draft_too_large'; end if;
   insert into public.page_drafts(slug,body) values(s,content)
     on conflict(slug) do update set body=excluded.body,token=gen_random_uuid();
   return;
 elsif p_action='discard' then
   delete from public.page_drafts where slug=s;
   return;
 elsif p_action='publish' then
   if draft.body is not null then
     if live then
       perform public.apply_page('unpublish',jsonb_build_object('slug',s,'revision',rev));
       rev:=rev+1;
     end if;
     -- A rollback may reference a removed option. Only reattach a SKU previously published here.
     for opt in select value from jsonb_array_elements(draft.body->'options') loop
       pid:=(opt->>'id')::uuid;
       if pid is not null and not exists(select from public.page_options where slug=s and product_id=pid)
         and exists(select from public.page_history h where h.slug=s and (h.body->'options') @> jsonb_build_array(jsonb_build_object('id',pid))) then
         insert into public.page_options values(s,pid,0);
       end if;
     end loop;
     perform public.apply_page('edit',draft.body||jsonb_build_object('slug',s,'revision',rev));
     rev:=rev+1;
     delete from public.page_drafts where slug=s;
   elsif live then raise exception 'no_draft';
   end if;
   perform public.apply_page('publish',jsonb_build_object('slug',s,'revision',rev));
   insert into public.page_history(slug,revision,saved_by,body) values(s,rev+1,auth.uid(),public.page_snapshot(s));
 elsif p_action in ('edit','unpublish') then
   if p_action='edit' and draft.body is not null then raise exception 'stale_page'; end if;
   perform public.apply_page(p_action,p_page);
 else raise exception 'unknown_action';
 end if;
end $$;
revoke all on function public.admin_workspace(),public.admin_save_page(text,jsonb) from public,anon;
grant execute on function public.admin_workspace(),public.admin_save_page(text,jsonb) to authenticated;
