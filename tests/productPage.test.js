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

import { moveBlock, chooseLayout } from '../src/lib/productPage.js'
test('reorder preserves content and ignores invalid targets',()=>{
  const items=['image','text','video']
  assert.deepEqual(moveBlock(items,2,0),['video','image','text'])
  assert.equal(moveBlock(items,0,-1),items)
  assert.equal(items[0],'image')
})
test('layout remains stable for a session and resets when disabled',()=>{
  const cache = new Map()
  globalThis.sessionStorage={getItem:k=>cache.get(k),setItem:(k,v)=>cache.set(k,v)}
  const page={template:'studio',challenger:'editorial',revision:3}
  const layout=chooseLayout(page,'shirt')
  assert.equal(chooseLayout(page,'shirt'),layout)
  assert.equal(chooseLayout({...page,challenger:null},'shirt'),'studio')
  delete globalThis.sessionStorage
})

import {photoTheme, designOf, slugify} from '../src/lib/design.js'
test('direct product paths keep old links and protect system routes',()=>{
  assert.equal(slugify('Jaat T-Shirt'), 'jaat-t-shirt')
  assert.equal(productSlug('/jaat-t-shirt'),'jaat-t-shirt')
  assert.equal(productSlug('/p/jaat-t-shirt/'),'jaat-t-shirt')
  for(const slug of ['admin','anti-fog-mask','cart','api','assets'])assert.equal(productSlug('/'+slug),null)
})
test('photo palette ignores white and transparent pixels',()=>{
  assert.equal(photoTheme([255,255,255,255,0,255,0,0,255,103,27,255]).accent,'#ff671b')
  assert.equal(designOf([{kind:'design',gallery:Array(10).fill('https://img.test/photo.jpg')}]).gallery.length,7)
})
