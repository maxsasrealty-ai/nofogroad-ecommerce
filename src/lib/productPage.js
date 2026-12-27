export function productSlug(path) {
  const slug = /^\/p\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/.exec(path)?.[1]
  return slug && slug.length <= 80 ? slug : null
}

export function pageItem(product, qty) {
  return {
    id: product.id, qty,
    product: {
      productId: product.id,
      pack: { name: product.name, price: product.price_paise / 100, description: product.variant },
      selectedColor: product.color,
      image: { src: product.image_url, alt: product.name },
    },
  }
}
