export const MAX_REQUEST_BYTES = 16 * 1024
export const LOCAL_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173']

export function getAllowedOrigins() {
  const configured = Deno.env.get('ALLOWED_ORIGINS')
  return configured
    ? configured.split(',').map(value => value.trim()).filter(Boolean)
    : LOCAL_ORIGINS
}

export function jsonResponse(
  status: number,
  body: Record<string, unknown>,
  origin?: string,
) {
  const headers = new Headers({
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'Vary': 'Origin',
  })
  if (origin) headers.set('Access-Control-Allow-Origin', origin)
  return new Response(JSON.stringify(body), { status, headers })
}

export function preflightResponse(origin: string) {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin',
    },
  })
}

export async function readBoundedJson(request: Request, limit = MAX_REQUEST_BYTES) {
  const contentType = request.headers.get('content-type') ?? ''
  if (!contentType.toLowerCase().startsWith('application/json')) {
    return { error: 'content_type' as const }
  }
  const contentLength = Number(request.headers.get('content-length') ?? 0)
  if (contentLength > limit) return { error: 'too_large' as const }
  if (!request.body) return { error: 'invalid_json' as const }

  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let byteLength = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    byteLength += value.byteLength
    if (byteLength > limit) {
      await reader.cancel()
      return { error: 'too_large' as const }
    }
    chunks.push(value)
  }

  const bytes = new Uint8Array(byteLength)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes))
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { error: 'invalid_json' as const }
    }
    return { value: parsed as Record<string, unknown> }
  } catch {
    return { error: 'invalid_json' as const }
  }
}

export async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

export async function sha256BytesHex(value: Uint8Array) {
  const digest = await crypto.subtle.digest('SHA-256', value)
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

export async function hmacSha256Hex(secret: string, value: string | Uint8Array) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const digest = await crypto.subtle.sign(
    'HMAC',
    key,
    typeof value === 'string' ? new TextEncoder().encode(value) : value,
  )
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

export function constantTimeHexEqual(expected: string, received: string) {
  if (!/^[0-9a-f]{64}$/i.test(expected) || !/^[0-9a-f]{64}$/i.test(received)) return false
  const normalizedExpected = expected.toLowerCase()
  const normalizedReceived = received.toLowerCase()
  let difference = 0
  for (let index = 0; index < normalizedExpected.length; index += 1) {
    difference |= normalizedExpected.charCodeAt(index) ^ normalizedReceived.charCodeAt(index)
  }
  return difference === 0
}

export function getRazorpayTestCredentials() {
  const keyId = Deno.env.get('RAZORPAY_KEY_ID')
  const keySecret = Deno.env.get('RAZORPAY_KEY_SECRET')
  if (!keyId || !keySecret) return null
  if (!keyId.startsWith('rzp_test_')) return null
  return {
    keyId,
    keySecret,
    authorization: `Basic ${btoa(`${keyId}:${keySecret}`)}`,
  }
}

export async function razorpayRequest(path: string, authorization: string, init?: RequestInit) {
  const response = await fetch(`https://api.razorpay.com/v1${path}`, {
    ...init,
    headers: {
      Authorization: authorization,
      Accept: 'application/json',
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
    signal: AbortSignal.timeout(12000),
  })
  const text = await response.text()
  let data: unknown = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = null
  }
  return { response, data }
}

export function getRateLimitKey(request: Request) {
  const ip = request.headers.get('cf-connecting-ip')
    || request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim()
  return ip && ip.length <= 128 ? sha256Hex(ip) : Promise.resolve(null)
}

export function validateCustomer(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const customer = value as Record<string, unknown>
  const name = typeof customer.customer_name === 'string' ? customer.customer_name.trim() : ''
  const email = typeof customer.customer_email === 'string'
    ? customer.customer_email.trim().toLowerCase()
    : ''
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
  const cleanText = (text: string, min: number, max: number) =>
    text.length >= min && text.length <= max && !/[\u0000-\u001f\u007f]/.test(text)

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

export function validateItems(value: unknown) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 20) return null
  const items: { product_id: string; quantity: number }[] = []
  const productIds = new Set<string>()
  for (const candidate of value) {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return null
    const item = candidate as Record<string, unknown>
    if (typeof item.product_id !== 'string'
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(item.product_id)
      || !Number.isInteger(item.quantity)
      || (item.quantity as number) < 1
      || (item.quantity as number) > 99
      || productIds.has(item.product_id)) return null
    productIds.add(item.product_id)
    items.push({ product_id: item.product_id, quantity: item.quantity as number })
  }
  return items
}
