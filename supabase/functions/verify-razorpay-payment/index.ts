import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import {
  constantTimeHexEqual,
  getAllowedOrigins,
  getRazorpayTestCredentials,
  getRateLimitKey,
  hmacSha256Hex,
  jsonResponse,
  preflightResponse,
  razorpayRequest,
  readBoundedJson,
  sha256Hex,
} from '../_shared/razorpay.ts'
import { queueAndSendPurchase } from '../_shared/meta.ts'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const TOKEN = /^[0-9a-f]{64}$/
const RAZORPAY_ID = /^(order|pay)_[A-Za-z0-9]+$/

Deno.serve(async request => {
  const origin = request.headers.get('origin') ?? undefined
  const origins = getAllowedOrigins()
  if (origin && !origins.includes(origin)) return jsonResponse(403, { error: 'This origin is not allowed.' })
  if (request.method === 'OPTIONS') return origin ? preflightResponse(origin) : new Response(null, { status: 204 })
  if (request.method !== 'POST') return jsonResponse(405, { error: 'Only POST requests are supported.' }, origin)

  const parsed = await readBoundedJson(request)
  if (parsed.error === 'too_large') return jsonResponse(413, { error: 'The request is too large.' }, origin)
  if (parsed.error === 'content_type') return jsonResponse(415, { error: 'Send the request as JSON.' }, origin)
  if (parsed.error) return jsonResponse(400, { error: 'Invalid JSON request.' }, origin)
  const payload = parsed.value
  if (typeof payload.checkout_request_id !== 'string' || !UUID.test(payload.checkout_request_id)
    || typeof payload.checkout_authorization_token !== 'string' || !TOKEN.test(payload.checkout_authorization_token)
    || typeof payload.razorpay_payment_id !== 'string' || !/^pay_[A-Za-z0-9]+$/.test(payload.razorpay_payment_id)
    || typeof payload.razorpay_order_id !== 'string' || !/^order_[A-Za-z0-9]+$/.test(payload.razorpay_order_id)
    || typeof payload.razorpay_signature !== 'string' || !/^[0-9a-f]{64}$/i.test(payload.razorpay_signature)) {
    return jsonResponse(400, { error: 'Invalid Razorpay verification details.' }, origin)
  }

  const credentials = getRazorpayTestCredentials()
  if (!credentials) {
    console.error('Test-mode Razorpay credentials are missing or the configured key is not a test key.')
    return jsonResponse(503, { error: 'Payment verification is temporarily unavailable.' }, origin)
  }
  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) {
    console.error('Payment verification is missing its server-side Supabase configuration.')
    return jsonResponse(503, { error: 'Payment verification is temporarily unavailable.' }, origin)
  }

  try {
    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })
    const rateLimitKey = await getRateLimitKey(request)
    if (!rateLimitKey) return jsonResponse(503, { error: 'Payment verification is temporarily unavailable.' }, origin)
    const { data: allowed, error: rateLimitError } = await admin.rpc('touch_payment_rate_limit', {
      p_rate_limit_key: rateLimitKey,
      p_limit: 20,
    })
    if (rateLimitError) {
      console.error('Could not check payment verification rate limit:', rateLimitError.code)
      return jsonResponse(503, { error: 'Payment verification is temporarily unavailable.' }, origin)
    }
    if (allowed !== true) return jsonResponse(429, { error: 'Too many verification attempts. Wait briefly and retry.' }, origin)

    const tokenHash = await sha256Hex(payload.checkout_authorization_token)
    const { data: order, error: orderError } = await admin.from('orders')
      .select('id, order_number, checkout_request_id, razorpay_order_id, total_amount_paise, currency, payment_status, order_status, payment_environment, guest_checkout_token_hash')
      .eq('checkout_request_id', payload.checkout_request_id)
      .eq('guest_checkout_token_hash', tokenHash)
      .eq('payment_method', 'razorpay')
      .eq('payment_environment', 'test')
      .maybeSingle()

    if (orderError) {
      console.error('Could not load local payment order:', orderError.code)
      return jsonResponse(500, { error: 'Payment verification is temporarily unavailable.' }, origin)
    }
    if (!order) return jsonResponse(404, { error: 'Checkout authorization was not found.' }, origin)
    if (order.payment_status === 'paid') {
      await queueAndSendPurchase(admin, order.id)
      return jsonResponse(200, {
        status: 'paid',
        order_id: order.id,
        order_number: order.order_number,
        total_amount_paise: order.total_amount_paise,
        currency: order.currency,
        payment_method: 'razorpay',
        payment_status: 'paid',
        order_status: order.order_status,
      }, origin)
    }
    if (!order.razorpay_order_id || payload.razorpay_order_id !== order.razorpay_order_id) {
      return jsonResponse(400, { error: 'The payment does not match this checkout.' }, origin)
    }

    const expectedSignature = await hmacSha256Hex(
      credentials.keySecret,
      `${order.razorpay_order_id}|${payload.razorpay_payment_id}`,
    )
    if (!constantTimeHexEqual(expectedSignature, payload.razorpay_signature)) {
      return jsonResponse(400, { error: 'Razorpay signature verification failed.' }, origin)
    }

    const { response: paymentResponse, data: paymentData } = await razorpayRequest(
      `/payments/${encodeURIComponent(payload.razorpay_payment_id)}`,
      credentials.authorization,
    )
    if (!paymentResponse.ok || !paymentData || typeof paymentData !== 'object') {
      return jsonResponse(503, {
        status: 'verification_pending',
        message: 'Payment status could not be confirmed yet. Retry verification shortly.',
      }, origin)
    }

    const payment = paymentData as Record<string, unknown>
    if (payment.id !== payload.razorpay_payment_id
      || payment.order_id !== order.razorpay_order_id
      || payment.amount !== order.total_amount_paise
      || payment.currency !== order.currency
      || !['captured', 'authorized', 'failed'].includes(String(payment.status))) {
      return jsonResponse(400, { error: 'The gateway payment details do not match this order.' }, origin)
    }

    const { data: updated, error: updateError } = await admin.rpc('update_razorpay_payment', {
      p_checkout_request_id: payload.checkout_request_id,
      p_guest_token_hash: tokenHash,
      p_razorpay_order_id: order.razorpay_order_id,
      p_razorpay_payment_id: payload.razorpay_payment_id,
      p_amount: payment.amount,
      p_currency: payment.currency,
      p_payment_status: payment.status,
      p_failure_code: typeof payment.error_code === 'string' ? payment.error_code.slice(0, 100) : '',
      p_failure_reason: typeof payment.error_description === 'string' ? payment.error_description.slice(0, 500) : '',
    })

    if (updateError || updated?.error) {
      console.error('Could not persist verified Razorpay payment:', updateError?.code)
      return jsonResponse(503, {
        status: 'verification_pending',
        message: 'Payment was received but the order status could not be updated yet. Retry verification shortly.',
      }, origin)
    }

    if (updated.status === 'paid') {
      await queueAndSendPurchase(admin, order.id)
    }

    return jsonResponse(200, {
      status: updated.status,
      order_id: order.id,
      order_number: updated.order_number,
      total_amount_paise: updated.total_amount_paise,
      currency: order.currency,
      payment_method: 'razorpay',
      payment_status: updated.payment_status,
      order_status: updated.order_status,
    }, origin)
  } catch (error) {
    console.error('Unexpected Razorpay verification failure:', error)
    return jsonResponse(503, {
      status: 'verification_pending',
      message: 'Payment status could not be confirmed yet. Retry verification shortly.',
    }, origin)
  }
})
