import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { queueAndSendPurchase, sha256, sanitizeSourceUrl } from '../_shared/meta.ts'

const MAX_BODY_BYTES = 16 * 1024
const MAX_ITEMS = 20
const MAX_QUANTITY = 99
const LOCAL_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173']

type Customer = {
  customer_name: string
  customer_email: string
  customer_phone: string
  address_line_1: string
  address_line_2: string
  landmark: string
  pincode: string
  city: string
  state: string
  country: string
}

type OrderItem = { product_id: string; quantity: number }

function response(status: number, body: Record<string, unknown>, origin?: string) {
  const headers = new Headers({
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'Vary': 'Origin',
  })
  if (origin) headers.set('Access-Control-Allow-Origin', origin)
  return new Response(JSON.stringify(body), { status, headers })
}

function allowedOrigins() {
  const configured = Deno.env.get('ALLOWED_ORIGINS')
  return configured
    ? configured.split(',').map(value => value.trim()).filter(Boolean)
    : LOCAL_ORIGINS
}

function cleanText(value: unknown, min: number, max: number) {
  return typeof value === 'string'
    && value.trim().length >= min
    && value.trim().length <= max
    && !/[\u0000-\u001f\u007f]/.test(value)
}

function validateCustomer(value: unknown): Customer | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const customer = value as Record<string, unknown>
  const name = typeof customer.customer_name === 'string' ? customer.customer_name.trim() : ''
  const email = typeof customer.customer_email === 'string' ? customer.customer_email.trim().toLowerCase() : ''
  const phoneDigits = typeof customer.customer_phone === 'string'
    ? customer.customer_phone.replace(/\D/g, '')
    : ''
  const phone = phoneDigits.length === 12 && phoneDigits.startsWith('91')
    ? phoneDigits.slice(2)
    : phoneDigits
  const address1 = typeof customer.address_line_1 === 'string' ? customer.address_line_1.trim() : ''
  const address2 = typeof customer.address_line_2 === 'string' ? customer.address_line_2.trim() : ''
  const landmark = typeof customer.landmark === 'string' ? customer.landmark.trim() : ''
  const pincode = typeof customer.pincode === 'string' ? customer.pincode.trim() : ''
  const city = typeof customer.city === 'string' ? customer.city.trim() : ''
  const state = typeof customer.state === 'string' ? customer.state.trim() : ''

  if (!cleanText(name, 2, 120)
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    || email.length > 254
    || !/^[6-9]\d{9}$/.test(phone)
    || !cleanText(address1, 1, 120)
    || !cleanText(address2, 1, 120)
    || (landmark && !cleanText(landmark, 1, 120))
    || !/^[0-9]{6}$/.test(pincode)
    || !cleanText(city, 1, 80)
    || !cleanText(state, 1, 80)
    || customer.country !== 'India') return null

  return {
    customer_name: name,
    customer_email: email,
    customer_phone: `+91${phone}`,
    address_line_1: address1,
    address_line_2: address2,
    landmark,
    pincode,
    city,
    state,
    country: 'India',
  }
}

function validateItems(value: unknown): OrderItem[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_ITEMS) return null
  const items: OrderItem[] = []
  const productIds = new Set<string>()
  for (const candidate of value) {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return null
    const item = candidate as Record<string, unknown>
    if (typeof item.product_id !== 'string'
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(item.product_id)
      || !Number.isInteger(item.quantity)
      || (item.quantity as number) < 1
      || (item.quantity as number) > MAX_QUANTITY
      || productIds.has(item.product_id)) return null
    productIds.add(item.product_id)
    items.push({ product_id: item.product_id, quantity: item.quantity as number })
  }
  return items
}

async function rateLimitKey(request: Request) {
  const ip = request.headers.get('cf-connecting-ip')
    || request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim()
  if (!ip || ip.length > 128) return null
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ip))
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

async function readBoundedBody(request: Request) {
  if (!request.body) throw new Error('invalid_body')
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let byteLength = 0

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    byteLength += value.byteLength
    if (byteLength > MAX_BODY_BYTES) {
      await reader.cancel()
      throw new Error('body_too_large')
    }
    chunks.push(value)
  }

  const bytes = new Uint8Array(byteLength)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(bytes)
}

Deno.serve(async request => {
  const origin = request.headers.get('origin') ?? undefined
  const origins = allowedOrigins()

  if (origin && !origins.includes(origin)) return response(403, { error: 'This origin is not allowed.' })
  if (request.method === 'OPTIONS') {
    const headers = new Headers({
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin',
    })
    if (origin) headers.set('Access-Control-Allow-Origin', origin)
    return new Response(null, { status: 204, headers })
  }
  if (request.method !== 'POST') return response(405, { error: 'Only POST requests are supported.' }, origin)

  const contentType = request.headers.get('content-type') ?? ''
  if (!contentType.toLowerCase().startsWith('application/json')) {
    return response(415, { error: 'Send the order as JSON.' }, origin)
  }
  const contentLength = Number(request.headers.get('content-length') ?? 0)
  if (contentLength > MAX_BODY_BYTES) return response(413, { error: 'The order request is too large.' }, origin)

  let payload: Record<string, unknown>
  try {
    const body = await readBoundedBody(request)
    const parsed: unknown = JSON.parse(body)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return response(400, { error: 'Invalid order request.' }, origin)
    }
    payload = parsed as Record<string, unknown>
  } catch (error) {
    if (error instanceof Error && error.message === 'body_too_large') {
      return response(413, { error: 'The order request is too large.' }, origin)
    }
    return response(400, { error: 'Invalid JSON request.' }, origin)
  }

  if (payload.payment_method === 'cash_on_delivery') {
    return response(410, { error: 'Cash on Delivery is currently unavailable. Please continue with secure online payment.' }, origin)
  }
  if (payload.payment_method !== 'razorpay') {
    return response(400, { error: 'Only secure online payment is currently available.' }, origin)
  }
  if (typeof payload.checkout_request_id !== 'string'
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(payload.checkout_request_id)) {
    return response(400, { error: 'Invalid checkout request identifier.' }, origin)
  }

  const customer = validateCustomer(payload.customer)
  const items = validateItems(payload.items)
  if (!customer || !items) return response(400, { error: 'Check the customer details and order items, then try again.' }, origin)

  const key = await rateLimitKey(request)
  if (!key) return response(503, { error: 'Order submission is temporarily unavailable. Please try again shortly.' }, origin)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) {
    console.error('Order function is missing its server-side Supabase configuration.')
    return response(503, { error: 'Order submission is temporarily unavailable. Please contact support.' }, origin)
  }

  try {
    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })
    const suppliedAttribution = payload.attribution && typeof payload.attribution === 'object'
      ? payload.attribution as Record<string, unknown>
      : null
    let attribution: Record<string, unknown> | null = null
    if (suppliedAttribution) {
      try {
        attribution = {
          meta_email_hash: await sha256(customer.customer_email),
          meta_phone_hash: await sha256('91' + customer.customer_phone.replace(/\D/g, '').replace(/^91/, '')),
          fbp: typeof suppliedAttribution.fbp === 'string' ? suppliedAttribution.fbp.slice(0, 200) : null,
          fbc: typeof suppliedAttribution.fbc === 'string' ? suppliedAttribution.fbc.slice(0, 200) : null,
          client_user_agent: typeof suppliedAttribution.client_user_agent === 'string'
            ? suppliedAttribution.client_user_agent.slice(0, 500) : null,
          event_source_url: sanitizeSourceUrl(suppliedAttribution.event_source_url),
        }
      } catch {
        console.error('COD attribution preparation failed safely.')
        attribution = null
      }
    }

    let rpcResult = await admin.rpc('create_cod_order', {
      p_customer: customer,
      p_items: items,
      p_checkout_request_id: payload.checkout_request_id,
      p_rate_limit_key: key,
      p_attribution: attribution || {},
    })

    if (rpcResult.error
      && (
        rpcResult.error.code === 'PGRST202'
        || /create_cod_order.*function|could not find.*create_cod_order/i.test(rpcResult.error.message || '')
      )) {
      rpcResult = await admin.rpc('create_cod_order', {
        p_customer: customer,
        p_items: items,
        p_checkout_request_id: payload.checkout_request_id,
        p_rate_limit_key: key,
      })
    }

    const { data, error } = rpcResult

    if (error) {
      if (error.message.includes('rate_limited')) {
        return response(429, { error: 'Too many order attempts. Please wait a few minutes and try again.' }, origin)
      }
      if (error.message.includes('invalid_order') || error.message.includes('product_unavailable')) {
        return response(400, { error: 'An item in your bag is no longer available. Refresh the page and try again.' }, origin)
      }
      console.error('COD order RPC failed', {
        code: error.code || 'UNKNOWN',
        message: error.message || 'No diagnostic message',
        details: error.details || null,
        hint: error.hint || null,
      })
      return response(500, { error: 'We could not place your order. Your bag is unchanged; please retry.' }, origin)
    }

    if (data?.order_id) {
      try {
        await queueAndSendPurchase(admin, data.order_id)
      } catch (trackingError) {
        console.error('COD CAPI delivery failed safely', {
          code: trackingError instanceof Error ? trackingError.name : 'UNKNOWN',
          message: 'CAPI delivery exception ignored after successful order creation',
        })
      }
    }
    return response(200, {
      order_id: data.order_id,
      order_number: data.order_number,
      total_amount_paise: data.total_amount_paise,
      currency: data.currency,
      order_status: data.order_status,
      payment_status: data.payment_status,
    }, origin)
  } catch (error) {
    console.error('Unexpected COD order function failure', {
      code: error instanceof Error ? error.name : 'UNKNOWN',
      message: 'COD request execution exception',
    })
    return response(500, { error: 'We could not place your order. Your bag is unchanged; please retry.' }, origin)
  }
})
