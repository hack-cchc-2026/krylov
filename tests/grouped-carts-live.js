// Prueba optativa. Solo se agregan productos a carritos de invitado.
// Cierra las sesiones sin comunicar una dirección ni iniciar la compra.
import {launchBrowser} from './browser.js'
import {cartFor} from '../checkout/direct.js'
import {contextOptions,reconcile} from '../checkout/index.js'
import {guestUnits,products} from '../market/shops.js'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'

const dir=process.env.EVIDENCE || 'evidence/carritos-agrupados'
mkdirSync(dir,{recursive:true})
const cases=[
  ['Dimarsa','49628','2899'],
  ['Mimbral','2009302','2009287'],
  ['Fensa','856900045','856900684'],
]
const results=[]
const browser=await launchBrowser()
try {
  for(const [supplier,...skus] of cases){
    const lines=skus.map(sku=>{
      const product=products.find(p=>p.supplier===supplier && p.sku===sku)
      assert.ok(product)
      const qty=guestUnits(product)
      return {...product,qty,seller:product.seller || supplier,subtotal:qty*product.price}
    })
    assert.equal(new Set(lines.map(p=>p.kind)).size,2)
    const context=await browser.newContext(contextOptions)
    const page=await context.newPage()
    page.setDefaultTimeout(15000)
    const reports=[]
    try {
      const result=await cartFor(supplier,page,lines,'Ñuñoa',(sku,row)=>reports.push({sku,...row}))
      const summary=reconcile(lines,result)
      const record={supplier,...summary,quantities:result.quantities,reports}
      console.log(record)
      results.push(record)
      assert.equal(summary.phase,'ready')
      assert.ok(!summary.localized && reports.length===2 && reports.every(r=>!r.delivery))
    } catch(error) {
      console.error(supplier,error.message,error.stack.split('\n')[2])
      results.push({supplier,error:true})
    } finally {
      if(page.url().endsWith('/checkout/#/cart'))
        await page.screenshot({path:join(dir,supplier+'.png')})
      await context.close()
    }
  }
} finally {
  writeFileSync(join(dir,'resultados.json'),JSON.stringify(results,null,2))
  await browser.close()
}
assert.equal(results.filter(r=>r.phase==='ready').length,cases.length)
