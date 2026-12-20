import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import sharp from 'sharp'
import { launchBrowser } from './browser.js'

process.env.HABITA_ENSAYO = '1'
process.env.HABITA_DATA = mkdtempSync(join(tmpdir(), 'habita-duo-'))
process.env.PORT = '0'
delete process.env.OPENAI_API_KEY
const { server } = await import('../server.js')
const folder = process.env.EVIDENCE || 'evidence/jurado'
mkdirSync(folder, { recursive: true })
const log = { plans: [], errors: [] }
let browser
try {
  browser = await launchBrowser()
  const root = 'http://127.0.0.1:' + server.address().port
  const context = await browser.newContext({
    viewport: { width: 1366, height: 768 }, locale: 'es-CL',
    timezoneId: 'America/Santiago', reducedMotion: 'reduce',
  })
  context.setDefaultTimeout(8500)
  await context.route('**/*', route => {
    if (route.request().url().startsWith(root + '/')) return route.continue()
    log.errors.push(route.request().url())
    return route.abort()
  })
  const page = await context.newPage()
  page.on('dialog', dialog => dialog.accept())
  page.on('pageerror', e => log.errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') log.errors.push(m.text()) })
  const buyer = page.frameLocator('#home')
  const provider = page.frameLocator('#vendor')
  const button = (action, frame = buyer) => frame.locator('[data-action="' + action + '"]').first()
  const click = (action, frame) => button(action, frame).click()
  const wait = (selector, frame = buyer) => frame.locator(selector).first().waitFor()
  const id = () => new URL(page.url()).searchParams.get('s')
  const state = async () => (await fetch(root + '/api/' + id())).json()
  const shot = async name => {
    await page.waitForTimeout(380)
    await sharp(await page.screenshot()).webp({ quality: 93 }).toFile(join(folder, name + '.webp'))
  }
  const size = async (width, height) => {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(140)
    for (const f of page.frames()) {
      if (await f.evaluate(() => innerWidth && document.documentElement.scrollWidth > innerWidth + 1)) {
        throw new Error('Desborde horizontal a ' + width + 'px en ' + f.url())
      }
    }
  }
  const initial = async () => {
    await wait('.opening')
    await wait('.waiting', provider)
    const seed = await state()
    assert.equal(seed.configured, false)
    assert.equal(seed.approved, null)
    assert.ok((await provider.locator('.reference').innerText()).includes(id()))
    assert.equal(await button('stock:SOFA-1', provider).isVisible(), false)
    return seed
  }
  await page.goto(root + '/duo.html')
  const seed = await initial()
  await shot('duo-inicio')
  await size(1017, 623)
  await shot('duo-compacto')
  await click('edit')
  await click('style:clay')
  await wait('[data-action="style:clay"][aria-pressed=true]')
  await wait('.preview-price')
  assert.match(await buyer.locator('canvas').getAttribute('aria-description'), /SOFA-2/)
  assert.deepEqual(await state(), seed)
  await shot('duo-estilo')
  await click('style:olive')
  await wait('[data-action="style:olive"][aria-pressed=true]')
  assert.match(await buyer.locator('canvas').getAttribute('aria-description'), /SOFA-3/)
  await click('home')
  await click('start')
  await wait('.quote')
  await wait('.inventory', provider)
  await shot('duo-amoblado')
  await click('wipe')
  const slider = buyer.locator('[name=wipe]')
  await slider.focus()
  await slider.press('ArrowRight')
  assert.equal(await slider.inputValue(), '51')
  await shot('duo-comparador')
  await click('wipe')
  await click('stock:SOFA-1', provider)
  await wait('.comparison')
  await shot('duo-recambio')
  await click('accept')
  await wait('.quote')
  await click('menu')
  await click('reset')
  await size(1366, 768)
  for (const index of [0, 1]) {
    const fresh = await initial()
    assert.notEqual(fresh.id, seed.id)
    if (index === 0) {
      await buyer.locator('[name=keep]').check()
      await click('start')
    } else {
      await click('edit')
      await buyer.locator('textarea[name=brief]').fill('Agrega un escritorio')
      await click('read')
      await buyer.locator('.response').filter({hasText:'Con escritorio y silla'}).waitFor()
      await click('style:exact')
      await buyer.locator('[name=budget]').evaluate(el => el.scrollIntoView({ block: 'center' }))
      await buyer.locator('[name=budget][value="$2.955.000"]').waitFor()
      await buyer.locator('textarea[name=brief]').fill('Quita el escritorio')
      await click('read')
      await buyer.locator('.response').filter({hasText:'Sin puesto de trabajo'}).waitFor()
      await click('style:exact')
      await buyer.locator('[name=budget][value="$2.731.000"]').waitFor()
      assert.equal(await buyer.locator('[name=deadline]').inputValue(), fresh.quote.date)
      await buyer.locator('#request [type=submit]').click()
    }
    await wait('.quote')
    await click('stock:SOFA-1', provider)
    await wait('.plans')
    const conflict = await state()
    assert.equal(conflict.approved, null)
    assert.equal(conflict.repairs.length, 2)
    if (!index) {
      await click('compare:SOFA-2')
      await wait('[data-action="resolve"]')
      assert.equal(await button('repair').count(), 0)
      assert.match(await buyer.locator('canvas').getAttribute('aria-description'), /COFFEE-1/)
      await click('resolve')
    }
    await click('plan:' + index)
    const plan = conflict.repairs[index]
    assert.ok(plan.total <= fresh.quote.total)
    if (fresh.today === '2026-12-15') assert.equal(plan.total, index ? 2729000 : 2724000)
    assert.equal(plan.date, fresh.quote.date)
    await shot('solucion-' + index)
    const second = Object.keys(plan.choices).find(key => key !== 'sofa')
    await click('inspect:' + second)
    await shot('inspeccion-' + index)
    const models = await buyer.locator('canvas').getAttribute('aria-description')
    for (const sku of Object.values(plan.choices)) assert.ok(models.includes('(' + sku + ')'))
    await click('before')
    assert.match(await buyer.locator('canvas').getAttribute('aria-description'), /SOFA-1/)
    await click('after')
    assert.deepEqual(await state(), conflict)
    await click('repair')
    await wait('.quote')
    const revised = await state()
    assert.equal(revised.approved, null)
    assert.equal(revised.quote.total, plan.total)
    assert.equal(revised.quote.date, plan.date)
    await click('review')
    await click('conditions')
    await click('approve')
    await wait('.timeline', provider)
    await wait('[data-action=print]')
    await shot('duo-pedidos-' + index)
    const result = await state()
    assert.equal(result.approved.orders.length, 3)
    log.plans.push({ id: id(), ...plan, orders: result.approved.orders.length })
    await click('menu')
    await click('reset')
  }
  await initial()
  await buyer.locator('[name=keep]').check()
  await click('start')
  await wait('.quote')
  await click('stock:BED-1', provider)
  await wait('.comparison')
  const blocked = await state()
  if (blocked.later) {
    await wait('[data-action=extend]')
    await shot('ampliar-plazo')
    await click('extend')
    await wait('[data-action=repair], [data-action=accept]')
    const extended = await state()
    assert.equal(extended.settings.deadline, blocked.later.date)
    assert.deepEqual(extended.settings.choices, blocked.settings.choices)
    assert.equal(extended.settings.budget, blocked.settings.budget)
    assert.equal(extended.approved, null)
    await click(extended.repair ? 'repair' : 'accept')
    await wait('.quote')
    const recovered = await state()
    assert.ok(recovered.quote.feasible)
    assert.equal(recovered.quote.date, blocked.later.date)
    log.later = { date: recovered.quote.date, total: recovered.quote.total, before: blocked.settings.deadline }
  } else {
    assert.ok(blocked.repair || blocked.alternatives.bed.some(option => option.feasible))
  }
  await click('menu')
  await click('reset')
  await initial()
  await size(390, 844)
  await shot('movil-inicio')
  await click('start')
  await wait('.quote')
  await shot('movil-compra')
  await click('switch')
  await wait('.inventory', provider)
  await shot('movil-stock')
  await click('stock:SOFA-1', provider)
  await wait('.conflict', provider)
  await click('exitSupplier', provider)
  await wait('.comparison')
  await shot('movil-cambio')
  await click('accept')
  await wait('.quote')
  await click('review')
  await click('conditions')
  await click('approve')
  await wait('[data-action=print]')
  assert.equal((await state()).approved.orders.length, 3)
  await size(1920, 1080)
  await shot('duo-grande')
  assert.deepEqual(log.errors, [])
  console.log(log)
} catch (error) {
  console.error(log)
  if (browser?.contexts()[0]?.pages()[0]) await browser.contexts()[0].pages()[0].screenshot({ path: join(folder, 'error.png') })
  throw error
} finally {
  writeFileSync(join(folder, 'jurado.json'), JSON.stringify(log, null, 2))
  await browser?.close()
  server.closeAllConnections()
  server.close()
}
