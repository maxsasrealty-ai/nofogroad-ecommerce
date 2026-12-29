// Prices are resolved by the order RPC from the SKU, never supplied by the UI.
export function checkoutLines(cart) {
  const ids = new Set()
  if (!Array.isArray(cart) || !cart.length || cart.length > 20) throw new Error('Invalid basket size.')
  return cart.map(({product, qty}) => {
    const id = product?.productId
    if (!id || ids.has(id) || !Number.isInteger(qty) || qty < 1 || qty > 99) {
      throw new Error('Invalid item. Refresh your bag before checkout.')
    }
    ids.add(id)
    return {product_id:id,quantity:qty}
  })
}
