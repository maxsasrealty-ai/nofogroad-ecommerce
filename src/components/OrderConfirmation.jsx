import { Check, Package, Truck } from 'lucide-react'
import { colors, images, money, packs } from '../store'

function getItemDetails(item) {
  if (item.product) return { ...item.product, colorLabel: item.product.selectedColor }
  const pack = packs.find(value => value.id === item.pack)
  const color = colors.find(value => value.id === item.color)
  return {
    pack,
    image: item.pack === 'winter' ? images[1] : images[color.image],
    colorLabel: item.pack === 'winter' ? 'Orange + graphite' : color.label,
  }
}

export default function OrderConfirmation({ confirmation, onClose }) {
  const { order, cart } = confirmation
  const orderStatus = order.order_status.replaceAll('_', ' ')
  const paymentStatus = order.payment_status.replaceAll('_', ' ')
  const isOnlinePayment = order.payment_method === 'razorpay'
  const review = isOnlinePayment && ['pending_confirmation','cancelled'].includes(order.order_status)
  return <div className="order-confirmation">
    <div className="order-confirmation-icon"><Check size={27}/></div>
    <h3>{review ? 'Payment received. Order under review.' : 'Thank you. Your order is placed.'}</h3>
    <p className="order-confirmation-reference">Order reference <strong>{order.order_number}</strong></p>
    <p className="order-confirmation-message">
      {isOnlinePayment ? 'Your Razorpay payment has been verified by our server.' : 'Your Cash on Delivery order has been recorded.'}
    </p>
    <div className="checkout-items confirmation-items">
      {cart.map(item => {
        const product = getItemDetails(item)
        return <div className="checkout-item" key={item.id}>
          <img src={product.image.src} alt={product.image.alt}/>
          <div className="checkout-item-copy">
            <strong>{product.pack.name}</strong>
            <span>{product.colorLabel} · Qty {item.qty}</span>
          </div>
          <strong>{money(product.pack.price * item.qty)}</strong>
        </div>
      })}
    </div>
    <div className="order-confirmation-total"><span>Total payable</span><strong>{money(order.total_amount_paise / 100)}</strong></div>
    <p className="order-confirmation-status"><Package size={17}/> Order status: {orderStatus}</p>
    <p className="order-confirmation-status"><Check size={17}/> Payment status: {paymentStatus}</p>
    <p className="order-confirmation-status"><Truck size={17}/> {review ? 'Please keep your order reference and do not pay again.' : 'We will contact you about delivery.'}</p>
    <button className="primary-button" onClick={onClose}>Continue shopping</button>
  </div>
}
