import { test } from 'node:test'
import assert from 'node:assert/strict'
import { productSlug, pageItem } from '../src/lib/productPage.js'

test('product routes accept canonical slugs only', () => {
  for (const path of ['/p/test-2', '/p/test-2/']) assert.equal(productSlug(path), 'test-2')
  for (const path of ['/', '/admin', '/p/', '/p/a/b', '/p/A', '/p/a--b', '/p/'+'x'.repeat(81)]) {
    assert.equal(productSlug(path), null)
  }
})

test('checkout uses the configured SKU and converts paise once', () => {
  const item = pageItem({ id:'new-sku', name:'Shirt', variant:'L', color:'Blue',
    price_paise:104900, image_url:'https://example.org/1.jpg' }, 1)
  assert.equal(item.product.productId, 'new-sku')
  assert.equal(item.product.pack.price, 1049)
  assert.equal(item.product.selectedColor, 'Blue')
  assert.equal(item.id, item.product.productId)
})
