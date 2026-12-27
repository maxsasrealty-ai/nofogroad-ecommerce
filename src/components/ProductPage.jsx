import { useCallback, useEffect, useState } from 'react'
import { brand, money } from '../store'
import { supabase } from '../lib/supabase'
import { pageItem } from '../lib/productPage'
import { setMarketingConsent, trackMetaEvent } from '../lib/metaPixel'
import Overlay from './Overlay'
import Checkout from './Checkout'
import OrderConfirmation from './OrderConfirmation'
import './productPages.css'

export function ProductLayout({ product, template, onBuy }) {
  const soldOut = product.stock_quantity === 0
  return <section className={'product-layout ' + template}>
    <img alt={product.name} src={product.image_url}/>
    <div>
      <small>{brand.name} / {product.variant}</small>
      <h1>{product.name}</h1>
      <strong>{money(product.price_paise / 100)}</strong>
      <p>{product.description}</p>
      <p>{product.color}</p>
      <button className="primary-button" disabled={!onBuy || soldOut} onClick={onBuy}>
        {soldOut ? 'Sold out' : 'Buy now'}
      </button>
      <a href={'mailto:' + brand.email}>Contact support</a>
    </div>
  </section>
}

export default function ProductPage({ slug }) {
  const [page, setPage] = useState(null)
  const [message, setMessage] = useState('Loading product…')
  const [request, setRequest] = useState(null)
  const [confirmation, setConfirmation] = useState(null)
  const [ask, setAsk] = useState(() => {
    try { return localStorage.getItem('nofogroad:marketing-consent:v1') === null }
    catch { return true }
  })
  const close = useCallback(() => { setRequest(null); setConfirmation(null) }, [])

  useEffect(() => {
    let active = true
    async function load() {
      document.title = brand.name
      if (!slug || !supabase) { setMessage('Product unavailable.'); return }
      const { data, error } = await supabase.from('product_pages')
        .select('template,products!inner(id,name,description,variant,color,price_paise,image_url,stock_quantity)')
        .eq('slug', slug).maybeSingle()
      if (!active) return
      if (error || !data) {
        setMessage(error ? 'Unable to load product. Please refresh.' : 'Product unavailable.')
        return
      }
      const product = data.products
      document.title = product.name + ' | ' + brand.name
      document.querySelector('meta[name="description"]').content = product.description.slice(0,160)
      setPage(data)
      trackMetaEvent('PageView')
      trackMetaEvent('ViewContent', { content_ids:[product.id], content_type:'product',
        value:product.price_paise / 100, currency:'INR' })
    }
    load()
    return () => { active = false }
  }, [slug])

  if (!page) return <main className="container section-space" role="status">{message} <a href="/">Home</a></main>
  const product = page.products
  const cart = [pageItem(product, 1)]
  const event = { content_ids:[product.id], content_type:'product', currency:'INR' }
  function buy() {
    setRequest(crypto.randomUUID())
    trackMetaEvent('InitiateCheckout', { ...event, num_items:1, value:product.price_paise / 100 })
  }
  function complete(order, items) {
    if (!order?.order_id) return
    setRequest(null)
    setConfirmation({ order, cart:items })
    try {
      for (const key of ['checkout-request', 'payment-details']) {
        sessionStorage.removeItem('clearstride:' + key + ':v1:' + slug)
      }
      sessionStorage.removeItem('clearstride:payment-details:v1:' + slug + ':pending')
    } catch {}
    trackMetaEvent('Purchase', { ...event, value:Number(order.total_amount_paise)/100 }, 'purchase_' + order.order_id)
  }
  return <main>
    <ProductLayout product={product} template={page.template} onBuy={buy}/>
    {ask && <div className="consent-banner" role="dialog" aria-label="Marketing consent">
      <p>Allow optional marketing analytics?</p>
      <div>
        <button className="consent-button consent-secondary" onClick={() => { setMarketingConsent(false); setAsk(false) }}>Decline</button>
        <button className="consent-button" onClick={() => {
          setMarketingConsent(true); setAsk(false); trackMetaEvent('PageView')
          trackMetaEvent('ViewContent', { ...event, value:product.price_paise / 100 })
        }}>Accept</button>
      </div>
    </div>}
    {request && <Overlay title="Checkout" onClose={close} className="checkout-modal">
      <Checkout cart={cart} idempotencyKey={request} onSuccess={complete}/>
    </Overlay>}
    {confirmation && <Overlay title="Order confirmation" onClose={close} className="confirmation-modal">
      <OrderConfirmation confirmation={confirmation} onClose={close}/>
    </Overlay>}
  </main>
}
