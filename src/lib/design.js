export const palettes = [
  ['Ember','#ff671b','#151515','#ffffff'],
  ['Denim','#3563cd','#102449','#f7faff'],
  ['Forest','#377755','#102d23','#f8faf4'],
  ['Rose','#ad3260','#421c2c','#fff7f8'],
  ['Mono','#222222','#101010','#ffffff'],
  ['Sand','#b9642d','#412b1e','#fff9ee']
]
export const defaults = { kind:'design', category:'Apparel', accent:'#ff671b', ink:'#151515', paper:'#ffffff', gallery:[], features:'', fit:'', care:'', subtitle:'', mrp:'' }
export function designOf(sections=[]) {
  const d={...defaults,...sections.find(b=>b?.kind==='design')}
  for(const k of ['accent','ink','paper']) if(!/^#[0-9a-f]{6}$/i.test(d[k])) d[k]=defaults[k]
  d.gallery=Array.isArray(d.gallery)?d.gallery.filter(u=>typeof u==='string'&&u.startsWith('https://')).slice(0,7):[]
  return d
}
export function contrast(hex) {
  const [r,g,b]=hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
  return .2126*r+.7152*g+.0722*b>.179?'#080808':'#fff'
}
export function theme(d) {
  return {'--brand':d.accent,'--brand-dark':d.accent,'--accent':d.accent,'--ink':d.ink,'--paper':d.paper,
    '--on-accent':contrast(d.accent),'--on-ink':contrast(d.ink),'--reading':contrast(d.paper),
    '--wash':'color-mix(in srgb, '+d.accent+' 10%, '+d.paper+')'}
}
export function slugify(title){
  return title.toLowerCase().trim().replace(/[^a-z0-9]+/g,'-').slice(0,80).replace(/^-|-$/g,'')
}

// Group nearby colours and favour saturated areas over white studio backgrounds.
export function photoTheme(pixels){
  const weights=new Map()
  for(let i=0;i<pixels.length;i+=4){
    if(pixels[i+3]<160)continue
    const rgb=[pixels[i],pixels[i+1],pixels[i+2]]
    const saturation=Math.max(...rgb)-Math.min(...rgb)
    if(saturation<28)continue
    const key=rgb.map(x=>x>>5).join(',')
    const bin=weights.get(key)||{weight:0,total:[0,0,0],count:0}
    bin.count++
    bin.weight+=saturation*saturation
    rgb.forEach((x,k)=>bin.total[k]+=x)
    weights.set(key,bin)
  }
  const winner=[...weights.values()].sort((a,b)=>b.weight-a.weight)[0]
  if(!winner)return {accent:'#222222',ink:'#101010',paper:'#ffffff'}
  const color=winner.total.map(n=>n/winner.count)
  const hex=values=>'#'+values.map(v=>Math.round(v).toString(16).padStart(2,'0')).join('')
  return {accent:hex(color),ink:hex(color.map(x=>12+x*.13)),paper:hex(color.map(x=>245+x*.035))}
}
