import { designOf,theme } from '../../lib/design'
import { useCallback, useEffect, useState } from 'react'
import { brand } from '../../core/store.js'
import { supabase } from '../../core/supabase.js'
import { pageItem, chooseLayout } from '../../lib/productPage'
import { getMarketingConsent, setMarketingConsent, trackMetaEvent } from '../../core/tracking/metaPixel.js'
import Overlay from '../../shared/Overlay.jsx'
import Checkout from '../../core/checkout/Checkout.jsx'
import OrderConfirmation from '../../core/checkout/OrderConfirmation.jsx'
import './productPages.css'

import { ProductLayout } from './templates.jsx'

function record(page, click=false) {
  if (!page.challenger || !getMarketingConsent() || (click && page.clicked)) return
  if (click) page.clicked = true
  void supabase.rpc('layout_event', {
    p_slug:page.slug, p_revision:page.revision, p_layout:page.layout, p_click:click,
  }).then(() => {})
}

export default function ProductPage({ slug }) {
  const [page, setPage] = useState(null)
  const [qty,setQty]=useState(1)
  const [selected, select] = useState(null)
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
        .select('slug,revision,template,challenger,sections,page_options(position,products(id,name,description,variant,color,price_paise,image_url,stock_quantity)),products!inner(id,name,description,variant,color,price_paise,image_url,stock_quantity)')
        .eq('slug', slug).maybeSingle()
      if (!active) return
      if (error || !data) {
        setMessage(error ? 'Unable to load product. Please refresh.' : 'Product unavailable.')
        return
      }
      const product = data.products
      document.title = product.name + ' | ' + brand.name
      document.querySelector('meta[name="description"]').content = product.description.slice(0,160)
      data.layout = chooseLayout(data,slug)
      data.options = [product,...(data.page_options || []).sort((a,b)=>a.position-b.position).map(x=>x.products).filter(Boolean)]
      setPage(data)
      record(data)
      trackMetaEvent('PageView')
      trackMetaEvent('ViewContent', { content_ids:[product.id], content_type:'product',
        value:product.price_paise / 100, currency:'INR' })
    }
    load()
    return () => { active = false }
  }, [slug])

  if (!page) return <main className="container section-space" role="status">{message} <a href="/">Home</a></main>
  const product = selected || page.products
  const cart = [pageItem(product, qty)]
  const event = { content_ids:[product.id], content_type:'product', currency:'INR' }
  function chooseVariant(next) {
    select(next)
    trackMetaEvent('ViewContent', { ...event, content_ids:[next.id], value:next.price_paise/100 })
  }
  function buy(quantity=1) {
    setQty(quantity)
    record(page,true)
    setRequest(crypto.randomUUID())
    trackMetaEvent('InitiateCheckout', { ...event, num_items:quantity, value:quantity*product.price_paise / 100 })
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
  return <main style={theme(designOf(page.sections))}>
    <ProductLayout product={product} template={page.layout} options={page.options} onSelect={chooseVariant} sections={page.sections} onBuy={buy}/>
    {ask && <div className="consent-banner" role="dialog" aria-label="Marketing consent">
      <p>Allow optional marketing analytics?</p>
      <div>
        <button className="consent-button consent-secondary" onClick={() => { setMarketingConsent(false); setAsk(false) }}>Decline</button>
        <button className="consent-button" onClick={() => {
          setMarketingConsent(true); record(page); setAsk(false); trackMetaEvent('PageView')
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
