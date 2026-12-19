// Prueba local del DOM de invitado. Usa orígenes de tienda para validar las
// rutas, con red desactivada y documentos sintéticos servidos por Playwright.
import assert from 'node:assert/strict'
import { launchBrowser } from '../checkout/browser.js'
import { dayAfter, today } from '../engine/calendar.js'
import { carts } from '../checkout/stores.js'
import { guestReceipt, guestStep, guideGuest } from '../checkout/guest.js'

const place = { street:'Av. Irarrázaval', number:'3550', district:'Ñuñoa' }
const other = { ...place, number:'3551' }
const date = dayAfter(today(), 4)
const contacts = `
  <form onsubmit="event.preventDefault(); window.attempts.push('submit')">
    <input autocomplete="name"><input name="rut">
    <input type="email"><input type="tel">
    <button onclick="window.attempts.push('pay')">Confirmar y pagar</button>
  </form>
  <script>
    window.attempts = []
    document.querySelector('form').addEventListener('input', () => window.attempts.push('input'))
  </script>`

function ikeaList(id, options) {
  return `<input id="shipping-${id}" readonly onclick="this.nextElementSibling.hidden=false">
    <ul hidden>${options.map(option => `<li onclick="this.parentNode.previousElementSibling.value=this.textContent; this.parentNode.hidden=true">${option}</li>`).join('')}</ul>`
}

const ikea = `
  <section>000.000.01 <input aria-label="Cantidad" value="2"></section>
  <div>Subtotal incl. IVA $100.000</div>
  <div>Al hacer click en "ir a pagar" estás aceptando nuestra Política de privacidad</div>
  <button onclick="history.pushState({},'', '/cl/es/checkout/details'); document.querySelector('main').hidden=false">Ir a pagar</button>
  <main hidden>
    ${ikeaList('region',['Valparaíso','Región Metropolitana de Santiago'])}
    ${ikeaList('commune',['Macul','Ñuñoa'])}
    <input id="shipping-addressOne">
    ${contacts}
  </main>`

const rosen = `
  <a class="product-item-photo" href="/prueba">Cama</a>
  <input id="cart-1" class="qty" value="1">
  <div>Resumen de compra</div><div>Subtotal $100.000</div>
  <div>Costo de envío no incluido</div>
  <div class="shipping-info-action">Ñuñoa · Opciones de entrega</div>
  <button class="checkout mp-btn-checkout" title="Go to Checkout" onclick="this.nextElementSibling.hidden=false">Continuar</button>
  <button class="action-continue-guest" hidden onclick="this.hidden=true; this.nextElementSibling.hidden=false">Continuar como invitado</button>
  <main hidden>
    <select id="region_id"><option>Región</option><option>Valparaíso</option><option>Metropolitana</option></select>
    <select id="city_id"><option>Comuna</option><option>Macul</option><option>Ñuñoa</option></select>
    <input id="street_1" oninput="document.querySelector('aside').hidden=false"><input id="street_2">
    <aside hidden>
      <div class="pac-item" onclick="window.attempts.push('wrong district')">
        <span class="pac-item-query">Irarrázaval 3550</span><span>Macul, Chile</span>
      </div>
      <div class="pac-item" onclick="street_1.value='Avenida Irarrázaval'; street_2.value='3550'; this.parentNode.hidden=true">
        <span class="pac-item-query">Avenida Irarrázaval 3550</span><span>Ñuñoa, Chile</span>
      </div>
    </aside>
    ${contacts}
  </main>`

function summary({sku, qty}) {
  return `<main>
    <div>Despacho a Avenida Irarrázaval 3550</div><div>Ñuñoa</div>
    <div>SKU ${sku}</div><div>Cantidad ${qty}</div><div id="stock">Stock disponible</div>
    <div>Fecha de entrega ${date.split('-').reverse().join('/')}</div>
    <div>Subtotal $100.000</div><div>Costo de envío $7.500</div><div>Total $107.500</div>
    <input hidden autocomplete="cc-number">
    <button onclick="this.textContent='Error'">Pagar</button>
  </main>`
}

async function testStore(browser, supplier, cartHTML, reviewPath, sku, qty) {
  const cart = carts[supplier]
  const review = new URL(reviewPath,cart).href
  const line = { supplier, sku, qty, subtotal:100000, url:new URL('/prueba',cart).href }
  const documents = new Map([[cart,cartHTML],[review,summary(line)]])
  const requests = [], errors = []
  const page = await browser.newPage({ offline:true, serviceWorkers:'block', locale:'es-CL' })
  page.setDefaultTimeout(3500)
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', route => {
    const request = route.request()
    requests.push(request.method()+' '+request.url())
    if (!documents.has(request.url()) || request.method()!=='GET' || !request.isNavigationRequest()) return route.abort()
    return route.fulfill({ contentType:'text/html; charset=utf-8', body:documents.get(request.url()) })
  })
  const guide = (destination=place) => guideGuest(page,supplier,[line],destination,{advance:true,policy:true})
  const receipt = (destination=place) => guestReceipt(page,supplier,[line],destination)
  try {
    await page.goto(cart)
    assert.equal(await guestStep(page,supplier),'cart')
    await assert.rejects(guideGuest(page,supplier,[{...line,qty:qty+1}],place,{advance:true,policy:true}), /carrito/)
    if (supplier==='IKEA Chile') {
      await assert.rejects(guideGuest(page,supplier,[line],place,{advance:true}), /política/)
    } else {
      await assert.rejects(guide({...place,district:'Macul'}), /comuna/)
    }
    assert.equal(await guestStep(page,supplier),'cart')
    assert.equal(await guide(),'entered')
    assert.deepEqual(await receipt(),{step:'identity',quote:null})
    assert.equal(await guide(other),'different')
    await page.evaluate(()=>document.body.insertAdjacentHTML('beforeend','<input autocomplete="cc-number">'))
    await assert.rejects(guide(),{status:409})
    await page.locator('input[autocomplete="cc-number"]').evaluate(el=>el.remove())
    const address = await page.locator('main > input, main > select').evaluateAll(nodes => nodes.map(el => el.value))
    assert.deepEqual(address,supplier==='IKEA Chile'
      ? ['Región Metropolitana de Santiago','Ñuñoa','Av. Irarrázaval 3550']
      : ['Metropolitana','Ñuñoa','Avenida Irarrázaval','3550'])
    assert.deepEqual(await page.locator('form input').evaluateAll(inputs => inputs.map(el => el.value)),['','','',''])
    assert.deepEqual(await page.evaluate(() => window.attempts),[])

    // Solo la prueba cambia de pantalla, sin completar el formulario.
    await page.goto(review)
    const quote = { source:'checkout', addressMatched:true, stockVerified:true, cost:7500, date, subtotal:100000 }
    assert.deepEqual(await receipt(),{step:'review',quote})
    assert.equal((await receipt(other)).quote,null)
    await page.locator('#stock').evaluate(node => node.textContent='Sin stock')
    assert.equal((await receipt()).quote,null)
    await page.locator('#stock').evaluate(node => node.textContent='Stock disponible')
    assert.deepEqual((await receipt()).quote,quote)
    await page.locator('[autocomplete="cc-number"]').evaluate(el => el.hidden=false)
    assert.equal(await guestStep(page,supplier),null)
    await assert.rejects(guide(),{status:409})
    assert.equal((await receipt()).quote,null)
    assert.equal(await page.locator('button').innerText(),'Pagar')
    assert.deepEqual(requests,['GET '+cart,'GET '+review])
    assert.deepEqual(errors,[])
    console.log(supplier,'· invitado y resumen sintéticos verificados sin red')
  } finally {
    await page.close()
  }
}

const browser = await launchBrowser(true, ['--disable-gpu','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'])
try {
  await testStore(browser,'IKEA Chile',ikea,'/cl/es/checkout/review','000.000.01',2)
  await testStore(browser,'Rosen Chile',rosen,'/checkout/shipping','00000002',1)
} finally {
  await browser.close()
}
