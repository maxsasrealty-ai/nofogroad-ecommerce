import { useEffect, useState } from 'react'
import { ArrowUpRight, ArrowDown, Mountain } from 'lucide-react'
import { brand, money } from './core/store'
import { supabase } from './core/supabase'
import { designOf } from './lib/design'
import { reserved } from './lib/productPage'
import { trackMetaEvent, setMarketingConsent } from './core/tracking/metaPixel'
import './home.css'

const mask = { slug:'anti-fog-mask',category:'Riding gear',name:'Breath Deflector',image_url:'/images/img_main/1.jpg',price_paise:104900 }
export default function Home(){
  const [rows,setRows]=useState([])
  const [filter,setFilter]=useState('')
  const [error,setError]=useState(false)
  const [ask,setAsk]=useState(()=>{try{return !localStorage.getItem('nofogroad:marketing-consent:v1')}catch{return false}})
  useEffect(()=>{
    let active=true
    document.title='NoFogRoad | The collection'
    document.querySelector('meta[name="description"]').content='Explore the latest NoFogRoad collections and shop by category.'
    if(supabase) supabase.from('product_pages').select('slug,sections,products!inner(name,image_url,price_paise)').order('slug').then(({data,error})=>{
      if(!active)return
      setError(Boolean(error))
      setRows((data||[]).map(r=>({...r.products,slug:r.slug,category:designOf(r.sections).category||'Essentials'})))
    })
    const timer=setTimeout(()=>trackMetaEvent('PageView'),0)
    return ()=>{active=false;clearTimeout(timer)}
  },[])
  const all=[mask,...rows]
  const categories=['',...new Set(all.map(p=>p.category))]
  function consent(value){setMarketingConsent(value);setAsk(false);if(value)trackMetaEvent('PageView')}
  return <div className="nfr-home">
    <header><a className="home-logo" href="/"><Mountain/>NOFOG<span>ROAD</span></a><a href="#shop">Shop collection ↓</a><a href={'mailto:'+brand.email}>Support ↗</a></header>
    <main>
      <section className="home-hero">
        <div><small>01 &nbsp; / &nbsp; RIDING GEAR</small>
          <h1>Cold days.<br/><em>Long rides.</em></h1>
          <p>Meet the NoFogRoad Breath Deflector. Choose a solo mask or pair it with a thermal balaclava for winter rides.</p>
          <a href="/anti-fog-mask">Shop riding gear <ArrowUpRight/></a>
        </div>
        <a href="/anti-fog-mask"><img src="/images/img_main/6.jpg" alt="NoFogRoad winter riding gear"/><span>Breath Deflector &nbsp; / &nbsp; From {money(mask.price_paise/100)}</span></a>
      </section>
      <section id="shop"><small>SHOP BY CATEGORY <ArrowDown size={15}/></small><h2>The collection</h2>
        <nav>{categories.map(c=><button key={c} aria-pressed={filter===c} onClick={()=>setFilter(c)}>{c||'All products'}</button>)}</nav>
        {error && <p>Some products could not load. <button onClick={()=>location.reload()}>Retry</button></p>}
        <div className="home-list">{all.filter(p=>!filter||p.category===filter).map(p=>
          <a key={p.slug} href={(p!==mask&&reserved.includes(p.slug)?'/p/':'/')+p.slug}>
            <img loading="lazy" src={p.image_url} alt={p.name}/><small>{p.category}</small>
            <h3>{p.name} <ArrowUpRight/></h3>{money(p.price_paise/100)}
          </a>)}</div>
      </section>
    </main>
    <footer>© NoFogRoad <a href={'mailto:'+brand.email}>Contact support ↗</a></footer>
    {ask&&<div className="consent-banner"><p>Allow optional marketing analytics?</p><div><button className="consent-button consent-secondary" onClick={()=>consent(false)}>Decline</button><button className="consent-button" onClick={()=>consent(true)}>Accept</button></div></div>}
  </div>
}
