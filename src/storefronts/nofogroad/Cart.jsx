import { ArrowRight, Minus, Plus, ShoppingBag, Trash2, Truck } from 'lucide-react'
import { colors, images, money, packs } from './store.js'
import Overlay from '../../shared/Overlay.jsx'
import { Photo } from './Gallery.jsx'
export default function Cart({cart,currency,changeQty,remove,onClose,onCheckout}) {
  const total = cart.reduce((s,item)=>s+packs.find(p=>p.id===item.pack).price*item.qty,0)
  return <Overlay title="Your bag" drawer onClose={onClose}>
    <div className="cart-body">
      {cart.length ? <>
        <div className="shipping-notice"><Truck size={18}/> Free shipping applied to this order</div>
        {cart.map(item=>{
          const pack=packs.find(p=>p.id===item.pack), color=colors.find(c=>c.id===item.color)
          return <div className="cart-line" key={item.id}>
            <Photo image={images[pack.id==='winter'?1:color.image]} className="cart-img"/>
            <div className="cart-line-info"><h3>{pack.name}</h3><p>{pack.id==='winter'?'Orange + black':color.label}</p>
              <div className="quantity-control"><button onClick={()=>changeQty(item.id,-1)} aria-label="Decrease quantity"><Minus size={15}/></button><span>{item.qty}</span><button onClick={()=>changeQty(item.id,1)} aria-label="Increase quantity"><Plus size={15}/></button></div>
            </div>
            <div className="cart-line-price"><strong>{money(pack.price*item.qty,currency)}</strong><button className="icon-button" onClick={()=>remove(item.id)} aria-label={'Remove '+pack.name}><Trash2 size={17}/></button></div>
          </div>
        })}
      </> : <div className="empty-cart"><ShoppingBag size={42} strokeWidth={1.3}/><h3>Your bag is empty</h3><p>Choose your winter riding gear to get started.</p><button className="primary-button" onClick={onClose}>Continue shopping <ArrowRight size={17}/></button></div>}
    </div>
    {!!cart.length && <div className="cart-footer"><div className="total-line"><span>Subtotal</span><strong>{money(total,currency)}</strong></div><p>Free shipping. Secure prepaid checkout with Razorpay.</p><button className="primary-button" onClick={onCheckout}>Continue to checkout <ArrowRight size={20}/></button></div>}
  </Overlay>
}
