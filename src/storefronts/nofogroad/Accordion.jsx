import { useState } from 'react'
import { Plus, Minus } from 'lucide-react'
export default function Accordion({ items, className = '', onPolicyOpen }) {
  const [expanded, setExpanded] = useState(null)
  return <div className={'accordion ' + className}>
    {items.map(({ q, a, timeline, note, paragraphs, benefits, policy }, i) => <div className="accordion-item" key={q}>
      <button type="button" aria-expanded={expanded === i} onClick={() => setExpanded(expanded === i ? null : i)}>
        <span>{q}</span>{expanded === i ? <Minus size={20}/> : <Plus size={20}/>}
      </button>
      {expanded === i && <div className="accordion-content">
        {a && <p>{a}</p>}
        {timeline && <div className="delivery-timeline">{timeline.map(item => <div className="delivery-timeline-item" key={item.label}><span>{item.label}</span><strong>{item.value}</strong></div>)}</div>}
        {note && <p className="accordion-note">{note}</p>}
        {paragraphs && paragraphs.map(item => <p key={item.label}><strong>{item.label}:</strong> {item.text}</p>)}
        {benefits && <ul className="accordion-benefits">{benefits.map(item => <li key={item}>{item}</li>)}</ul>}
        {policy && <button className="inline-link accordion-policy-link" type="button" onClick={() => onPolicyOpen?.(policy.key)}>{policy.label}</button>}
      </div>}
    </div>)}
  </div>
}
