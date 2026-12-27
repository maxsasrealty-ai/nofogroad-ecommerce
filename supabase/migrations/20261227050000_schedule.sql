create extension if not exists pg_cron;
select cron.schedule('expire-store-holds','* * * * *','select public.expire_stock_holds()');
