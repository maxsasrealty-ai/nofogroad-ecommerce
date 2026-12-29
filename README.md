# ClearStride — React frontend storefront

An independently designed, editable one-product e-commerce frontend, based on the functional flow of the reference anti-fog riding-mask storefront. It does not copy the original visual design, brand, text, or assets.

## Run in VS Code

Requirements: Node.js 18.0+ (Node 20+ recommended), npm.

1. Extract this ZIP.
2. Open the `clearstride-react` folder in VS Code.
3. Open the integrated terminal and run:
   ```bash
   npm install
   npm run dev
   ```
4. Open the local URL printed by Vite (usually http://localhost:5173).

For a production build: `npm run build`. Preview it with `npm run preview`.

## Editable files

- `src/storefronts/nofogroad/store.js`: brand, demo prices in INR, currency display rates, colours, options, product images, FAQs, reviews, policies.
- `src/storefronts/nofogroad/App.jsx`: page sections, selected pack/colour, comparison slider, cart state, navigation, overlays.
- `src/styles.css`: global theme tokens, component styling and responsive breakpoints.
- `src/storefronts/nofogroad/Gallery.jsx`: image gallery, thumbnails, image preview.
- `src/storefronts/nofogroad/Cart.jsx`: cart drawer, quantity controls, remove and subtotal.
- `src/storefronts/nofogroad/Accordion.jsx`: expandable questions and product details.
- `src/shared/Overlay.jsx`: keyboard-accessible drawer and dialogs.
- `public/images/`: replace the temporary generated concept photographs. To leave a blank slot, remove or rename the image; its caption will act as a fallback.
- `index.html`: page title, SEO description and viewport.

## Included frontend interactions

- Photo selection, zoom, next/previous buttons.
- Solo/winter pack selection and colour swatches, price/discount updates.
- Currency switch using illustrative static conversion rates (not live FX).
- Cart adding/removing, quantity control, calculated subtotal and localStorage persistence.
- Mobile menu, sticky add-to-cart, dialogs with Escape/focus management.
- FAQ, fit guide, shipping/returns information, comparison slider, sample review layout.
- Checkout submits Cash on Delivery and Razorpay test-mode orders to Supabase. Tracking and support remain preview content.
- Online payments use Razorpay Standard Checkout; payment confirmation comes only from server verification or the signed webhook.

## Supabase checkout setup

1. Copy `.env.example` to `.env.local` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Never add a Supabase secret or service-role key to a `VITE_` variable or frontend environment file.
2. Authenticate and link the existing project from PowerShell:
   ```powershell
   npx supabase login
   npx supabase link --project-ref YOUR_PROJECT_REF
   ```
   Apply migrations only when you are ready; this does not happen automatically:
   ```powershell
   npx supabase db push
   ```
   The pending migration is additive. It adds Razorpay payment fields, webhook deduplication, and server-only RPCs; it does not rewrite existing orders or historical item prices. Existing catalog migrations seed/update the configured product prices.
3. Keep `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` in Supabase Edge Function Secrets only. The first two must be Test Mode credentials and the webhook secret is generated when configuring the Test Mode webhook in Razorpay. Configure `ALLOWED_ORIGINS` with the exact deployed storefront origin (comma-separated for multiple origins):
   ```powershell
   npx supabase secrets set "ALLOWED_ORIGINS=https://your-store-domain.example"
   $webhookSecret = Read-Host "Razorpay Test Mode webhook secret"
   npx supabase secrets set "RAZORPAY_WEBHOOK_SECRET=$webhookSecret"
   Remove-Variable webhookSecret
   ```
   Local checkout defaults to `http://localhost:5173` and `http://127.0.0.1:5173`. Edge Functions use Supabase's server-side `SUPABASE_SERVICE_ROLE_KEY`; never copy it into frontend configuration.
4. After applying the migration, deploy the Edge Functions:
   ```powershell
   npx supabase functions deploy create-order
   npx supabase functions deploy create-razorpay-order --no-verify-jwt
   npx supabase functions deploy verify-razorpay-payment --no-verify-jwt
   npx supabase functions deploy razorpay-webhook --no-verify-jwt
   ```
5. In Razorpay Test Mode, configure the webhook URL `https://YOUR_PROJECT_REF.supabase.co/functions/v1/razorpay-webhook` and subscribe to `payment.captured`, `payment.failed` and `order.paid`. Store the generated webhook signing secret as the Supabase `RAZORPAY_WEBHOOK_SECRET`.
6. Run `npm run dev`. Orders and items can be reviewed in Supabase Dashboard > Table Editor. The public storefront can read active product rows only; it cannot read or modify orders.

## Admin dashboard setup

The private dashboard is available at `/admin`. It uses Supabase email/password Auth; there is no public registration. Disable new user sign-ups in Supabase Dashboard > Authentication > Settings, then apply the new admin migration along with the existing migrations:

```powershell
npx supabase db push
```

Create the first account manually in Supabase Dashboard > Authentication > Users > Add user. Then, in SQL Editor, authorize only that account using its Auth user UUID:

```sql
insert into public.admin_users (user_id)
values ('AUTH_USER_UUID')
on conflict (user_id) do update set is_active = true;
```

The admin account must sign in with that email/password at `https://YOUR_STORE_DOMAIN/admin`. To revoke access, run `update public.admin_users set is_active = false where user_id = 'AUTH_USER_UUID';`. The allowlist has no client write policy. Orders and customer details are served only through authenticated, allowlist-checked database functions; the fulfilment function can change only order status, courier and tracking fields. It enforces valid status transitions and cannot change payment state, payment IDs, or totals. The summary excludes Razorpay Test Mode payments from paid revenue.

No Edge Function deployment is needed for the dashboard; its server-side authorization and data access are enforced by the migration's PostgreSQL RPC functions. The project includes Vercel rewrites for `/admin` and its nested paths so a direct visit or refresh serves the SPA. After applying the migration and creating the allowlisted user, deploy the frontend to Vercel:

```powershell
npm run build
```

For Razorpay Test Mode, configure webhook events `payment.captured`, `payment.failed` and `order.paid` in the Razorpay Test Mode dashboard. Run test payments only with Razorpay's provided test instruments. Verify declined payments, closing the checkout window, and successful captured payments; a payment is not confirmed merely because the browser success handler ran. On a network interruption, keep the same checkout open and retry verification or wait for the signed webhook to reconcile the order.

COD and Razorpay order endpoints reject bodies larger than 16 KiB. Payment status is set to paid only after the Edge Function validates the checkout signature and fetches a captured payment from Razorpay, or a signed webhook reconciles it. Ambiguous Razorpay order-creation outcomes are looked up by the unique receipt before any retry; if the gateway cannot confirm the order yet, the same checkout stays pending instead of risking duplicate gateway orders. Before public launch, configure the production origin, confirm the catalog, add/verify CAPTCHA or equivalent bot protection, and provide real privacy/terms, support and shipping policies. Razorpay is currently restricted to `rzp_test_` keys; use production keys/webhook secret only after a separate live-mode review.

## Before launch

All prices, rates, features, payment badges, specifications, offers, legal copy and reviews should be checked against the actual business. No product performance has been tested; the fog comparison is a visual simulation, not evidence. Replace placeholder content with verified supplier data, authentic images/reviews, support details and actual business policies. Shipment tracking, analytics and stock counts are not implemented.

Images were generated as temporary placeholders using the built-in image generation tool. Brief: four original square product/lifestyle catalog views (orange and graphite silicone deflectors, Indian rider, winter-kit flat lay), no text or logos. They are concept mockups, not photos of a verified physical product.

## Product pages

Apply supabase/migrations/20261227000000_product_pages.sql after the existing migrations in a staging project first. Use the existing Supabase and Razorpay configuration. The original storefront at / remains separately configured in src/storefronts/nofogroad/store.js.

In /admin open Products → New product. Supply an HTTPS image, URL slug, whole-rupee price and product details. Choose Studio or Editorial, preview and save the draft. Publish to enable checkout at /p/<slug>. Use Edit & preview to stage changes while the published page stays live. Duplication creates an independent SKU with unlimited stock. Buy now checks out one unit of the selected SKU. The existing payment and order functions receive the product UUID. Unpublishing deactivates that SKU for new orders. Existing orders are retained.

Run node --test and npm run build. Run tests/pages.sql only on a disposable migrated database with an authenticated admin fixture and a test runner able to switch roles. Before release, verify Razorpay test capture, order details in admin and Meta consent/deduplication on staging.

### Builder and reporting

Apply 20261227010000_builder.sql and 20261227020000_media.sql in order after the product pages migration. The second requires Supabase Storage. Deploy the matching frontend after the migrations. Hard-refresh older admin tabs before editing.

- Products supports a primary SKU plus 50 options. Removing an option keeps its inactive product record for historical orders. Duplicating generates new SKU IDs. Prices are in whole rupees.
- Upload JPEG, PNG, WebP, MP4 or WebM up to 50 MiB per file subject to project limits. The bucket is public even for draft assets. Removing a section does not delete its file. Review unused uploads in Storage. Reorder up to 40 text and media sections below the fixed purchase area by dragging or using arrows.
- Register a trusted React component in src/storefronts/catalog/templates.jsx with a lowercase key, label and Component. Render picker and call onBuy only when available and in stock. Deploy the component before selecting it in admin.
- Choose a challenger to split layouts randomly per browser session and page revision. Products shows consenting page loads and first Buy now clicks per load. Counters are public client events and may include bots. These are directional engagement metrics, not verified payment conversions.
- Orders filters by SKU before pagination. The estimate uses all-time paid and delivered live line sales minus user-supplied unit costs and total ad spend. It excludes test orders. It does not sync advertising costs or store the inputs.

### Inventory, payment review and versions

Apply migrations through 20261227050000_schedule.sql to an isolated Supabase staging project first. Check for duplicate non-null Razorpay payment IDs before creating the unique index. Redeploy create-razorpay-order and the frontend together. Razorpay remains test-only. Use a separate database for staging because test orders affect the same SKU balances as other orders in that database.

- Admin → Inventory edits available units, excluding reserved stock. Existing and new SKUs default to unlimited unless configured. Set finite limits before taking orders. The low-stock threshold is five. For a new option on a live page, unpublish before adding it if stock must be limited before launch.
- A Razorpay checkout holds stock for 15 minutes. The scheduled job expires up to 100 orders per minute. Verify pg_cron is available and check cron.job_run_details for expire-store-holds. Run select public.expire_stock_holds() as an operator if the schedule is down. Closing the payment dialog alone leaves the hold until expiry.
- Verified failures release units. A paid late capture without stock remains pending confirmation. Check Payment review, replenish inventory and use Allocate & confirm. Paid cancellations restock once. Check and process refunds separately in the gateway. Returned items require inspection and manual stock adjustment. Existing historical orders have legacy allocation and require manual reconciliation. COD remains disabled in checkout.
- Products → Edit & preview → Save draft keeps the current page online. Publish draft swaps content atomically. Versions → Restore to draft recovers a publication including option IDs without rewinding inventory, orders or payment state. Only publications since migration and the initial live snapshot are available. Keep previously used media files.
- Run npm test and npm run build. Database tests use disposable PGlite with fixture roles and storage tables. They invoke expiry directly. On staging, verify concurrent last-unit purchases in separate sessions, actual scheduled expiry, test gateway verification, replayed webhooks, storage policies and authenticated admin actions before release.
## Storefront isolation

The entry point lazy-loads admin, the riding store and catalog separately. Keep SKU-specific mappings in each storefront. The shared checkout accepts normalized cart items and submits only product IDs and quantities. Keep preview credentials branch-scoped and Meta tracking off outside approved environments.

### Collection homepage and Classic pages

The homepage lists the existing mask at /anti-fog-mask plus published product pages grouped by category. The original /p/<slug> links remain valid. Direct links use /<slug>. Keep system paths reserved in src/lib/productPage.js.

In Admin → New product, choose NoFogRoad Classic. Name generates an editable URL before saving. Enter a selling price, size and colour. Add one to eight gallery photos, choose a palette or match the cover, and enter one feature per line. Image sampling requires cross-origin image access. Other media blocks appear below the purchase area. Save draft, review and publish. Design settings travel with the versioned sections. Studio and Editorial remain available as simpler layouts.
