import { launchBrowser } from './browser.js'
import { mkdtempSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'

// Una toma continua. El marco de ensayo pone las dos vistas reales lado a lado.
// El único cambio de inventario se hace con el botón del proveedor.
process.env.HABITA_ENSAYO = '1'
process.env.HABITA_DATA = mkdtempSync(join(tmpdir(), 'habita-take-'))
process.env.PORT = '0'
delete process.env.OPENAI_API_KEY
const { server } = await import('../server.js')
const folder = process.env.EVIDENCE || 'evidence'
mkdirSync(folder, { recursive: true })
const viewport = { width: 1800, height: 950 }
let browser
try {
  browser = await launchBrowser()
  const root = 'http://127.0.0.1:' + server.address().port
  const context = await browser.newContext({
    viewport, locale: 'es-CL', timezoneId: 'America/Santiago',
    recordVideo: { dir: process.env.HABITA_DATA, size: viewport },
  })
  const page = await context.newPage()
  // Chromium omite el puntero en la captura. Hacer visibles los clics reales
  // de ambas ventanas ayuda a seguir la operación en una proyección sin audio.
  await page.addInitScript(() => {
    document.addEventListener('pointerdown', event => {
      const mark = document.createElement('div')
      Object.assign(mark.style, {
        position: 'fixed', width: '34px', height: '34px', borderRadius: '50%',
        border: '3px solid #ce5b2f', boxShadow: '0 0 0 2px #fff',
        left: event.clientX - 17 + 'px', top: event.clientY - 17 + 'px',
        zIndex: 200, pointerEvents: 'none',
      })
      document.body.append(mark)
      mark.animate([{ transform: 'scale(.4)' }, { opacity: 0, transform: 'scale(1.7)' }],
        { duration: 750, fill: 'forwards' }).finished.then(() => mark.remove())
    }, true)
  })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await context.route('**/*', route => {
    const url = route.request().url()
    if (url.startsWith(root + '/')) return route.continue()
    return route.abort()
  })
  await page.goto(root + '/duo.html')
  const buyer = page.frameLocator('#home')
  const provider = page.frameLocator('#vendor')
  const pause = ms => page.waitForTimeout(ms)
  const button = (name, frame = buyer) => frame.locator('[data-action="' + name + '"]').first()
  const show = async (name, frame = buyer) => {
    const control = button(name, frame)
    await control.hover()
    await pause(430)
    await control.click()
  }
  await buyer.locator('.intro').waitFor()
  await pause(2400)
  await show('sample:clay')
  await pause(1200)
  await show('sample:natural')
  await pause(850)
  await buyer.locator('.lenses [data-action="lens:inside"]').click()
  await pause(1550)
  await show('lens:vacant')
  await pause(1100)
  await buyer.locator('[name=keep]').check()
  await pause(1050)
  await show('start')
  await buyer.locator('.quote').waitFor()
  await pause(3500)
  await show('wipe')
  const slider = await buyer.locator('[name=wipe]').boundingBox()
  const y = slider.y + slider.height / 2
  const x = t => slider.x + slider.width * t
  await page.mouse.move(x(.5), y)
  await page.mouse.down()
  for (const t of [.86, .16, .5]) {
    await page.mouse.move(x(t), y, { steps: 35 })
    await pause(500)
  }
  await page.mouse.up()
  await show('wipe')
  await show('home')
  await pause(1700)
  await show('deliveries')
  await pause(3400)
  await show('home')
  await pause(1500)
  await show('review')
  await pause(2450)
  await provider.locator('.vendor').waitFor()
  await pause(2700)
  await show('stock:SOFA-1', provider)
  await buyer.locator('.comparison').waitFor()
  await pause(3500)
  await show('before')
  await pause(1800)
  await show('after')
  await pause(1800)
  await show('inspect:coffee')
  await pause(2250)
  await show('plan:1')
  await pause(2300)
  await show('inspect:dining')
  await pause(2550)
  await show('repair')
  await buyer.locator('.quote').waitFor()
  await pause(2300)
  await show('review')
  await pause(1300)
  await show('conditions')
  await pause(3400)
  await show('approve')
  await provider.locator('.timeline').waitFor()
  await pause(3000)
  await provider.getByText('Agenda del instalador').evaluate(el => el.scrollIntoView({ behavior: 'smooth' }))
  await pause(3600)
  await show('exitSupplier', provider)
  await pause(4100)
  assert.deepEqual(errors, [])
  const video = page.video()
  await context.close()
  await video.saveAs(join(folder, 'Olivo-604.webm'))
  console.log('Toma guardada en', folder)
} finally {
  await browser?.close()
  server.closeAllConnections()
  server.close()
}
