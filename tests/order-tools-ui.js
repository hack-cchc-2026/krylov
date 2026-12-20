// Comprueba la carga bajo demanda sin navegar a las tiendas ni iniciar carritos reales.
import assert from 'node:assert/strict'
import {launchBrowser} from './browser.js'
import {setup,seed604} from './host/harness.js'

const host=await setup(null)
let browser
try {
  const {saleId}=await seed604(host)
  browser=await launchBrowser()
  const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'})
  page.setDefaultTimeout(15000)
  const {baseUrl}=host
  await page.request.get(baseUrl)
  const endpoint=baseUrl+'/api/'+saleId
  const {version}=await (await page.request.get(endpoint)).json()
  const response=await page.request.post(endpoint,{headers:{Origin:baseUrl},
    data:{type:'configure',version,patch:{work:true,budget:3000000}}})
  assert.equal(response.status(),200)
  const requests=[],operations=[],errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  page.on('request',request=>{
    const url=new URL(request.url())
    if(url.origin!==baseUrl)return
    requests.push(url.pathname)
    if(request.method()==='POST' && request.url()===endpoint) {
      const body=request.postDataJSON()
      operations.push(body.op || body.type)
    }
  })
  const go=view=>page.goto(baseUrl+'/?s='+saleId+'&vista='+view)
  const el=selector=>page.locator(selector).first()
  const click=selector=>el(selector).click()
  const action=key=>click('[data-action="'+key+'"]')
  await go('cotizacion')
  await el('.route-box>summary').waitFor()
  assert.ok(!requests.includes('/api/'+saleId))
  assert.equal(requests.filter(path=>path==='/api/'+saleId+'/events').length,1)
  assert.deepEqual(requests.filter(path=>/^\/(checkout|logistics|guest-shops|store-check|destination|furniture-worker)\./.test(path)),[])
  await click('.route-box>summary')
  await el('[data-store-check=start]').waitFor()
  assert.ok(!requests.includes('/guest-shops.js'))
  await click('[data-check-mode=items]')
  await el('[name=scope]').selectOption('point')
  await el('[data-route=appliances]').waitFor()
  await click('[data-check-mode=guests]')
  await el('[data-guest=finder]').waitFor()
  await click('[data-check-mode=stores]')
  await el('[data-store-check=start]').waitFor()
  assert.equal(operations.filter(op=>op==='storeOptions').length,1)
  assert.ok(!requests.includes('/checkout.js'))
  await action('prepare')
  await el('[data-cart=start]').waitFor()
  assert.ok(requests.includes('/checkout.js'))
  assert.ok(requests.includes('/checkout.css'))
  assert.ok(!operations.includes('carts'))
  await action('reopen')
  await el('[data-action=prepare]').waitFor()
  operations.length=0
  requests.length=0
  await go('catalogo')
  await el('.catalog-option').waitFor()
  assert.ok(operations.includes('discover'))
  assert.ok(!operations.includes('storeOptions'))
  assert.ok(!requests.includes('/checkout.js'))
  assert.ok(!requests.includes('/store-check.js'))
  await page.setViewportSize({width:390,height:844})
  assert.ok(await el('.order-scroll').evaluate(node=>node.scrollWidth<=node.clientWidth+1))
  assert.deepEqual(errors,[])
  console.log('Cotización, despacho, tiendas, catálogo y carritos bajo demanda correctos.')
} finally {
  await browser?.close()
  await host.close()
}
