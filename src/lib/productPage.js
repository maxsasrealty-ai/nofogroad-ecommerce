export const reserved = ['admin','anti-fog-mask','assets','images','p','api','store','checkout','orders','account','login','cart','_vercel']
export function productSlug(path) {
  const slug = /^\/(?:p\/)?([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/.exec(path)?.[1]
  return slug && (path.startsWith("/p/") && path.length>3 || !reserved.includes(slug)) && slug.length <= 80 ? slug : null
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

export function chooseLayout(page, slug) {
  if (!page.challenger) return page.template
  const key = 'layout:' + slug + ':' + page.revision
  let choice = Math.random() < 0.5 ? page.template : page.challenger
  try {
    const saved = sessionStorage.getItem(key)
    if ([page.template,page.challenger].includes(saved)) choice = saved
    else sessionStorage.setItem(key,choice)
  } catch {}
  return choice
}

export function moveBlock(blocks, from, to) {
  const result = [...blocks]
  if (![from,to].every(n => Number.isInteger(n) && n >= 0 && n < blocks.length)) return blocks
  result.splice(to,0,...result.splice(from,1))
  return result
}
