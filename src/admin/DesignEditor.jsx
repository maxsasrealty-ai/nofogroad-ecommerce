import { useState } from 'react'
import { palettes, photoTheme } from '../lib/design'
import { supabase } from '../core/supabase'
import './design.css'

export default function DesignEditor({draft,setDraft,busy,setBusy,setError}){
  const d=draft.design
  const [url,setUrl]=useState('')
  const patch=changes=>setDraft(prev=>({...prev,design:{...prev.design,...changes}}))
  const images=[draft.image_url,...d.gallery].filter(Boolean)
  function update(list){
    setDraft(prev=>({...prev,image_url:list[0]||'',design:{...prev.design,gallery:list.slice(1)}}))
  }
  async function matchCover(){
    setBusy(true)
    setError('')
    try {
      const img=new Image()
      img.crossOrigin='anonymous'
      img.src=images[0]
      await img.decode()
      const canvas=document.createElement('canvas')
      canvas.width=canvas.height=64
      const ctx=canvas.getContext('2d')
      ctx.drawImage(img,0,0,64,64)
      patch(photoTheme(ctx.getImageData(0,0,64,64).data))
    } catch {
      setError('This host does not allow colour sampling. Upload the photo directly or choose a palette.')
    } finally { setBusy(false) }
  }
  async function upload(input){
    const files=Array.from(input.files)
    input.value=''
    if(files.length+images.length>8 || files.some(f=>!['image/jpeg','image/webp','image/png'].includes(f.type)||f.size>52428800)){
      setError('Choose up to eight JPG, PNG or WebP images, max 50 MiB each.');return
    }
    const bucket=supabase.storage.from('catalog-media')
    setBusy(true);setError('')
    try{
      for(const file of files){
        const {data,error}=await bucket.upload(crypto.randomUUID()+'.'+file.type.split('/')[1],file)
        if(error)throw error
        images.push(bucket.getPublicUrl(data.path).data.publicUrl)
        update(images)
      }
    }catch{setError('Could not upload an image. Check file type, size and storage access.')}
    finally{setBusy(false)}
  }
  function field(key,label,lines=false){
    const Tag=lines?'textarea':'input'
    return <label>{label}<Tag value={d[key]} required={key==='category'} maxLength={lines?1200:65} onChange={e=>patch({[key]:e.target.value})}/></label>
  }
  return <fieldset className="design" disabled={busy}>
    <h3>01 &nbsp; Collection & details</h3>
    <div className="design-fields">
      {field('category','Homepage category')}
      {field('subtitle','Short headline')}
      <label>MRP in ₹ (optional)<input type="number" min="1" max="10000000" value={d.mrp} onChange={e=>patch({mrp:e.target.value})}/></label>
      {field('features','Key features · one per line',true)}
      {field('fit','Size guide · measurements & fit',true)}
      {field('care','Fabric, print & wash care',true)}
    </div>
    <h3>02 &nbsp; Colour theme</h3>
    <button type="button" className="admin-secondary-button" disabled={!images.length} onClick={matchCover}>Match cover photo</button>
    <div className="themes">{palettes.map(([name,accent,ink,paper])=><button key={name} type="button"
      aria-pressed={d.accent===accent&&d.ink===ink&&d.paper===paper} onClick={()=>patch({accent,ink,paper})}>
      <span style={{background:'linear-gradient(120deg,'+ink+' 40%,'+accent+' 40% 75%,'+paper+' 75%)'}}/>{name}</button>)}</div>
    <div className="design-fields">{['accent','ink','paper'].map((key,i)=><label key={key}>{['Accent & buttons','Header & footer','Page background'][i]}
      <input type="color" value={d[key]} onChange={e=>patch({[key]:e.target.value})}/>{d[key]}</label>)}</div>
    <h3>03 &nbsp; Main gallery · {images.length}/8</h3>
    <p>First photo is the cover. Use arrows to change the order. Uploaded media is public.</p>
    <input aria-label="Gallery uploads" type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={images.length>=8} onChange={e=>upload(e.target)}/>
    {images.length<8&&<div className="url-row"><input placeholder="Or paste an HTTPS image URL" maxLength={500} value={url} onChange={e=>setUrl(e.target.value)}/>
      <button type="button" disabled={!/^https:\/\/[^\s]+$/.test(url)} onClick={()=>{update([...images,url]);setUrl('')}}>Add photo</button></div>}
    <div className="gallery-editor">{images.map((src,i)=><div key={i}>
      <img src={src} alt={'Photo '+(i+1)}/>
      <button type="button" aria-label="Move left" disabled={!i} onClick={()=>{images.splice(i-1,0,...images.splice(i,1));update(images)}}>←</button>
      <button type="button" aria-label="Move right" disabled={i===images.length-1} onClick={()=>{images.splice(i+1,0,...images.splice(i,1));update(images)}}>→</button>
      <button type="button" aria-label="Remove photo" onClick={()=>update(images.filter((_,j)=>i!==j))}>×</button>
    </div>)}</div>
    {url&&<p>Click Add photo before saving.</p>}
  </fieldset>
}
