import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import {
  constantTimeHexEqual,
  getRazorpayTestCredentials,
  hmacSha256Hex,
  jsonResponse,
  razorpayRequest,
  sha256BytesHex,
} from '../_shared/razorpay.ts'
import { queueAndSendPurchase } from '../_shared/meta.ts'

const MAX_BODY_BYTES = 64 * 1024

async function readRawBody(request: Request) {
  if (!request.body) return null
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    length += value.byteLength
    if (length > MAX_BODY_BYTES) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
}

Deno.serve(async request => {
  if (request.method !== 'POST') return jsonResponse(405, { error: 'Only POST requests are supported.' })
  const contentLength = Number(request.headers.get('content-length') ?? 0)
  if (contentLength > MAX_BODY_BYTES) return jsonResponse(413, { error: 'Webhook payload is too large.' })

  const rawBody = await readRawBody(request)
  if (rawBody === null) return jsonResponse(413, { error: 'Webhook payload is too large or unreadable.' })

  const signature = request.headers.get('x-razorpay-signature') ?? ''
  const webhookSecret = Deno.env.get('RAZORPAY_WEBHOOK_SECRET')
  if (!webhookSecret || !/^[0-9a-f]{64}$/i.test(signature)) {
    return jsonResponse(401, { error: 'Invalid webhook signature.' })
  }
  const expectedSignature = await hmacSha256Hex(webhookSecret, rawBody)
  if (!constantTimeHexEqual(expectedSignature, signature)) {
    return jsonResponse(401, { error: 'Invalid webhook signature.' })
  }

  const eventId = request.headers.get('x-razorpay-event-id')
  if (!eventId || eventId.length > 128) return jsonResponse(400, { error: 'Missing webhook event ID.' })

  let event: Record<string, unknown>
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(rawBody))
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return jsonResponse(400, { error: 'Invalid webhook payload.' })
    }
    event = parsed as Record<string, unknown>
  } catch {
    return jsonResponse(400, { error: 'Invalid webhook JSON.' })
  }

  const eventType = event.event
  if (!['payment.captured', 'payment.failed', 'order.paid'].includes(String(eventType))) {
    return jsonResponse(200, { status: 'ignored' })
  }

  const credentials = getRazorpayTestCredentials()
  if (!credentials) {
    console.error('Test-mode Razorpay credentials are missing or the configured key is not a test key.')
    return jsonResponse(503, { error: 'Webhook reconciliation is unavailable.' })
  }
  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) {
    console.error('Razorpay webhook is missing its server-side Supabase configuration.')
    return jsonResponse(503, { error: 'Webhook reconciliation is unavailable.' })
  }

  const payload = event.payload as Record<string, unknown> | undefined
  const paymentEntity = (payload?.payment as { entity?: Record<string, unknown> } | undefined)?.entity
  const orderEntity = (payload?.order as { entity?: Record<string, unknown> } | undefined)?.entity
  let paymentId = typeof paymentEntity?.id === 'string' ? paymentEntity.id : ''
  let razorpayOrderId = typeof paymentEntity?.order_id === 'string'
    ? paymentEntity.order_id
    : typeof orderEntity?.id === 'string' ? orderEntity.id : ''
  if (!/^order_[A-Za-z0-9]+$/.test(razorpayOrderId)) {
    return jsonResponse(400, { error: 'Webhook order reference is invalid.' })
  }

  try {
    let payment: Record<string, unknown> | null = null
    let gatewayOrder: Record<string, unknown> | null = null
    if (eventType === 'order.paid') {
      const { response: orderResponse, data: orderData } = await razorpayRequest(
        `/orders/${encodeURIComponent(razorpayOrderId)}`,
        credentials.authorization,
      )
      if (!orderResponse.ok || !orderData || typeof orderData !== 'object') {
        return jsonResponse(503, { error: 'Order event is awaiting gateway reconciliation.' })
      }
      gatewayOrder = orderData as Record<string, unknown>
      const { response: paymentsResponse, data: paymentsData } = await razorpayRequest(
        `/orders/${encodeURIComponent(razorpayOrderId)}/payments?count=100`,
        credentials.authorization,
      )
      if (!paymentsResponse.ok || !paymentsData || typeof paymentsData !== 'object') {
        return jsonResponse(503, { error: 'Order payments are awaiting gateway reconciliation.' })
      }
      const payments = (paymentsData as { items?: unknown }).items
      if (Array.isArray(payments)) {
        payment = payments
          .filter(value => value && typeof value === 'object')
          .map(value => value as Record<string, unknown>)
          .find(value => value.status === 'captured' && value.order_id === razorpayOrderId) ?? null
      }
      if (!payment) return jsonResponse(503, { error: 'Captured payment is awaiting gateway reconciliation.' })
      paymentId = typeof payment.id === 'string' ? payment.id : ''
    } else {
      if (!/^pay_[A-Za-z0-9]+$/.test(paymentId)) {
        return jsonResponse(400, { error: 'Webhook payment reference is invalid.' })
      }
      const { response: paymentResponse, data: paymentData } = await razorpayRequest(
        `/payments/${encodeURIComponent(paymentId)}`,
        credentials.authorization,
      )
      if (!paymentResponse.ok || !paymentData || typeof paymentData !== 'object') {
        return jsonResponse(503, { error: 'Payment event is awaiting gateway reconciliation.' })
      }
      payment = paymentData as Record<string, unknown>
      if (payment.id !== paymentId || payment.order_id !== razorpayOrderId) {
        return jsonResponse(400, { error: 'Gateway payment does not match the webhook order.' })
      }
    }

    if (!payment
      || typeof payment.id !== 'string'
      || payment.order_id !== razorpayOrderId
      || !Number.isSafeInteger(payment.amount)
      || payment.currency !== 'INR'
      || !['captured', 'failed', 'authorized'].includes(String(payment.status))) {
      return jsonResponse(503, { error: 'Payment details are awaiting gateway reconciliation.' })
    }

    if (!gatewayOrder) {
      const { response: orderResponse, data: orderData } = await razorpayRequest(
        `/orders/${encodeURIComponent(razorpayOrderId)}`,
        credentials.authorization,
      )
      if (!orderResponse.ok || !orderData || typeof orderData !== 'object') {
        return jsonResponse(503, { error: 'Order event is awaiting gateway reconciliation.' })
      }
      gatewayOrder = orderData as Record<string, unknown>
    }
    if (gatewayOrder.id !== razorpayOrderId
      || typeof gatewayOrder.receipt !== 'string'
      || gatewayOrder.amount !== payment.amount
      || gatewayOrder.currency !== payment.currency) {
      return jsonResponse(400, { error: 'Gateway order details do not match the payment.' })
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })
    const { data: result, error } = await admin.rpc('process_razorpay_webhook', {
      p_event_id: eventId,
      p_event_type: eventType,
      p_payload_sha256: await sha256BytesHex(rawBody),
      p_payment_environment: 'test',
      p_razorpay_order_id: razorpayOrderId,
      p_razorpay_payment_id: payment.id,
      p_receipt: gatewayOrder.receipt,
      p_amount: payment.amount,
      p_currency: payment.currency,
      p_payment_status: payment.status,
      p_failure_code: typeof payment.error_code === 'string' ? payment.error_code.slice(0, 100) : '',
      p_failure_reason: typeof payment.error_description === 'string' ? payment.error_description.slice(0, 500) : '',
    })
    if (error || result?.error) {
      console.error('Could not process Razorpay webhook:', error?.code)
      return jsonResponse(503, { error: 'Webhook processing will be retried.' })
    }
    if (result.status === 'paid') {
      const { data: paidOrder } = await admin.from('orders')
        .select('id')
        .eq('razorpay_order_id', razorpayOrderId)
        .maybeSingle()
      if (paidOrder?.id) await queueAndSendPurchase(admin, paidOrder.id)
    }
    return jsonResponse(200, { status: result.status })
  } catch (error) {
    console.error('Unexpected Razorpay webhook failure:', error)
    return jsonResponse(503, { error: 'Webhook processing will be retried.' })
  }
})
