import { useEffect, useState } from 'react'
import { supabase } from '../core/supabase.js'

export default function SkuReport({ sku, onChange }) {
  const [rows,setRows] = useState([])
  const [failed,setFailed] = useState(false)
  const [cost,setCost] = useState('')
  const [ads,setAds] = useState('')
  useEffect(()=>{
    supabase.rpc('admin_sku_metrics').then(({data,error})=>{
      setFailed(Boolean(error))
      setRows(data || [])
    })
  },[])
  const row = rows.find(r=>r.id===sku)
  const format = n=>n.toLocaleString('en-IN',{style:'currency',currency:'INR'})
  const valid = cost!=='' && ads!=='' && +cost>=0 && +ads>=0
  return <section className="sku-report">
    <label>Product / SKU<select value={sku} onChange={e=>{onChange(e.target.value);setCost('');setAds('')}}>
      <option value="">All products</option>
      {rows.map(r=><option key={r.id} value={r.id}>{r.name} · {r.variant} · {r.color} · {r.sku}</option>)}
    </select></label>
    {failed && <p role="alert">Cannot load SKU metrics.</p>}
    {row && <>
      <p>All-time paid, delivered live orders · {row.units} units · Gross item sales {format(row.revenue/100)}</p>
      <label>Variable cost per unit ₹<input type="number" min="0" step="0.01" value={cost} onChange={e=>setCost(e.target.value)}/></label>
      <label>Total ad spend ₹<input type="number" min="0" step="0.01" value={ads} onChange={e=>setAds(e.target.value)}/></label>
      {valid && <strong>Estimated contribution {format(row.revenue/100-row.units*Number(cost)-Number(ads))}</strong>}
      <p>Include allocated fees, discounts, shipping and returns in costs. Inputs are temporary. Order filters below only affect the list.</p>
    </>}
  </section>
}
