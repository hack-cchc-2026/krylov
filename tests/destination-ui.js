// El navegador aislado recibe las coordenadas públicas de la sede de Ñuñoa.
// No se consulta la ubicación real del usuario, ni tiendas ni mapas.
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {launchBrowser} from './browser.js'
import {geocode} from '../checkout/geocode.js'

process.env.HABITA_DATA=mkdtempSync(join(tmpdir(),'habita-delivery-point-'))
process.env.PORT='0'
delete process.env.HABITA_ENSAYO
const {server}=await import('../server.js')
if (!server.listening) await new Promise(resolve=>server.once('listening',resolve))
const root='http://127.0.0.1:'+server.address().port
let browser
try {
  browser=await launchBrowser()
  const page=await browser.newPage({
    viewport:{width:390,height:844},locale:'es-CL',timezoneId:'America/Santiago',
    geolocation:{latitude:-33.45423,longitude:-70.59367,accuracy:15},permissions:['geolocation']
  })
  const requests=[]
  page.on('request',r=>requests.push(r.url()))
  await page.goto(root+'/unidades.html')
  await page.waitForSelector('h1')
  await page.addStyleTag({url:root+'/destination.css'})
  await page.evaluate(async()=>{
    const {destinationFields,bindDestination,readDestination}=await import('/destination.js')
    const main=document.querySelector('main')
    window.mount=district=>{
      main.innerHTML=destinationFields(district)
      bindDestination(main,()=>{})
    }
    window.readInput=()=>readDestination(main)
    window.mount('Ñuñoa')
  })
  const checked=page.locator('[name=confirmed]')
  const point=page.locator('[name=coordinates]')
  const street=page.locator('[name=street]')
  const number=page.locator('[name=number]')
  const read=()=>page.evaluate(()=>window.readInput())
  const before=requests.length
  assert.equal(await point.inputValue(),'')
  await page.locator('[data-destination=public]').click()
  await assert.rejects(read(),/Confirma/)
  await checked.check()
  const sample=geocode(await read(),'Ñuñoa')
  assert.equal(sample.number,'3550')
  assert.equal(sample.source,'public')
  assert.equal(await page.evaluate(()=>document.body.scrollWidth<=innerWidth+1),true)
  const folder=process.env.EVIDENCE || 'evidence/destino'
  mkdirSync(folder,{recursive:true})
  await page.screenshot({path:join(folder,'destino.png')})
  await number.fill('3551')
  assert.equal(await checked.isChecked(),false)
  assert.equal(await point.inputValue(),'')
  await number.fill('3550')
  await point.fill('-33,45423; -70,59367')
  await checked.check()
  assert.equal(geocode(await read(),'Ñuñoa').source,'manual')
  await page.locator('[data-destination=gps]').click()
  await page.waitForFunction(()=>document.querySelector('.point-status').textContent.includes('15 m'))
  await assert.rejects(read(),/Confirma/)
  await checked.check()
  assert.equal(geocode(await read(),'Ñuñoa').source,'gps')
  await page.evaluate(()=>window.mount('Providencia'))
  assert.equal(await street.inputValue(),'')
  assert.equal(await page.locator('[data-destination=public]').count(),0)
  await street.fill('Av. Irarrázaval')
  await number.fill('3550')
  await point.fill('-33.45423, -70.59367')
  await checked.check()
  const wrong=await read()
  assert.throws(()=>geocode(wrong,'Providencia'),/fuera del límite/)
  assert.deepEqual(requests.slice(before).filter(url=>!url.startsWith(root+'/type/')),[])
  assert.equal(await page.evaluate(()=>[sessionStorage,localStorage].some(storage=>JSON.stringify(storage).includes('3550'))),false)
  // Camino integrado de rechazo. El punto de Santiago queda fuera de
  // Ñuñoa, por lo que la consulta termina antes de llamar a la tienda.
  const session='POINT001'
  const endpoint=root+'/api/'+session
  const configured=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json',Origin:root},
    body:JSON.stringify({type:'configure',patch:{district:'Ñuñoa'},version:1})})
  assert.equal(configured.ok,true)
  await page.setViewportSize({width:1440,height:900})
  await page.goto(root+'/?s='+session+'&vista=planta')
  await page.locator('[data-action=review]').first().click()
  await page.locator('.route-box>summary').click()
  await page.locator('[data-check-mode=items]').click()
  await page.locator('[name=scope]').selectOption('point')
  await page.locator('[data-destination=public]').click()
  await checked.check()
  await page.locator('[name=share][value=Mademsa]').check()
  await page.locator('.delivery-point').screenshot({path:join(folder,'integrado.png')})
  await point.fill('-33.43693,-70.65027')
  assert.equal(await checked.isChecked(),false)
  await checked.check()
  const result=page.waitForResponse(r=>r.request().method()==='POST' && r.request().postDataJSON().type==='dispatch' && r.request().postDataJSON().op==='start')
  await page.locator('[data-route=search]').click()
  assert.equal((await result).status(),400)
  await page.locator('.route-progress').filter({hasText:/fuera del límite/}).waitFor()
  assert.doesNotMatch(JSON.stringify(await (await fetch(endpoint)).json()),/3550|33\.43693/)
  console.log('Se comprobó la dirección pública, la posición manual y la geolocalización de prueba sin conexiones externas.')
  // Contrato visual aislado. Ninguna credencial ni solicitud de red real.
  await page.setViewportSize({width:390,height:844})
  await page.goto(root+'/unidades.html')
  await page.waitForSelector('h1')
  await page.addStyleTag({url:root+'/store-check.css'})
  page.setDefaultTimeout(6500)
  await page.evaluate(async()=>{
    const {bindStoreCheck}=await import('/store-check.js')
    const host=document.createElement('div')
    host.className='store-check'
    document.querySelector('main').replaceChildren(host)
    const stores=['IKEA Chile','Rosen Chile','Sodimac'].map(supplier=>({supplier,exact:true,units:1}))
    const state={settings:{district:'Ñuñoa',keys:'2026-12-17',deadline:'2026-12-21'}}
    window.calls=[]
    window.disconnect=bindStoreCheck(host,state,async (op,input)=>{
      if(op==='storeOptions')return {stores}
      if(op==='checkStores'){
        window.calls.push(input)
        return {token:'prueba-local'}
      }
      const last=window.calls.at(-1)
      const checkedAt=new Date().toISOString(),expiresAt=new Date(Date.now()+50000).toISOString()
      const rows=stores.map(({supplier,units})=>{
        const exact=last.stores.includes(supplier)
        return {supplier,units,matched:1,subtotal:10000,expected:10000,scope:exact?'address':'cart',
          ...(exact?{date:'2026-12-19',cost:1000,status:'onTime'}:{status:'pending'})}
      })
      return {result:{stores:rows,checkedAt,expiresAt,total:{shipping:3000,delivered:33000,lastDate:'2026-12-19'}}}
    })
  })
  const consent=page.locator('[name=storeConsent]')
  const door=page.locator('[name=storeNumber]')
  const verify=page.locator('[data-store-check=start]')
  const resultRows=page.locator('[data-store-check=result]')
  await consent.first().waitFor()
  assert.equal(await page.locator('[name=storeConsent]:checked').count(),0)
  assert.equal(await door.isVisible(),false)
  await consent.nth(1).check()
  await verify.click()
  assert.equal(await page.evaluate(()=>window.calls.length),0)
  await page.locator('[data-store-check=sample]').click()
  await verify.click()
  await resultRows.locator('[data-scope=address]').first().waitFor().catch(async error=>{
    console.log(await page.locator('.store-check').innerText())
    throw error
  })
  const first=await page.evaluate(()=>window.calls[0])
  assert.deepEqual(first.stores,['Rosen Chile'])
  assert.deepEqual(first.address,{street:'Av. Irarrázaval',number:'3550',district:'Ñuñoa'})
  assert.equal(first.shareAddress,true)
  assert.equal(await resultRows.locator('.check-total').count(),0)
  await consent.nth(0).check()
  assert.equal(await resultRows.innerText(),'')
  await consent.nth(2).check()
  await verify.click()
  await resultRows.locator('.check-total').waitFor()
  assert.match(await resultRows.innerText(),/33\.000/)
  await door.fill('3551')
  assert.equal(await resultRows.innerText(),'')
  for(const input of await consent.all())await input.uncheck()
  assert.equal(await door.inputValue(),'')
  assert.equal(await door.isVisible(),false)
  assert.equal(await page.evaluate(()=>[sessionStorage,localStorage].some(storage=>JSON.stringify(storage).includes('3550'))),false)
  await page.evaluate(()=>window.disconnect())
  console.log('Permisos por tienda, envío parcial, total completo y borrado de domicilio verificados con respuestas en memoria.')
} finally {
  await browser?.close()
  server.closeAllConnections()
  server.close()
}
