import { ChevronLeft, ChevronRight, ZoomIn } from 'lucide-react'
export function Photo({ image, className = '', ...props }) {
  return <div className={'photo '+className} {...props}><img key={image.src} src={image.src} alt={image.alt} onError={e=>{e.currentTarget.style.display='none'}}/><span className="photo-fallback">{image.caption}</span></div>
}
export default function Gallery({ images, active, setActive, onZoom }) {
  const step = offset => setActive((active + offset + images.length) % images.length)
  return <section className="gallery" aria-label="Product photos">
    <div className="gallery-main">
      <Photo image={images[active]} className="main-photo"/>
      <div className="photo-label">{images[active].caption}</div>
      {images.length>1 && <><button className="round gallery-arrow prev" onClick={()=>step(-1)} aria-label="Previous image"><ChevronLeft/></button>
      <button className="round gallery-arrow next" onClick={()=>step(1)} aria-label="Next image"><ChevronRight/></button></>}
      <div className="gallery-count">{String(active+1).padStart(2,'0')} / {String(images.length).padStart(2,'0')}</div>
      <button className="round zoom" aria-label="Enlarge product image" onClick={onZoom}><ZoomIn size={19}/></button>
    </div>
    <div className="thumbnails">{images.map((img,i)=><button key={img.src} aria-pressed={active===i} aria-label={img.caption} className={active===i?'selected':''} onClick={()=>setActive(i)}><Photo image={img}/></button>)}</div>
    <div className="gallery-note">NoFogRoad product catalogue · {images.length} {images.length===1?"image":"images"}</div>
  </section>
}
