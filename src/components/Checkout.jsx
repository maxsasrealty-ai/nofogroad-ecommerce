import { useRef, useState } from 'react'
import { ArrowRight, LockKeyhole, Truck } from 'lucide-react'
import { colors, images, money, packs, productIds } from '../store'
import { supabase } from '../lib/supabase'
import { getAttribution, trackMetaEvent } from '../lib/metaPixel'

const CHECKOUT_STORAGE = 'clearstride:checkout-request:v1'
const PAYMENT_DETAILS_STORAGE = 'clearstride:payment-details:v1'
let razorpayScriptPromise

const initialDetails = {
  customer_name: '',
  customer_email: '',
  customer_phone: '',
  address_line_1: '',
  address_line_2: '',
  landmark: '',
  pincode: '',
  city: '',
  state: '',
  country: 'India',
}

function loadRazorpayScript() {
  if (window.Razorpay) return Promise.resolve()
  if (razorpayScriptPromise) return razorpayScriptPromise

  razorpayScriptPromise = new Promise((resolve, reject) => {
    let script = document.querySelector('script[src="https://checkout.razorpay.com/v1/checkout.js"]')
    if (script) {
      script.addEventListener('load', () => window.Razorpay ? resolve() : reject(new Error('Razorpay Checkout did not initialize.')), { once: true })
      script.addEventListener('error', () => reject(new Error('Razorpay Checkout could not be loaded.')), { once: true })
      return
    }

    script = document.createElement('script')
    script.src = 'https://checkout.razorpay.com/v1/checkout.js'
    script.async = true
    script.onload = () => window.Razorpay ? resolve() : reject(new Error('Razorpay Checkout did not initialize.'))
    script.onerror = () => reject(new Error('Razorpay Checkout could not be loaded.'))
    document.head.appendChild(script)
  }).catch(error => {
    razorpayScriptPromise = null
    throw error
  })

  return razorpayScriptPromise
}

function randomHex(bytes) {
  if (!globalThis.crypto?.getRandomValues) return null
  return Array.from(globalThis.crypto.getRandomValues(new Uint8Array(bytes)), byte => byte.toString(16).padStart(2, '0')).join('')
}

function cartSignature(cart) {
  return JSON.stringify(cart.map(item => [item.id, item.qty]))
}

function getOnlineSession(signature) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(CHECKOUT_STORAGE) || 'null')
    const session = saved?.signature === signature ? saved : { signature }
    const checkoutRequestId = session.razorpayId || globalThis.crypto?.randomUUID?.()
    const checkoutAuthorizationToken = session.razorpayToken || randomHex(32)
    if (!checkoutRequestId || !checkoutAuthorizationToken) return null
    session.razorpayId = checkoutRequestId
    session.razorpayToken = checkoutAuthorizationToken
    sessionStorage.setItem(CHECKOUT_STORAGE, JSON.stringify(session))
    return { checkoutRequestId, checkoutAuthorizationToken }
  } catch {
    return null
  }
}

function renewOnlineSessionAfterFormChange(signature) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(CHECKOUT_STORAGE) || 'null')
    if (saved?.signature !== signature || (!saved.razorpayId && !saved.razorpayToken)) return
    const checkoutRequestId = globalThis.crypto?.randomUUID?.()
    const checkoutAuthorizationToken = randomHex(32)
    if (!checkoutRequestId || !checkoutAuthorizationToken) return
    saved.razorpayId = checkoutRequestId
    saved.razorpayToken = checkoutAuthorizationToken
    sessionStorage.setItem(CHECKOUT_STORAGE, JSON.stringify(saved))
    sessionStorage.removeItem(`${PAYMENT_DETAILS_STORAGE}:pending`)
  } catch {
    return
  }
}

function loadDetails(signature) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(PAYMENT_DETAILS_STORAGE) || 'null')
    return saved?.signature === signature ? { ...initialDetails, ...saved.details } : initialDetails
  } catch {
    return initialDetails
  }
}

function getStoredPendingPayment(signature) {
  try {
    const pending = JSON.parse(sessionStorage.getItem(`${PAYMENT_DETAILS_STORAGE}:pending`) || 'null')
    return pending?.signature === signature ? pending.payment : null
  } catch {
    return null
  }
}

function getProduct(item) {
  const pack = packs.find(value => value.id === item.pack)
  const color = colors.find(value => value.id === item.color)
  const productId = item.pack === 'winter'
    ? productIds.winter
    : item.color === 'black' ? productIds.singleBlack : productIds.singleOrange

  return {
    pack,
    color,
    productId,
    image: item.pack === 'winter' ? images[1] : images[color.image],
    selectedColor: item.pack === 'winter' ? 'Orange + graphite' : color.label,
  }
}

function normalizePhone(value) {
  let digits = value.replace(/\D/g, '')
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2)
  return /^[6-9]\d{9}$/.test(digits) ? `+91${digits}` : null
}

export default function Checkout({ cart, idempotencyKey, onSuccess }) {
  const signature = cartSignature(cart)
  const [details, setDetails] = useState(() => loadDetails(signature))
  const [pendingPayment, setPendingPayment] = useState(() => getStoredPendingPayment(signature))
  const [paymentMethod, setPaymentMethod] = useState(() => pendingPayment ? 'razorpay' : 'cash_on_delivery')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [retryWithNewOrder, setRetryWithNewOrder] = useState(false)
  const submittingRef = useRef(false)
  const paymentInfoTrackedRef = useRef(false)
  const subtotal = cart.reduce((sum, item) => {
    const { pack } = getProduct(item)
    return sum + pack.price * item.qty
  }, 0)

  function updateField(event) {
    const next = { ...details, [event.target.name]: event.target.value }
    setDetails(next)
    renewOnlineSessionAfterFormChange(signature)
    try {
      sessionStorage.setItem(PAYMENT_DETAILS_STORAGE, JSON.stringify({ signature, details: next }))
    } catch {
      setNotice('Your details could not be saved in this tab. Keep this checkout open until payment is verified.')
    }
  }

  async function getFunctionError(requestError, fallback) {
    let detail
    if (requestError.context instanceof Response) {
      try {
        detail = (await requestError.context.clone().json()).error
      } catch {
        detail = undefined
      }
    }
    return new Error(detail || requestError.message || fallback)
  }

  async function verifyPayment(payment) {
    if (!supabase || submittingRef.current) return
    submittingRef.current = true
    setSubmitting(true)
    setError('')
    setNotice('Verifying your payment securely…')
    setPendingPayment(payment)
    try {
      sessionStorage.setItem(`${PAYMENT_DETAILS_STORAGE}:pending`, JSON.stringify({ signature, payment }))
    } catch {
      setNotice('Payment verification is in progress. Keep this tab open while we confirm it.')
    }

    try {
      const { data, error: requestError } = await supabase.functions.invoke('verify-razorpay-payment', {
        body: {
          checkout_request_id: payment.checkoutRequestId,
          checkout_authorization_token: payment.authorizationToken,
          razorpay_payment_id: payment.razorpay_payment_id,
          razorpay_order_id: payment.razorpay_order_id,
          razorpay_signature: payment.razorpay_signature,
        },
      })
      if (requestError) throw await getFunctionError(requestError, 'Payment verification is still pending. Retry shortly.')
      if (data?.payment_status === 'paid' && data?.status === 'paid' && data?.order_number) {
        try {
          sessionStorage.removeItem(`${PAYMENT_DETAILS_STORAGE}:pending`)
        } catch {
          // A verified payment remains authoritative even if browser storage is unavailable.
        }
        onSuccess(data, cart)
        return
      }
      if (data?.payment_status === 'failed') {
        try {
          sessionStorage.removeItem(`${PAYMENT_DETAILS_STORAGE}:pending`)
        } catch {
          // A failed payment remains retryable without session storage.
        }
        setPendingPayment(null)
        setNotice('')
        setError('Payment was not completed. You can try online payment again or choose Cash on Delivery.')
        return
      }
      setNotice(data?.message || 'Payment is not captured yet. We will not mark this order paid until Razorpay confirms capture.')
    } catch (verificationError) {
      setError(verificationError.message || 'Payment verification is pending. Retry shortly.')
      setNotice('Your cart is unchanged. Use “Retry verification” before trying another payment.')
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  async function beginRazorpayPayment(customer, phone) {
    const paymentSession = getOnlineSession(signature)
    if (!paymentSession) throw new Error('Secure payment checkout is unavailable. Use a current browser over HTTPS.')
    const { checkoutRequestId, checkoutAuthorizationToken } = paymentSession
    const { data, error: requestError } = await supabase.functions.invoke('create-razorpay-order', {
      body: {
        checkout_request_id: checkoutRequestId,
        checkout_authorization_token: checkoutAuthorizationToken,
        customer: { ...customer, customer_phone: phone },
        attribution: getAttribution(),
        items: cart.map(item => ({
          product_id: getProduct(item).productId,
          quantity: item.qty,
        })),
      },
    })
    if (requestError) throw await getFunctionError(requestError, 'We could not prepare online payment. Your cart is unchanged.')
    if (data?.status === 'paid' && data?.payment_status === 'paid') {
      onSuccess(data, cart)
      return
    }
    if (!data?.razorpay_order_id || !data?.razorpay_key_id
      || !Number.isSafeInteger(data.total_amount_paise) || data.currency !== 'INR') {
      throw new Error('The server did not return a valid payment order. Your cart is unchanged.')
    }

    await loadRazorpayScript()
    const options = {
      key: data.razorpay_key_id,
      amount: data.total_amount_paise,
      currency: data.currency,
      name: 'NoFogRoad',
      description: 'Order ' + data.order_number,
      order_id: data.razorpay_order_id,
      prefill: {
        name: customer.customer_name,
        email: customer.customer_email,
        contact: phone,
      },
      theme: { color: '#ff6b00' },
      modal: {
        ondismiss: () => {
          setNotice('Payment window closed. Your cart is unchanged; no payment is assumed successful.')
        },
      },
      handler: response => {
        void verifyPayment({
          checkoutRequestId,
          authorizationToken: checkoutAuthorizationToken,
          razorpay_payment_id: response.razorpay_payment_id,
          razorpay_order_id: response.razorpay_order_id,
          razorpay_signature: response.razorpay_signature,
        })
      },
    }
    const checkout = new window.Razorpay(options)
    checkout.on('payment.failed', () => {
      setError('Payment failed. Your cart is unchanged. You can retry online payment or choose Cash on Delivery.')
      setNotice('')
    })
    checkout.open()
  }

  async function submitOrder(event) {
    event.preventDefault()
    if (submittingRef.current) return

    if (!cart.length) {
      setError('Your bag is empty. Add an item before placing an order.')
      return
    }

    const phone = normalizePhone(details.customer_phone)
    if (!phone) {
      setError('Enter a valid 10-digit Indian mobile number.')
      return
    }
    if (!supabase) {
      setError('Checkout is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY, then restart the app.')
      return
    }
    if (!idempotencyKey) {
      setError('Secure checkout is unavailable in this browser. Use a current browser over HTTPS.')
      return
    }
    if (!paymentInfoTrackedRef.current) {
      paymentInfoTrackedRef.current=true
      trackMetaEvent('AddPaymentInfo',{
        content_type:'product',
        value:subtotal,
        currency:'INR',
      })
    }

    submittingRef.current = true
    setSubmitting(true)
    setError('')
    setNotice(paymentMethod === 'razorpay' ? 'Preparing secure online payment…' : '')
    try {
      if (paymentMethod === 'razorpay') {
        await beginRazorpayPayment(details, phone)
      } else {
        const { data, error: requestError } = await supabase.functions.invoke('create-order', {
          body: {
            checkout_request_id: idempotencyKey,
            customer: { ...details, customer_phone: phone },
            attribution: getAttribution(),
            items: cart.map(item => ({
              product_id: getProduct(item).productId,
              quantity: item.qty,
            })),
            payment_method: 'cash_on_delivery',
          },
        })
        if (requestError) throw await getFunctionError(requestError, 'The order could not be submitted. Please try again.')
        if (!data?.order_number || !Number.isSafeInteger(data.total_amount_paise)) {
          throw new Error('The server returned an invalid order confirmation. Your bag has been kept; retry with the same checkout.')
        }
        onSuccess(data, cart)
      }
    } catch (requestError) {
      setError(requestError.message || 'The order could not be submitted. Please try again.')
      setNotice('')
      setRetryWithNewOrder(requestError.message?.includes('Start a new checkout to retry safely.') || false)
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  return <form className="checkout-content" onSubmit={submitOrder}>
    <div className="checkout-columns">
      <div className="checkout-form-column">
        <section className="checkout-section">
          <h3>Customer information</h3>
          <label className="checkout-field">
            <span>Full name</span>
            <input name="customer_name" value={details.customer_name} onChange={updateField} autoComplete="name" minLength={2} maxLength={120} required disabled={Boolean(pendingPayment)}/>
          </label>
          <label className="checkout-field">
            <span>Mobile number</span>
            <input name="customer_phone" type="tel" value={details.customer_phone} onChange={updateField} autoComplete="tel" inputMode="tel" maxLength={20} placeholder="10-digit Indian mobile number" required disabled={Boolean(pendingPayment)}/>
          </label>
          <label className="checkout-field">
            <span>Email address</span>
            <input name="customer_email" type="email" value={details.customer_email} onChange={updateField} autoComplete="email" maxLength={254} required disabled={Boolean(pendingPayment)}/>
          </label>
        </section>

        <section className="checkout-section">
          <h3>Shipping address</h3>
          <label className="checkout-field">
            <span>House No. / Flat No.</span>
            <input name="address_line_1" value={details.address_line_1} onChange={updateField} autoComplete="address-line1" maxLength={120} required disabled={Boolean(pendingPayment)}/>
          </label>
          <label className="checkout-field">
            <span>Street / Locality</span>
            <input name="address_line_2" value={details.address_line_2} onChange={updateField} autoComplete="address-line2" maxLength={120} required disabled={Boolean(pendingPayment)}/>
          </label>
          <label className="checkout-field">
            <span>Landmark <small>Optional</small></span>
            <input name="landmark" value={details.landmark} onChange={updateField} maxLength={120} disabled={Boolean(pendingPayment)}/>
          </label>
          <div className="checkout-field-grid">
            <label className="checkout-field">
              <span>PIN code</span>
              <input name="pincode" value={details.pincode || ''} onChange={updateField} autoComplete="postal-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required disabled={Boolean(pendingPayment)}/>
            </label>
            <label className="checkout-field">
              <span>City</span>
              <input name="city" value={details.city} onChange={updateField} autoComplete="address-level2" maxLength={80} required disabled={Boolean(pendingPayment)}/>
            </label>
          </div>
          <div className="checkout-field-grid">
            <label className="checkout-field">
              <span>State</span>
              <input name="state" value={details.state} onChange={updateField} autoComplete="address-level1" maxLength={80} required disabled={Boolean(pendingPayment)}/>
            </label>
            <label className="checkout-field">
              <span>Country</span>
              <input name="country" value="India" readOnly/>
            </label>
          </div>
        </section>
      </div>

      <aside className="checkout-summary">
        <h3>Order summary</h3>
        <div className="checkout-items">
          {cart.map(item => {
            const product = getProduct(item)
            return <div className="checkout-item" key={item.id}>
              <img src={product.image.src} alt={product.image.alt}/>
              <div className="checkout-item-copy">
                <strong>{product.pack.name}</strong>
                <span>{product.selectedColor} · {product.pack.description}</span>
                <span>Qty {item.qty}</span>
              </div>
              <strong>{money(product.pack.price * item.qty)}</strong>
            </div>
          })}
        </div>
        <div className="checkout-totals">
          <div><span>Subtotal</span><strong>{money(subtotal)}</strong></div>
          <div><span>Shipping</span><strong>Free</strong></div>
          <div><span>Discount</span><strong>{money(0)}</strong></div>
          <div className="checkout-grand-total"><span>Total payable</span><strong>{money(subtotal)}</strong></div>
          <p>Product prices shown already reflect any listed offers.</p>
        </div>
        <div className="checkout-payment">
          <h3>Payment method</h3>
          <label className={'checkout-payment-option'+(paymentMethod === 'cash_on_delivery' ? ' selected' : '')} onClick={() => { setPaymentMethod('cash_on_delivery'); setNotice(''); setError('') }}>
            <input type="radio" name="payment" value="cash_on_delivery" checked={paymentMethod === 'cash_on_delivery'} disabled={Boolean(pendingPayment)} onChange={() => { setPaymentMethod('cash_on_delivery'); setNotice(''); setError('') }}/>
            <span><strong>Cash on Delivery</strong><small>Pay when your order arrives</small></span>
          </label>
          <label className={'checkout-payment-option'+(paymentMethod === 'razorpay' ? ' selected' : '')} onClick={() => { setPaymentMethod('razorpay'); setNotice(''); setError('') }}>
            <input type="radio" name="payment" value="razorpay" checked={paymentMethod === 'razorpay'} disabled={Boolean(pendingPayment)} onChange={() => { setPaymentMethod('razorpay'); setNotice(''); setError('') }}/>
            <span>
              <strong>Online payment · Razorpay</strong>
              <small>UPI · Cards · Netbanking · Wallets (availability depends on your account)</small>
            </span>
          </label>
        </div>
      </aside>
    </div>

    {error && <p className="checkout-error" role="alert">{error}</p>}
    {retryWithNewOrder && <button className="secondary-button checkout-new-attempt" type="button" onClick={() => {
      renewOnlineSessionAfterFormChange(signature)
      setRetryWithNewOrder(false)
      setError('A new online payment attempt is ready. Review your details and retry.')
    }}>Start a new online payment attempt</button>}
    {notice && <p className="checkout-payment-notice" role="status">{notice}</p>}
    <div className="checkout-submit-row">
      <p><LockKeyhole size={15}/> {paymentMethod === 'razorpay' ? 'Payment is verified by our server before order confirmation.' : 'Your order is securely submitted. Pay on delivery.'}</p>
      {pendingPayment
        ? <button className="primary-button" type="button" disabled={submitting || !cart.length} onClick={() => void verifyPayment(pendingPayment)}>
          {submitting ? 'Verifying payment…' : <>Retry verification <ArrowRight size={18}/></>}
        </button>
        : <button className="primary-button" type="submit" disabled={submitting || !cart.length}>
          {submitting
            ? (paymentMethod === 'razorpay' ? 'Preparing payment…' : 'Placing order…')
            : paymentMethod === 'razorpay' ? <>Pay online <ArrowRight size={18}/></> : <>Place COD order <ArrowRight size={18}/></>}
        </button>}
    </div>
    <p className="checkout-shipping-note"><Truck size={15}/> Free shipping applied to this order.</p>
  </form>
}
