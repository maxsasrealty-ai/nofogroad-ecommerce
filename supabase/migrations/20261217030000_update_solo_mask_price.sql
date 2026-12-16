update public.products
set price_paise = 104900,
    original_price_paise = 149900,
    updated_at = now()
where sku in ('NOFOG-SINGLE-ORANGE', 'NOFOG-SINGLE-BLACK');
