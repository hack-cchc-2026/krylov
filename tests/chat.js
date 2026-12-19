// Prueba del agente de diseño con el modelo de LM Studio en este equipo.
// No hay acceso a OpenAI. Solo se lee la oferta pública si debe actualizarse.
import { launchBrowser } from './browser.js'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import sharp from 'sharp'

process.env.HABITA_DATA=mkdtempSync(join(tmpdir(),'habita-chat-'))
process.env.PORT='0'
delete process.env.HABITA_ENSAYO
delete process.env.OPENAI_API_KEY
const {server}=await import('../server.js')
if (!server.listening) await new Promise(resolve=>server.once('listening',resolve))
const root='http://127.0.0.1:'+server.address().port
const folder=process.env.EVIDENCE || 'evidence/chat'
mkdirSync(folder,{recursive:true})
const report={turns:[],errors:[]}
let browser
try {
  browser=await launchBrowser()
  const page=await browser.newPage({viewport:{width:1440,height:900},locale:'es-CL',timezoneId:'America/Santiago',reducedMotion:'reduce'})
  page.setDefaultTimeout(52000)
  page.on('pageerror',e=>report.errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error') report.errors.push(m.text())})
  const click=action=>page.locator('[data-action="'+action+'"]').first().click()
  const shot=async key=>sharp(await page.screenshot()).webp({quality:93}).toFile(join(folder,key+'.webp'))
  const read=()=>fetch(root+'/api/'+new URL(page.url()).searchParams.get('s')).then(r=>r.json())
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
    const priceOnly=/presupuesto|barato/.test(text)
    assert.equal(mode,process.env.CHAT_RULES==='1' || priceOnly?'local':'device')
    return patch
  }
  await page.goto(root+'/?vista=3d')
  await page.locator('.opening').waitFor()
  const initial=await read()
  // El primer turno también debe funcionar mientras se renuevan los precios.
  // No esperamos una versión concreta antes de enviar el mensaje.
  await click('chat')
  await field.waitFor()
  if (process.env.CHAT_RULES==='1') await page.locator('[name=mode]').selectOption('local')
  await shot('inicio')
  const first=await ask(process.env.CHAT_RULES==='1'?'Quiero el estilo Japandi':'Me gustan los interiores serenos con bambú y líneas japonesas')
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
  assert.notEqual(fourth.choices.sofa,third.choices.sofa)
  assert.equal(fourth.budget,second.budget)
  assert.ok(fourth.work && fourth.locks.includes('bed'))
  assert.equal((await read()).configured,false)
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
  server.closeAllConnections()
  server.close()
}
