import { launchBrowser } from './browser.js'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import sharp from 'sharp'

process.env.HABITA_ENSAYO = '1'
process.env.HABITA_DATA = mkdtempSync(join(tmpdir(), 'habita-review-'))
process.env.PORT = '0'
delete process.env.OPENAI_API_KEY
const { server } = await import('../server.js')
const folder = process.env.EVIDENCE || 'evidence'
mkdirSync(folder, { recursive: true })
const errors = []
let browser
try {
  browser = await launchBrowser()
  const root = 'http://127.0.0.1:' + server.address().port
  const context = await browser.newContext({
    viewport: { width: 1366, height: 768 }, locale: 'es-CL',
    timezoneId: 'America/Santiago', reducedMotion: 'reduce',
  })
  context.setDefaultTimeout(8000)
  await context.route('**/*', route => {
    if (route.request().url().startsWith(root + '/')) return route.continue()
    errors.push(route.request().url())
    return route.abort()
  })
  context.on('page', p => {
    p.on('pageerror', error => errors.push(error.message))
    p.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
  })
  const buyer = await context.newPage()
  const button = (name, page = buyer) => page.locator('[data-action="' + name + '"]').first()
  const click = (name, page) => button(name, page).click()
  const wait = selector => buyer.locator(selector).first().waitFor()
  async function save(name, p = buyer) {
    await p.waitForTimeout(270)
    await sharp(await p.screenshot()).webp({ quality: 92 }).toFile(join(folder, name + '.webp'))
  }
  const matchesScene = async state => {
    const description = await buyer.locator('canvas').getAttribute('aria-description')
    const instances = Array.from(description.matchAll(/\(([A-Z]+-\d+)\)/g), m => m[1])
    assert.deepEqual(instances.sort(), state.quote.lines.flatMap(l => Array(l.qty).fill(l.sku)).sort())
  }
  await buyer.goto(root)
  await wait('.intro')
  const id = new URL(buyer.url()).searchParams.get('s')
  const state = () => fetch(root + '/api/' + id).then(r => r.json())
  await click('menu')
  const [provider] = await Promise.all([context.waitForEvent('page'), buyer.locator('.provider-link').click()])
  await provider.setViewportSize({ width: 360, height: 720 })
  await provider.locator('summary').click()
  await click('stock:SOFA-1', provider)
  await provider.getByText('Reponer').first().waitFor()
  await buyer.reload()
  await wait('.intro:not(.quote)')
  assert.equal((await state()).configured, false)
  await click('stock:SOFA-1', provider)
  await buyer.locator('#notice.on').waitFor()
  await click('edit')
  const brief = buyer.locator('textarea')
  await buyer.selectOption('[name=mode]', 'ai')
  await brief.fill('Conserva la cama y arma una oficina para teletrabajar')
  await click('read')
  await wait('.response')
  assert.match(await buyer.innerText('.response'), /reglas locales/i)
  assert.match(await buyer.innerText('.response'), /Con escritorio y silla/)
  await save('encargo')
  await buyer.locator('#request [type=submit]').click()
  await wait('.quote')
  const configured = await state()
  assert.equal(configured.settings.work, true)
  assert.equal(configured.placements.length, 14)
  assert.ok(configured.settings.locks.includes('bed'))
  await matchesScene(configured)
  for (const line of configured.quote.lines) {
    await click('review')
    await click('pick:' + line.kind)
    await wait('aside [data-action=lock]')
    assert.ok((await buyer.innerText('aside')).includes(line.sku))
    await save('ficha-' + line.kind)
    await click('home')
  }
  await click('edit')
  await brief.fill('Quita el escritorio')
  await click('read')
  await buyer.locator('.response').filter({hasText:'Sin puesto de trabajo'}).waitFor()
  // Incluir el siguiente turno posible incluso si hoy es víspera de fin de semana.
  const limit = new Date(Date.parse(configured.today) + 7 * 86400000).toISOString().slice(0, 10)
  await buyer.fill('[name=deadline]', limit)
  await buyer.locator('#request [type=submit]').click()
  await wait('.quote')
  const base = await state()
  assert.equal(base.settings.work, false)
  assert.equal(base.placements.length, 12)
  assert.deepEqual(base.settings.locks, ['bed'])
  await matchesScene(base)
  await click('stock:BED-1', provider)
  await wait('.comparison')
  await click('stock:SOFA-1', provider)
  await wait('[data-action=repair]')
  await save('dos-quiebres')
  const plan = await state()
  assert.ok(plan.repair.choices.bed && plan.repair.choices.sofa)
  await click('inspect:bed')
  await wait('[data-action=repair]')
  for (const sku of Object.values(plan.repair.choices)) {
    assert.ok((await buyer.locator('canvas').getAttribute('aria-description')).includes('(' + sku + ')'))
  }
  await click('repair')
  await wait('.quote')
  const revised = await state()
  assert.ok(revised.quote.feasible)
  assert.ok(revised.settings.locks.includes('bed'))
  assert.equal(revised.quote.total, plan.repair.total)
  assert.equal(revised.approved, null)
  await matchesScene(revised)
  await click('stock:RUG-1', provider)
  await wait('.comparison')
  await provider.locator('summary').click()
  await click('stock:RUG-2', provider)
  await buyer.getByText(/No queda un modelo/).waitFor()
  await save('sin-alternativa')
  await click('review')
  assert.ok(await button('approve').isDisabled())
  await click('stock:RUG-2', provider)
  await click('accept')
  await wait('.quote')
  const fixed = await state()
  assert.ok(fixed.quote.feasible)
  assert.equal(fixed.settings.choices.rug, 'RUG-2')
  await matchesScene(fixed)
  await click('deliveries')
  await click('supplier:0')
  assert.equal(await buyer.locator('.plan rect:not(.dim)').count(),
    fixed.placements.filter(p => fixed.quote.schedule[0].skus.includes(fixed.settings.choices[p.kind])).length)
  await save('destino')
  await click('home')
  await click('review')
  await click('conditions')
  await click('approve')
  await wait('[data-action=print]')
  await provider.locator('.timeline').waitFor()
  const approved = await state()
  await matchesScene(approved)
  await save('recepcion-en-vivo', provider)
  assert.ok((await provider.innerText('body')).includes(approved.approved.id))
  assert.deepEqual(errors, [])
  const result = { id, categories: base.quote.lines.length + 2, before: base.quote.total, after: revised.quote.total,
    replacements: plan.repair.choices, recovered: fixed.quote.total, orders: approved.approved.orders.length, errors }
  writeFileSync(join(folder, 'exploracion.json'), JSON.stringify(result, null, 2))
  console.log(result)
} catch (error) {
  console.error(errors)
  throw error
} finally {
  await browser?.close()
  server.closeAllConnections()
  server.close()
}
