// Prueba voluntaria del carrito real de Sodimac, sin autenticación. Solo entra
// al paso de entrega para observar el requisito. No ingresa ni envía datos.
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launchBrowser } from './browser.js'
import { listings } from '../market/catalog.js'
import { sodimac } from '../checkout/sodimac.js'
import { identifySodimacStep,readSodimacHome } from '../checkout/sodimac-home.js'

const folder=process.env.EVIDENCE || 'evidence/sodimac'
mkdirSync(folder,{recursive:true})
const place={street:'Av. Irarrázaval',number:'3550',district:'Ñuñoa'}
const model=listings.find(i=>i.sku==='110007607')
const lines=[{...model,qty:1,subtotal:model.price}]
const result={at:new Date().toISOString(),sku:model.sku,qty:1,steps:[]}
const browser=await launchBrowser()
try{
  const page=await browser.newPage({locale:'es-CL',timezoneId:'America/Santiago',viewport:{width:1440,height:920},acceptDownloads:false})
  page.setDefaultTimeout(12000)
  const basket=await sodimac(page,lines,place.district,(_sku,data)=>result.product=data)
  assert.equal(result.product.status,'added')
  assert.equal(basket.localized,true)
  assert.deepEqual(basket.quantities,{[model.sku]:1})
  assert.equal(basket.subtotal,model.price)
  result.basket=basket
  const stage=async name=>{
    const current=await identifySodimacStep(page)
    result.steps.push(current)
    assert.equal(await readSodimacHome(page,lines,place),null)
    if(['cart','identity'].includes(current))
      await page.screenshot({path:join(folder,name+'.png'),fullPage:true,animations:'disabled'})
    return current
  }
  assert.equal(await stage('carro'),'cart')
  if(process.env.SODIMAC_VIEW_DELIVERY==='1') {
    const next=page.getByRole('button',{name:'Continuar',exact:true})
    assert.equal(await next.count(),1)
    assert.doesNotMatch(await page.locator('body').innerText(),/al continuar|al hacer clic|confirmar compra|acepto|aceptas|aceptar|reservar|pagar|condiciones/i)
    assert.equal(page.url(),'https://www.sodimac.cl/sodimac-cl/basket')
    await next.click()
    await page.waitForURL('https://www.sodimac.cl/sodimac-cl/checkout/delivery')
    await page.getByText('Ingresa tu correo electrónico para continuar',{exact:true}).waitFor()
    assert.equal(await stage('siguiente'),'identity')
  }
  console.log(result)
} finally {
  await browser.close()
  writeFileSync(join(folder,'resultado.json'),JSON.stringify(result,null,2)+'\n')
}
