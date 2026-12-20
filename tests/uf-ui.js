// Prueba con el SII y una sesión local temporal, sin informar el monto al SII.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import sharp from 'sharp'
import { launchBrowser } from './browser.js'
import { today } from '../engine/calendar.js'
import { money } from '../public/ui.js'

process.env.HABITA_DATA = mkdtempSync(join(tmpdir(), 'habita-uf-'))
process.env.PORT = '0'
delete process.env.HABITA_ENSAYO
const {server} = await import('../server.js')
if (!server.listening) await new Promise(resolve => server.once('listening', resolve))
const origin = 'http://127.0.0.1:' + server.address().port
const folder = process.env.EVIDENCE || 'evidence/uf'
mkdirSync(folder, {recursive:true})
const results = {errors:[], widths:[]}
let browser
try {
  browser = await launchBrowser()
  const page = await browser.newPage({viewport:{width:1440,height:900},locale:'es-CL',timezoneId:'America/Santiago',reducedMotion:'reduce'})
  page.on('pageerror', e => results.errors.push(e.message))
  page.setDefaultTimeout(18000)
  const shot = async name => sharp(await page.screenshot()).webp({quality:93}).toFile(join(folder, name+'.webp'))
  const endpoint = origin + '/api/indicators/uf'
  const requests = []
  page.on('request', r => { if (r.url().startsWith(endpoint)) requests.push({url:r.url(),method:r.method()}) })
  await page.goto(origin+'/?vista=planta')
  await page.locator('[data-action=edit]').first().click()
  const form = page.locator('form#request')
  const summary = form.locator('budget-uf summary')
  const input = form.locator('budget-uf input')
  const apply = form.locator('budget-uf button')
  const budget = form.locator('[name=budget]')
  const first = await budget.inputValue()
  assert.equal(requests.length, 0)
  const response = page.waitForResponse(endpoint)
  await summary.click()
  const uf = results.uf = await (await response).json()
  console.log(uf)
  assert.equal(uf.date, today())
  assert.equal(await form.locator('#uf-info a').getAttribute('href'), uf.source)
  assert.deepEqual(requests, [{url:endpoint,method:'GET'}])
  assert.ok(await apply.isDisabled())
  await input.fill('60.000')
  assert.ok(await apply.isDisabled())
  await input.fill('60')
  assert.equal(await budget.inputValue(), first)
  const pesos = results.pesos = Math.floor(60 * uf.cents / 100)
  assert.equal(await apply.innerText(), 'Usar '+money(pesos))
  for (const [width,height] of [[1440,900],[1159,555],[390,844],[320,568]]) {
    await page.setViewportSize({width,height})
    await input.evaluate(el=>el.scrollIntoView({block:'center'}))
    await page.waitForTimeout(350)
    await shot('uf-'+width)
    const clipped = await form.locator('.brief-options').evaluate(el=>el.scrollWidth > el.clientWidth + 1)
    results.widths.push({width,clipped})
    assert.equal(clipped,false)
  }
  await page.setViewportSize({width:1440,height:900})
  await form.locator('[type=submit]').click()
  await form.getByText(/Usa el monto/).waitFor()
  assert.equal(await budget.inputValue(), first)
  await apply.click()
  assert.equal(await budget.inputValue(), money(pesos))
  assert.match(await summary.innerText(), /60 UF/)
  await form.locator('.preview-price').waitFor()
  await shot('convertido')
  await form.locator('budget-control button').last().click()
  assert.equal(await budget.inputValue(), money(pesos + 100000))
  assert.equal(await summary.innerText(), 'Calcular en UF')
  await summary.click()
  await input.press('Escape')
  assert.equal(await budget.inputValue(), money(pesos + 100000))
  await page.route(endpoint, route=>route.fulfill({status:503,json:{error:'Sin datos'}}))
  await summary.click()
  await form.getByText(/UF sin verificar/).waitFor()
  await input.fill('61')
  assert.ok(await apply.isDisabled())
  await shot('sin-conexion')
  await budget.fill('2450000')
  assert.equal(await budget.inputValue(), money(2450000))
  await page.unroute(endpoint)
  await summary.click()
  await form.locator('#uf-info a').waitFor()
  await input.fill('60,50')
  await input.press('Enter')
  const final = results.final = Math.floor(6050 * uf.cents / 10000)
  assert.equal(await budget.inputValue(),money(final))
  const configured = page.waitForResponse(r=>r.request().method()==='POST' && r.request().postDataJSON()?.type==='configure')
  await form.locator('[type=submit]').click()
  const state = await (await configured).json()
  assert.equal(state.settings.budget, final)
  await page.goto(origin+'/?vista=3d&ambiente=piloto')
  await page.locator('[data-action=chat]').first().click()
  const decision=page.waitForResponse(r=>r.request().method()==='POST' && r.request().postDataJSON()?.type==='interpret',{timeout:45000})
  await page.locator('[data-action="suggest:2"]').click()
  const {patch,message}=await (await decision).json()
  assert.equal(patch.budget,pesos)
  assert.equal(patch.work,true)
  assert.equal(patch.style,'japandi')
  await form.locator('.reply').filter({hasText:'SII'}).waitFor()
  assert.equal(await form.locator('[name=budget]').inputValue(),money(pesos))
  assert.match(await page.locator('#stage canvas').getAttribute('aria-description'),/Escritorio/i)
  results.chat=message
  await page.waitForTimeout(1550)
  await shot('chat-uf')
  assert.deepEqual(results.errors, [])
  console.log(results)
} finally {
  writeFileSync(join(folder,'resultado.json'),JSON.stringify(results,null,2))
  await browser?.close()
  server.closeAllConnections()
  server.close()
}
