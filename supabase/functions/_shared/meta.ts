export type MetaCapiOrder = {
  id: string
  checkout_request_id: string
  order_number: string
  customer_email: string
  customer_phone: string
  total_amount_paise: number
  currency: string
  created_at: string
  payment_environment: string | null
  payment_status: string
  meta_email_hash: string | null
  meta_phone_hash: string | null
  meta_fbp: string | null
  meta_fbc: string | null
  meta_client_user_agent: string | null
  meta_event_source_url: string | null
  meta_marketing_consent_at: string | null
}

function normalizeEmail(value: string) {
  return value.trim().toLowerCase()
}

function normalizePhone(value: string) {
  let digits = value.replace(/\D/g, '')
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2)
  return digits.length === 10 ? `91${digits}` : digits
}

export async function sha256(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

export function sanitizeSourceUrl(value: unknown) {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    if (!['www.nofogroad.in', 'nofogroad.in'].includes(url.hostname.toLowerCase())) return null
    url.search = ''
    url.hash = ''
    return url.origin + url.pathname
  } catch {
    return null
  }
}

export async function queueAndSendPurchase(admin: any, orderId: string) {
  try {
    const mode = String(Deno.env.get('META_CAPI_MODE') || 'off').trim().toLowerCase()
    if (!['test', 'live'].includes(mode)) return
    const pixelId = Deno.env.get('META_PIXEL_ID')
    const token = Deno.env.get('META_CAPI_ACCESS_TOKEN')
    if (!pixelId || !token) return
    if (mode === 'test' && !Deno.env.get('META_TEST_EVENT_CODE')) return

  const { data: order, error: orderError } = await admin.from('orders')
    .select('id,checkout_request_id,order_number,customer_email,customer_phone,total_amount_paise,currency,created_at,payment_method,payment_environment,payment_status,meta_email_hash,meta_phone_hash,meta_fbp,meta_fbc,meta_client_user_agent,meta_event_source_url,meta_marketing_consent_at')
    .eq('id', orderId)
    .maybeSingle()
  if (orderError || !order) return
  if (order.payment_status !== 'paid' && order.payment_status !== 'unpaid') return
  if (String(order.payment_method) !== 'cash_on_delivery' && order.payment_environment === 'test' && mode === 'live') return

  const sourceUrl = sanitizeSourceUrl(order.meta_event_source_url)
  if (!sourceUrl) return
  if (mode === 'live' && order.payment_environment === 'test') return

  const { data: items } = await admin.from('order_items')
    .select('product_id,product_name,quantity,unit_price_paise,total_price_paise')
    .eq('order_id', orderId)
  if (!Array.isArray(items) || items.length === 0) return

  const eventId = `purchase_${orderId}`
  const eventTime = Math.floor(new Date(order.created_at).getTime() / 1000)
  const contentIds = items.map(item => String(item.product_id))
  const userData: Record<string, unknown> = {}
  if (order.meta_email_hash) userData.em = [order.meta_email_hash]
  if (order.meta_phone_hash) userData.ph = [order.meta_phone_hash]
  if (order.meta_fbp) userData.fbp = order.meta_fbp
  if (order.meta_fbc) userData.fbc = order.meta_fbc
  if (order.meta_client_user_agent) userData.client_user_agent = order.meta_client_user_agent

  const payload: any = {
    data: [{
      event_name: 'Purchase',
      event_time: eventTime,
      event_id: eventId,
      action_source: 'website',
      event_source_url: sourceUrl,
      user_data: userData,
      custom_data: {
        currency: 'INR',
        value: Number(order.total_amount_paise) / 100,
        content_ids: contentIds,
        content_type: 'product',
        contents: items.map(item => ({ id: String(item.product_id), quantity: item.quantity, item_price: Number(item.unit_price_paise) / 100 })),
        num_items: items.reduce((sum, item) => sum + item.quantity, 0),
      },
    }],
  }
  if (mode === 'test') payload.data[0].test_event_code = Deno.env.get('META_TEST_EVENT_CODE')

  const { error: upsertError } = await admin.from('meta_capi_events').upsert({
    event_id: eventId,
    order_id: orderId,
    event_time: eventTime,
    status: 'pending',
    next_attempt_at: new Date().toISOString(),
  }, { onConflict: 'event_id' })
  if (upsertError) return

  const { data: claimed } = await admin.rpc('claim_meta_capi_event', { p_event_id: eventId })
  if (claimed !== true) return

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 8000)
  try {
    const response = await fetch(`https://graph.facebook.com/v24.0/${encodeURIComponent(pixelId)}/events?access_token=${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    })
    if (response.ok) {
      await admin.rpc('complete_meta_capi_event', { p_event_id: eventId })
    } else {
      await admin.rpc('fail_meta_capi_event', { p_event_id: eventId, p_error: `meta_http_${response.status}` })
    }
  } catch {
    await admin.rpc('fail_meta_capi_event', { p_event_id: eventId, p_error: 'meta_request_failed' })
  } finally {
    clearTimeout(timeout)
  }
  } catch (error) {
    console.error('CAPI Purchase delivery stopped safely', {
      code: error instanceof Error ? error.name : 'UNKNOWN',
      message: 'CAPI delivery exception',
    })
  }
}
