import '../storefronts/catalog/productPages.css'
import { useEffect, useState } from 'react'
import { supabase } from '../core/supabase.js'
import { ProductLayout } from '../storefronts/catalog/templates.jsx'
import Builder from './Builder.jsx'
import { money } from '../core/store.js'

const blank = { options:[], sections:[], challenger:'', name:'', slug:'', image_url:'', description:'', template:'studio',
  variant:'Standard', color:'Standard', price_paise:0 }

export default function ProductManager({ startNew=false, onStarted }) {
  const [pages, setPages] = useState([])
  const [draft, setDraft] = useState(startNew ? blank : null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [loading,setLoading] = useState(true)
  useEffect(()=>{ if (startNew) onStarted?.() },[startNew])
  async function refresh() {
    const result = await supabase.rpc('admin_workspace')
    if (result.error) setError('Cannot load products. Check admin access and the product pages migration.')
    else setPages(result.data)
    setLoading(false)
  }
  useEffect(() => { void refresh() }, [])
  async function save(action, page) {
    setBusy(true)
    setError('')
    try {
      const result = await supabase.rpc('admin_save_page', { p_action:action, p_page:['stage','create'].includes(action) ? page : { slug:page.slug, revision:page.revision, token:page.token, restore:page.restore } })
      if (result.error) {
        setError(result.error.code === '23505' ? 'This URL is taken.' :
          result.error.message === 'stale_page' ? 'Page changed. Reload before editing.' : 'Save failed. Check fields and permissions.')
        return
      }
      setDraft(null)
      await refresh()
    } finally { setBusy(false) }
  }
  function field(key, label, maxLength, type='text') {
    return <label>{label}<input required maxLength={maxLength} type={type}
      disabled={key === 'slug' && Boolean(draft.revision)}
      pattern={key === 'slug' ? '[a-z0-9]+(-[a-z0-9]+)*' : key === 'image_url' ? 'https://.+' : undefined}
      value={draft[key]} onChange={e => setDraft({...draft,[key]:e.target.value})}/></label>
  }
  return <section className="catalog">
    <div className="admin-page-heading"><h1>Products</h1>
      {!draft && <button className="admin-primary-button" onClick={() => setDraft(blank)}>New product</button>}
    </div>
    {error && <p role="alert" className="admin-alert">{error}</p>}
    {!draft && !error && !pages.length && <article><p>{loading ? 'Loading pages…' : 'No custom pages yet. The original riding store is managed separately. Its three SKUs are in Inventory.'}</p></article>}
    {draft ? <>
      <form onSubmit={e => { e.preventDefault(); if (!busy) void save(draft.revision ? 'stage' : 'create', draft) }}>
        {field('name','Product name',160)}
        {field('slug','URL slug under /p/',80)}
        {field('image_url','Image URL (HTTPS)',500,'url')}
        <label>Price in ₹<input required type="number" min="1" max="10000000" step="1"
          value={draft.price_paise / 100 || ''} onChange={e => setDraft({...draft,price_paise:Number(e.target.value)*100})}/></label>
        {field('variant','Variant',120)}
        {field('color','Colour',120)}
        <Builder {...{draft,setDraft,busy,setBusy,setError}}/>
        <label>Description<textarea maxLength="3000" value={draft.description}
          onChange={e => setDraft({...draft,description:e.target.value})}/></label>
        <button disabled={busy} className="admin-primary-button">Save draft</button>
        <button disabled={busy} type="button" onClick={() => { setDraft(null); setError('') }}>Cancel</button>
      </form>
      <h2>Preview</h2>
      {draft.image_url.startsWith('https://') && <ProductLayout product={draft} template={draft.template} options={[draft,...draft.options]} sections={draft.sections}/>}
    </> : pages.map(page => <article key={page.slug}>
      <div><strong>{page.name} · {money(page.price_paise/100)}</strong>
        <p>{page.is_active ? 'Live' : 'Draft'} · /p/{page.slug}</p>
        {page.results?.map(r=><p key={r.revision+r.layout}>v{r.revision} · {r.layout} · {r.views} views · {r.clicks} buy clicks · {r.views ? (100*r.clicks/r.views).toFixed(1)+'%' : '—'}</p>)}</div>
      {page.is_active && <a href={'/p/'+page.slug} target="_blank" rel="noreferrer">View page</a>}
      <button disabled={busy} onClick={() => setDraft({...page,...page.draft,draft:undefined,history:undefined,results:undefined})}>
        {page.draft?'Preview & edit draft':'Edit & preview'}
      </button>
      {page.history.length>0 && <details>
        <summary>Versions ({page.history.length})</summary>
        {page.history.map(h=><p key={h.revision}>
          v{h.revision} · {new Date(h.saved_at).toLocaleString()} {' '}
          <button disabled={busy} onClick={()=>{
            if (!page.draft || window.confirm('Replace the current draft with this version?')) save('restore',{...page,restore:h.revision})
          }}>Restore to draft</button>
        </p>)}
      </details>}
      <button disabled={busy} onClick={() => setDraft({...page,options:page.options.map(({variant,color,price_paise})=>({variant,color,price_paise})),slug:'',revision:null,stock_quantity:null,token:null,history:undefined,results:undefined,draft:undefined})}>Duplicate as new SKU</button>
      {page.draft && <button disabled={busy} onClick={()=>{if(window.confirm('Discard these draft changes?')) save('discard',page)}}>Discard changes</button>}
      {page.is_active && <button disabled={busy} onClick={()=>save('unpublish',page)}>Unpublish</button>}
      {(!page.is_active || page.draft) && <button disabled={busy} className="admin-primary-button"
        onClick={()=>save('publish',page)}>{page.draft?'Publish draft':'Publish'}</button>}
    </article>)}
  </section>
}
