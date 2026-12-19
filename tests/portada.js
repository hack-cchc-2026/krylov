import { launchBrowser } from './browser.js'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import sharp from 'sharp'

process.env.HABITA_DATA=mkdtempSync(join(tmpdir(),'habita-portada-'))
process.env.PORT='0'
delete process.env.HABITA_ENSAYO
delete process.env.HABITA_VENTAS
delete process.env.OPENAI_API_KEY
const {server}=await import('../server.js')
if (!server.listening) await new Promise(resolve=>server.once('listening',resolve))
const root='http://127.0.0.1:'+server.address().port
const folder=process.env.EVIDENCE || 'evidence/portada'
mkdirSync(folder,{recursive:true})
const report={home:[],viewer:[],errors:[]}
let browser
try {
  browser=await launchBrowser()
  const page=await browser.newPage({locale:'es-CL',timezoneId:'America/Santiago',reducedMotion:'reduce'})
  page.setDefaultTimeout(16000)
  page.on('pageerror',error=>report.errors.push(error.message))
  // Esta prueba de navegación conserva el catálogo local sin consultar tiendas.
  await page.route(root+'/api/*',async route=>{
    const request=route.request()
    if (request.method()==='POST' && request.postDataJSON()?.type==='refresh') {
      // El servidor local puede cerrar un socket inactivo entre recorridos.
      // Solo se reintenta la lectura del catálogo de prueba ante ECONNRESET.
      return route.fulfill({response:await page.request.get(request.url(),{maxRetries:1})})
    }
    await route.continue()
  })
  page.on('response',response=>{
    if (response.status()>=400 && response.url().startsWith(root+'/')) report.errors.push(response.url()+' '+response.status())
  })
  const viewport=async(width,height)=> {
    await page.setViewportSize({width,height})
    await page.evaluate(()=>document.fonts.ready)
    await page.waitForTimeout(110)
  }
  const shot=async(name,fullPage=false)=>{
    const bytes=await page.screenshot({fullPage})
    await sharp(bytes).webp({quality:91}).toFile(join(folder,name+'.webp'))
  }
  const checkRoom=async(style,room)=>{
    const current=page.locator('.shown[data-room="'+room+'"][data-look="'+style+'"]')
    await current.waitFor()
    await current.evaluate(img=>img.decode())
    assert.equal(await page.locator('.shown').count(),1)
    const visit=await page.locator('.visit').getAttribute('href')
    const target=new URL(visit,root)
    assert.equal(target.searchParams.get('vista'),'3d')
    assert.equal(target.searchParams.get('estilo') || 'natural',style)
    assert.equal(target.searchParams.get('ambiente'),room==='living'?'piloto':room)
    assert.equal(await page.locator('.caption a').getAttribute('href'),visit)
    const plan=await page.locator('figcaption a').getAttribute('href')
    assert.equal(new URL(plan,root).searchParams.get('estilo') || 'natural',style)
    assert.equal(await page.locator('.visit').getAttribute('href'),visit)
    assert.equal(await page.locator('[data-view][aria-pressed=true]').getAttribute('data-view'),room)
  }
  await page.goto(root)
  await page.locator('#headline').waitFor()
  assert.equal(new URL(page.url()).search,'')
  const paths = await page.locator('main a').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('href')))
  assert.ok(!paths.some(path=>path?.startsWith('/ventas.html')))
  for (const path of ['/unidades.html?nuevo=proyecto','/unidades.html?nuevo=departamento','/?vista=planta'])
    assert.ok(paths.includes(path),path)
  assert.deepEqual(await page.locator('.site-header nav a').allTextContents(),['Cómo funciona','Ver demo 3D'])
  assert.equal((await page.locator('.start-plan').innerText()).trim(),'Subir plano')
  assert.deepEqual(await page.locator('[data-layout]').allTextContents(),['Sin muebles','Con HABITA'])
  assert.equal(await page.locator('.add-desk,[href*="perfil="],[href*="rol="],[href*="escritorio="]').count(),0)
  assert.doesNotMatch(await page.locator('#personalizar').innerText(),/escritorio|piloto/i)
  await page.evaluate(()=>Promise.all(Array.from(document.images,img=>img.decode())))
  await checkRoom('natural','living')
  assert.equal(await page.locator('footer,.case,[href*="sol=1"]').count(),0)
  assert.doesNotMatch(await page.locator('main').innerText(),/luz natural|distintas horas|entra el sol/i)
  assert.match(await page.locator('#headline').innerText(),/¿El mismo piloto\s+para cien familias\?/)
  assert.ok(await page.evaluate(()=>document.fonts.check('525 64px "Instrument Sans"')))
  assert.equal(await page.locator('.interiors img').count(),1,'Se carga sólo el ambiente visible')
  for (const [width,height] of [[1440,900],[1920,1080],[1366,768],[1024,768],[1017,624],[900,650],[820,1180],[721,880],[720,760],[390,844],[375,667],[320,568]]) {
    await viewport(width,height)
    const clipped=await page.evaluate(()=>{
      const problems=[]
      if (document.documentElement.scrollWidth>innerWidth) problems.push('overflow')
      const selectors=['.lead','.design-brief','.caption','.finishes','header','.entry','figure','.controls','.example','.configurations','.walkthrough']
      for (const name of selectors) {
        const el=document.querySelector(name)
        const rect=el.getBoundingClientRect()
        if (rect.left<0 || rect.right>innerWidth+1 || el.scrollWidth>el.clientWidth+1) problems.push(name)
      }
      const headline=document.querySelector('#headline')
      if (headline.offsetHeight>parseFloat(getComputedStyle(headline).lineHeight)*2.1) problems.push('titular de más de dos líneas')
      if (document.querySelector('.lead').getBoundingClientRect().bottom>innerHeight) problems.push('primera acción')
      if (document.querySelector('.finishes').getBoundingClientRect().bottom>innerHeight) problems.push('cambiar estilo')
      return problems
    })
    report.home.push({width,height,clipped})
    await shot('portada-'+width,true)
  }
  await viewport(390,844)
  await page.locator('.toggle').click()
  await page.locator('#roles').waitFor()
  await shot('menu')
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('.toggle').getAttribute('aria-expanded'),'false')
  await page.locator('[data-style=clay]').click()
  assert.equal(await page.locator('.name b').innerText(),'Arcilla')
  await page.keyboard.press('ArrowRight')
  await checkRoom('olive','living')
  assert.equal(await page.locator('.shown').getAttribute('data-look'),'olive')
  await shot('oliva')
  await page.locator('[data-step="1"]').click()
  await checkRoom('olive','kitchen')
  await shot('cocina-390')
  await page.locator('[data-step="-1"]').click()
  await page.locator('[data-step="-1"]').click()
  await checkRoom('olive','bedroom')
  await shot('dormitorio-390')
  await page.locator('.start-plan').click()
  await page.locator('[data-stop="100"]').click()
  assert.equal(await page.locator('#cut').inputValue(),'100')
  await page.locator('[data-stop="0"]').click()
  assert.equal(await page.locator('#cut').inputValue(),'0')
  await page.locator('#cut').focus()
  await page.keyboard.press('ArrowRight')
  assert.equal(await page.locator('#cut').inputValue(),'1')
  await page.goto(root+'/inicio.html')
  await viewport(1440,900)
  report.combinations=[]
  for (const style of ['natural','olive','clay']) {
    await page.locator('[data-style="'+style+'"]').click()
    const planVariant=style==='natural'?'':'-'+style
    assert.equal(await page.locator('.furnished').getAttribute('src'),'/atelier/portada/furnished'+planVariant+'.webp')
    await page.locator('.furnished').evaluate(img=>img.decode())
    for (const room of ['kitchen','bedroom','living']) {
      await page.locator('[data-view="'+room+'"]').click()
      await checkRoom(style,room)
      report.combinations.push({style,room})
      if (style==='natural') await shot(room+'-1440')
    }
  }
  await page.locator('[data-view=living]').focus()
  await page.keyboard.press('ArrowLeft')
  await checkRoom('clay','bedroom')
  await page.keyboard.press('Home')
  await checkRoom('clay','living')
  await page.locator('[data-style=clay]').click()
  assert.equal(await page.locator('figcaption a').getAttribute('href'),'/?vista=planta&estilo=clay')
  assert.equal(await page.locator('.caption a').getAttribute('href'),'/?vista=3d&ambiente=piloto&estilo=clay')
  assert.equal(await page.locator('.plan-example').getAttribute('href'),'/unidades.html?nuevo=departamento&ejemplo=1')
  await shot('arcilla')
  await page.locator('figcaption a').click()
  await page.locator('[data-action="sample:clay"][aria-pressed=true]').waitFor()
  report.selectedStyle=await page.locator('.catalogue [aria-pressed=true]').innerText()
  const viewer=async(frame,width,height,mode)=>{
    await viewport(width,height)
    await frame.locator('.property').waitFor()
    await page.waitForTimeout(750)
    const clipped=await frame.locator('.opening').evaluate(el=>{
      const selectors=['.gallery','.catalogue','.perspectives','.brief-actions','.opening','.unit','.actions','.cost']
      const names=selectors.filter(name=>{
        const box=document.querySelector(name)
        return box.scrollWidth>box.clientWidth+1 || box.getBoundingClientRect().right>innerWidth+1
      })
      const link=document.querySelector('.property .kicker').getBoundingClientRect()
      const actions=document.querySelector('header .actions').getBoundingClientRect()
      if (link.bottom>actions.top && link.top<actions.bottom && link.right>actions.left) names.push('Unidades')
      if (el.scrollHeight>el.clientHeight+1) names.push('scroll')
      return names
    })
    report.viewer.push({mode,width,height,clipped})
    await shot(mode+'-'+width)
  }
  await viewer(page,1440,900,'visor')
  const params=()=>new URL(page.url()).searchParams
  const pilot=params().get('s')
  assert.equal(params().get('vista'),'planta')
  assert.equal(await page.locator('.property .kicker').getAttribute('href'),'/inicio.html#empezar')
  await page.reload()
  await page.locator('[data-action="sample:clay"][aria-pressed=true]').waitFor()
  await page.locator('[data-action="lens:home"][aria-pressed=true]').waitFor()
  assert.equal(params().get('s'),pilot)
  await page.locator('[data-action="lens:inside"]').click()
  await viewer(page,390,844,'visor')
  await viewer(page,320,568,'visor')
  await page.locator('.property h1 a').click()
  await page.locator('#headline').waitFor()
  assert.equal(new URL(page.url()).pathname,'/inicio.html')
  await viewport(1440,900)
  await page.locator('[data-view=kitchen]').click()
  await page.locator('[data-style=olive]').click()
  await checkRoom('olive','kitchen')
  await page.locator('.visit').click()
  await page.locator('[data-action="sample:olive"][aria-pressed=true]').waitFor()
  await page.locator('[data-action="lens:inside"][aria-pressed=true]').waitFor()
  await viewer(page,1440,900,'cocina-oliva')
  const roomSelect=page.locator('select[name=visit-room]')
  assert.equal(await roomSelect.inputValue(),'kitchen')
  await page.locator('[data-action="visit:1"]').click()
  assert.equal(await roomSelect.inputValue(),'bedroom')
  await roomSelect.selectOption('bathroom')
  await page.locator('[data-action="sample:clay"]').click()
  await page.locator('[data-action="sample:clay"][aria-pressed=true]').waitFor()
  assert.equal(await roomSelect.inputValue(),'bathroom')
  await viewer(page,1440,900,'bano')
  await viewer(page,390,844,'bano')
  await page.locator('[data-action="visit:1"]').click()
  assert.equal(await roomSelect.inputValue(),'inside')
  await page.locator('[data-action="visit:-1"]').click()
  assert.equal(await roomSelect.inputValue(),'bathroom')
  await viewport(1440,900)
  await page.locator('.property h1 a').click()
  await page.locator('#headline').waitFor()
  await page.goto(root+'/inicio.html')
  await viewport(1440,900)
  const piece = page.locator('.switch-piece')
  for(const style of ['clay','olive','natural']){
    await page.locator('[data-style="'+style+'"]').click()
    await piece.click()
    await page.locator('.shown[src*="swap-'+style+'.webp"]').waitFor()
    await page.locator('.shown').evaluate(img=>img.decode())
    assert.match(await page.locator('.visit').getAttribute('href'),/sofa=alternativo/)
    assert.match(await piece.getAttribute('aria-label'),/185|190/)
    assert.match(await page.locator('.lead p').innerText(),/IA/)
    assert.doesNotMatch(await page.locator('.lead p').innerText(),/sofá/)
    if(style!=='natural'){
      await piece.click()
      await page.locator('.shown[src*="pilot-'+style+'.webp"]').waitFor()
    }
  }
  await shot('sofa')
  await page.locator('.visit').click()
  const canvas=page.locator('#stage canvas')
  const includes=sku=>page.waitForFunction(sku=>document.querySelector('#stage canvas')?.getAttribute('aria-description')?.includes(sku),sku)
  await includes('132851667')
  assert.equal(params().get('ambiente'),'piloto')
  await page.waitForTimeout(1400)
  await shot('galicia-3d')
  await page.goto(root+'/inicio.html#personalizar')
  await page.locator('[data-layout=empty]').click()
  await page.locator('.walkthrough[href*="vacio=1"]').waitFor()
  await page.keyboard.press('ArrowRight')
  await page.locator('[data-layout=baseline][aria-pressed=true]').waitFor()
  assert.equal(await page.locator('.walkthrough').getAttribute('href'),'/?vista=3d&ambiente=ventana')
  await shot('como-funciona')
  await page.locator('.switch-piece').click()
  await page.locator('.example img[src*="baseline-swap-natural"][aria-hidden=false]').waitFor()
  assert.match(await page.locator('figcaption a').getAttribute('href'),/sofa=alternativo$/)
  await page.locator('.furnished[src*="swap.webp"]').evaluate(img=>img.decode())
  // Los enlaces a propuestas antiguas siguen admitiendo el escritorio en el visor.
  await page.goto(root+'/?vista=3d&ambiente=ventana&sofa=alternativo&escritorio=1')
  await includes('Escritorio')
  await includes('132851667')
  assert.match(await canvas.getAttribute('aria-description'),/Mesa (PINNTORP|GRÖTÅN|LISABO)/i)
  await page.waitForTimeout(1500)
  await shot('escritorio-3d')
  await page.reload()
  await includes('Escritorio')
  await includes('132851667')
  assert.equal(params().get('escritorio'),'1')
  assert.equal(params().get('sofa'),'alternativo')
  assert.equal(params().get('ambiente'),'ventana')
  await page.locator('[data-action=edit]').click()
  assert.equal(await page.locator('[name=work]').isChecked(),true)
  const logo=page.locator('header a.identity')
  assert.equal(await logo.getAttribute('href'),'/inicio.html')
  await page.locator('[name=budget]').fill('3500000')
  await logo.click()
  await page.locator('#leave-viewer [value=stay]').click()
  assert.equal((await page.locator('[name=budget]').inputValue()).replace(/\D/g,''),'3500000')
  await logo.click()
  await page.locator('#leave-viewer [value=leave]').click()
  await page.locator('#headline').waitFor()
  report.personalization=['sofa','sin muebles','con HABITA','enlace previo con escritorio']
  await viewport(390,844)
  await page.goto(root+'/inicio.html')
  await page.locator('[data-style=olive]').click()
  await page.locator('.switch-piece').click()
  await page.locator('[data-layout=baseline]').click()
  await page.locator('.example img[src*="baseline-swap-olive"][aria-hidden=false]').waitFor()
  await page.locator('.walkthrough[href$="estilo=olive&sofa=alternativo"]').click()
  await includes('132851667')
  assert.equal(params().has('escritorio'),false)
  await page.goto(root+'/?vista=3d&ambiente=ventana&estilo=olive&sofa=alternativo&escritorio=1')
  await includes('132851667')
  await includes('102.447.43')
  await page.waitForTimeout(1300)
  await shot('escritorio-390')
  await roomSelect.selectOption('kitchen')
  await page.reload()
  await includes('132851667')
  await includes('102.447.43')
  assert.equal(await roomSelect.inputValue(),'kitchen')
  await page.locator('[data-action=start]').click()
  await page.locator('.quote [data-action=review]').click()
  await page.locator('aside.review').waitFor()
  assert.equal(params().get('vista'),'cotizacion')
  assert.equal(params().has('escritorio'),false)
  await page.reload()
  await page.locator('aside.review').waitFor()
  assert.equal(params().get('vista'),'cotizacion')
  assert.equal(await logo.getAttribute('href'),'/inicio.html')
  report.links=['planta','estilo','ambiente','sofa','escritorio','salida con borrador','cotizacion']
  await page.goto(root+'/inicio.html#personalizar')
  await page.locator('[data-layout=empty]').click()
  await page.locator('.walkthrough[href*="vacio=1"]').click()
  await page.locator('[data-action="lens:vacant"][aria-pressed=true]').waitFor()
  assert.equal(await canvas.getAttribute('aria-description'),'Unidad sin amoblar')
  await viewport(1440,900)
  await page.goto(root+'/duo.html?vista=planta')
  const buyer=page.frameLocator('#home')
  await viewer(buyer,1440,900,'duo')
  // En una columna angosta la cámara se aleja. El centro de la planta
  // tiene que mostrar el departamento, aunque el menú aún quepa entero.
  for (const [width,height] of [[1024,768],[961,900]]) {
    await viewer(buyer,width,height,'duo')
    const box=await buyer.locator('.gallery').boundingBox()
    const center=await sharp(join(folder,'duo-'+width+'.webp')).extract({
      left:Math.round(box.x+box.width*.33),top:Math.round(box.y+box.height*.44),
      width:Math.round(box.width*.34),height:Math.round(box.height*.08)
    }).greyscale().raw().toBuffer()
    const coverage=center.filter(value=>value<218).length/center.length
    report.viewer.at(-1).coverage=coverage
    assert.ok(coverage>.7,'Se perdió el centro del departamento a '+width+' px')
  }
  await viewer(buyer,390,844,'duo')
  await buyer.locator('[data-action=switch]').click()
  await page.locator('#vendor').waitFor()
  await shot('proveedor-390')
  const created=await page.request.post(root+'/api/properties',{
    headers:{Origin:root},
    data:{type:'create',role:'inmobiliaria',project:'Mirador del Parque',district:'Las Condes',
      units:[{floor:8,unit:'802',area:76.5,bedrooms:3,bathrooms:2}]}
  })
  assert.ok(created.ok(),await created.text())
  const {units:[unit]}=await created.json()
  await page.goto(root+'/?s='+unit.id+'&vista=planta')
  await viewer(page,1440,900,'unidad')
  await viewer(page,390,844,'unidad')
  await viewer(page,375,667,'unidad')
  await viewer(page,320,568,'unidad')
  assert.equal(await page.locator('.property h1').innerText(),unit.label)
  assert.match(await page.locator('.meta').innerText(),/Las Condes.*76,5 m².*3 dorm.*2 baños/)
  assert.ok((await page.locator('.gallery-base').innerText()).includes('Planta de referencia'))
  await page.locator('[data-action=menu]').click()
  await page.locator('#unit-menu').waitFor()
  assert.equal(await page.locator('a[href^="/ventas.html"]').count(),0)
  await page.keyboard.press('Escape')
  const library=page.locator('.property .kicker')
  assert.equal(await library.getAttribute('href'),'/unidades.html?proyecto='+unit.id)
  await library.click()
  await page.locator('#unit-'+unit.id+'[aria-current=true]').waitFor()
  await page.goto(root+'/?s='+unit.id+'&vista=3d')
  await viewer(page,390,844,'unidad-interior')
  assert.equal(await page.locator('.property h1 a').getAttribute('href'),'/unidades.html?unidad='+unit.id)
  await page.locator('.property h1 a').click()
  await page.locator('[name=unit]').waitFor()
  assert.equal(await page.locator('[name=unit]').inputValue(),unit.unit)
  assert.equal(new URL(page.url()).searchParams.get('unidad'),unit.id)
  report.unitReturn=true
  await page.goto(root+'/inicio.html#empezar')
  report.routes=[]
  for (const kind of ['proyecto','departamento']) {
    await page.locator('.entry a[href$="'+kind+'"]').click()
    await page.locator('[name=project]').waitFor()
    assert.equal(params().get('nuevo'),kind)
    report.routes.push(new URL(page.url()).search)
    await page.goBack()
  }
  for(const row of [...report.home,...report.viewer]) assert.deepEqual(row.clipped,[],JSON.stringify(row))
  assert.deepEqual(report.errors,[])
} finally {
  console.log(report)
  writeFileSync(join(folder,'verificacion.json'),JSON.stringify(report,null,2))
  await browser?.close()
  server.closeAllConnections()
  server.close()
}
