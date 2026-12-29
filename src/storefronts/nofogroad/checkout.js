import { colors, images, packs, productIds } from './store.js'

export function ridingProduct(item) {
  const pack = packs.find(value => value.id === item.pack)
  const color = colors.find(value => value.id === item.color)
  const productId = item.pack === 'winter'
    ? productIds.winter
    : item.color === 'black' ? productIds.singleBlack : productIds.singleOrange

  return {
    pack,
    color,
    productId,
    image: item.pack === 'winter' ? images[1] : images[color.image],
    selectedColor: item.pack === 'winter' ? 'Orange + graphite' : color.label,
  }
}

export const ridingCart = cart => cart.map(item => ({ ...item, product:ridingProduct(item) }))
