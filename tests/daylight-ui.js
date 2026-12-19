// Recorrido real en una cartera temporal, sin consultar tiendas.
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import sharp from 'sharp'
import {launchBrowser} from './browser.js'
process.env.HABITA_DATA=mkdtempSync(join(tmpdir(),'habita-luz-'))
process.env.PORT='0'
delete process.env.HABITA_ENSAYO
delete process.env.OPENAI_API_KEY
const {server}=await import('../server.js')
if(!server.listening)await new Promise(resolve=>server.once('listening',resolve))
const root='http://127.0.0.1:'+server.address().port
const folder=process.env.EVIDENCE || 'evidence/sol/visita'
mkdirSync(folder,{recursive:true})
const browser=await launchBrowser()
const page=await browser.newPage({viewport:{width:1440,height:900},locale:'es-CL',timezoneId:'Europe/London'})
const report={errors:[],sizes:[],hours:[]}
const shot=async key=>{
  await page.waitForTimeout(470)
  await sharp(await page.screenshot()).webp({quality:93}).toFile(join(folder,key+'.webp'))
}
const el=q=>page.locator(q)
const click=q=>el(q).click()
const wait=q=>el(q).waitFor()
const input=async (q,value)=>{await el(q).fill(value);await el(q).press('Enter')}
const get=id=>fetch(root+'/api/'+id).then(r=>r.json())
page.setDefaultTimeout(32000)
page.on('pageerror',error=>report.errors.push(error.message))
await page.route('**/*',async route=>{
  const r=route.request()
  if (!r.url().startsWith(root+'/'))return route.abort()
  if(r.method()==='POST' && r.postDataJSON()?.type==='refresh')
    return route.fulfill({json:await fetch(r.url()).then(res=>res.json())})
  return route.continue()
})
try {
  const mp4=await fetch(root+'/atelier/portada/armado.mp4',{headers:{Range:'bytes=0-15'}})
  assert.equal(mp4.status,206)
  assert.equal((await mp4.arrayBuffer()).byteLength,16)
  await page.goto(root+'/')
  await click('#roles a[href="#personalizar"]')
  await page.waitForFunction(()=>document.querySelector('video')?.currentTime>1.4)
  await click('.play-build')
  assert.ok(await el('video').evaluate(v=>v.paused))
  await shot('armado')
  await click('.play-build')
  await page.waitForFunction(()=>document.querySelector('video')?.ended)
  report.assembly=await el('video').evaluate(v=>[v.videoWidth,v.videoHeight,v.duration])
  await click('.play-build')
  await wait('.watching')
  await click('[data-layout=empty]')
  await wait('[data-layout=empty][aria-pressed=true]')
  assert.equal(await el('.watching').count(),0)
  await click('[data-layout=baseline]')
  await wait('[data-layout=baseline][aria-pressed=true]')
  // Abrimos una propuesta con escritorio directamente en el visor.
  const visit=new URL(await el('.walkthrough').getAttribute('href'),root)
  assert.equal(visit.searchParams.has('vacio'),false)
  visit.searchParams.set('escritorio','1')
  await page.goto(visit.href)
  await wait('.sun-trigger')
  assert.equal(await el('#daylight').isVisible(),false)
  await click('.sun-trigger')
  await wait('#daylight')
  await page.waitForFunction(()=>document.querySelector('#stage canvas').getAttribute('aria-description')?.includes('Escritorio'))
  await el('#daylight input[type=date]').fill('2026-12-16')
  const change=async value=>{
    await input('.sun-time',value)
    assert.equal(await el('.sun-time').inputValue(),value)
    report.hours.push(value)
  }
  await change('19:15')
  await page.waitForTimeout(1300)
  for(const [width,height] of [[1440,900],[1159,555],[760,700],[641,720],[390,844],[320,568]]){
    await page.setViewportSize({width,height})
    await shot('luz-'+width)
    const layout=await page.evaluate(()=>{
      const solar=document.querySelector('#daylight')
      const canvas=document.querySelector('#stage canvas').getBoundingClientRect()
      const panel=solar.getBoundingClientRect()
      const shot=panel.left>=canvas.right-2 || panel.top>=canvas.bottom-8
      const links=document.querySelector('.unit .kicker').getBoundingClientRect()
      const trigger=document.querySelector('.sun-trigger').getBoundingClientRect()
      const clash=trigger.bottom>links.top && trigger.left<links.right && links.width>0
      return {width:innerWidth,shot,clash,overflow:solar.scrollWidth-solar.clientWidth}
    })
    report.sizes.push(layout)
    assert.ok(layout.shot && !layout.clash && layout.overflow<=1,JSON.stringify(layout))
  }
  await page.setViewportSize({width:1440,height:900})
  assert.match(await el('.sun-times').innerText(),/06:27/)
  await change('08:00')
  await shot('manana')
  await change('22:00')
  await shot('noche')
  await click('#daylight [data-play]')
  await page.waitForTimeout(750)
  await click('#daylight [data-play]')
  assert.ok((await el('#local-hour').inputValue())<600)
  await el('#daylight [type=date]').fill('2026-09-06')
  assert.equal(await el('#local-hour').getAttribute('max'),'1379')
  await click('#daylight [data-studio]')
  assert.equal(await el('#daylight').isVisible(),false)
  await click('.sun-trigger')
  await page.keyboard.press('Escape')
  await click('[data-action=start]')
  await wait('[data-action=skip]')
  await wait('.quote')
  await click('.sun-trigger')
  await change('18:00')
  await shot('amoblado')
  await click('#daylight [data-close]')
  await page.goto(root+'/unidades.html?nuevo=departamento&ejemplo=1')
  await wait('.drawing')
  await click('#next')
  await click('[data-action=save]')
  await wait('.sun-trigger')
  const id=new URL(page.url()).searchParams.get('s')
  const initial=await get(id)
  assert.ok(initial.unit.geometry)
  assert.ok(!initial.unit.solar)
  await click('.sun-trigger')
  await el('.site-editor [name=point]').fill('-33.45423, -70.59367')
  await click('.site-editor [data-angle="180"]')
  await click('.site-editor [type=submit]')
  await wait('#daylight')
  const saved=await get(id)
  assert.equal(saved.unit.solar.north,180)
  assert.deepEqual(initial.settings,saved.settings)
  await change('13:00')
  await shot('plano')
  await click('[data-site-edit]')
  await click('.site-editor [data-angle="0"]')
  await click('.site-editor [type=submit]')
  await el('.site-editor').waitFor({state:'detached'})
  await page.waitForFunction(()=>document.querySelector('[data-site-edit] span')?.textContent.includes('a 0°'))
  assert.equal(await el('.sun-time').inputValue(),'13:00')
  await page.reload()
  await wait('.sun-trigger.simulating')
  assert.equal(await el('#daylight').isVisible(),false)
  const local=await page.evaluate(()=>{
    const format=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Santiago',hour:'2-digit',minute:'2-digit'})
    return [0,1].map(i=>format.format(Date.now()-60000*i))
  })
  const caption=await el('.sun-trigger').innerText()
  assert.ok(local.some(t=>caption.includes(t)),caption)
  await click('.sun-trigger')
  await wait('#daylight')
  assert.equal((await get(id)).unit.solar.north,0)
  await click('[data-site-edit]')
  await click('.site-editor [data-remove]')
  await el('#daylight').waitFor({state:'hidden'})
  assert.ok(!(await get(id)).unit.solar)
  report.unit=true
  assert.deepEqual(report.errors,[])
  console.log(report)
} catch(error){
  await shot('error')
  throw error
} finally {
  writeFileSync(join(folder,'resultado.json'),JSON.stringify(report,null,2))
  await browser.close()
  server.closeAllConnections()
  server.close()
}
