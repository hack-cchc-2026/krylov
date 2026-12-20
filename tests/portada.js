import { launchBrowser } from './browser.js'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { createMarketStore } from '../market/store.js'

process.env.HABITA_DATA=mkdtempSync(join(tmpdir(),'habita-portada-'))
process.env.PORT='0'
delete process.env.HABITA_ENSAYO
delete process.env.HABITA_STAFF_PIN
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
  // Verificar la entrada comercial real antes de montar la muestra de archivo.
  for (const path of ['/','/inicio.html']) {
    await page.goto(root+path)
    assert.equal(page.url(),root+path)
    await page.locator('.lead .start-plan').waitFor()
    assert.equal(await page.locator('a[href*="vista="]').count(),0)
  }
  await page.locator('.plan-example').click()
  await page.locator('.plan-frame canvas').waitFor()
  assert.match(await page.locator('.step-hint').innerText(),/65 m²/)
  await page.locator('.route-back').click()
  await page.locator('a[data-units]').click()
  await page.locator('.empty').waitFor()
  assert.equal(await page.locator('a[href^="/ventas.html"]').count(),0)
  await page.goto(root+'/ventas.html')
  await page.locator('.sample input').waitFor()
  const sample=page.locator('.sample')
  const sources=await sample.locator('img').evaluateAll(images=>Promise.all(images.map(async img=>{
    await img.decode()
    return [img.getAttribute('src'),img.naturalWidth,img.naturalHeight]
  })))
  assert.deepEqual(sources,['pilot-natural','swap-olive'].map(name=>['/atelier/portada/'+name+'.webp',3264,2040]))
  await sample.locator('input').fill('60')
  assert.equal(await sample.evaluate(el=>el.style.getPropertyValue('--cut')),'60%')
  await shot('sala-de-ventas')
  report.sales={entry:page.url(),sources}

  // Solo esta pestaña carga el HTML histórico y el catálogo temporal de Olivo.
  // No se publica ninguna ruta ni se da de alta una visita para esta muestra.
  const catalog=createMarketStore(join(process.env.HABITA_DATA,'muestra'))
  // El catálogo de archivo envía una sola instantánea. Cerrar su suscripción
  // después de recibirla evita que el navegador intente reconectarse.
  const sampleViewer=readFileSync(new URL('../public/index.html',import.meta.url),'utf8').replace('</head>',`
    <script>
      window.EventSource=class extends EventSource {
        constructor(url) {
          super(url)
          this.addEventListener('message',()=>this.close(),{once:true})
        }
      }
    </script></head>`)
  const archive=async route=>{
    const req=route.request()
    const url=new URL(req.url())
    const path=url.pathname
    if (req.isNavigationRequest() && ['/', '/inicio.html', '/duo.html', '/unidades.html'].includes(path)) {
      if (path==='/' && url.search) return route.fulfill({body:sampleViewer,contentType:'text/html'})
      const file=path==='/'?'inicio.html':path.slice(1)
      return route.fulfill({path:join('public',file),contentType:'text/html'})
    }
    const match=path.match(/^\/api\/([A-Z0-9]{8})(\/events)?$/)
    if (!match) return route.fallback()
    const [,id,stream]=match
    if (stream) return route.fulfill({contentType:'text/event-stream',
      body:'data: '+JSON.stringify(catalog.get(id))+'\n\n'})
    const action=req.method()==='POST'?req.postDataJSON():null
    if (!action || action.type==='refresh') return route.fulfill({json:catalog.get(id)})
    if (action.type==='preview') return route.fulfill({json:catalog.preview(id,action.patch)})
    return route.fulfill({json:await catalog.act(id,action)})
  }
  await page.route(root+'/**',archive)
  await page.goto(root)
  const headline=page.locator('.cover h1')
  await headline.waitFor()
  assert.equal(await page.getByRole('heading',{level:1}).count(),1)
  assert.ok((await headline.innerText()).trim())
  assert.equal(new URL(page.url()).search,'')
  assert.equal(await page.locator('html[data-sales]').count(),0)
  const projectPath='/unidades.html?nuevo=proyecto&desde=inicio'
  const examplePath='/unidades.html?nuevo=proyecto&ejemplo=1'
  const paths = await page.locator('main a').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('href')))
  assert.ok(!paths.some(path=>path?.startsWith('/ventas.html')))
  for (const path of [projectPath,examplePath])
    assert.ok(paths.includes(path),path)
  // Las unidades se cargan solo dentro de un proyecto.
  assert.ok(!paths.some(path=>path?.includes('nuevo=departamento')),'Quedó un acceso individual')
  const links=selector=>page.locator(selector).evaluateAll(nodes=>nodes.map(a=>[a.textContent.trim(),a.getAttribute('href')]))
  const homeLink=page.locator('.site-header a[href="#inicio"]')
  const how=page.locator('.site-header nav a[href="#personalizar"]')
  const projects=page.locator('.site-header nav a[href="/unidades.html"]')
  assert.match(await homeLink.innerText(),/HABITA/)
  assert.deepEqual(await links('.site-header nav a'),[['Cómo funciona','#personalizar'],['Mis proyectos','/unidades.html']])
  assert.equal(await page.locator('.site-header .toggle,.site-header .start-plan,.site-header .visit,form').count(),0)
  const startPlan=page.locator('.lead #design .start-plan')
  const examplePlan=page.locator('.lead #design .plan-example')
  assert.deepEqual(await links('.lead #design a'),[['Cargar proyecto',projectPath],['Usar plano de ejemplo',examplePath]])
  assert.equal(await startPlan.getAttribute('href'),projectPath)
  assert.equal(await examplePlan.getAttribute('href'),examplePath)
  assert.equal(await page.locator('#empezar,[href="#empezar"],.studio,figcaption,.play-build,.example,[data-layout],.configurations,#personalizar video').count(),0)
  assert.deepEqual(paths.filter(path=>path?.includes('vista=')),['/?vista=3d&ambiente=ventana'])
  assert.deepEqual(await page.locator('video').evaluateAll(videos=>videos.map(v=>v.id)),['proposal-film'])
  const comparison=page.locator('#personalizar .comparison')
  const slider=comparison.locator('input#cut[type=range]')
  assert.deepEqual(await slider.evaluate(el=>[el.min,el.max,el.value]),['0','100','42'])
  assert.deepEqual(await comparison.locator('img').evaluateAll(images=>images.map(img=>img.getAttribute('src'))),
    ['/atelier/portada/vacant.webp','/atelier/portada/furnished.webp'])
  const stops=page.locator('#personalizar button[data-stop]')
  assert.deepEqual(await stops.evaluateAll(buttons=>buttons.map(b=>[b.dataset.stop,b.textContent.trim()])),
    [['100','Sin muebles'],['0','Amoblado']])
  assert.equal(await page.locator('.add-desk,[href*="perfil="],[href*="rol="],[href*="escritorio="]').count(),0)
  assert.doesNotMatch(await page.locator('#personalizar').innerText(),/escritorio|piloto/i)
  await page.evaluate(()=>Promise.all(Array.from(document.images,img=>img.decode())))
  assert.equal(await page.locator('.cover :is(.controls,.where,.plan,.turn,.finishes,.switch-piece,.film-control)').count(),0)
  // Con movimiento reducido la fachada es estática hasta que se pide reproducir.
  const film=page.locator('#proposal-film')
  for(const [width,height,resolution] of [[1440,810,[3840,2160]],[390,844,[1920,1080]]]){
    await viewport(width,height)
    await page.reload()
    assert.equal(await film.getAttribute('src'),null)
    assert.match(await film.getAttribute('poster'),/olivo\.webp$/)
    const playback=page.locator('.playback')
    await playback.click()
    await page.locator('.cover.screening').waitFor()
    await playback.click()
    assert.deepEqual(await film.evaluate(v=>[v.videoWidth,v.videoHeight,v.paused,v.loop,v.muted]),[...resolution,true,true,true])
    for(const [profile,offset] of [['home',0],['rental',14.5]]) {
      const seek=async t=>film.evaluate((v,time)=>new Promise(resolve=>{
        v.addEventListener('seeked',()=>resolve(),{once:true})
        v.currentTime=time
      }),t+offset)
      await seek(12)
      assert.equal(await page.locator('.dimension.measuring').getAttribute('data-size'),profile)
      await seek(14.1)
      const panel=page.locator('.search.current')
      assert.equal(await panel.getAttribute('data-profile'),profile)
      assert.equal(await panel.locator('.found').count(),1)
      await seek(16.2)
      assert.equal(await panel.locator('.found').count(),3)
      assert.deepEqual(await panel.locator('b').allTextContents(),['IKEA Chile','Rosen','Sodimac'])
      assert.ok(await panel.evaluate(el=>{
        const r=el.getBoundingClientRect(),actions=document.querySelector('#design').getBoundingClientRect()
        return r.right<=innerWidth && r.bottom<=innerHeight && (r.top>actions.bottom || r.left>actions.right)
      }))
      await shot('busqueda-'+profile+'-'+width)
      await seek(18.3)
      assert.equal(await page.locator('.total.current').getAttribute('data-profile'),profile)
    }
  }
  await page.reload()
  assert.equal(await page.locator('footer,.case,[href*="sol=1"]').count(),0)
  assert.doesNotMatch(await page.locator('main').innerText(),/luz natural|distintas horas|entra el sol/i)
  assert.ok(await page.evaluate(()=>document.fonts.check('525 64px "Instrument Sans"')))
  for (const [width,height] of [[1440,900],[1920,1080],[1366,768],[1024,768],[1017,624],[900,650],[820,1180],[721,880],[720,760],[520,800],[519,800],[390,844],[375,667],[320,568]]) {
    await viewport(width,height)
    assert.equal(await how.isVisible(),width>=520,'Cómo funciona a '+width+' px')
    for (const link of [homeLink,projects,startPlan,examplePlan])
      assert.ok(await link.isVisible(),(await link.innerText()).trim()+' a '+width+' px')
    const clipped=await page.evaluate(()=>{
      const problems=[]
      if (document.documentElement.scrollWidth>innerWidth) problems.push('overflow')
      const selectors=['.lead','.cover h1','#design','header','#personalizar','.comparison','.walkthrough']
      for (const name of selectors) {
        const el=document.querySelector(name)
        const rect=el.getBoundingClientRect()
        if (rect.left<0 || rect.right>innerWidth+1 || el.scrollWidth>el.clientWidth+1) problems.push(name)
      }
      const headline=document.querySelector('.cover h1')
      const bounds=headline.getBoundingClientRect()
      // La fuente puede extender los descendentes fuera de la caja de línea.
      const clipped=getComputedStyle(headline).overflowY!=='visible' && headline.scrollHeight>headline.clientHeight+1
      if (!bounds.width || !bounds.height || bounds.top<0 || bounds.top+headline.scrollHeight>innerHeight || clipped)
        problems.push('titular recortado')
      if (document.querySelector('.lead').getBoundingClientRect().bottom>innerHeight) problems.push('primera acción')
      return problems
    })
    report.home.push({width,height,clipped})
    await shot('portada-'+width,true)
  }
  await viewport(520,800)
  await how.click()
  assert.equal(new URL(page.url()).hash,'#personalizar')
  await homeLink.click()
  assert.equal(new URL(page.url()).hash,'#inicio')
  await viewport(390,844)
  await startPlan.click()
  await page.locator('[name=project]').waitFor()
  assert.equal(page.url(),root+projectPath)
  await page.locator('#entry a[href="/inicio.html"]').click()
  await headline.waitFor()
  await viewport(1440,900)
  assert.equal(await examplePlan.getAttribute('href'),examplePath)
  // El visor conserva la vista en planta para enlaces de muestra existentes.
  await page.goto(root+'/?vista=planta')
  await page.locator('[data-action="sample:natural"][aria-pressed=true]').waitFor()
  await page.locator('[data-action="sample:clay"]').click()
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
  // El visor sin unidad vuelve a la sala, nunca a subir un plano suelto.
  assert.equal(await page.locator('.property .kicker').getAttribute('href'),'/unidades.html')
  assert.equal((await page.locator('.property .kicker').innerText()).trim(),'Volver a la sala')
  await page.reload()
  await page.locator('[data-action="sample:clay"][aria-pressed=true]').waitFor()
  await page.locator('[data-action="lens:home"][aria-pressed=true]').waitFor()
  assert.equal(params().get('s'),pilot)
  await page.locator('[data-action="lens:inside"]').click()
  await viewer(page,390,844,'visor')
  await viewer(page,320,568,'visor')
  await page.locator('.property h1 a').click()
  await headline.waitFor()
  assert.equal(new URL(page.url()).pathname,'/inicio.html')
  await viewport(1440,900)
  await page.locator('.walkthrough').click()
  await page.locator('[data-action="lens:inside"][aria-pressed=true]').waitFor()
  assert.equal(params().get('ambiente'),'ventana')
  const roomSelect=page.locator('select[name=visit-room]')
  report.combinations=[]
  for (const style of ['natural','clay','olive']) {
    const button=page.locator('[data-action="sample:'+style+'"]')
    if (style!=='natural') await button.click()
    await page.locator('[data-action="sample:'+style+'"][aria-pressed=true]').waitFor()
    for (const room of ['inside','bedroom','kitchen']) {
      await roomSelect.selectOption(room)
      assert.equal(await roomSelect.inputValue(),room)
      assert.equal(await button.getAttribute('aria-pressed'),'true')
      report.combinations.push({style,room})
    }
  }
  await viewer(page,1440,900,'cocina-oliva')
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
  await headline.waitFor()
  await page.goto(root+'/inicio.html#personalizar')
  const checkCut=async value=>{
    assert.equal(await slider.inputValue(),value)
    assert.equal(await comparison.evaluate(el=>getComputedStyle(el).getPropertyValue('--cut').trim()),value+'%')
    assert.deepEqual(await stops.evaluateAll(buttons=>buttons.map(b=>b.getAttribute('aria-pressed'))),
      [String(value==='100'),String(value==='0')])
  }
  await checkCut('42')
  await comparison.scrollIntoViewIfNeeded()
  await shot('como-funciona')
  await page.locator('#personalizar [data-stop="100"]').click()
  await checkCut('100')
  await page.locator('#personalizar [data-stop="0"]').click()
  await checkCut('0')
  await slider.press('ArrowRight')
  await checkCut('1')
  await slider.fill('65.5')
  await checkCut('65.5')
  // El visor sigue admitiendo enlaces anteriores con un sofá alternativo.
  await page.goto(root+'/?vista=3d&ambiente=piloto&sofa=alternativo')
  const canvas=page.locator('#stage canvas')
  const includes=sku=>page.waitForFunction(sku=>document.querySelector('#stage canvas')?.getAttribute('aria-description')?.includes(sku),sku)
  await includes('132851667')
  assert.equal(params().get('ambiente'),'piloto')
  await page.waitForTimeout(1400)
  await shot('galicia-3d')
  // El parámetro antiguo de portada no debe agregar un escritorio al diseño.
  await page.goto(root+'/?vista=3d&ambiente=ventana&sofa=alternativo&escritorio=1')
  await includes('132851667')
  assert.doesNotMatch(await canvas.getAttribute('aria-description'),/Escritorio/i)
  assert.match(await canvas.getAttribute('aria-description'),/Mesa (PINNTORP|GRÖTÅN|LISABO)/i)
  await page.waitForTimeout(1500)
  await shot('sin-escritorio-3d')
  await page.reload()
  await includes('132851667')
  assert.doesNotMatch(await canvas.getAttribute('aria-description'),/Escritorio/i)
  assert.equal(params().has('escritorio'),false)
  assert.equal(params().get('sofa'),'alternativo')
  assert.equal(params().get('ambiente'),'ventana')
  await page.locator('[data-action=edit]').click()
  assert.equal(await page.locator('[name=work]').count(),0)
  const logo=page.locator('header a.identity')
  assert.equal(await logo.getAttribute('href'),'/ventas.html')
  await page.locator('[name=budget]').fill('3500000')
  await logo.click()
  await page.locator('#leave-viewer [value=stay]').click()
  assert.equal((await page.locator('[name=budget]').inputValue()).replace(/\D/g,''),'3500000')
  await logo.click()
  await page.locator('#leave-viewer [value=leave]').click()
  await page.locator('.sample input').waitFor()
  assert.equal(page.url(),root+'/ventas.html')
  report.personalization=['comparador','enlace previo con sofá','parámetro de escritorio ignorado']
  await viewport(390,844)
  await page.goto(root+'/inicio.html')
  await page.locator('.walkthrough').click()
  await page.locator('[data-action="sample:natural"][aria-pressed=true]').waitFor()
  assert.equal(params().get('ambiente'),'ventana')
  assert.equal(params().has('escritorio'),false)
  await page.goto(root+'/?vista=3d&ambiente=ventana&estilo=olive&sofa=alternativo&escritorio=1')
  await includes('132851667')
  assert.doesNotMatch(await canvas.getAttribute('aria-description'),/Escritorio/i)
  await page.waitForTimeout(1300)
  await shot('sin-escritorio-390')
  await roomSelect.selectOption('kitchen')
  await page.reload()
  await includes('132851667')
  assert.doesNotMatch(await canvas.getAttribute('aria-description'),/Escritorio/i)
  assert.equal(await roomSelect.inputValue(),'kitchen')
  await page.locator('[data-action=start]').click()
  await page.locator('.quote [data-action=review]').click()
  await page.locator('aside.review').waitFor()
  assert.equal(params().get('vista'),'cotizacion')
  assert.equal(params().has('escritorio'),false)
  await page.reload()
  await page.locator('aside.review').waitFor()
  assert.equal(params().get('vista'),'cotizacion')
  assert.equal(await logo.getAttribute('href'),'/ventas.html')
  report.links=['planta','estilo','ambiente','sofa','escritorio','salida con borrador','cotizacion']
  await page.goto(root+'/inicio.html#personalizar')
  await page.locator('[data-stop="100"]').click()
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
  // El ejemplo abre el plano de archivo desde la portada.
  await page.goto(root+'/inicio.html')
  await examplePlan.click()
  await page.locator('.plan-frame canvas').waitFor()
  assert.equal(page.url(),root+examplePath)
  assert.match(await page.locator('.step-hint').innerText(),/65 m²/)
  report.routes=[new URL(projectPath,root).search,new URL(page.url()).search]
  const legacy=['?nuevo=departamento','?rol=inversionista']
  for (const old of legacy) {
    await page.goto(root+'/unidades.html'+old)
    await page.locator('[name=project]').waitFor()
    assert.equal(params().get('nuevo'),'proyecto')
    assert.equal(params().get('rol'),null)
    assert.equal(await page.locator('[data-action="mode:floors"]').count(),1)
    report.routes.push(old+' → '+new URL(page.url()).search)
  }
  // Vuelta a la sala y sus API reales para el proyecto de la inmobiliaria.
  await page.unroute(root+'/**',archive)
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
  assert.equal(await page.locator('.sales-list').getAttribute('href'),'/ventas.html?unidad='+unit.id)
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
  await page.goto(root+'/inicio.html#personalizar')
  assert.equal(new URL(page.url()).pathname,'/inicio.html')
  await page.goto(root+'/unidades.html?nuevo=proyecto')
  await page.locator('[name=project]').waitFor()
  assert.equal(params().get('nuevo'),'proyecto')
  // En la sala real el servidor rechaza las rutas antiguas antes de cargar el HTML.
  for (const old of legacy) {
    await page.goto(root+'/unidades.html'+old)
    assert.equal(page.url(),root+'/ventas.html')
    report.routes.push(old+' → /ventas.html')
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
