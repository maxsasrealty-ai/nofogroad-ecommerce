import { useState } from 'react'
import { ArrowRight, Check, Mountain, Package, ShoppingBag, Truck, Headphones } from 'lucide-react'
import { brand, money } from '../../core/store'
import Gallery, { Photo } from '../nofogroad/Gallery'
import Accordion from '../nofogroad/Accordion'
import Overlay from '../../shared/Overlay'
import './classic.css'

export default function Classic({product,options,onSelect,onBuy,design:d,children}) {
  const [photo,setPhoto]=useState(0)
  const [modal,setModal]=useState('')
  const [qty,setQty]=useState(1)
  const images=[product.image_url,...d.gallery].filter(Boolean).map((src,i)=>({
    src,alt:product.name+' · '+(i+1),caption:i?'Detail '+(i+1):product.name
  }))
  const active=Math.min(photo,images.length-1)
  const price=product.price_paise/100
  const features=d.features.split('\n').map(s=>s.trim()).filter(Boolean)
  const highlights=features.length?features:[d.category,product.name]
  const sizes=[...new Set(options.map(v=>v.variant))]
  const colors=options.filter(v=>v.variant===product.variant)
  const limit=Math.min(99,product.stock_quantity??99)
  function choose(next){onSelect?.(next);setQty(1)}
  const details=[
    {q:'Size & fit',a:d.fit},{q:'Material & care',a:d.care},
    {q:'Delivery & support',a:'For delivery estimates, exchanges or help with your order, contact '+brand.email+'.'}
  ].filter(item=>item.a)
  return <div className="classic">
    <div className="announcement-stack">
      <div className="promo-top"><strong>{d.category}</strong><span className="promo-country">INDIA STORE</span></div>
      <div className="promo-marquee"><div className="promo-track">{[0,1].map(k=>
        <div key={k} aria-hidden={!!k} className="promo-track-group">{[...highlights,brand.name,...highlights].map((x,i)=><span key={i}>{x} &nbsp; •</span>)}</div>)}</div></div>
      <div className="promo-bottom">NOFOGROAD <span className="promo-bottom-dot"/>{d.subtitle||d.category}</div>
    </div>
    <header className="site-header"><div className="nav-inner">
      <nav><a href="/#shop">Shop</a></nav>
      <a href="/" className="brand"><span className="brand-icon"><Mountain size={25}/></span><span>{brand.name}<small>{d.category}</small></span></a>
      <div className="nav-utilities"><span>INR</span><button type="button" aria-label="View bag" className="icon-button" disabled={!onBuy||!limit} onClick={()=>setModal('bag')}><ShoppingBag/></button></div>
    </div></header>
    <section className="product-wrap container">
      <div className="breadcrumb"><a href="/">Home</a><span>/</span>{d.category}<span>/</span><strong>{product.name}</strong></div>
      <div className="product-grid">
        {!!images.length && <Gallery images={images} active={active} setActive={setPhoto} onZoom={()=>setModal('zoom')}/>}
        <section className="product-info">
          <div className="product-category"><span className="status-dot"/>{d.category}</div>
          <h1>{product.name||'Product name'}</h1>
          <p className="product-title">{d.subtitle}</p>
          <div className="pricing"><strong>{money(price)}</strong>{Number(d.mrp)>price&&<><del>{money(d.mrp)}</del><span className="savings">Save {Math.round((1-price/d.mrp)*100)}%</span></>}</div>
          <p className="product-description">{product.description}</p>
          <ul className="benefit-list">{features.map((f,i)=><li key={i}><Check size={17}/>{f}</li>)}</ul>
          <div className="option-heading"><h2>{d.category==='Apparel'?'Choose size':'Choose option'}</h2>
            {d.fit&&<button className="text-button" onClick={()=>setModal('fit')}>Size guide</button>}</div>
          <div className="classic-options">{sizes.map(size=><button key={size} aria-pressed={product.variant===size} onClick={()=>{
            const group=options.filter(v=>v.variant===size)
            choose(group.find(v=>v.color===product.color)||group[0])
          }}>{size}</button>)}</div>
          <div className="option-heading"><h2>Colour</h2></div>
          <div className="classic-options">{colors.map((v,i)=><button key={i} aria-pressed={v===product} onClick={()=>choose(v)}>{v.color}</button>)}</div>
          <button disabled={!limit||!onBuy} className="primary-button purchase-button" onClick={()=>setModal('bag')}><ShoppingBag size={20}/>{limit?'Add to bag':'Sold out'}<span>{money(price)} <ArrowRight size={19}/></span></button>
          <div className="purchase-trust"><div><Truck size={18}/>Free shipping</div><div><Headphones size={18}/>Support</div><div><Package size={18}/>{product.variant}</div></div>
          <Accordion items={details}/>
        </section>
      </div>
    </section>
    {features.length>0&&<section className="feature-strip"><div className="container feature-inner">{features.map((f,i)=><div key={i}><Check/> <strong>{f}</strong></div>)}</div></section>}
    {children}
    {images.length>1&&<section className="container section-space"><div className="section-heading"><span className="eyebrow">UP CLOSE</span><h2>Product details</h2></div>
      <div className="classic-film">{images.map((img,i)=><button key={i} onClick={()=>{setPhoto(i);setModal('zoom')}}><img loading="lazy" src={img.src} alt={img.alt}/></button>)}</div>
    </section>}
    <section className="support-band"><div className="container support-inner"><Headphones/><h2>Need help with your order?</h2><a className="secondary-button" href={'mailto:'+brand.email}>Contact support ↗</a></div></section>
    <footer className="footer"><div className="container"><a href="/">NoFogRoad &nbsp; / &nbsp; Explore the collection →</a></div></footer>
    {modal&&<Overlay drawer={modal==='bag'} title={modal==='bag'?'Your bag':modal==='fit'?'Size guide':product.name} onClose={()=>setModal('')}>
      {modal==='zoom'?<Photo image={images[active]} className="zoom-photo"/>:modal==='fit'?<p className="modal-body">{d.fit}</p>:
        <div className="modal-body"><h3>{product.name}</h3><p>{product.color} · {product.variant}</p>
          <div className="classic-options"><button disabled={qty<=1} onClick={()=>setQty(qty-1)}>−</button>{qty}<button disabled={qty>=limit} onClick={()=>setQty(qty+1)}>+</button></div>
          <button className="primary-button" onClick={()=>{setModal('');onBuy(qty)}}>Checkout · {money(price*qty)}</button></div>}
    </Overlay>}
  </div>
}
