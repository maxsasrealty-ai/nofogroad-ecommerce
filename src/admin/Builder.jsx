import { useRef, useState } from 'react'
import { supabase } from '../core/supabase.js'
import { moveBlock } from '../lib/productPage'
import { templates } from '../storefronts/catalog/templates.jsx'

export default function Builder({ draft, setDraft, busy, setBusy, setError }) {
  const { options, sections } = draft
  const drag = useRef(null)
  const [progress, setProgress] = useState('')
  const patch = changes => setDraft(prev => ({...prev,...changes}))
  const change = (list,index,values) => patch({[list]:draft[list].map((v,i)=>i===index?{...v,...values}:v)})
  const move = (from,to) => patch({sections:moveBlock(sections,from,to)})
  const layouts = Object.entries(templates).map(([key,v])=><option key={key} value={key}>{v.label}</option>)

  async function upload(input) {
    const files = Array.from(input.files)
    input.value = ''
    if (!files.length) return
    const extensions = {'image/jpeg':'jpg','image/png':'png','image/webp':'webp','video/mp4':'mp4','video/webm':'webm'}
    if (files.length + sections.length > 40 || files.some(f=>!extensions[f.type] || f.size>52428800)) {
      setError('Use JPG, PNG, WebP, MP4 or WebM up to 50 MiB each and at most 40 blocks.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const bucket = supabase.storage.from('catalog-media')
      let cover = draft.image_url
      for (const file of files) {
        setProgress('Uploading ' + file.name)
        const {data,error} = await bucket.upload(crypto.randomUUID()+'.'+extensions[file.type],file)
        if (error) throw error
        const url = bucket.getPublicUrl(data.path).data.publicUrl
        const kind = file.type.startsWith('image/') ? 'image' : 'video'
        if (!cover && kind==='image') { cover=url; patch({image_url:url}) }
        else setDraft(prev=>({...prev,sections:[...prev.sections,{kind,url,text:''}]}))
      }
    } catch { setError('Upload failed. Check storage permissions and file limits.') }
    finally { setBusy(false); setProgress('') }
  }

  return <fieldset disabled={busy} className="builder">
    <label>Primary layout<select value={draft.template} onChange={e=>patch({template:e.target.value,challenger:''})}>{layouts}</select></label>
    <label>50/50 layout test<select value={draft.challenger || ''} onChange={e=>patch({challenger:e.target.value})}>
      <option value="">Off</option>{layouts.filter(v=>v.key!==draft.template)}
    </select></label>
    <h3>Additional variants</h3>
    {options.map((v,i)=><div key={i}>
      {['variant','color','price_paise'].map(k=>{
        const price=k==='price_paise'
        return <label key={k}>{price?'Price ₹':k}<input required type={price?'number':'text'} min="1" max="10000000" maxLength={120}
          value={price?v[k]/100 || '':v[k]} onChange={e=>change('options',i,{[k]:price?Number(e.target.value)*100:e.target.value})}/></label>
      })}
      <button type="button" onClick={()=>patch({options:options.filter((_,j)=>j!==i)})}>Remove</button>
    </div>)}
    <button type="button" disabled={options.length>=50} onClick={()=>patch({options:[...options,{variant:'',color:'',price_paise:draft.price_paise}]})}>+ Variant</button>
    <h3>Sections below the product</h3>
    <p>Uploads are public immediately. The first image fills an empty cover. Drag rows or use arrows to reorder.</p>
    <input type="file" multiple accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" onChange={e=>upload(e.target)}/>
    <span role="status">{progress}</span>
    {sections.map((block,i)=><div key={i} draggable onDragStart={()=>{drag.current=i}} onDragEnd={()=>{drag.current=null}}
      onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();move(drag.current,i)}}>
      <label>{block.kind==='text'?'Text':block.kind+' description'}
        <textarea maxLength={1500} value={block.text} onChange={e=>change('sections',i,{text:e.target.value})}/>
      </label>
      <button type="button" aria-label="Move up" disabled={!i} onClick={()=>move(i,i-1)}>↑</button>
      <button type="button" aria-label="Move down" disabled={i===sections.length-1} onClick={()=>move(i,i+1)}>↓</button>
      <button type="button" onClick={()=>patch({sections:sections.filter((_,j)=>j!==i)})}>Remove block</button>
    </div>)}
    <button type="button" disabled={sections.length>=40} onClick={()=>patch({sections:[...sections,{kind:'text',text:''}]})}>+ Text section</button>
  </fieldset>
}
