import Inventory from './Inventory.jsx'
import SkuReport from './SkuReport.jsx'
import ProductManager from './ProductManager.jsx'
import { useEffect, useState } from 'react'
import {
  Check, ChevronLeft, ChevronRight, CircleAlert, CircleCheck,
  Clock3, IndianRupee, LogOut, Package, Search, ShieldCheck, Truck, X,
} from 'lucide-react'
import { supabase } from '../core/supabase.js'
import './AdminDashboard.css'

const ORDER_STATUSES = [
  'pending_confirmation', 'confirmed', 'processing', 'packed',
  'shipped', 'delivered', 'cancelled', 'returned',
]
const PAYMENT_STATUSES = ['unpaid', 'pending', 'paid', 'failed', 'refunded']
const PAGE_SIZE = 50

function label(value) {
  return String(value || '').replaceAll('_', ' ').replace(/\b\w/g, character => character.toUpperCase())
}

function money(paise) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format((Number(paise) || 0) / 100)
}

function dateTime(value) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

function errorMessage(error) {
  if (error?.code === '42501') return 'This account is not authorized to access the admin dashboard.'
  return 'The request could not be completed. Check your connection and try again.'
}

function Status({ value }) {
  return <span className={'admin-status admin-status--' + String(value || '').replaceAll('_', '-')}>{label(value)}</span>
}

function Login({ onLogin, busy, error, configured }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')

  const staging = import.meta.env.VITE_SUPABASE_URL === 'https://rcieukxsuwrldhrbyiwd.supabase.co'
  const [signup,setSignup] = useState(false)
  const [message,setMessage] = useState('')
  const [sending,setSending] = useState(false)

  async function submit(event) {
    event.preventDefault()
    if (!signup || !staging) return onLogin(email.trim(), password)
    setSending(true)
    try {
      const {error} = await supabase.auth.signUp({email:email.trim(),password})
      if (error) { setMessage(error.message); return }
      setMessage('Check your email, confirm and return to this page to sign in. Only the nominated account receives admin access.')
      setPassword('')
      setSignup(false)
    } catch { setMessage('Check your connection and retry.') }
    finally { setSending(false) }
  }

  return <main className="admin-login-page">
    <section className="admin-login-card">
      <a className="admin-brand" href="/" aria-label="NoFogRoad home">NOFOG<span>ROAD</span></a>
      <div className="admin-login-icon"><ShieldCheck size={23}/></div>
      <h1>{staging?'Staging admin':'Admin sign in'}</h1>
      <p>Sign in with an authorized account to manage store orders.</p>
      {!configured
        ? <div className="admin-alert" role="alert">Admin sign in is unavailable because Supabase is not configured.</div>
        : <form onSubmit={submit}>
          <label className="admin-field">
            <span>Email address</span>
            <input type="email" name="email" autoComplete="username" required maxLength={254} value={email} onChange={event => setEmail(event.target.value)} disabled={busy}/>
          </label>
          <label className="admin-field">
            <span>Password</span>
            <input type="password" name="password" minLength={signup?12:undefined} autoComplete={signup?'new-password':'current-password'} required value={password} onChange={event => setPassword(event.target.value)} disabled={busy}/>
          </label>
          {error && <div className="admin-alert" role="alert">{error}</div>}
          <button className="admin-primary-button admin-login-button" type="submit" disabled={busy || sending}>
            {signup ? 'Create staging account' : busy ? 'Signing in…' : 'Sign in'}
          </button>
          {staging && <button type="button" disabled={busy || sending} onClick={()=>{setSignup(!signup);setMessage('');setPassword('')}}>
            {signup?'Back to sign in':'First time? Set up staging login'}
          </button>}
          {signup && <p>Use a unique staging password of at least 12 characters.</p>}
          {message && <p role="status">{message}</p>}
        </form>}
      <a className="admin-back-link" href="/">Back to storefront</a>
    </section>
  </main>
}

function OrderDetails({ orderId, onClose, onChanged }) {
  const [details, setDetails] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState('')
  const [courier, setCourier] = useState('')
  const [tracking, setTracking] = useState('')

  useEffect(() => {
    let active = true
    supabase.rpc('admin_order_details', { p_order_id: orderId }).then(({ data, error: requestError }) => {
      if (!active) return
      if (requestError) {
        setError(errorMessage(requestError))
      } else {
        setDetails(data)
        setStatus(data.order.order_status)
        setCourier(data.order.courier_name || '')
        setTracking(data.order.tracking_number || '')
      }
      setLoading(false)
    }).catch(() => {
      if (active) {
        setError('Could not load order details. Check your connection and try again.')
        setLoading(false)
      }
    })
    return () => { active = false }
  }, [orderId])

  async function saveFulfillment(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      const { data, error: requestError } = await supabase.rpc('admin_update_order_fulfillment', {
        p_order_id: orderId,
        p_order_status: status,
        p_courier_name: courier,
        p_tracking_number: tracking,
      })
      if (requestError) {
        setError(requestError.code === '22023'
          ? 'That status change is not allowed. Refresh the order and try a valid next step.'
          : errorMessage(requestError))
      } else {
        setDetails(current => ({
          ...current,
          order: { ...current.order, ...data },
        }))
        onChanged()
      }
    } catch {
      setError('Could not save fulfilment details. Check your connection and try again.')
    } finally {
      setSaving(false)
    }
  }

  useEffect(() => {
    function onKeyDown(event) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return <div className="admin-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
    <section className="admin-detail-panel" role="dialog" aria-modal="true" aria-labelledby="admin-detail-title">
      <header className="admin-detail-header">
        <div>
          <p>Order details</p>
          <h2 id="admin-detail-title">{details?.order.order_number || 'Order'}</h2>
        </div>
        <button className="admin-icon-button" type="button" onClick={onClose} aria-label="Close order details"><X size={20}/></button>
      </header>
      {loading
        ? <div className="admin-loading"><span className="admin-spinner"/>Loading order details…</div>
        : error && !details
          ? <div className="admin-alert admin-detail-alert" role="alert">{error}</div>
          : details && <>
            <div className="admin-detail-content">
              <section className="admin-detail-section">
                <h3>Customer</h3>
                <p><strong>{details.order.customer_name}</strong></p>
                <p>{details.order.customer_email}</p>
                <p>{details.order.customer_phone}</p>
              </section>
              <section className="admin-detail-section">
                <h3>Shipping address</h3>
                <p>{details.order.address_line_1}, {details.order.address_line_2}</p>
                {details.order.landmark && <p>{details.order.landmark}</p>}
                <p>{details.order.city}, {details.order.state} {details.order.pincode}</p>
                <p>{details.order.country}</p>
              </section>
              <section className="admin-detail-section">
                <h3>Items</h3>
                <div className="admin-items">
                  {details.items.map(item => <div className="admin-item-row" key={item.id}>
                    <div><strong>{item.product_name}</strong><span>{item.product_variant} · {item.product_color} · Qty {item.quantity}</span></div>
                    <span>{money(item.total_price_paise)}</span>
                  </div>)}
                </div>
              </section>
              <section className="admin-detail-section admin-price-breakdown">
                <div><span>Subtotal</span><strong>{money(details.order.subtotal_paise)}</strong></div>
                <div><span>Shipping</span><strong>{money(details.order.shipping_fee_paise)}</strong></div>
                <div><span>Discount</span><strong>−{money(details.order.discount_paise)}</strong></div>
                <div className="admin-total"><span>Total payable</span><strong>{money(details.order.total_amount_paise)}</strong></div>
              </section>
              <section className="admin-detail-section admin-payment-details">
                <h3>Payment</h3>
                <p>{details.order.payment_method === 'razorpay' ? 'Razorpay' : 'Cash on Delivery'} · <Status value={details.order.payment_status}/></p>
                {details.order.payment_environment && <p>Environment: {label(details.order.payment_environment)}</p>}
                {details.order.razorpay_order_id && <p>Razorpay order ID: <code>{details.order.razorpay_order_id}</code></p>}
                {details.order.razorpay_payment_id && <p>Razorpay payment ID: <code>{details.order.razorpay_payment_id}</code></p>}
              </section>
              <section className="admin-detail-section">
                <h3>Created</h3>
                <p>{dateTime(details.order.created_at)}</p>
              </section>
              <form className="admin-fulfillment-form" onSubmit={saveFulfillment}>
                <h3>Fulfilment</h3>
                <label className="admin-field">
                  <span>Order status</span>
                  <select value={status} onChange={event => setStatus(event.target.value)} disabled={saving}>
                    {ORDER_STATUSES.map(value => <option value={value} key={value}>{label(value)}</option>)}
                  </select>
                </label>
                <label className="admin-field">
                  <span>Courier name</span>
                  <input value={courier} onChange={event => setCourier(event.target.value)} maxLength={120} disabled={saving}/>
                </label>
                <label className="admin-field">
                  <span>Tracking number</span>
                  <input value={tracking} onChange={event => setTracking(event.target.value)} maxLength={120} disabled={saving}/>
                </label>
                <p className="admin-form-hint">Payment status, payment IDs and order totals are read-only.</p>
                {error && <div className="admin-alert" role="alert">{error}</div>}
                <button className="admin-primary-button" type="submit" disabled={saving}>
                  {saving ? 'Saving…' : <><Check size={16}/> Save fulfilment</>}
                </button>
              </form>
            </div>
          </>}
    </section>
  </div>
}

export default function AdminDashboard() {
  const [newProduct,setNewProduct] = useState(false)
  const [sku,setSku] = useState('')
  const [user, setUser] = useState(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [access, setAccess] = useState('checking')
  const [loginBusy, setLoginBusy] = useState(false)
  const [loginError, setLoginError] = useState('')
  const [summary, setSummary] = useState(null)
  const [summaryError, setSummaryError] = useState('')
  const [section, setSection] = useState('dashboard')
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [paymentStatus, setPaymentStatus] = useState('')
  const [orderStatus, setOrderStatus] = useState('')
  const [environment, setEnvironment] = useState('')
  const [page, setPage] = useState(0)
  const [listState, setListState] = useState({ orders: [], totalCount: 0 })
  const [listLoading, setListLoading] = useState(false)
  const [listError, setListError] = useState('')
  const [selectedOrderId, setSelectedOrderId] = useState(null)
  const [refreshVersion, setRefreshVersion] = useState(0)

  useEffect(() => {
    if (!supabase) {
      setAuthLoading(false)
      setAccess('unconfigured')
      return
    }
    let active = true
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user || null)
      if (!session) {
        setAccess('signed_out')
        setSummary(null)
      }
    })
    supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return
      setUser(data?.session?.user || null)
      setAuthLoading(false)
      if (error) {
        setLoginError('Could not restore your sign-in session. Please sign in again.')
      }
    }).catch(() => {
      if (active) {
        setAuthLoading(false)
        setLoginError('Could not restore your sign-in session. Please sign in again.')
      }
    })
    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (!user || !supabase) {
      if (!user && access !== 'unconfigured') setAccess('signed_out')
      return
    }
    let active = true
    setAccess(current => current === 'authorized' ? current : 'checking')
    supabase.rpc('admin_dashboard_summary').then(({ data, error }) => {
      if (!active) return
      if (error) {
        setAccess(error.code === '42501' ? 'denied' : 'error')
        setSummaryError(errorMessage(error))
      } else {
        setSummary(data)
        setAccess('authorized')
        setSummaryError('')
      }
    }).catch(() => {
      if (active) {
        setAccess('error')
        setSummaryError('Could not verify admin access. Try again.')
      }
    })
    return () => { active = false }
  }, [user, refreshVersion])

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), 250)
    return () => clearTimeout(timer)
  }, [searchInput])

  useEffect(() => {
    if (access !== 'authorized' || section !== 'orders' || !supabase) return
    let active = true
    setListLoading(true)
    setListError('')
    supabase.rpc(sku ? 'admin_orders_by_sku' : 'admin_list_orders', {
      ...(sku ? {p_sku:sku} : {}),
      p_search: search,
      p_payment_status: paymentStatus || null,
      p_order_status: orderStatus || null,
      p_environment: environment || null,
      p_limit: PAGE_SIZE,
      p_offset: page * PAGE_SIZE,
    }).then(({ data, error }) => {
      if (!active) return
      if (error) {
        setListError(errorMessage(error))
      } else {
        setListState({ orders: data.orders || [], totalCount: Number(data.total_count) || 0 })
      }
      setListLoading(false)
    }).catch(() => {
      if (active) {
        setListError('Could not load orders. Check your connection and retry.')
        setListLoading(false)
      }
    })
    return () => { active = false }
  }, [sku, access, section, search, paymentStatus, orderStatus, environment, page, refreshVersion])

  async function login(email, password) {
    if (!supabase) return
    setLoginBusy(true)
    setLoginError('')
    try {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password })
      if (error) {
        setLoginError('Sign-in failed. Check your credentials or contact the account administrator.')
      } else {
        setUser(data.user)
      }
    } catch {
      setLoginError('Could not sign in. Check your connection and try again.')
    } finally {
      setLoginBusy(false)
    }
  }

  async function logout() {
    try {
      const { error } = await supabase.auth.signOut()
      if (error) {
        setLoginError('Could not sign out. Please try again.')
        return
      }
    } catch {
      setLoginError('Could not sign out. Please try again.')
      return
    }
    setUser(null)
    setAccess('signed_out')
    setSummary(null)
    setSection('dashboard')
    setSelectedOrderId(null)
  }

  const pageCount = Math.ceil(listState.totalCount / PAGE_SIZE)
  if (authLoading || (user && access === 'checking')) {
    return <main className="admin-login-page"><div className="admin-loading"><span className="admin-spinner"/>Checking admin access…</div></main>
  }

  if (!user || access === 'signed_out' || access === 'unconfigured') {
    return <Login onLogin={login} busy={loginBusy} error={loginError} configured={Boolean(supabase)}/>
  }

  if (access === 'denied' || access === 'error') {
    return <main className="admin-login-page">
      <section className="admin-login-card admin-access-card">
        <div className="admin-login-icon"><CircleAlert size={23}/></div>
        <h1>{access === 'denied' ? 'Access not authorized' : 'Dashboard unavailable'}</h1>
        <p>{access === 'denied' ? 'This account is not on the active admin allowlist.' : summaryError}</p>
        <button className="admin-primary-button admin-login-button" onClick={() => setRefreshVersion(value => value + 1)}>Try again</button>
        <button className="admin-text-button" onClick={() => void logout()}>Sign out</button>
      </section>
    </main>
  }

  function resetPage() {
    setPage(0)
  }

  function changedOrder() {
    setRefreshVersion(value => value + 1)
  }

  return <div className="admin-app">
    <header className="admin-header">
      <a className="admin-brand" href="/" aria-label="NoFogRoad storefront">NOFOG<span>ROAD</span></a>
      <nav className="admin-nav" aria-label="Admin navigation">
        <button className={section === 'inventory' ? 'active' : ''} onClick={() => setSection('inventory')}>Inventory</button>
        <button className={section === 'products' ? 'active' : ''} onClick={() => { setNewProduct(false); setSection('products') }}>Products</button>
        <button className={section === 'dashboard' ? 'active' : ''} onClick={() => setSection('dashboard')}><Package size={17}/> Dashboard</button>
        <button className={section === 'orders' ? 'active' : ''} onClick={() => setSection('orders')}><Truck size={17}/> Orders</button>
      </nav>
      <div className="admin-user-actions">
        <span title={user.email}>{user.email}</span>
        <button className="admin-logout-button" onClick={() => void logout()}><LogOut size={16}/> Logout</button>
      </div>
    </header>

    <main className="admin-main">
      {section === 'inventory' ? <Inventory key={refreshVersion} openOrder={setSelectedOrderId}/> : section === 'products' ? <ProductManager startNew={newProduct} onStarted={()=>setNewProduct(false)}/> : section === 'dashboard'
        ? <section>
          <div className="admin-page-heading">
            <div><p className="admin-eyebrow">STORE ADMINISTRATION</p><h1>Dashboard</h1><p>Order activity at a glance.</p></div>
            <button className="admin-primary-button" onClick={() => setSection('orders')}>View orders <ChevronRight size={17}/></button>
          </div>
          <div className="store-tools">
            <div>
              <small>PRODUCT PAGES</small>
              <h2>Launch a product</h2>
              <p>Set pricing, add photos and variants, then preview before publishing.</p>
              <button className="admin-primary-button" onClick={()=>{setNewProduct(true);setSection('products')}}>+ New product</button>
              <button className="admin-text-button" onClick={()=>setSection('products')}>Manage pages</button>
            </div>
            <div>
              <small>INVENTORY</small>
              <h2>Stock &amp; payment review</h2>
              <p>Check available units, reserved stock and orders that need attention.</p>
              <button className="admin-secondary-button" onClick={()=>setSection('inventory')}>Manage inventory</button>
            </div>
          </div>
          {summaryError && <div className="admin-alert" role="alert">{summaryError}</div>}
          {!summary
            ? <div className="admin-loading"><span className="admin-spinner"/>Loading dashboard…</div>
            : <div className="admin-summary-grid">
              <article className="admin-summary-card"><span className="admin-summary-icon"><Package size={20}/></span><span>Total Orders</span><strong>{Number(summary.total_orders || 0).toLocaleString('en-IN')}</strong></article>
              <article className="admin-summary-card"><span className="admin-summary-icon"><Clock3 size={20}/></span><span>Pending Orders</span><strong>{Number(summary.pending_orders || 0).toLocaleString('en-IN')}</strong></article>
              <article className="admin-summary-card"><span className="admin-summary-icon"><CircleCheck size={20}/></span><span>Confirmed Orders</span><strong>{Number(summary.confirmed_orders || 0).toLocaleString('en-IN')}</strong></article>
              <article className="admin-summary-card"><span className="admin-summary-icon"><IndianRupee size={20}/></span><span>Total Paid Revenue</span><strong>{money(summary.paid_revenue_paise)}</strong><small>Test online payments excluded</small></article>
            </div>}
        </section>
        : <section>
          <div className="admin-page-heading">
            <div><p className="admin-eyebrow">STORE ADMINISTRATION</p><h1>Orders</h1><p>Search orders and update fulfilment details.</p></div>
            <button className="admin-secondary-button" onClick={() => setRefreshVersion(value => value + 1)}>Refresh</button>
          </div>
          <SkuReport key={refreshVersion} sku={sku} onChange={value=>{setSku(value);resetPage()}}/>
          <div className="admin-order-tools">
            <label className="admin-search"><Search size={18}/><input aria-label="Search order number, customer or phone" placeholder="Search order, customer or phone" value={searchInput} onChange={event => { setSearchInput(event.target.value); resetPage() }}/></label>
            <label className="admin-filter"><span>Payment</span><select value={paymentStatus} onChange={event => { setPaymentStatus(event.target.value); resetPage() }}><option value="">All statuses</option>{PAYMENT_STATUSES.map(value => <option key={value} value={value}>{label(value)}</option>)}</select></label>
            <label className="admin-filter"><span>Order</span><select value={orderStatus} onChange={event => { setOrderStatus(event.target.value); resetPage() }}><option value="">All statuses</option>{ORDER_STATUSES.map(value => <option key={value} value={value}>{label(value)}</option>)}</select></label>
            <label className="admin-filter"><span>Payment environment</span><select value={environment} onChange={event => { setEnvironment(event.target.value); resetPage() }}><option value="">All</option><option value="test">Test</option><option value="live">Live</option></select></label>
          </div>
          {listError && <div className="admin-alert" role="alert">{listError}<button onClick={() => setRefreshVersion(value => value + 1)}>Retry</button></div>}
          <div className="admin-table-wrap">
            <table className="admin-orders-table">
              <thead><tr><th>Order</th><th>Customer</th><th>Phone</th><th>Date</th><th>Total</th><th>Payment</th><th>Payment status</th><th>Order status</th><th></th></tr></thead>
              <tbody>
                {listLoading
                  ? <tr><td colSpan="9"><div className="admin-loading"><span className="admin-spinner"/>Loading orders…</div></td></tr>
                  : listState.orders.map(order => <tr key={order.id}>
                    <td><strong>{order.order_number}</strong></td>
                    <td>{order.customer_name}</td>
                    <td>{order.customer_phone}</td>
                    <td>{dateTime(order.created_at)}</td>
                    <td>{money(order.total_amount_paise)}</td>
                    <td><span>{order.payment_method === 'razorpay' ? 'Razorpay' : 'COD'}</span>{order.payment_environment && <small className="admin-environment">{label(order.payment_environment)}</small>}</td>
                    <td><Status value={order.payment_status}/></td>
                    <td><Status value={order.order_status}/></td>
                    <td><button className="admin-view-button" onClick={() => setSelectedOrderId(order.id)}>View details</button></td>
                  </tr>)}
                {!listLoading && !listError && listState.orders.length === 0 && <tr><td colSpan="9"><div className="admin-empty"><Package size={25}/><strong>No orders found</strong><span>Try changing the search or filters.</span></div></td></tr>}
              </tbody>
            </table>
          </div>
          <footer className="admin-pagination">
            <span>{listState.totalCount ? `${page * PAGE_SIZE + 1}–${Math.min((page + 1) * PAGE_SIZE, listState.totalCount)} of ${listState.totalCount} orders` : '0 orders'}</span>
            <div>
              <button className="admin-secondary-button" onClick={() => setPage(value => Math.max(0, value - 1))} disabled={page === 0 || listLoading}><ChevronLeft size={16}/> Previous</button>
              <button className="admin-secondary-button" onClick={() => setPage(value => value + 1)} disabled={page + 1 >= pageCount || listLoading}>Next <ChevronRight size={16}/></button>
            </div>
          </footer>
        </section>}
    </main>
    {selectedOrderId && <OrderDetails key={selectedOrderId} orderId={selectedOrderId} onClose={() => setSelectedOrderId(null)} onChanged={changedOrder}/>}
  </div>
}
