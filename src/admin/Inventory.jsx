import { useEffect, useState } from 'react'
import { supabase } from '../core/supabase.js'
import { money } from '../core/store.js'

export default function Inventory({ openOrder }) {
  const [data,setData] = useState({items:[],alerts:[]})
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const [query,setQuery] = useState('')
  const [low,setLow] = useState(false)
  async function run(action, params) {
    setBusy(true)
    setError('')
    try {
      if (action) {
        const result = await supabase.rpc(action,params)
        if (result.error) throw result.error
      }
      const result = await supabase.rpc('admin_inventory')
      if (result.error) throw result.error
      setData(result.data)
    } catch (e) {
      const messages = {
        stale_stock:'Stock changed. Refresh before saving again.',
        open_holds:'Wait for outstanding holds before changing tracking mode.',
        insufficient_stock:'One or more items are unavailable. Check stock and publishing status.',
      }
      setError(messages[e.message] || 'Inventory operation failed. Refresh and check access.')
    } finally { setBusy(false) }
  }
  useEffect(()=>{ void run() },[])
  const isLow = v => v.stock_quantity!==null && v.stock_quantity<=5
  return <section className="catalog">
    <div className="admin-page-heading">
      <div><h1>Inventory</h1><p>Available units exclude reservations. {data.items.filter(isLow).length} SKUs have five or fewer left.</p></div>
      <button disabled={busy} className="admin-primary-button" onClick={()=>run()}>Refresh</button>
    </div>
    {error && <p className="admin-alert" role="alert">{error}</p>}
    {!!data.alerts.length && <details open>
      <summary>Payment review · latest {data.alerts.length}</summary>
      {data.alerts.map(o=><article key={o.id}>
        <div><strong>{o.order_number} · {money(o.total_amount_paise/100)} · {o.payment_environment}</strong>
          <p>{o.order_status==='cancelled' ? 'Paid cancellation · verify refund' :
            o.allocation==='review' ? 'Paid · awaiting stock' : 'Expired hold · check gateway status'}</p></div>
        <button onClick={()=>openOrder(o.id)}>View order</button>
        {o.allocation==='review' && o.order_status==='pending_confirmation' &&
          <button className="admin-primary-button" disabled={busy} onClick={()=>run('admin_retry_allocation',{p_id:o.id})}>Allocate & confirm</button>}
      </article>)}
    </details>}
    <article><label>Find a SKU<input type="search" value={query} onChange={e=>setQuery(e.target.value)}/></label>
      <button aria-pressed={low} onClick={()=>setLow(!low)}>{low?'Show all':'Low stock only'}</button>
    </article>
    {data.items.filter(v=>(!low || isLow(v)) && [v.name,v.variant,v.color,v.sku].join(' ').toLowerCase().includes(query.trim().toLowerCase())).map(v=>
      <form key={v.id+v.updated_at} onSubmit={e=>{
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const qty = f.has('unlimited') ? null : Number(f.get('qty'))
        if (qty===null && v.stock_quantity!==null && !window.confirm('Disable stock limits for this SKU?')) return
        run('admin_stock',{p_id:v.id,p_updated:v.updated_at,p_qty:qty})
      }}>
        <div><strong>{v.name} · {v.variant} · {v.color}</strong>
          <p>{v.sku} · {v.is_active?'Live':'Inactive'}</p>
          <p>{v.reserved} held {isLow(v) && '· Low stock'}</p></div>
        <StockField value={v.stock_quantity}/>
        <button disabled={busy} className="admin-primary-button">Save stock</button>
      </form>)}
  </section>
}

function StockField({ value }) {
  const [unlimited,setUnlimited] = useState(value===null)
  return <div>
    <label>Available<input required name="qty" type="number" min="0" max="1000000000" defaultValue={value ?? ''} disabled={unlimited}/></label>
    <label><input style={{width:'auto'}} name="unlimited" type="checkbox" checked={unlimited}
      onChange={e=>setUnlimited(e.target.checked)}/> Unlimited</label>
  </div>
}
