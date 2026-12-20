// Desde la raíz, node tests/host/visor.js abre una visita aislada en macOS.
// Con --test se inyecta una frase sintetizada en lugar del micrófono físico.
import { mkdtemp, rm, mkdir, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { setup, seed604 } from './harness.js'
import { localAgent } from './local-agent.js'
import { launchBrowser } from '../../checkout/browser.js'
import { createPortfolio } from '../../property/index.js'
import { createSales } from '../../property/sales.js'
import { today, nextFriday } from '../../engine/calendar.js'

const test=process.argv.includes('--test')
const dir=await mkdtemp(join(tmpdir(),'habita-local-'))
let env,browser
async function close() {
  await browser?.close()
  await env?.close()
  await rm(dir,{recursive:true,force:true})
}
try {
  const transcribe=await localAgent(dir)
  const args=['--window-size=1400,880']
  if (test) {
    const file=join(dir,'voz.wav')
    // La primera formulación requiere interpretación libre. El resto cubre
    // importes, horas e instrucciones sucesivas con el reconocedor del Mac.
    const phrases=[
      ['Me encantaría ver algunos sofás que pueda probar',['findProducts',{kind:'sofa'}]],
      ['Busca un refrigerador de hasta sesenta centímetros por menos de trescientos cincuenta mil pesos',
        ['findProducts',{kind:'fridge',maxWidthCm:60,maxUnitClp:349999}]],
      ['Ajusta el presupuesto a un millón novecientos mil pesos',['previewDesign',{budgetClp:1900000}]],
      ['Pon el atardecer',['setLighting',{lighting:'sunset'}]],
      ['Pon las dieciocho horas',['setLighting',{lighting:'time',minute:1080}]],
      ['Recomienda una lavadora',['findProducts',{kind:'washer',recommend:true}]],
      ['Pon la lavadora más barata y el refrigerador más caro',
        ['replaceObject',{kind:'washer',sort:'cheapest'}],['replaceObject',{kind:'fridge',sort:'expensive'}]],
    ]
    for (const [phrase,...expected] of phrases) {
      execFileSync('say',['-v','Paulina','-r','155','--file-format=WAVE','--data-format=LEI16@16000','-o',file,phrase])
      const wave=await readFile(file)
      const offset=wave.indexOf('data')+8
      const {calls}=await transcribe(wave.subarray(offset,offset+wave.readUInt32LE(offset-4)),new AbortController().signal)
      assert.equal(calls?.length,expected.length,phrase)
      expected.forEach(([name,args],index)=>{
        assert.equal(calls[index].name,name,phrase)
        assert.partialDeepStrictEqual(calls[index].args,args,phrase)
      })
      console.log(phrase,JSON.stringify(calls))
    }
    execFileSync('say',['-v','Paulina','-r','154','--file-format=WAVE','--data-format=LEI16@16000',
      '-o',file,'[[slnc 480]] Prueba otro sofá [[slnc 2450]]'])
    args.push('--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--use-file-for-fake-audio-capture='+file)
  }
  env=await setup([],{transcribe})
  const {saleId,unitId}=await seed604(env,{expired:true})
  const sales=createSales(env.dataDir,createPortfolio(env.dataDir))
  const sample=sales.load(saleId)
  sample.settings.keys=today()
  sample.settings.deadline=nextFriday(today())
  sales.save(sample)
  const viewer=env.baseUrl+'/?s='+saleId+'&vista=3d&ambiente=inside'
  const entry=env.baseUrl+'/ventas.html?unidad='+unitId+'&propuesta='+saleId
  browser=await launchBrowser(test,args)
  const page=await browser.newPage({viewport:test?{width:1280,height:720}:null,locale:'es-CL',timezoneId:'America/Santiago'})
  page.on('pageerror',error=>console.error(error.message))
  const capture=async name=>{
    if (!process.env.EVIDENCE) return
    await mkdir(process.env.EVIDENCE,{recursive:true})
    await page.screenshot({path:join(process.env.EVIDENCE,name+'.png')})
  }
  await page.goto(env.baseUrl+'/ventas.html')
  await page.goto(viewer)
  const canvas=page.locator('#stage canvas[aria-description*="Escritorio"]')
  await canvas.waitFor()
  if (await page.locator('#daylight').getAttribute('data-lighting')==='night') {
    await page.locator('[data-action=menu]').click()
    await page.locator('[data-action=lighting]').click()
    await page.waitForFunction(()=>document.querySelector('#daylight').dataset.lighting==='day')
  }
  const mic=page.locator('#voice-start')
  await mic.waitFor()
  await page.mouse.move(8,180)
  await page.waitForTimeout(1150)
  await capture('living')
  if (!test) {
    console.log({viewer,entry})
    process.once('SIGINT',close)
  } else {
    page.setDefaultTimeout(14000)
    const current=()=>canvas.getAttribute('aria-description')
    const initial=await current()
    const requests=[]
    page.on('request',req=>{if (req.method()==='POST') requests.push(new URL(req.url()).pathname)})
    await mic.click()
    await page.waitForTimeout(320)
    await capture('permiso')
    await page.locator('#voice-allow').click()
    await page.locator('#voice-start[data-mode=listen]').waitFor()
    await page.waitForTimeout(740)
    await capture('escuchando')
    await page.locator('#voice-start[data-mode=working]').waitFor()
    await capture('actualizando')
    await page.locator('#voice-start[data-mode=idle]').waitFor()
    await page.waitForTimeout(700)
    await capture('resultado')
    const answer=await page.locator('#voice-output').textContent()
    assert.ok(await page.locator('#trial-undo').isVisible(),answer)
    assert.notEqual(await current(),initial)
    assert.equal(await page.locator('aside').isVisible(),false)
    assert.deepEqual(requests,['/api/visits/'+saleId+'/voice/local','/api/'+saleId])
    await page.locator('#trial-undo').click()
    await page.locator('#trial-undo').waitFor({state:'hidden'})
    assert.equal(await current(),initial)
    await page.waitForTimeout(340)
    await capture('deshacer')
    await mic.click()
    await page.locator('#voice-start[data-mode=listen]').waitFor()
    await mic.click()
    await page.waitForTimeout(300)
    assert.equal(await mic.getAttribute('data-mode'),'idle')
    assert.equal(requests.length,3)
    await page.locator('[data-action=unfold]').click()
    await page.locator('[data-action=clearChat]').click()
    await page.waitForTimeout(600)
    await capture('escribir')
    await page.locator('[data-action="suggest:1"]').click()
    await page.locator('.chat-options h3').filter({hasText:'refrigerador'}).waitFor()
    await page.waitForTimeout(1100)
    await capture('busqueda')
    assert.equal(await page.locator('.chat-options button').count(),3)
    assert.match(await page.locator('.reply').first().textContent(),/5 modelos compatibles.*referencia.*stock/)
    assert.equal(await page.locator('.chat-options h3 small').textContent(),'3 de 5')
    assert.ok(await page.locator('.chat-options button').last().evaluate(el=>
      el.getBoundingClientRect().bottom<=el.closest('.chat-scroll').getBoundingClientRect().bottom+1))
    const prior=await current()
    await page.locator('[data-action=mic]').click()
    await page.locator('#voice-start[data-mode=listen]').waitFor()
    await page.locator('#voice-start[data-mode=idle]').waitFor()
    assert.match(await page.locator('[name=brief]').inputValue(),/prueba otro sof/i)
    assert.equal(await current(),prior)
    await capture('dictado')
    await page.setViewportSize({width:390,height:844})
    await page.waitForTimeout(400)
    await capture('movil')
    await page.locator('[data-action=fold]').click()
    await mic.click()
    await page.locator('#voice-start[data-mode=listen]').waitFor()
    await capture('movil-escuchando')
    await page.keyboard.press('Escape')
    assert.equal(await mic.getAttribute('data-mode'),'idle')
    assert.equal(sales.load(saleId).version,sample.version)
    console.log({audio:'Síntesis de macOS',answer,undo:true,dictation:true,fridge:true})
    await close()
  }
} catch (error) {
  await close()
  throw error
}
