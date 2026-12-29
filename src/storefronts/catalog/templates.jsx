import Classic from './Classic'
import { designOf,theme } from '../../lib/design'
import { brand, money } from '../../core/store.js'

function Standard({ product, template, onBuy, picker }) {
  const soldOut = product.stock_quantity === 0
  return <section className={'product-layout ' + template}>
    <img alt={product.name} src={product.image_url}/>
    <div>
      <small>{brand.name} / {product.variant}</small>
      <h1>{product.name}</h1>
      <strong>{money(product.price_paise / 100)}</strong>
      <p>{product.description}</p>
      {picker}
      <button className="primary-button" disabled={!onBuy || soldOut} onClick={()=>onBuy(1)}>
        {soldOut ? 'Sold out' : 'Buy now'}
      </button>
      <a href={'mailto:' + brand.email}>Contact support</a>
    </div>
  </section>
}

// Add trusted React components here. Keys are persisted in product_pages.
export const templates = {
  classic: { label:'NoFogRoad Classic', Component:Classic },
  studio: { label:'Studio', Component:Standard },
  editorial: { label:'Editorial', Component:Standard },
}

export function ProductLayout({ product, template, onBuy, options=[], onSelect, sections=[] }) {
  const Component = Object.hasOwn(templates,template) ? templates[template].Component : Standard
  const picker = options.length > 1 ? <label>Choose variant
    <select value={options.indexOf(product)} disabled={!onSelect} onChange={e => onSelect(options[e.target.value])}>
      {options.map((v,i) => <option key={i} value={i}>{v.variant} · {v.color} · {money(v.price_paise/100)}{v.stock_quantity===0?' · Sold out':''}</option>)}
    </select>
  </label> : <p>{product.color}</p>
  const design=designOf(sections)
  const blocks=sections.map((block,i) => {
      if (!block || typeof block.text !== 'string') return null
      return <section className="product-block" key={i}>
        {block.kind==='text' ? <p>{block.text}</p> :
          typeof block.url==='string' && block.url.startsWith('https://') &&
          (block.kind==='video' ? <video controls playsInline preload="metadata" src={block.url} aria-label={block.text}/> :
            <img loading="lazy" src={block.url} alt={block.text}/>)}
      </section>
    })
  return <div style={theme(design)}>
    <Component {...{product,template,onBuy,picker,options,onSelect,design}}>{blocks}</Component>
    {Component!==Classic && blocks}
  </div>
}
