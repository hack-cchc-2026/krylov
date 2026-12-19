import { launchBrowser } from './browser.js'
import { styles } from '../public/styles.js'
import { money, day } from '../public/ui.js'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import sharp from 'sharp'

process.env.HABITA_ENSAYO = '1'
process.env.HABITA_DATA = mkdtempSync(join(tmpdir(), 'habita-venta-'))
process.env.PORT = '0'
delete process.env.OPENAI_API_KEY
const { server } = await import('../server.js')
const folder = process.env.EVIDENCE || 'evidence/venta'
mkdirSync(folder, { recursive: true })
const report = { layouts: [], styles: [], errors: [] }
let browser
try {
  browser = await launchBrowser()
  const base = 'http://127.0.0.1:' + server.address().port
  const page = await browser.newPage({ locale: 'es-CL', timezoneId: 'America/Santiago', reducedMotion: 'reduce' })
  page.setDefaultTimeout(9000)
  await page.route('**/*', route => {
    if (route.request().url().startsWith(base + '/')) return route.continue()
    report.errors.push(route.request().url())
    return route.abort()
  })
  page.on('pageerror', e => report.errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') report.errors.push(m.text()) })
  const click = key => page.locator('[data-action="' + key + '"]').first().click()
  const sample = async key => {
    await click('sample:' + key)
    await page.waitForSelector('[data-action="sample:' + key + '"][aria-pressed=true]')
  }
  const shot = async name => {
    await page.waitForTimeout(480)
    await sharp(await page.screenshot()).webp({ quality: 94 }).toFile(join(folder, name + '.webp'))
  }
  await page.goto(base)
  await page.waitForSelector('.opening')
  const api = base + '/api/' + new URL(page.url()).searchParams.get('s')
  const state = () => fetch(api).then(r => r.json())
  const send = data => fetch(api, {
    method: 'POST', headers: {Origin: base, 'Content-Type': 'application/json'}, body: JSON.stringify(data),
  }).then(r => r.json())
  const initial = await state()
  for (const [width,height] of [[320,568],[375,667],[390,844],[697,623],[960,768],[1440,680],[1920,1080],[1366,768]]) {
    await page.setViewportSize({width,height})
    await page.evaluate(() => document.fonts.ready)
    await page.waitForFunction(() => document.querySelector('canvas').clientWidth === document.querySelector('#stage').clientWidth)
    const cuts = await page.evaluate(() => {
      const el = document.querySelector('.opening')
      return [el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight,
        document.documentElement.scrollWidth - innerWidth]
    })
    await shot('inicio-' + width)
    assert.deepEqual(cuts, [0,0,0], 'Recorte en ' + width + ' px')
    report.layouts.push([width,height])
  }
  await click('lens:vacant')
  assert.equal(await page.locator('canvas').getAttribute('aria-description'), 'Unidad sin amoblar')
  for (const [key,style] of Object.entries(styles)) {
    await sample(key)
    await click('lens:photo')
    const preview = await send({type:'preview',version:initial.version,patch:{choices:style.choices}})
    assert.equal(await page.textContent('.sum strong'), money(preview.quote.total))
    assert.equal(await page.textContent('.installation b'), day(preview.quote.date))
    assert.equal(await page.locator('.gallery img').getAttribute('src'), '/atelier/' + key + '.webp')
    await page.locator('.gallery img').evaluate(img => img.decode())
    await shot('referencia-' + key)
    await page.locator('.reference-shot').click()
    assert.equal(await page.locator('.gallery img').count(),0)
    const scene = await page.locator('canvas').getAttribute('aria-description')
    for (const sku of Object.values(style.choices)) assert.ok(scene.includes('(' + sku + ')'))
    await shot('interior-' + key)
    if (key === 'natural') {
      const box = await page.locator('canvas').boundingBox()
      await page.mouse.click(box.width * .5, box.height * .62)
      await page.waitForSelector('.tag')
      assert.match(await page.innerText('.tag'), /Sofá Duna/)
      await click('dismiss')
    }
    assert.deepEqual(await state(),initial)
    report.styles.push({key,total:preview.quote.total,date:preview.quote.date})
  }
  await sample('natural')
  await page.check('[name=keep]')
  await sample('olive')
  if (report.styles[2].date > initial.quote.date) {
    await click('extendOffer')
    await page.waitForSelector('[data-action=start]')
    await click('edit')
    assert.equal(await page.inputValue('[name=deadline]'),report.styles[2].date)
    assert.equal(await page.inputValue('[name=budget]'),money(initial.quote.total))
    await click('home')
  }
  assert.deepEqual(await state(),initial)
  await page.uncheck('[name=keep]')
  await sample('clay')
  // Cambio del proveedor antes de crear la propuesta. Ninguna referencia
  // anterior debe volver a sustituir la que eligió el cliente.
  await send({type:'stock',sku:'SOFA-2',stock:0})
  await page.getByText('Por confirmar',{exact:true}).waitFor()
  assert.equal((await state()).configured,false)
  await send({type:'stock',sku:'SOFA-2',stock:6})
  await page.waitForSelector('.keep-offer')
  await click('start')
  await page.waitForSelector('.quote')
  const proposed = await state()
  assert.equal(proposed.settings.choices.sofa,'SOFA-2')
  assert.equal(proposed.quote.total,report.styles[1].total)
  assert.equal(proposed.approved,null)
  await shot('propuesta-arcilla')
  await click('view:bedroom')
  await shot('dormitorio')
  await click('view:kitchen')
  await shot('cocina')
  await click('view:living')
  await shot('comedor')
  await page.goto(base)
  await page.waitForSelector('.opening')
  await sample('clay')
  const same = new URL(page.url()).searchParams.get('s')
  // El ensayo permite abrir al proveedor aparte. El borrador sigue en la misma ventana.
  assert.equal(await page.locator('a[href*="duo.html"]').count(),0)
  await click('menu')
  const [provider] = await Promise.all([page.waitForEvent('popup'), page.locator('.provider-link').click()])
  await provider.locator('.waiting').waitFor()
  assert.equal(new URL(provider.url()).searchParams.get('s'), same)
  await provider.close()
  await page.keyboard.press('Escape')
  await page.locator('[data-action="sample:clay"][aria-pressed=true]').waitFor()
  assert.equal(new URL(page.url()).searchParams.get('s'), same)
  assert.equal((await fetch(base + '/api/' + same).then(r => r.json())).configured,false)
  await shot('borrador-arcilla')
  assert.deepEqual(report.errors,[])
  console.log(report)
} finally {
  writeFileSync(join(folder,'venta.json'), JSON.stringify(report,null,2))
  await browser?.close()
  server.closeAllConnections()
  server.close()
}
