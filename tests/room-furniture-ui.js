// Visita local, sin consultar comercios. La vista previa se
// contrasta con la selección que persiste al recargar la misma propuesta.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdir,rm} from 'node:fs/promises'
import {showcase} from '../features/host/showcase.js'
import {createHostServer} from '../features/host/server.js'
import {launchBrowser} from './browser.js'

delete process.env.OPENAI_API_KEY
delete process.env.HABITA_STAFF_PIN
delete process.env.HABITA_ENSAYO
const options=await showcase()
const server=await createHostServer(options)
server.listen(0,'127.0.0.1')
await once(server,'listening')
const root='http://127.0.0.1:'+server.address().port
let browser,page
const dir=process.env.EVIDENCE || 'evidence/recintos'
await mkdir(dir,{recursive:true})
const capture=name=>page.screenshot({path:dir+'/'+name+'.png'})
try {
  browser=await launchBrowser()
  page=await browser.newPage({locale:'es-CL',viewport:{width:1366,height:860},reducedMotion:'reduce'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(12500)
  const el=css=>page.locator(css)
  const read=async()=>(await page.request.get(root+'/api/'+options.cover.tour)).json()
  await page.goto(root)
  await el('.plan-example').click()
  await el('#voice-start').waitFor()
  const initial=await read()
  const beds=s=>s.placements.filter(p=>p.kind==='bed')
  assert.equal(beds(initial).length,2)
  const [first,second]=beds(initial)
  const open=async()=>{
    await el('[data-action=edit]').first().click()
    await el('.room-furniture summary').click()
    assert.equal(await el('[data-bed-id]').count(),2)
  }
  const preview=async change=>{
    const response=page.waitForResponse(r=>r.request().method()==='POST' && r.url().endsWith('/api/'+options.cover.tour) &&
      r.request().postDataJSON()?.type==='preview')
    await change()
    const data=await (await response).json()
    assert.equal(data.error,undefined)
    await el('.preview-price').first().waitFor()
    return data
  }
  await open()
  const select=()=>el('[data-bed-id="'+second.id+'"]')
  const smaller=await preview(()=>select().selectOption('16023442'))
  assert.equal(beds(smaller)[1].sku,'16023442')
  assert.equal(smaller.quote.total,initial.quote.total-40000)
  const draft=await preview(()=>el('[name=seats]').selectOption('4'))
  assert.equal(draft.quote.lines.find(l=>l.kind==='chair').qty,4)
  assert.equal(beds(draft)[0].id,first.id)
  assert.equal((await read()).version,initial.version)
  await capture('preferencias')
  await page.setViewportSize({width:390,height:820})
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await select().scrollIntoViewIfNeeded()
  await capture('preferencias-movil')
  await page.setViewportSize({width:1366,height:860})
  await el('#request [type=submit]').click()
  await el('#request').waitFor({state:'hidden'})
  const saved=await read()
  assert.deepEqual(saved.quote,draft.quote)
  assert.deepEqual(saved.placements,draft.placements)
  await page.reload()
  await el('#voice-start').waitFor()
  await open()
  assert.equal(await select().inputValue(),'16023442')
  assert.equal(await el('[name=seats]').inputValue(),'4')
  const six=await preview(()=>el('[name=seats]').selectOption('6'))
  assert.equal(six.quote.lines.find(l=>l.kind==='chair').qty,6)
  assert.ok(six.quote.lines.some(l=>l.sku==='404.343.22'))
  assert.deepEqual(errors,[])
  console.log('Dos dormitorios, cama independiente, comedor 2/4/6, vista móvil y persistencia correctos.')
} catch(e) {
  if(page)await capture('revisar-preferencias')
  throw e
} finally {
  await browser?.close()
  server.closeAllConnections()
  server.close()
  await rm(options.dataDir,{recursive:true,force:true})
}
