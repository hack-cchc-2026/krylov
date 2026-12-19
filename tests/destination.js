// Páginas locales interceptadas en memoria. Las direcciones ficticias jamás
// salen del navegador de prueba ni se muestran en las evidencias públicas.
import assert from 'node:assert/strict'
import { fillDestination, readDestination } from '../checkout/address.js'
import { dayAfter, today } from '../engine/calendar.js'

export async function verifyDestination(browser) {
  const page=await browser.newPage({serviceWorkers:'block'})
  const address={street:'Calle de prueba',number:'101',district:'Ñuñoa'}
  const store='Rosen Chile'
  try{
    await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<html lang="es"><meta charset="UTF-8"></html>'}))
    await page.goto('https://www.rosen.cl/checkout/')
    await page.setContent('<form><label>Calle<input id="a"></label><label>Número de calle<input id="b"></label><label>Número de tarjeta<input id="c"></label></form>')
    assert.ok(await fillDestination(page,store,address))
    assert.equal(await page.locator('#a').inputValue(),address.street)
    assert.equal(await page.locator('#b').inputValue(),address.number)
    assert.equal(await page.locator('#c').inputValue(),'')
    assert.equal(await fillDestination(page,store,{...address,street:'Cambio'}),false)
    await page.setContent('<input aria-label="Calle"><input aria-label="Calle">')
    assert.equal(await fillDestination(page,store,address),false)
    await page.setContent('<input type="search" placeholder="Busca tu dirección">')
    assert.ok(await fillDestination(page,store,address))
    assert.equal(await page.locator('input').inputValue(),'Calle de prueba 101, Ñuñoa')
    await page.setContent('<main><div>Calle de prueba 101, Ñuñoa</div><p>Entrega mañana</p><p>Despacho a domicilio $7.990</p><p>Subtotal $499.990</p></main>')
    assert.deepEqual(await readDestination(page,store,address),{source:'checkout',date:dayAfter(today(),1),cost:7990,subtotal:499990})
    assert.equal(await readDestination(page,store,{...address,number:'100'}),null)
  }finally{await page.close()}
}
