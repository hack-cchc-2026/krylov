import { launchBrowser } from './browser.js'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import sharp from 'sharp'

process.env.HABITA_ENSAYO = '1'
process.env.HABITA_DATA = mkdtempSync(join(tmpdir(), 'habita-'))
process.env.PORT = process.env.TEST_PORT || '4219'
delete process.env.OPENAI_API_KEY
const { server } = await import('../server.js')
const root = 'http://127.0.0.1:' + process.env.PORT
const folder = process.env.EVIDENCE || 'evidence'
mkdirSync(folder, { recursive: true })
const log = { rehearsals: [], errors: [], outside: [] }
let browser
try {
  browser = await launchBrowser()
  log.browser = browser.version()
  const sizes = [
    { width: 1366, height: 768 },
    { width: 1920, height: 1080 },
  ]
  const context = await browser.newContext({
    viewport: sizes[0],
    locale: 'es-CL',
    timezoneId: 'America/Santiago',
  })
  context.setDefaultTimeout(16000)
  // Impedir toda salida a internet durante los tres ensayos.
  await context.route('**/*', (route) => {
    const url = route.request().url()
    if (url.startsWith(root + '/')) return route.continue()
    log.outside.push(url)
    return route.abort()
  })
  context.on('page', (p) => {
    p.on('pageerror', (error) => log.errors.push(error.message))
    p.on('console', (e) => {
      if (e.type() === 'error') log.errors.push(e.text())
    })
  })
  const page = await context.newPage()
  page.on('dialog', (dialog) => dialog.accept())
  const click = (a, p = page) =>
    p
      .locator('[data-action="' + a + '"]')
      .first()
      .click()
  const wait = (selector, p = page) => p.locator(selector).first().waitFor()
  const state = async (id = new URL(page.url()).searchParams.get('s')) =>
    (await fetch(root + '/api/' + id)).json()
  const post = async (id, action) =>
    fetch(root + '/api/' + id, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: root },
      body: JSON.stringify(action),
    })
  const shot = async (name, p = page, ms = 1170) => {
    await p.waitForTimeout(ms)
    await sharp(await p.screenshot({ fullPage: p !== page }))
      .webp({ quality: 93 })
      .toFile(join(folder, name + '.webp'))
  }
  // Comparar solo el centro del espacio 3D, sin el panel ni el rótulo inferior.
  async function imageDifference(left, right) {
    const crop = file => sharp(join(folder, file + '.webp')).resize(680, 382)
      .extract({ left: 240, top: 106, width: 377, height: 180 }).removeAlpha().raw().toBuffer()
    const [a, b] = await Promise.all([crop(left), crop(right)])
    let changed = 0
    for (let i = 0; i < a.length; i += 3) {
      if (Math.abs(a[i] - b[i]) + Math.abs(a[i+1] - b[i+1]) + Math.abs(a[i+2] - b[i+2]) > 54) changed++
    }
    return Number((300 * changed / a.length).toFixed(2))
  }
  const arm = () =>
    page.evaluate(() => {
      window.stamps = []
      const tick = (t) => {
        window.stamps.push(t)
        if (window.sampling) requestAnimationFrame(tick)
      }
      window.sampling = true
      requestAnimationFrame(tick)
    })
  const finish = () =>
    page.evaluate(() => {
      window.sampling = false
      const deltas = window.stamps
        .slice(1)
        .map((v, i) => v - window.stamps[i])
        .sort((a, b) => a - b)
      const ms = window.stamps.at(-1) - window.stamps[0]
      return {
        frames: deltas.length,
        ms: Math.round(ms),
        fps: Math.round((deltas.length * 1000) / ms),
        p95: Math.round(deltas[Math.floor(deltas.length * 0.95)]),
        worst: Math.round(deltas.at(-1)),
        over50: deltas.filter((v) => v > 50).length,
      }
    })
  const start = performance.now()
  await page.goto(root)
  await wait('.intro')
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  )
  log.startMs = Math.round(performance.now() - start)
  log.gpu = await page.evaluate(() => {
    const gl = document.querySelector('canvas').getContext('webgl2')
    return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
  })
  let previous
  for (const [i, key] of ['sofa', 'bed', 'dining'].entries()) {
    const { width } = sizes[i % 2]
    const rehearsal = { width, key }
    log.rehearsals.push(rehearsal)
    if (i) {
      await page.setViewportSize(sizes[i % 2])
      await click('menu')
      await click('reset')
      await wait('.intro:not(.quote)')
    }
    const initial = await state()
    assert.notEqual(initial.id, previous)
    previous = initial.id
    assert.equal(initial.version, 1)
    assert.equal(initial.approved, null)
    assert.ok(Object.values(initial.stock).every((x) => x === 6))
    if (i < 2) {
      await shot('00-referencia-' + width)
      await click('lens:vacant')
      await shot('01-vacia-' + width)
    }
    await click('edit')
    if (i === 0) {
      // Se simula una denegación del servicio de voz. El micrófono físico no se usa.
      await page.evaluate(
        () =>
          (window.SpeechRecognition = class {
            start() {
              this.onerror({ error: 'not-allowed' })
              this.onend()
            }
          }),
      )
      await click('mic')
      await wait('#notice.on')
      assert.match(await page.innerText('#notice'), /escribir/)
      await page
        .locator('textarea')
        .fill(
          'Quiero dejar este departamento listo para arrendar. Tengo tres millones con despacho y armado incluidos. Lo necesito para el próximo viernes.',
        )
      await click('read')
      await wait('.response')
      assert.equal(await page.inputValue('[name=budget]'), '$3.000.000')
      await page.fill('[name=deadline]', initial.settings.deadline)
    }
    if (i === 1) {
      await page
        .locator('textarea')
        .fill('Conserva la cama, agrega un lugar para teletrabajar y mantén el presupuesto')
      await click('read')
      await wait('.response')
      assert.match(await page.innerText('.response'), /Con escritorio y silla/)
      await page
        .locator('textarea')
        .fill('Mejor sube el tope a 3.200.000 pesos. Puedo esperar dos semanas más.')
      await click('read')
      await page.waitForFunction(() => document.querySelector('[name=budget]').value === '$3.200.000')
    }
    await arm()
    await page.locator('#request button[type=submit]').click()
    await wait('.skip')
    await wait('.quote')
    rehearsal.motion = await finish()
    const current = await state()
    assert.equal(current.quote.feasible, true)
    if (i === 1) {
      assert.equal(current.settings.work, true)
      assert.equal(current.placements.length, 14)
      assert.deepEqual(current.settings.locks, ['bed'])
    }
    if (i < 2) {
      await shot('llegada-' + width)
      await click('home')
      await shot('02-equipada-' + width)
      await click('view:inside')
      await shot('03-interior-' + width)
      await click('deliveries')
      await shot('04-entregas-' + width)
      await click('supplier:0')
      await click('supplier:0')
      await click('home')
    }
    if (i === 0) {
      await click('menu')
      await page.locator('.view-options summary').click()
      await click('replay')
      await wait('.skip')
      await shot('retorno', page, 155)
      await page.waitForTimeout(355)
      const frames = []
      for (let k = 0; k < 14; k++) {
        await page.waitForTimeout(165)
        frames.push({
          input: await sharp(await page.screenshot())
            .resize(400, 225)
            .png()
            .toBuffer(),
          left: (k % 2) * 400,
          top: 225 * Math.floor(k / 2),
        })
      }
      await sharp({ create: { width: 800, height: 1575, channels: 3, background: '#ffffff' } })
        .composite(frames)
        .webp({ quality: 90 })
        .toFile(join(folder, 'movimiento.webp'))
      await wait('.quote')
      await arm()
      await click('view:bedroom')
      await page.waitForTimeout(180)
      await click('view:living')
      await page.waitForTimeout(260)
      await page.mouse.move(831, 320)
      await page.mouse.down()
      await page.mouse.move(990, 410, { steps: 12 })
      await page.mouse.up()
      await click('view:home')
      await page.waitForTimeout(1200)
      log.interrupt = await finish()
      await page.mouse.click(868, 334)
      await wait('[data-action=lock]')
      await click('home')
    }
    await click('menu')
    const [provider] = await Promise.all([
      context.waitForEvent('page'),
      page.locator('.provider-link').click(),
    ])
    await provider.setViewportSize({ width: 390, height: 844 })
    await wait('.vendor', provider)
    if (!i) await shot('proveedor', provider, 100)
    const separate = await state('ISOLATED')
    if (i === 2) {
      await click('delay', provider)
      await wait('[data-action="supplier:0"]')
      const delayed = await state()
      assert.ok(delayed.quote.date > current.quote.date)
      assert.deepEqual(delayed.stock, current.stock)
      assert.match(delayed.quote.driver, /aplazó/)
      await click('delay', provider)
      await page.waitForFunction(
        () =>
          document.querySelector('aside')?.innerText.includes('último despacho') ||
          document.querySelector('aside')?.innerText.includes('llaves'),
      )
      await click('home')
      await click('edit')
      await page.fill('[name=budget]', '1000000')
      await page.locator('button[type=submit]').click()
      await wait('.warning')
      assert.equal((await state()).quote.feasible, false)
      await click('edit')
      await page.fill('[name=budget]', '3000000')
      await page.locator('button[type=submit]').click()
      await wait('.quote')
    }
    await click('review')
    await wait('[data-action=approve]')
    const pending = await state()
    const line = pending.quote.lines.find((l) => l.kind === key)
    const suggestion = pending.alternatives[key].find((a) => a.feasible)
    const t0 = performance.now()
    await click('stock:' + line.sku, provider)
    await wait('.comparison')
    rehearsal.eventMs = Math.round(performance.now() - t0)
    assert.equal(await page.locator('#notice.on').count(), 0, 'Un aviso anterior cubre la comparación')
    assert.match(await page.innerText('aside'), /sin stock/)
    if (i === 1) assert.match(await page.innerText('aside'), /Bloqueada/)
    assert.equal((await post(previous, { type: 'approve', version: pending.version })).status, 409)
    assert.deepEqual(separate, await state('ISOLATED'))
    await page.bringToFront()
    await shot('05-' + key + '-' + width)
    await wait('.measurement')
    assert.match(await page.innerText('.measurement'), /cm/)
    await click('before')
    await shot('original-' + key, page, 320)
    rehearsal.changedPercent = await imageDifference('05-' + key + '-' + width, 'original-' + key)
    assert.ok(rehearsal.changedPercent > 1, 'La vista 3D no distingue el original y la alternativa')
    await click('after')
    if (!i) {
      await click('reject')
      await click('resolve')
      await click('accept')
      await click('menu')
      await click('undo')
      await wait('.comparison')
      assert.equal((await state()).stock[line.sku], 0)
    }
    await click('accept')
    await wait('.quote')
    if (!i) await shot('regreso-al-total', page, 160)
    const chosen = await state()
    const meshes = await page.locator('canvas').getAttribute('aria-description')
    const instances = Array.from(meshes.matchAll(/\(([A-Z]+-\d+)\)/g), m => m[1])
    assert.deepEqual(instances.sort(), chosen.quote.lines.flatMap(l => Array(l.qty).fill(l.sku)).sort())
    assert.equal(chosen.settings.choices[key], suggestion.sku)
    assert.equal(chosen.approved, null)
    for (const k of ['date', 'total', 'delivery', 'assembly']) assert.equal(chosen.quote[k], suggestion[k])
    rehearsal.change = {
      before: pending.quote.total,
      after: chosen.quote.total,
      from: pending.quote.date,
      to: chosen.quote.date,
    }
    await click('review')
    await click('conditions')
    await click('approve')
    await wait('[data-action=print]')
    const approved = await state()
    rehearsal.receipt = { id: approved.approved.id, version: approved.approved.version, orders: approved.approved.orders.length }
    assert.equal(approved.approved.version, chosen.version)
    const repeats = await Promise.all(
      [1, 2].map(() => post(previous, { type: 'approve', version: chosen.version }).then((r) => r.json())),
    )
    assert.deepEqual(repeats, [approved, approved])
    const lines = approved.approved.orders.flatMap((o) => o.lines)
    assert.equal(lines.length, chosen.quote.lines.length)
    for (const l of lines) {
      assert.deepEqual(
        l,
        chosen.quote.lines.find((item) => item.sku === l.sku),
      )
      assert.equal(l.qty, approved.placements.filter((p) => p.kind === l.kind).length)
      assert.equal(approved.stock[l.sku], chosen.stock[l.sku] - l.qty)
    }
    await wait('.vendor .timeline', provider)
    assert.ok((await provider.innerText('body')).includes(approved.approved.id))
    await provider.reload()
    await wait('.vendor .timeline', provider)
    assert.ok((await provider.innerText('body')).includes(approved.approved.id))
    await page.reload()
    await wait('[data-action=print]')
    if (i < 2) await shot('06-cierre-' + width)
    if (!i) {
      await shot('recepcion', provider, 120)
      await click('review')
      await page.emulateMedia({ media: 'print' })
      const text = await page.innerText('aside')
      assert.ok(text.includes(approved.approved.id))
      assert.ok(text.includes(approved.quote.total.toLocaleString('es-CL')))
      for (const l of lines) assert.ok(text.includes(l.sku))
      await page.pdf({
        path: join(folder, 'propuesta.pdf'),
        format: 'A4',
        margin: { top: '12mm', bottom: '12mm' },
      })
      await page.emulateMedia({ media: 'screen' })
      await click('home')
    }
    await provider.close()
    console.log(rehearsal)
  }
  assert.deepEqual(log.outside, [])
  assert.deepEqual(log.errors, [])
  console.log(log)
} finally {
  writeFileSync(join(folder, 'ensayo.json'), JSON.stringify(log, null, 2))
  if (browser) await browser.close()
  server.closeAllConnections()
  server.close()
}
