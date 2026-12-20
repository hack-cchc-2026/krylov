// Comprueba la primera consulta por voz, la reapertura y la hoja de impresión.
import assert from 'node:assert/strict'
import {launchBrowser} from './browser.js'
import {setup,seed604} from './host/harness.js'
import {installVoice,say} from './host/voice.js'

const host=await setup(null)
let browser
try {
  const {saleId}=await seed604(host)
  browser=await launchBrowser()
  const page=await browser.newPage({reducedMotion:'reduce'})
  page.setDefaultTimeout(16000)
  await installVoice(page)
  const requests=[],errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  page.on('request',request=>{
    const path=new URL(request.url()).pathname
    if(path.includes('/offers/'))requests.push(path.split('/').at(-1))
  })
  await page.goto(host.baseUrl+'/ventas.html')
  const endpoint=host.baseUrl+'/api/'+saleId
  const {version}=await (await page.request.get(endpoint)).json()
  const saved=await page.request.post(endpoint,{headers:{Origin:host.baseUrl},
    data:{type:'configure',version,patch:{work:true}}})
  assert.equal(saved.status(),200)
  await page.goto(host.baseUrl+'/?s='+saleId+'&vista=planta')
  const click=key=>page.locator('[data-action="'+key+'"]').first().click()
  const quote=page.locator('#offer-dialog .offers-total')
  const open=async()=>{
    await click('menu')
    await click('offers')
    await quote.waitFor()
  }
  await click('menu')
  await page.locator('[data-action=offers]').waitFor()
  await page.keyboard.press('Escape')
  assert.deepEqual(requests,[])
  assert.match(await say(page,'readQuote'),/conocidos/)
  assert.equal(requests.filter(path=>path==='read-quote').length,1)
  assert.ok(!requests.includes('summary'))

  await open()
  assert.equal(requests.filter(path=>path==='index.js').length,1)
  await page.keyboard.press('Escape')
  await quote.waitFor({state:'hidden'})
  requests.length=0
  await click('view:inside')
  await page.waitForTimeout(300)
  assert.deepEqual(requests,[])
  await open()
  assert.equal(requests.filter(path=>path==='read-quote').length,1)
  assert.equal(requests.filter(path=>path==='summary').length,1)
  await page.locator('#offer-dialog [data-action=save]').click()
  await page.locator('#offer-dialog [data-status=saved]').waitFor()
  requests.length=0
  await page.reload()
  await page.locator('html.offers-printing .offers-print h1').waitFor({state:'attached'})
  assert.ok(!requests.includes('read-quote'))
  assert.deepEqual(errors,[])
  console.log('Cotización bajo demanda, voz, reapertura e impresión correctas.')
} finally {
  await browser?.close()
  await host.close()
}
