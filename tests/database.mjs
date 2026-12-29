import { PGlite } from '@electric-sql/pglite'
import fs from 'node:fs'
const db = new PGlite()
try {
  await db.exec(`
    create schema storage;
    create table storage.buckets(id text,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(bucket_id text);
    create role anon; create role authenticated; create role service_role;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
  `)
  for (const file of fs.readdirSync('supabase/migrations').sort()) {
    if (file === '20261227050000_schedule.sql') continue // pg_cron requires a real server
    await db.exec(fs.readFileSync('supabase/migrations/'+file,'utf8'))
  }
  await db.exec('insert into auth.users values(auth.uid()); insert into public.admin_users(user_id) values(auth.uid()); set role authenticated;')
  for (const test of ['pages','phase3']) {
    await db.exec(fs.readFileSync('tests/'+test+'.sql','utf8'))
    console.log(test + ' passed')
  }
} catch (error) {
  console.error(error.message, error.where, error.detail)
  process.exitCode=1
} finally { await db.close() }
