insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('catalog-media','catalog-media',true,52428800,array['image/jpeg','image/png','image/webp','video/mp4','video/webm']);
create policy admin_catalog_upload on storage.objects for insert to authenticated
with check(bucket_id='catalog-media' and public.is_active_admin());
