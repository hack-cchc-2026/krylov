// Chromium local. Se observa la cámara de la escena real sin modificar
// la posición desde la prueba ni introducir un acceso de diagnóstico en la app.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdir,rm} from 'node:fs/promises'
import {showcase} from '../features/host/showcase.js'
import {createHostServer} from '../features/host/server.js'
import {launchBrowser} from './browser.js'

delete process.env.OPENAI_API_KEY
delete process.env.HABITA_STAFF_PIN
delete process.env.HABITA_ENSAYO
const {dataDir,cover}=await showcase()
const server=await createHostServer({dataDir,cover})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const address='http://127.0.0.1:'+server.address().port
let browser,page
const errors=[]
const capture=async key=>{
  if(!process.env.EVIDENCE)return
  await mkdir(process.env.EVIDENCE,{recursive:true})
  await page.screenshot({path:process.env.EVIDENCE+'/'+key+'.png'})
}
try {
  browser=await launchBrowser()
  page=await browser.newPage({locale:'es-CL',viewport:{width:1366,height:860},hasTouch:true})
  page.on('pageerror',error=>errors.push(error.message))
  page.setDefaultTimeout(12000)
  await page.route('**/scene.js',async route=>{
    const response=await route.fetch()
    const body=(await response.text()).replace('camera.updateMatrixWorld()',`
      camera.updateMatrixWorld()
      window.cameraTest={view,zoom:camera.zoom,eye:camera.position.toArray(),az:pose[3],el:pose[4],flying:!!flight,
        busy:steering,frame:now,project(x,z) {
          const p=vector(x,0,z).project(camera),b=canvas.getBoundingClientRect()
          return [b.left+(p.x+1)*b.width/2,b.top+(1-p.y)*b.height/2]
        }}
    `)
    await route.fulfill({response,body})
  })
  await page.goto(address)
  await page.locator('.plan-example').click()
  await page.locator('#voice-start').waitFor()
  const snap=()=>page.evaluate(()=>({...window.cameraTest,project:undefined}))
  const idle=async after=>{
    await page.waitForFunction(t=>window.cameraTest && !cameraTest.busy && !cameraTest.flying && cameraTest.frame>t,after ?? 0)
    return snap()
  }
  const click=key=>page.locator('[data-action="view:'+key+'"]').click()
  const projected=(x,z)=>page.evaluate(([x,z])=>cameraTest.project(x,z),[x,z])
  const difference=(a,b)=>Math.hypot(...a.eye.map((v,i)=>v-b.eye[i]))
  const first=await idle()
  assert.equal(first.view,'home')
  const floor=await projected(-2.6,-.53)
  await capture('01-planta')
  await page.mouse.click(...floor)
  await page.waitForFunction(()=>cameraTest.view==='inside')
  const entry=await idle(first.frame)
  assert.ok(Math.abs(entry.eye[0]+2.6)<.05 && Math.abs(entry.eye[2]+.53)<.05)
  assert.equal(entry.eye[1],1.6)
  assert.equal(new URL(page.url()).searchParams.get('ambiente'),'bedroom2')
  await capture('02-suelo')
  // Llegar al costado libre de la segunda cama desde el interior.
  await page.mouse.click(...await projected(-2.15,-2.22))
  await page.waitForFunction(()=>cameraTest.flying)
  const walked=await idle(entry.frame)
  assert.ok(difference(walked,entry)>.3 && Math.abs(walked.eye[1]-1.6)<.001)
  await page.mouse.move(640,355)
  await page.mouse.down()
  await page.mouse.move(738,340,{steps:6})
  await page.mouse.up()
  const looked=await idle(walked.frame)
  assert.ok(looked.az>walked.az+.15 && difference(walked,looked)<1e-4)
  await page.mouse.wheel(0,-180)
  const zoomed=await idle(looked.frame)
  assert.ok(zoomed.zoom>looked.zoom && difference(looked,zoomed)<1e-4)
  await page.keyboard.down('d')
  await page.waitForTimeout(280)
  await page.keyboard.up('d')
  const moved=await idle(zoomed.frame)
  assert.ok(difference(moved,zoomed)>.08)
  await click('bedroom')
  await page.waitForFunction(()=>cameraTest.flying)
  const transit=await snap()
  await capture('03-recorrido')
  const stop=await idle(transit.frame)
  assert.ok(stop.eye[2]>0 && stop.eye[1]<2)
  await click('home')
  await page.waitForFunction(()=>cameraTest.view==='home' && !cameraTest.flying)
  await page.setViewportSize({width:390,height:810})
  const cdp=await page.context().newCDPSession(page)
  const touches=(type,x,y,span)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:span?
    [{x:x-span,y,id:1},{x:x+span,y,id:2}]:[]})
  await page.waitForTimeout(300)
  const mobile=await snap()
  await touches('touchStart',180,300,41)
  for(let i=1;i<=6;i++)await touches('touchMove',180+4*i,300,41+i*6)
  await touches('touchEnd')
  const pinched=await idle(mobile.frame)
  assert.ok(pinched.zoom>mobile.zoom*1.5)
  assert.equal(pinched.view,'home')
  assert.ok(Math.abs(pinched.az-mobile.az)<.001 && difference(mobile,pinched)>.1)
  await capture('04-zoom')
  await page.mouse.move(190,250)
  await page.mouse.down()
  await page.mouse.move(109,281,{steps:5})
  await page.mouse.up()
  const orbited=await idle(pinched.frame)
  assert.ok(orbited.az>pinched.az)
  assert.deepEqual(errors,[])
  console.log('Planta, suelo, recorrido, gestos, teclado y zoom de cámara verificados en Arrayán 604.')
} catch (error) {
  if(page) {
    await capture('error')
    console.error(errors,await page.evaluate(()=>({...window.cameraTest,project:undefined})))
  }
  throw error
} finally {
  await browser?.close()
  server.close()
  server.closeAllConnections()
  await rm(dataDir,{recursive:true,force:true})
}
