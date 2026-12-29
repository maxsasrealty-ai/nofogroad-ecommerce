import test from 'node:test'
import assert from 'node:assert/strict'
import { checkoutLines } from '../src/core/checkout/lines.js'
import { ridingCart } from '../src/storefronts/nofogroad/checkout.js'
import { pageItem } from '../src/lib/productPage.js'

test('legacy bag and dynamic pages use the same order contract',()=>{
  const cart = ridingCart([{pack:'single',color:'orange',qty:2},{pack:'single',color:'black',qty:1},{pack:'winter',color:'orange',qty:1}])
  assert.deepEqual(checkoutLines(cart).map(i=>i.product_id.slice(-4)),['0001','0002','0003'])
  const item=pageItem({id:'shirt',price_paise:59900},1)
  assert.deepEqual(checkoutLines([item]),[{product_id:'shirt',quantity:1}])
  assert.throws(()=>checkoutLines([item,item]))
  assert.throws(()=>checkoutLines([{...item,qty:0}]))
})
