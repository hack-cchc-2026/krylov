import { launchBrowser } from './browser.js'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setup, seed604 } from './host/harness.js'
import { createPortfolio } from '../property/index.js'
import { createSales } from '../property/sales.js'
import { listings } from '../market/catalog.js'
import assert from 'node:assert/strict'
import sharp from 'sharp'

// Reglas locales por defecto. CHAT_RULES=0 permite ensayar con LM Studio
// en el equipo del ejecutivo, sin habilitar consultas a tiendas ni a OpenAI.
const device=process.env.CHAT_RULES==='0'
const localPort=process.env.HABITA_LM_PORT || '1234'
const fixture=await setup([],{localModelPort:device?localPort:undefined})
const {baseUrl:root,dataDir}=fixture
const folder=process.env.EVIDENCE || 'evidence/chat'
mkdirSync(folder,{recursive:true})
const report={turns:[],errors:[]}
let browser
try {
  const {saleId}=await seed604(fixture)
  // El caso 604 fija el mismo precio para todos los sofás. Para probar una
  // alternativa más económica usamos sus precios diferenciados del catálogo.
  const sales=createSales(dataDir,createPortfolio(dataDir))
  const saved=sales.load(saleId)
  for (const item of saved.items) if(item.kind==='sofa')
    item.price=listings.find(product=>product.sku===item.sku).price
  sales.save(saved)
  browser=await launchBrowser()
  const page=await browser.newPage({viewport:{width:1440,height:900},locale:'es-CL',timezoneId:'America/Santiago',reducedMotion:'reduce'})
  page.setDefaultTimeout(52000)
  page.on('pageerror',e=>report.errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error') report.errors.push(m.text())})
  const click=action=>page.locator('[data-action="'+action+'"]').first().click()
  const shot=async key=>sharp(await page.screenshot()).webp({quality:93}).toFile(join(folder,key+'.webp'))
  const read=()=>page.request.get(root+'/api/'+saleId).then(r=>r.json())
  await page.route('**/*',route=>route.request().url().startsWith(root+'/')?route.continue():route.abort())
  const field=page.locator('textarea[name=brief]')
  async function ask(text) {
    const start=Date.now()
    await field.fill(text)
    const result=page.waitForResponse(r=>r.request().method()==='POST' && r.request().postDataJSON()?.type==='interpret')
    await field.press('Enter')
    const {mode,patch,message}=await (await result).json()
    await page.locator('.chat-log .reply').first().waitFor()
    await page.locator('.chat-field textarea:enabled').waitFor()
    report.turns.push({text,message,mode,ms:Date.now()-start})
    console.log(JSON.stringify(report.turns.at(-1)))
    assert.equal(mode,device && !/presupuesto|barato/.test(text)?'device':'local')
    return patch
  }
  await page.goto(root)
  assert.equal(page.url(),root+'/ventas.html')
  await page.goto(root+'/?s='+saleId+'&vista=3d')
  await page.locator('.opening').waitFor()
  const initial=await read()
  assert.equal(initial.sale,true)
  await click('chat')
  await field.waitFor()
  if (!device) await page.locator('[name=mode]').selectOption('local')
  await shot('inicio')
  const first=await ask(device?'Me gustan los interiores serenos con bambú y líneas japonesas':'Quiero el estilo Japandi')
  assert.ok(first.style && first.style!=='natural')
  const second=await ask('Estilo Japandi, escritorio y un presupuesto de 2,5 millones')
  assert.equal(second.style,'japandi')
  assert.equal(second.budget,2500000)
  assert.equal(second.work,true)
  const canvas=page.locator('canvas[aria-description]').first()
  const secondScene=await canvas.getAttribute('aria-description')
  await shot('estilo')
  const third=await ask('Conserva la cama y cambia el sofá por uno terracota')
  assert.ok(third.locks.includes('bed'))
  assert.ok(secondScene.includes('('+third.choices.bed+')'))
  assert.equal(third.style,'japandi')
  assert.match(initial.catalog.find(p=>p.sku===third.choices.sofa)?.finish || '',/terracota/i)
  const fourth=await ask('¿Y otro más barato?')
  const sofaPrice=sku=>initial.catalog.find(p=>p.sku===sku).price
  assert.ok(sofaPrice(fourth.choices.sofa)<sofaPrice(third.choices.sofa))
  assert.equal(fourth.budget,second.budget)
  assert.ok(fourth.work && fourth.locks.includes('bed'))
  assert.deepEqual(await read(),initial)
  assert.ok((await canvas.getAttribute('aria-description')).includes(fourth.choices.sofa))
  await shot('ajuste')
  await click('preferences')
  assert.equal(await page.locator('.palettes button').count(),8)
  await shot('preferencias')
  await page.locator('#request button[type=submit]').click()
  await page.locator('.quote').waitFor()
  const final=await read()
  assert.equal(final.settings.choices.sofa,fourth.choices.sofa)
  assert.equal(final.settings.style,'japandi')
  assert.equal(final.prepared,null)
  await page.reload()
  await click('edit')
  await click('chat')
  assert.equal(await page.locator('.reply').count(),4)
  await page.setViewportSize({width:390,height:844})
  await shot('movil')
  assert.ok(await page.locator('aside').evaluate(a=>a.scrollWidth<=a.clientWidth+1))
  await click('clearChat')
  assert.equal(await page.locator('.reply').count(),0)
  assert.equal((await read()).version,final.version)
  assert.deepEqual(report.errors,[])
} finally {
  writeFileSync(join(folder,'chat.json'),JSON.stringify(report,null,2))
  await browser?.close()
  await fixture.close()
}
