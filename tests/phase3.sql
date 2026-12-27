begin;
select public.admin_save_page('create','{"slug":"stock-test","name":"Original","template":"studio","variant":"L","color":"Black","price_paise":25000,"image_url":"https://example.org/a","description":"Test","options":[{"variant":"XL","color":"Red","price_paise":27000}]}');
select public.admin_save_page('publish','{"slug":"stock-test","revision":1}');
do $$
declare j jsonb; v uuid;
begin
 select value into strict j from jsonb_array_elements(public.admin_workspace()) where value->>'slug'='stock-test';
 v:=(j#>>'{options,0,id}')::uuid;
 perform public.admin_stock(v,(j#>>'{options,0,updated_at}')::timestamptz,4);
 perform public.admin_save_page('stage',j||'{"name":"Next","options":[]}');
 if (select name from public.products where id=(j->>'id')::uuid)<>'Original' then raise exception 'draft leaked'; end if;
 begin
   perform public.admin_save_page('stage',j);
   raise exception 'lost update';
 exception when others then if sqlerrm<>'stale_page' then raise; end if; end;
 select value into j from jsonb_array_elements(public.admin_workspace()) where value->>'slug'='stock-test';
 perform public.admin_save_page('publish',j);
 select value into j from jsonb_array_elements(public.admin_workspace()) where value->>'slug'='stock-test';
 if j->>'name'<>'Next' or jsonb_array_length(j->'options')<>0 then raise exception 'publish failed'; end if;
 perform public.admin_save_page('restore',j||'{"restore":2}');
 select value into j from jsonb_array_elements(public.admin_workspace()) where value->>'slug'='stock-test';
 if j->>'name'<>'Next' then raise exception 'restore must stage'; end if;
 perform public.admin_save_page('publish',j);
 select value into j from jsonb_array_elements(public.admin_workspace()) where value->>'slug'='stock-test';
 if j->>'name'<>'Original' or (j#>>'{options,0,id}')::uuid is distinct from v
   or (j#>>'{options,0,stock_quantity}')::int is distinct from 4 then raise exception 'rollback failed'; end if;
 perform public.admin_stock((j->>'id')::uuid,(j->>'updated_at')::timestamptz,1);
end $$;
set local role anon;
do $$ begin
 begin perform public.admin_inventory(); raise exception 'inventory exposed';
 exception when insufficient_privilege then null; end;
 begin perform public.admin_workspace(); raise exception 'draft data exposed';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$
declare
 p uuid:=(select product_id from public.product_pages where slug='stock-test');
 a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); oid uuid; second_id uuid;
 h text:=repeat('a',64); items jsonb:=jsonb_build_array(jsonb_build_object('product_id',p,'quantity',1));
 customer jsonb:='{"customer_name":"Test User","customer_email":"test@example.org","customer_phone":"+919000000000","address_line_1":"A","address_line_2":"B","city":"Delhi","state":"Delhi","pincode":"110001","country":"India"}';
 r jsonb;
begin
 oid:=(public.create_razorpay_local_order(customer,items,a,h,h,h)->>'order_id')::uuid;
 if oid is null or (select stock_quantity from public.products where id=p)<>0 then raise exception 'no hold'; end if;
 if (public.create_razorpay_local_order(customer,items,a,h,h,h)->>'order_id')::uuid is distinct from oid then raise exception 'retry'; end if;
 if public.create_razorpay_local_order(customer,items,b,h,h,h)->>'error' is distinct from 'product_unavailable' then raise exception 'oversold'; end if;
 update public.orders set razorpay_order_id='order_a',hold_until=now()-interval '1 minute' where id=oid;
 if public.expire_stock_holds()<>1 then raise exception 'expiry'; end if;
 if public.expire_stock_holds()<>0 then raise exception 'double expiry'; end if;
 second_id:=(public.create_razorpay_local_order(customer,items,b,h,h,h)->>'order_id')::uuid;
 update public.orders set razorpay_order_id='order_b' where id=second_id;
 perform public.process_razorpay_webhook('evt1','payment.captured',h,'test','order_a','pay_a','',25000,'INR','captured','','');
 if not exists(select from public.orders where id=oid and payment_status='paid' and allocation='review' and order_status='pending_confirmation') then raise exception 'late capture'; end if;
 r:=public.process_razorpay_webhook('evt1','payment.captured',h,'test','order_a','pay_a','',25000,'INR','captured','','');
 if r->>'status'<>'duplicate' then raise exception 'duplicate'; end if;
 perform public.update_razorpay_payment(b,h,'order_b','pay_b',25000,'INR','failed','','');
 perform public.update_razorpay_payment(b,h,'order_b','pay_b',25000,'INR','failed','','');
 if (select stock_quantity from public.products where id=p)<>1 then raise exception 'failure release'; end if;
 perform public.admin_retry_allocation(oid);
 if not exists(select from public.orders where id=oid and allocation='sold') then raise exception 'retry allocation'; end if;
 update public.orders set order_status='cancelled' where id=oid;
 update public.orders set order_status='cancelled' where id=oid;
 if (select stock_quantity from public.products where id=p)<>1 then raise exception 'restock'; end if;
 perform public.create_razorpay_local_order(customer,items,b,h,h,h);
 perform public.update_razorpay_payment(b,h,'order_b','pay_c',25000,'INR','captured','','');
 perform public.update_razorpay_payment(b,h,'order_b','pay_c',25000,'INR','captured','','');
 if (select stock_quantity from public.products where id=p)<>0 or not exists(select from public.orders where id=second_id and allocation='sold') then raise exception 'capture'; end if;
end $$;
rollback;
