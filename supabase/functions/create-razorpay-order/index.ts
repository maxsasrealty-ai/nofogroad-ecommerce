import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import {
  getAllowedOrigins,
  getRazorpayTestCredentials,
  getRateLimitKey,
  jsonResponse,
  preflightResponse,
  razorpayRequest,
  readBoundedJson,
  sha256Hex,
  validateCustomer,
  validateItems,
} from '../_shared/razorpay.ts'
import { sha256, sanitizeSourceUrl } from '../_shared/meta.ts'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const TOKEN = /^[0-9a-f]{64}$/

function paymentResponse(
  status: number,
  order: Record<string, unknown>,
  keyId: string,
  origin?: string,
) {
  return jsonResponse(status, {
    status: order.payment_status,
    order_id: order.order_id,
    order_number: order.order_number,
    total_amount_paise: order.amount,
    currency: order.currency,
    razorpay_key_id: keyId,
    razorpay_order_id: order.razorpay_order_id,
  }, origin)
}

async function findGatewayOrderByReceipt(
  authorization: string,
  receipt: string,
  amount: number,
  currency: string,
) {
  const query = new URLSearchParams({ receipt, count: '10' })
  const result = await razorpayRequest(`/orders?${query}`, authorization)
  if (!result.response.ok || !result.data || typeof result.data !== 'object') return null
  const items = (result.data as { items?: unknown }).items
  if (!Array.isArray(items)) return null
  return items
    .filter(value => value && typeof value === 'object')
    .map(value => value as Record<string, unknown>)
    .find(value =>
      value.receipt === receipt
      && value.amount === amount
      && value.currency === currency
      && typeof value.id === 'string',
    ) ?? null
}

Deno.serve(async request => {
  const origin = request.headers.get('origin') ?? undefined
  const allowedOrigins = getAllowedOrigins()
  if (origin && !allowedOrigins.includes(origin)) {
    return jsonResponse(403, { error: 'This origin is not allowed.' })
  }
  if (request.method === 'OPTIONS') {
    return origin ? preflightResponse(origin) : new Response(null, { status: 204 })
  }
  if (request.method !== 'POST') {
    return jsonResponse(405, { error: 'Only POST requests are supported.' }, origin)
  }

  const parsed = await readBoundedJson(request)
  if (parsed.error === 'too_large') return jsonResponse(413, { error: 'The request is too large.' }, origin)
  if (parsed.error === 'content_type') return jsonResponse(415, { error: 'Send the request as JSON.' }, origin)
  if (parsed.error) return jsonResponse(400, { error: 'Invalid JSON request.' }, origin)

  const payload = parsed.value
  if (typeof payload.checkout_request_id !== 'string' || !UUID.test(payload.checkout_request_id)
    || typeof payload.checkout_authorization_token !== 'string' || !TOKEN.test(payload.checkout_authorization_token)) {
    return jsonResponse(400, { error: 'Invalid checkout authorization.' }, origin)
  }
  const customer = validateCustomer(payload.customer)
  const items = validateItems(payload.items)
  if (!customer || !items) {
    return jsonResponse(400, { error: 'Check the customer details and cart items.' }, origin)
  }

  const credentials = getRazorpayTestCredentials()
  if (!credentials) {
    console.error('Test-mode Razorpay credentials are missing or the configured key is not a test key.')
    return jsonResponse(503, { error: 'Online test payments are not configured.' }, origin)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) {
    console.error('Razorpay order function is missing its server-side Supabase configuration.')
    return jsonResponse(503, { error: 'Payment checkout is temporarily unavailable.' }, origin)
  }

  const rateLimitKey = await getRateLimitKey(request)
  if (!rateLimitKey) {
    return jsonResponse(503, { error: 'Payment checkout is temporarily unavailable.' }, origin)
  }
  const tokenHash = await sha256Hex(payload.checkout_authorization_token)
  const normalizedItems = [...items].sort((a, b) => a.product_id.localeCompare(b.product_id))
  const payloadHash = await sha256Hex(JSON.stringify({ customer, items: normalizedItems }))

  try {
    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })
    const suppliedAttribution = payload.attribution && typeof payload.attribution === 'object'
      ? payload.attribution as Record<string, unknown>
      : null
    const attribution = {
      meta_email_hash: suppliedAttribution ? await sha256(customer.customer_email) : null,
      meta_phone_hash: suppliedAttribution
        ? await sha256('91' + customer.customer_phone.replace(/\D/g, '').replace(/^91/, '')) : null,
      fbp: suppliedAttribution && typeof suppliedAttribution.fbp === 'string' ? suppliedAttribution.fbp.slice(0, 200) : null,
      fbc: suppliedAttribution && typeof suppliedAttribution.fbc === 'string' ? suppliedAttribution.fbc.slice(0, 200) : null,
      client_user_agent: suppliedAttribution && typeof suppliedAttribution.client_user_agent === 'string'
        ? suppliedAttribution.client_user_agent.slice(0, 500) : null,
      event_source_url: suppliedAttribution ? sanitizeSourceUrl(suppliedAttribution.event_source_url) : null,
    }
    const { data: localOrder, error: createError } = await admin.rpc('create_razorpay_local_order', {
      p_customer: customer,
      p_items: items,
      p_checkout_request_id: payload.checkout_request_id,
      p_guest_token_hash: tokenHash,
      p_payload_hash: payloadHash,
      p_rate_limit_key: rateLimitKey,
    })
    if (createError) {
      console.error('Could not create local Razorpay order:', createError.code)
      return jsonResponse(500, { error: 'We could not prepare your payment. Your cart is unchanged.' }, origin)
    }
    if (localOrder.error === 'checkout_expired') {
      return jsonResponse(409, { error: 'Checkout expired. Start a new checkout to retry safely.' }, origin)
    }
    if (localOrder.error) {
      const status = localOrder.error === 'rate_limited' ? 429 : 400
      return jsonResponse(status, {
        error: localOrder.error === 'rate_limited'
          ? 'Too many checkout attempts. Wait a few minutes and retry.'
          : localOrder.error === 'product_unavailable'
            ? 'An item is no longer available. Refresh your cart and try again.'
            : 'This checkout session is invalid or has changed. Start checkout again.',
      }, origin)
    }

    await admin.rpc('store_meta_attribution', {
      p_order_id: localOrder.order_id,
      p_guest_token_hash: tokenHash,
      p_attribution: attribution,
    })

    const { data: claimed, error: claimError } = await admin.rpc('claim_razorpay_order_creation', {
      p_order_id: localOrder.order_id,
      p_guest_token_hash: tokenHash,
    })
    if (claimError || claimed?.error) {
      console.error('Could not claim Razorpay order creation:', claimError?.code)
      return jsonResponse(500, { error: 'We could not prepare your payment. Your cart is unchanged.' }, origin)
    }

    if (claimed.action === 'paid') {
      return jsonResponse(200, {
        status: 'paid',
        order_id: claimed.order_id,
        order_number: claimed.order_number,
        total_amount_paise: claimed.amount,
        currency: claimed.currency,
        payment_method: 'razorpay',
        order_status: claimed.order_status,
        payment_status: 'paid',
      }, origin)
    }
    if (claimed.action === 'failed') {
      return jsonResponse(409, { error: 'The gateway order could not be created. Start a new checkout to retry safely.' }, origin)
    }
    if (claimed.action === 'in_progress') {
      return jsonResponse(409, { error: 'Payment setup is still in progress. Wait briefly, then retry.' }, origin)
    }
    if (claimed.action === 'ready') {
      return paymentResponse(200, claimed, credentials.keyId, origin)
    }

    let gatewayOrder: Record<string, unknown> | null = null
    if (claimed.action === 'reconcile') {
      gatewayOrder = await findGatewayOrderByReceipt(
        credentials.authorization,
        String(claimed.order_number),
        claimed.amount,
        claimed.currency,
      )
      if (!gatewayOrder) {
        await admin.rpc('mark_razorpay_order_creation', {
          p_order_id: localOrder.order_id,
          p_guest_token_hash: tokenHash,
          p_state: 'unknown',
        })
        return jsonResponse(503, {
          error: 'Payment setup is being reconciled with Razorpay. Retry shortly; do not start a second payment.',
        }, origin)
      }
    } else if (claimed.action === 'create') {
      try {
        const result = await razorpayRequest('/orders', credentials.authorization, {
          method: 'POST',
          body: JSON.stringify({
            amount: claimed.amount,
            currency: claimed.currency,
            receipt: claimed.order_number,
            partial_payment: false,
            notes: { local_order_id: claimed.order_id },
          }),
        })

        if (result.response.ok && result.data && typeof result.data === 'object') {
          gatewayOrder = result.data as Record<string, unknown>
        } else if (result.response.status >= 500) {
          await admin.rpc('mark_razorpay_order_creation', {
            p_order_id: localOrder.order_id,
            p_guest_token_hash: tokenHash,
            p_state: 'unknown',
          })
          return jsonResponse(503, {
            error: 'Razorpay is reconciling this payment setup. Retry shortly; do not start another payment.',
          }, origin)
        } else {
          gatewayOrder = await findGatewayOrderByReceipt(
            credentials.authorization,
            String(claimed.order_number),
            claimed.amount,
            claimed.currency,
          )
          if (!gatewayOrder) {
            await admin.rpc('mark_razorpay_order_creation', {
              p_order_id: localOrder.order_id,
              p_guest_token_hash: tokenHash,
              p_state: 'failed',
            })
            console.error('Razorpay rejected order creation:', result.response.status)
            return jsonResponse(502, { error: 'Razorpay could not prepare this payment. Your cart is unchanged.' }, origin)
          }
        }
      } catch {
        await admin.rpc('mark_razorpay_order_creation', {
          p_order_id: localOrder.order_id,
          p_guest_token_hash: tokenHash,
          p_state: 'unknown',
        })
        return jsonResponse(503, {
          error: 'Razorpay did not confirm payment setup. Retry shortly; do not start another payment.',
        }, origin)
      }
    }

    if (!gatewayOrder
      || typeof gatewayOrder.id !== 'string'
      || gatewayOrder.amount !== claimed.amount
      || gatewayOrder.currency !== claimed.currency
      || gatewayOrder.receipt !== claimed.order_number) {
      await admin.rpc('mark_razorpay_order_creation', {
        p_order_id: localOrder.order_id,
        p_guest_token_hash: tokenHash,
        p_state: 'unknown',
      })
      return jsonResponse(503, { error: 'Payment setup is being reconciled. Retry shortly.' }, origin)
    }

    const { data: saved, error: saveError } = await admin.rpc('save_razorpay_order', {
      p_order_id: localOrder.order_id,
      p_guest_token_hash: tokenHash,
      p_razorpay_order_id: gatewayOrder.id,
    })
    if (saveError || saved !== true) {
      await admin.rpc('mark_razorpay_order_creation', {
        p_order_id: localOrder.order_id,
        p_guest_token_hash: tokenHash,
        p_state: 'unknown',
      })
      return jsonResponse(503, {
        error: 'Payment setup is being reconciled. Retry shortly; do not start another payment.',
      }, origin)
    }

    return paymentResponse(200, {
      ...claimed,
      razorpay_order_id: gatewayOrder.id,
    }, credentials.keyId, origin)
  } catch (error) {
    console.error('Unexpected Razorpay order failure:', error)
    return jsonResponse(500, { error: 'We could not prepare your payment. Your cart is unchanged.' }, origin)
  }
})
