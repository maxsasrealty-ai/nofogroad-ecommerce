import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowRight, ArrowUpRight, Check, ChevronDown, CircleHelp, CloudFog, Headphones, Menu, Mountain, Package, ShieldCheck, ShoppingBag, Thermometer, Truck, Wind, X } from 'lucide-react'
import { brand, benefits, colors, details, faqs, feedback, images, money, packs, policies, productIds } from './store'
import Accordion from './components/Accordion'
import Cart from './components/Cart'
import Gallery, { Photo } from './components/Gallery'
import Overlay from './components/Overlay'
import CircularCarousel from './components/CircularCarousel'
import Checkout from './components/Checkout'
import OrderConfirmation from './components/OrderConfirmation'
import { getMarketingConsent, initMetaPixel, setMarketingConsent, trackMetaEvent } from './lib/metaPixel'
const nav = [{ label:'Home', href:'#home' },{ label:'Shop', href:'#shop' },{ label:'FAQ', href:'#faq' },{ label:'Contact', href:'#contact' }]
const STORAGE = 'clearstride:cart:v1'
const CHECKOUT_STORAGE = 'clearstride:checkout-request:v1'
const riderCarouselItems = [
  { title:'Cold-weather set', subtitle:'Balaclava + deflectors', alt:'Black balaclava with orange and graphite breath deflectors on a chair' },
  { title:'Winter kit details', subtitle:'Two colours, one layer', alt:'Black balaclava and two breath deflectors arranged on a light sofa' },
  { title:'Orange deflector', subtitle:'Product detail', alt:'Black balaclava with an orange breath deflector on a white surface' },
  { title:'The complete kit', subtitle:'Made for colder rides', alt:'Black balaclava with orange and graphite breath deflectors on a bed' },
  { title:'Balaclava fit', subtitle:'Soft thermal layer', alt:'Black thermal balaclava laid out on a grey sofa' },
  { title:'Everyday setup', subtitle:'A closer look', alt:'Black balaclava photographed on a chair' },
  { title:'Worn fit reference', subtitle:'Orange balaclava', alt:'Rider wearing an orange balaclava and black riding top' },
  { title:'Gear in focus', subtitle:'NoFogRoad product', alt:'Close view of the black balaclava and breath deflectors' },
  { title:'A closer look', subtitle:'Winter riding gear', alt:'Flat lay of a thermal balaclava with orange and graphite deflectors' },
  { title:'Ready for the ride', subtitle:'Layer up', alt:'Balaclava and orange breath deflector arranged together' }
].map((item, index) => ({ ...item, src:`${import.meta.env.BASE_URL}images/img_scroll/${index + 1}.jpg` }))
function loadCart() {
  try {
    const values=JSON.parse(localStorage.getItem(STORAGE)||'[]')
    return Array.isArray(values)?values.filter(v=>v && packs.some(p=>p.id===v.pack) && colors.some(c=>c.id===v.color) && Number.isInteger(v.qty)&&v.qty>0&&v.qty<=99&&v.id===v.pack+':'+v.color):[]
  } catch { return [] }
}
function Brand(){return <a className="brand" href="#home"><span className="brand-icon"><Mountain size={25} strokeWidth={2.5}/></span><span>{brand.name}<small>RIDE CLEAR.</small></span></a>}
function createCheckoutRequestId(){
  return globalThis.crypto?.randomUUID?.() || null
}
function App(){
  const [packId,setPackId]=useState('single')
  const [colorId,setColorId]=useState('orange')
  const [active,setActive]=useState(0)
  const currency='INR'
  const [cart,setCart]=useState(loadCart)
  const [overlay,setOverlay]=useState(null)
  const [checkoutRequestId,setCheckoutRequestId]=useState(null)
  const [confirmation,setConfirmation]=useState(null)
  const [menu,setMenu]=useState(false)
  const [sticky,setSticky]=useState(false)
  const [showReviews,setShowReviews]=useState(false)
  const [tracking,setTracking]=useState('')
  const [trackingResult,setTrackingResult]=useState(false)
  const [slider,setSlider]=useState(50)
  const [consentChoice,setConsentChoice]=useState(()=>getMarketingConsent())
  const [showConsent,setShowConsent]=useState(()=>{
    try { return localStorage.getItem('nofogroad:marketing-consent:v1') === null }
    catch { return true }
  })
  const pageViewTracked=useRef(false)
  const pack=packs.find(p=>p.id===packId)
  const color=colors.find(c=>c.id===colorId)
  const count=useMemo(()=>cart.reduce((sum,i)=>sum+i.qty,0),[cart])
  const closeOverlay=useCallback(()=>setOverlay(null),[])
  useEffect(()=>{ try{localStorage.setItem(STORAGE,JSON.stringify(cart))}catch{} },[cart])
  useEffect(()=>{
    initMetaPixel()
    if (!pageViewTracked.current) {
      pageViewTracked.current=true
      trackMetaEvent('PageView')
    }
  },[])
  useEffect(()=>{
    const handleNavigation=()=>trackMetaEvent('PageView')
    window.addEventListener('hashchange',handleNavigation)
    return ()=>window.removeEventListener('hashchange',handleNavigation)
  },[])
  useEffect(()=>{
    const el=document.querySelector('.purchase-button')
    if (!el) return
    const observer=new IntersectionObserver(([entry])=>setSticky(!entry.isIntersecting && entry.boundingClientRect.top<0),{threshold:0})
    observer.observe(el);return ()=>observer.disconnect()
  },[])
  const choosePack=id=>{
    setPackId(id);setActive(id==='winter'?1:color.image)
    const nextPack=packs.find(p=>p.id===id)
    trackMetaEvent('ViewContent',{
      content_ids:[id==='winter'?productIds.winter:productIds[id==='single'?(colorId==='black'?'singleBlack':'singleOrange'):'singleOrange']],
      content_name:nextPack.name,
      content_type:'product',
      value:nextPack.price,
      currency:'INR',
    })
  }
  const chooseColor=id=>{
    setColorId(id);setActive(colors.find(c=>c.id===id).image)
    const nextPack=packs.find(p=>p.id===packId)
    trackMetaEvent('ViewContent',{
      content_ids:[id==='black'?productIds.singleBlack:productIds.singleOrange],
      content_name:nextPack.name,
      content_type:'product',
      value:nextPack.price,
      currency:'INR',
    })
  }
  const addToCart=()=>{
    const itemColor=packId==='winter'?'orange':colorId,id=packId+':'+itemColor
    clearCheckoutRequest()
    setCart(prev=>{
      const next=prev.some(i=>i.id===id)?prev.map(i=>i.id===id?{...i,qty:Math.min(99,i.qty+1)}:i):[...prev,{id,pack:packId,color:itemColor,qty:1}]
      const added=next.find(i=>i.id===id)
      const productId=packId==='winter'?productIds.winter:(itemColor==='black'?productIds.singleBlack:productIds.singleOrange)
      trackMetaEvent('AddToCart',{
        content_ids:[productId],
        contents:[{id:productId,quantity:1,item_price:pack.price}],
        content_type:'product',
        value:pack.price,
        currency:'INR',
      })
      return next
    })
    setOverlay('cart')
  }
  const changeQty=(id,n)=>{clearCheckoutRequest();setCart(prev=>prev.map(i=>i.id===id?{...i,qty:Math.min(99,i.qty+n)}:i).filter(i=>i.qty>0))}
  const remove=id=>{clearCheckoutRequest();setCart(prev=>prev.filter(i=>i.id!==id))}
  const startCheckout=()=>{
    const signature=JSON.stringify(cart.map(item=>[item.id,item.qty]))
    let requestId=checkoutRequestId
    if(!requestId){
      try{
        const saved=JSON.parse(sessionStorage.getItem(CHECKOUT_STORAGE)||'null')
        requestId=saved?.signature===signature?saved.id:null
      }catch{}
      if(!requestId) requestId=createCheckoutRequestId()
      if(requestId) try{sessionStorage.setItem(CHECKOUT_STORAGE,JSON.stringify({signature,id:requestId}))}catch{}
    }
    setCheckoutRequestId(requestId)
    const items=cart.map(item=>{
      const productPack=packs.find(p=>p.id===item.pack)
      const productId=item.pack==='winter'?productIds.winter:(item.color==='black'?productIds.singleBlack:productIds.singleOrange)
      return {id:productId,quantity:item.qty,item_price:productPack.price}
    })
    trackMetaEvent('InitiateCheckout',{
      content_ids:items.map(item=>item.id),
      contents:items,
      num_items:cart.reduce((sum,item)=>sum+item.qty,0),
      value:cart.reduce((sum,item)=>sum+(packs.find(p=>p.id===item.pack)?.price||0)*item.qty,0),
      currency:'INR',
    })
    setOverlay('checkout')
  }
  function clearCheckoutRequest(){
    setCheckoutRequestId(null)
    try{sessionStorage.removeItem(CHECKOUT_STORAGE)}catch{}
  }
  const completeOrder=(order,orderedCart)=>{
    if (order?.order_id) {
      trackMetaEvent('Purchase',{
        content_ids:orderedCart.map(item=>item.pack==='winter'?productIds.winter:(item.color==='black'?productIds.singleBlack:productIds.singleOrange)),
        content_type:'product',
        value:Number(order.total_amount_paise)/100,
        currency:'INR',
      },`purchase_${order.order_id}`)
    }
    setConfirmation({order,cart:orderedCart})
    setCart([])
    clearCheckoutRequest()
    try{sessionStorage.removeItem('clearstride:payment-details:v1');sessionStorage.removeItem('clearstride:payment-details:v1:pending')}catch{}
    setOverlay('order-confirmation')
  }
  function showTracking(){setTracking('');setTrackingResult(false);setOverlay('track');setMenu(false)}
  return <>
    {showConsent && <div className="consent-banner" role="dialog" aria-label="Marketing consent">
      <p>We use optional analytics to improve our store. You can accept or continue without marketing tracking.</p>
      <div>
        <button className="consent-button consent-secondary" onClick={()=>{setMarketingConsent(false);setConsentChoice(false);setShowConsent(false)}}>Decline</button>
        <button className="consent-button" onClick={()=>{setMarketingConsent(true);setConsentChoice(true);setShowConsent(false);initMetaPixel();trackMetaEvent('PageView')}}>Accept</button>
      </div>
    </div>}
    <div className="announcement-stack">
      <div id="home" className="promo-top"><Wind size={14}/><strong>WINTER RIDING COLLECTION</strong><span className="promo-country">INDIA STORE</span></div>
      <div className="promo-marquee" aria-label="Store highlights"><div className="promo-track"><div className="promo-track-group"><span>WINTER RIDING GEAR</span><i/><span>2-MASK WINTER KIT</span><i/><span>FREE SHIPPING OFFER</span><i/><span>RIDE CLEAR</span><i/></div><div className="promo-track-group" aria-hidden="true"><span>WINTER RIDING GEAR</span><i/><span>2-MASK WINTER KIT</span><i/><span>FREE SHIPPING OFFER</span><i/><span>RIDE CLEAR</span><i/></div></div></div>
      <div className="promo-bottom"><span>NOFOGROAD</span><span className="promo-bottom-dot"/><span>COLD-WEATHER RIDING ESSENTIALS</span></div>
    </div>
    <header className="site-header"><div className="nav-inner">
      <button className="icon-button mobile-toggle" aria-label={menu?'Close navigation':'Open navigation'} aria-expanded={menu} onClick={()=>setMenu(!menu)}>{menu?<X/>:<Menu/>}</button>
      <nav className={'nav-links '+(menu?'open':'')} aria-label="Main navigation">{nav.map(n=><a key={n.href} href={n.href} onClick={()=>setMenu(false)}>{n.label}</a>)}<button onClick={showTracking}>Track your order</button></nav>
      <Brand/>
      <div className="nav-utilities"><div className="currency" aria-label="Currency: Indian rupee"><span className="currency-flag" aria-hidden="true">🇮🇳</span><span>INR</span></div><button className="bag-button" aria-label={'Open cart, '+count+' items'} onClick={()=>setOverlay('cart')}><ShoppingBag size={22}/><span>{count}</span></button></div>
    </div></header>
    <main>
      <section id="shop" className="product-wrap container">
        <div className="breadcrumb"><a href="#home">Home</a><span>/</span><span>Winter gear</span><span>/</span><strong>Breath deflector</strong></div>
        <div className="product-grid">
          <Gallery active={active} setActive={setActive} onZoom={()=>setOverlay('zoom')}/>
          <section className="product-info">
            <div className="product-category"><span className="status-dot"/> WINTER RIDING ESSENTIAL</div>
            <h1>NoFogRoad<br/>Anti-Fog<br/>Riding Mask</h1>
            <p className="product-title">Flexible silicone mask · Orange or graphite</p>
            <div className="pricing"><strong>{money(pack.price,currency)}</strong><del>{money(pack.original,currency)}</del><span className="savings">Save {Math.round((1-pack.price/pack.original)*100)}%</span></div>
            <p className="product-description">A low-profile riding accessory concept designed to guide warm exhaled air away from your helmet visor.</p>
            <ul className="benefit-list">{benefits.map(b=><li key={b}><Check size={17}/>{b}</li>)}</ul>
            <div className="option-heading"><h2>Choose your kit</h2><button className="text-button" onClick={()=>setOverlay('size')}><CircleHelp size={16}/> Fit guide</button></div>
            <div className="pack-grid" role="group" aria-label="Pack selection">{packs.map(p=><button key={p.id} className={'pack-card '+(p.id===pack.id?'selected':'')} aria-pressed={p.id===pack.id} onClick={()=>choosePack(p.id)}><div className="pack-top"><span className="radio-dot"/><span>{p.id==='winter'?'2 MASKS + BALACLAVA':'1 MASK'}</span></div><div className="pack-card-main"><img src={p.id==='winter'?images[1].src:images[color.image].src} alt=""/><span className="pack-card-copy"><strong>{p.name}</strong><small>{p.description}</small></span></div><div className="pack-price"><strong>{money(p.price,currency)}</strong><del>{money(p.original,currency)}</del></div></button>)}</div>
            {packId==='single'?<div className="color-row"><div><strong>Mask colour</strong><span>{color.label}</span></div><div className="swatches" role="group" aria-label="Mask colour">{colors.map(c=><button key={c.id} aria-label={c.label} aria-pressed={c.id===color.id} onClick={()=>chooseColor(c.id)} className={c.id===color.id?'active':''}><span style={{background:c.hex}}>{c.id===color.id&&<Check size={16}/>}</span></button>)}</div></div>:<div className="bundle-note"><div className="bundle-note-heading"><Package size={18}/><strong>Included in the Winter Kit</strong></div><div className="bundle-preview">{[{image:images[2],label:'Orange mask'},{image:images[4],label:'Graphite mask'},{image:images[1],label:'Thermal layer'}].map(item=><div className="bundle-preview-item" key={item.label}><img src={item.image.src} alt=""/><span>{item.label}</span></div>)}</div></div>}
            <button className="primary-button purchase-button" onClick={addToCart}><ShoppingBag size={20}/> Add to bag <span>{money(pack.price,currency)} <ArrowRight size={19}/></span></button>
            <div className="purchase-trust"><div><Truck size={18}/><span>Free shipping</span></div><div><ShieldCheck size={18}/><span>Support included</span></div><div><Package size={18}/><span>Ready to pack</span></div></div>
            <div className="payment-row" aria-label="Example payment options"><span>Payment options</span><div><b>UPI</b><b>VISA</b><b>Mastercard</b></div></div>
            <Accordion items={details} onPolicyOpen={setOverlay}/>
          </section>
        </div>
      </section>
      <section className="feature-strip"><div className="container feature-inner">{[{I:Wind,t:'Downward airflow',s:'Redirects exhaled air'},{I:Thermometer,t:'Winter-ready',s:'Optional thermal layer'},{I:CloudFog,t:'Visibility focused',s:'Check actual fit and conditions'}].map(({I,t,s})=><div key={t}><I size={29} strokeWidth={1.5}/><div><h3>{t}</h3><p>{s}</p></div></div>)}</div></section>
      <section id="how-it-works" className="container how-section section-space">
        <div className="section-heading"><span className="eyebrow">THE DESIGN</span><h2>Your breath, a different direction.</h2><p>Explore the intended airflow and fitting method.</p></div>
        <div className="how-grid"><div className="how-image"><Photo image={images[2]}/><div className="how-image-text"><Wind size={27}/><span>Concept illustration</span></div></div><div className="steps">{[{I:Check,t:'Fit the flexible mask',p:'Position comfortably over the nose and mouth.'},{I:ArrowDown,t:'Direct the breath down',p:'A lower opening is intended to guide exhaled air towards the chin.'},{I:ShieldCheck,t:'Check helmet clearance',p:'Ensure breathing, visibility, ventilation and movement are unrestricted.'}].map(({I,t,p},i)=><div className="step" key={t}><span className="step-icon"><I size={24}/></span><div><span className="step-no">STEP 0{i+1}</span><h3>{t}</h3><p>{p}</p></div></div>)}<a className="inline-link" href="#shop">Explore the kit <ArrowUpRight size={17}/></a></div></div>
      </section>
      <section className="winter-section"><div className="container winter-grid"><Photo image={images[3]} className="winter-photo"/><div className="winter-copy"><span className="eyebrow">THE WINTER KIT</span><h2>From early starts to late rides.</h2><p>Two silicone deflector concepts and a stretch thermal balaclava, in one configurable bundle.</p><ul>{['One orange + one graphite deflector','Thermal head and neck layer','A kit for colder days'].map(v=><li key={v}><Check size={18}/>{v}</li>)}</ul><a href="#shop" className="light-button" onClick={()=>choosePack('winter')}>Shop winter kit <ArrowRight size={19}/></a></div></div></section>
      <section className="container section-space comparison">
        <div className="section-heading"><span className="eyebrow">THE DIFFERENCE</span><h2>Compare the design approaches.</h2><p>Illustrative feature comparison, not a laboratory performance test.</p></div>
        <div className="comparison-grid">
          <div className="compare-demo"><div className="compare-photo"><img className="compare-before-image" src={`${import.meta.env.BASE_URL}images/diff/before.jpg`} alt="Rider wearing a balaclava with fogged glasses"/><img className="compare-after-image" src={`${import.meta.env.BASE_URL}images/diff/after.jpg`} alt="Rider wearing a balaclava and breath deflector with clear glasses" style={{clipPath:`inset(0 ${100-slider}% 0 0)`}}/><div className="compare-line" style={{left:slider+'%'}}><span>↔</span></div><span className="compare-label before">BEFORE</span><span className="compare-label after">AFTER</span><input type="range" min="0" max="100" value={slider} onChange={e=>setSlider(Number(e.target.value))} aria-label="Reveal the before and after images"/></div><p>Drag to compare the supplied fogged and clear-view images.</p></div>
          <div className="comparison-table"><table><thead><tr><th>Feature</th><th>NoFogRoad<br/><small>Concept</small></th><th>Basic<br/>balaclava</th></tr></thead><tbody>{[['Dedicated breath outlet',true,false],['Flexible nose interface',true,false],['Thermal coverage with kit',true,true],['Reusable design',true,true]].map(([label,ours,other])=><tr key={label}><th scope="row">{label}</th><td>{ours?<Check aria-label="Yes"/>:<span aria-label="No">—</span>}</td><td>{other?<Check aria-label="Yes"/>:<span aria-label="No">—</span>}</td></tr>)}</tbody></table><a href="#shop" className="primary-button">Choose a kit <ArrowRight size={19}/></a></div>
        </div>
      </section>
      <section className="rider-carousel-section section-space" aria-labelledby="rider-carousel-title">
        <div className="container">
          <div className="section-heading">
            <span className="eyebrow">GEAR IN REAL LIFE</span>
            <h2 id="rider-carousel-title">Riders who ride fog-free</h2>
            <p>A closer look at the winter kit, materials and ways to wear it.</p>
          </div>
          <div className="rider-carousel-frame">
            <CircularCarousel
              items={riderCarouselItems}
              preset="cylinder"
              intro="rise"
              cardWidth={220}
              aspectRatio={1}
              speed={9}
              autoplay="drift"
              fadeColor="#f5f5f1"
              cornerRadius={10}
              captions
            />
          </div>
        </div>
      </section>
      <section id="faq" className="faq-section section-space"><div className="container faq-grid"><div><span className="eyebrow">NEED TO KNOW</span><h2>Frequently asked questions.</h2><p>Everything you need to know before choosing your kit.</p><a href="#contact" className="inline-link">Get in touch <ArrowUpRight size={17}/></a></div><Accordion items={faqs}/></div></section>
      <section id="reviews" className="container section-space"><div className="reviews-head"><div><span className="eyebrow">RIDER FEEDBACK</span><h2>Rider reviews</h2><p className="review-disclaimer" role="note">Illustrative reviews for frontend preview, not actual customer testimonials.</p></div><span className="sample-tag">Preview content</span></div><div className="review-grid">{feedback.slice(0,showReviews?feedback.length:3).map(r=><article className="review-card" key={r.name}><div className="review-card-top"><div className="review-rating" role="img" aria-label={`${r.rating} out of 5 stars`}>{Array.from({length:5},(_,index)=><span key={index} className={index<r.rating?'filled':''}>★</span>)}</div><span className="review-label">Preview</span></div><p className="review-quote">{r.text}</p><strong>{r.name}<span> · {r.location}</span></strong></article>)}</div><button className="secondary-button more-reviews" onClick={()=>setShowReviews(!showReviews)}>{showReviews?'Show less':'Show all 12 reviews'} <ChevronDown size={17} style={{transform:showReviews?'rotate(180deg)':undefined}}/></button></section>
      <section className="support-band"><div className="container support-inner"><Headphones size={40} strokeWidth={1.5}/><div><h2>Have a question about your gear?</h2><p>Contact details, order tracking and store policies are ready to configure.</p></div><button className="secondary-button" onClick={()=>setOverlay('contact')}>Contact support <ArrowRight size={16}/></button></div></section>
    </main>
    <footer id="contact" className="footer"><div className="container footer-grid"><div><Brand/><p>Purposeful essentials for the everyday rider.</p><p className="footer-demo">Frontend preview · Indian market configuration</p></div><div><h3>Explore</h3>{nav.slice(0,3).map(n=><a key={n.href} href={n.href}>{n.label}</a>)}<button onClick={showTracking}>Track your order</button></div><div><h3>Store policies</h3>{Object.keys(policies).map(key=><button key={key} onClick={()=>setOverlay(key)}>{key}</button>)}</div><div><h3>Support</h3><button onClick={()=>setOverlay('contact')}>Contact us</button><button onClick={()=>setOverlay('size')}>Fit guide</button><a href="#reviews">Reviews</a></div></div><div className="container footer-bottom"><span>© {new Date().getFullYear()} {brand.name}</span><span>India · {currency}</span></div></footer>
    {sticky && <div className="sticky-purchase"><div><strong>{pack.name}</strong><span>{packId==='single'?color.label:'2 masks + balaclava'} · {money(pack.price,currency)}</span></div><button className="primary-button" onClick={addToCart}>Add to bag <ArrowRight size={18}/></button></div>}
    {overlay==='cart' && <Cart cart={cart} currency={currency} changeQty={changeQty} remove={remove} onClose={closeOverlay} onCheckout={startCheckout}/>}
    {overlay==='zoom' && <Overlay title={images[active].caption} onClose={closeOverlay}><Photo image={images[active]} className="zoom-photo"/></Overlay>}
    {overlay==='size' && <Overlay title="Fit guide" onClose={closeOverlay}><div className="modal-body"><p>The final size chart must be confirmed against supplier-provided measurements. Replace the sample chart before launch.</p><table className="fit-table"><thead><tr><th>Measurement</th><th>Supplier dimensions</th></tr></thead><tbody>{['Nose bridge to chin','Width across cheeks','Balaclava circumference'].map(x=><tr key={x}><td>{x}</td><td>To be confirmed</td></tr>)}</tbody></table><p>Check helmet fit and ensure no restriction of breathing or visibility.</p></div></Overlay>}
    {overlay==='track' && <Overlay title="Track your order" onClose={closeOverlay}><form className="modal-body form-stack" onSubmit={e=>{e.preventDefault();setTrackingResult(true)}}><label htmlFor="order-ref">Order reference</label><input id="order-ref" value={tracking} onChange={e=>{setTracking(e.target.value);setTrackingResult(false)}} required placeholder="Enter sample order number"/><button className="primary-button">Find order <ArrowRight size={18}/></button>{trackingResult&&<p role="status" className="form-notice">Tracking is not connected to a backend. No request was sent.</p>}</form></Overlay>}
    {overlay==='checkout' && <Overlay title="Checkout" onClose={closeOverlay} className="checkout-modal"><Checkout cart={cart} idempotencyKey={checkoutRequestId} onSuccess={completeOrder}/></Overlay>}
    {overlay==='order-confirmation' && confirmation && <Overlay title="Order confirmation" onClose={closeOverlay} className="confirmation-modal"><OrderConfirmation confirmation={confirmation} onClose={closeOverlay}/></Overlay>}
    {overlay==='contact' && <Overlay title="Contact support" onClose={closeOverlay}><div className="modal-body"><p>Add your real support email, phone number and business information in <code>src/store.js</code>. The sample address is not monitored.</p><p><strong>Sample email:</strong> {brand.email}</p><button className="secondary-button" onClick={closeOverlay}>Close</button></div></Overlay>}
    {Object.hasOwn(policies,overlay) && <Overlay title={overlay} onClose={closeOverlay}><div className="modal-body"><p>{policies[overlay]}</p></div></Overlay>}
  </>
}
export default App
