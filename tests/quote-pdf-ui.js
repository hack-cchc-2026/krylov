// Descarga real desde el visor con carritos locales, sin abrir las tiendas.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { baskets } from '../checkout/index.js'
import { launchBrowser } from './browser.js'
import { setup, seed604 } from './host/harness.js'

const money = value => '$' + value.toLocaleString('es-CL')
const street = 'Pasaje Privado'
const number = '7892231'

async function downloadQuote(page, name, state) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('[data-action=print]').click(),
  ])
  assert.equal(await download.failure(), null)
  assert.match(download.suggestedFilename(), /\.pdf$/i)
  const bytes = await readFile(await download.path())
  assert.equal(bytes.toString('ascii', 0, 5), '%PDF-')
  if (process.env.EVIDENCE) await download.saveAs(join(process.env.EVIDENCE, name + '.pdf'))
  const task = getDocument({data:new Uint8Array(bytes), useSystemFonts:true, verbosity:0})
  const pages = [], links = []
  try {
    const pdf = await task.promise
    assert.equal(pdf.numPages, 1, 'La selección de Arrayán 604 debe caber en una hoja')
    for (let n = 1; n <= pdf.numPages; n++) {
      const sheet = await pdf.getPage(n)
      assert.deepEqual(sheet.view.map(Math.round), [0, 0, 595, 842], 'Se esperaba formato A4')
      const { items } = await sheet.getTextContent()
      const text = items.map(item => item.str).join(' ').replace(/\s+/g, ' ').trim()
      assert.ok(text, 'Se generó una página vacía')
      pages.push(text)
      for (const note of await sheet.getAnnotations()) {
        if (note.subtype === 'Link') links.push(note.url)
      }
    }
  } finally {
    await task.destroy()
  }
  const text = pages.join(' ')
  assert.match(text, /Cotización/i)
  for (const value of [state.unit.label, state.settings.district, money(state.quote.total)]) {
    assert.ok(text.includes(value), 'Falta ' + value)
  }
  const groups = state.prepared?.orders ?? state.quote.schedule
  for (const { seller, subtotal } of groups) {
    assert.ok(text.includes(seller), 'Falta el vendedor ' + seller)
    assert.ok(text.includes(money(subtotal)), 'Falta el subtotal de ' + seller)
  }
  for (const { sku, qty, subtotal } of state.quote.lines) {
    assert.equal(text.split('SKU ' + sku).length, 2, 'El SKU debe aparecer una sola vez ' + sku)
    assert.ok(text.includes(money(subtotal / qty)), 'Falta el precio unitario de ' + sku)
    assert.ok(text.includes(money(subtotal)), 'Falta el subtotal de ' + sku)
  }
  const expected = groups.flatMap(group => group.skus.map(sku => state.catalog.find(item => item.sku === sku).url))
  assert.deepEqual(links, expected, 'Cada fila debe enlazar a la ficha del producto cotizado')
  for (const value of [street, number, state.id]) assert.ok(!text.includes(value), 'El PDF contiene datos privados')
  assert.doesNotMatch(text, /Abrir despacho|Ver tienda|Volver a editar|Guardar PDF|Copiar solicitud/i)
  return text
}

const host = await setup(null)
let browser
try {
  const { saleId } = await seed604(host)
  browser = await launchBrowser()
  const page = await browser.newPage({viewport:{width:1440,height:900}, reducedMotion:'reduce', locale:'es-CL'})
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const { baseUrl } = host
  const endpoint = baseUrl + '/api/' + saleId
  const read = async () => (await page.request.get(endpoint)).json()
  await page.request.get(baseUrl)
  const response = await page.request.post(endpoint, {
    headers:{Origin:baseUrl},
    data:{type:'configure',version:(await read()).version,patch:{work:true,budget:3000000}},
  })
  assert.ok(response.ok())
  await page.route('**/*', route => route.request().url().startsWith(baseUrl + '/') ? route.continue() : route.abort())
  await page.goto(baseUrl + '/?s=' + saleId + '&vista=cotizacion')
  const draft = await read()
  await page.setViewportSize({width:320,height:568})
  assert.ok(await page.locator('.order-actions').evaluate(el => el.scrollWidth <= el.clientWidth + 1))
  await downloadQuote(page, 'cotizacion-previa', draft)
  assert.equal((await read()).version, draft.version)
  await page.setViewportSize({width:1440,height:900})
  await page.locator('[data-action=prepare]').click()
  await page.locator('[data-cart=start]').waitFor()
  const state = await read()
  const entries = [...baskets(state)].map(([supplier, products]) => {
    const subtotal = products.reduce((sum, item) => sum + item.subtotal, 0)
    const lines = products.map(({sku,qty}) => ({sku,qty,actual:qty,status:'verified'}))
    return {supplier,lines,phase:'ready',exact:true,expected:subtotal,subtotal}
  })
  await page.route(endpoint, route => {
    const request = route.request()
    if (request.method() === 'POST' && request.postDataJSON().type === 'carts') return route.fulfill({json:{entries}})
    return route.continue()
  })
  await page.locator('[data-cart=start]').click()
  await page.locator('.basket summary').first().click()
  assert.equal(await page.locator('.basket').count(), entries.length)
  await page.locator('.cart-place summary').click()
  await page.locator('.cart-place [name=street]').fill(street)
  await page.locator('.cart-place [name=number]').fill(number)
  await page.evaluate(() => { window.print = () => { throw new Error('No se debe abrir la impresión') } })
  const initial = await downloadQuote(page, 'cotizacion', state)
  assert.match(initial, /despacho y armado (?:pendientes|por cotizar|por confirmar|no incluidos)/i)
  assert.doesNotMatch(initial, /total con servicios/i)
  assert.equal(await page.locator('.cart-place [name=street]').inputValue(), street)
  assert.equal((await read()).version, state.version)

  // Una tarifa de $0 guardada cuenta como un servicio resuelto.
  const total = state.quote.total + 19990 + 14500
  for (let i = 0; i < state.prepared.orders.length; i++) {
    const group = page.locator('.order-group').nth(i)
    await group.locator('summary').first().click()
    await group.locator('.order-fees summary').click()
    await group.locator('[name=delivery]').fill(i === 0 ? '19990' : '0')
    await group.locator('[name=assembly]').fill(i === 1 ? '14500' : '0')
    await group.locator('[data-costs] button').click()
    await group.locator('.order-services').waitFor()
    if (i === 0) {
      const partial = await downloadQuote(page, 'cotizacion-parcial', await read())
      assert.match(partial, /Despacho \$19\.990/i)
      assert.match(partial, /por cotizar con 2 vendedores/i)
      assert.doesNotMatch(partial, /total con servicios/i)
    }
  }
  assert.equal(await page.locator('.order-total strong').innerText(), money(total))
  await page.locator('.order-top [data-action=home]').click()
  await page.setViewportSize({width:390,height:844})
  const saved = await read()
  const complete = await downloadQuote(page, 'cotizacion-con-servicios', saved)
  assert.match(complete, /total con servicios/i)
  assert.ok(complete.includes(money(total)), 'El total con despacho y armado no coincide con el visor')
  assert.match(complete, /Despacho \$19\.990/i)
  assert.match(complete, /Armado \$14\.500/i)
  assert.equal((await read()).version, saved.version)
  assert.deepEqual(errors, [])
  console.log('PDF descargado antes de preparar, desde los carritos y desde el resumen. Importes, enlaces y privacidad verificados.')
} finally {
  await browser?.close()
  await host.close()
}
