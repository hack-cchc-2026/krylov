// Recorrido con servidor y perfil desechables. Imágenes y geometría se obtienen
// de las mismas rutas que usa el comprador al ingresar una nueva propiedad.
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import sharp from 'sharp'
import {fileURLToPath} from 'node:url'
import {tracePlan,mirrorPlan} from '../public/plan-trace.js'
import {kitchenPNG} from './separate-kitchen.js'
import {launchBrowser} from './browser.js'

process.env.HABITA_DATA=mkdtempSync(join(tmpdir(),'habita-plans-'))
process.env.PORT='0'
delete process.env.HABITA_ENSAYO
delete process.env.HABITA_STAFF_PIN
delete process.env.OPENAI_API_KEY
const {server}=await import('../server.js')
if(!server.listening) await new Promise(resolve=>server.once('listening',resolve))
const root='http://127.0.0.1:'+server.address().port
const folder=process.env.EVIDENCE || 'evidence/planos'
mkdirSync(folder,{recursive:true})
const viewport={width:1440,height:920},record=!!process.env.RECORD
const live=!!process.env.CHECK_LOGISTICS
const report={errors:[],shots:[]}
let browser,page
try {
  browser=await launchBrowser()
  page=await browser.newPage({viewport,locale:'es-CL',timezoneId:'America/Santiago',reducedMotion:record?'no-preference':'reduce',
    recordVideo:record?{dir:process.env.HABITA_DATA,size:viewport}:undefined})
  page.setDefaultTimeout(22000)
  page.on('pageerror',e=>report.errors.push(e.message))
  page.on('request',req=>{
    if(req.url().endsWith('/api/properties') && req.postData()?.includes('data:image'))report.errors.push('Se envió la imagen.')
  })
  const shot=async (name,ms=300)=>{
    await page.evaluate(()=>document.fonts.ready)
    await page.waitForTimeout(ms)
    await sharp(await page.screenshot()).webp({quality:95}).toFile(join(folder,name+'.webp'))
    assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth+1),'Desborde en '+name)
    report.shots.push(name)
    console.log(name)
  }
  const click=action=>page.locator('[data-action="'+action+'"]').first().click()
  const zone=name=>page.locator('[data-zone="'+name+'"]').click()
  const view=name=>page.locator('[data-view="'+name+'"]').click()
  const fill=(name,value)=>page.locator('[name="'+name+'"]').first().fill(String(value))
  const items=async()=> (await page.request.get(root+'/api/properties').then(r=>r.json())).units
  const url='/unidades.html?nuevo=proyecto'
  const waitModel=()=>page.waitForSelector('.plan-frame canvas')
  const next=()=>page.locator('#next').click()
  const openExample=async(project,unit)=>{
    await page.goto(root+url+'&ejemplo=1')
    await waitModel()
    if(!project)return
    // Al retroceder por el asistente se puede renombrar el ejemplo sin perder el trazado.
    await click('previous')
    await click('previous')
    await fill('project',project)
    await next()
    await fill('unit',unit)
    await next()
    await waitModel()
  }
  const start=async(mode,project,district)=>{
    await page.goto(root+url)
    await click('mode:'+mode)
    await fill('project',project)
    await fill('district',district)
    await page.getByRole('option',{name:district,exact:true}).click()
    await next()
    await page.locator('[data-step=structure]').waitFor()
  }
  await openExample()
  await page.locator('[data-step=plans][data-mode=single]').waitFor()
  await shot('maqueta',950)
  if(!record){
    await page.setViewportSize({width:1017,height:624})
    await shot('portatil')
    for(const selector of ['#next','.plan-outline']) {
      const box=await page.locator(selector).boundingBox()
      assert.ok(box.y+box.height<=624,selector+' queda fuera del portátil')
    }
    await page.setViewportSize(viewport)
  }
  await view('map')
  const segments=page.locator('[data-wall]')
  assert.equal(await segments.count(),15)
  await shot('trazado',650)
  await view('rooms')
  assert.equal(await page.locator('[data-room]').count(),4)
  assert.match(await page.locator('[data-room="2"]').textContent(),/principal/)
  await shot('asignacion',record?1300:360)
  if(!record) {
    await zone('kitchen')
    await page.locator('[data-segment="0"]').focus()
    await page.keyboard.press('Enter')
    await zone('entrance')
    await page.locator('[data-segment="0"] rect').click()
    assert.equal(await page.locator('.room-pin').count(),2)
    await shot('cocina-integrada')
    await zone('washer')
    await page.locator('[data-segment="1"] rect').click()
    assert.equal(await page.locator('.room-pin').count(),3)
    for(const key of ['washer','kitchen','entrance']) {
      await zone(key)
      await zone('remove')
    }
    assert.equal(await page.locator('.room-pin').count(),0)
    await page.setViewportSize({width:390,height:844})
    await page.locator('.room-controls').evaluate(el=>el.scrollIntoView({block:'center'}))
    await shot('recintos-movil')
    assert.ok(await page.locator('.visual.drawing').evaluate(el=>el.scrollHeight<=el.clientHeight+1),
      'El editor de recintos recorta controles en móvil')
    await page.setViewportSize(viewport)
  }
  await view('map')
  if(!record) {
    await segments.nth(3).focus()
    await page.keyboard.press('Enter')
    assert.equal(await segments.count(),14)
    await view('undo')
    assert.equal(await segments.count(),15)
    await view('calibrate')
    await fill('width','11,00')
    await fill('height','2,70')
    await page.locator('.plan-metrics [type=submit]').click()
    assert.match(await page.locator('output').innerText(),/11,00 × 7,15/)
    await view('calibrate')
    await fill('height','2,55')
    await page.locator('.plan-metrics [type=submit]').click()
    await view('calibrate')
    await view('area')
    await page.setViewportSize({width:390,height:844})
    await page.locator('.drawing').scrollIntoViewIfNeeded()
    await shot('trazado-movil')
    await page.setViewportSize(viewport)
  }
  await view('model')
  await waitModel()
  assert.equal((await items()).length,0)
  await next()
  await page.locator('.plan-ready').waitFor()
  await shot('revision')
  await click('save')
  await page.waitForURL(u=>u.pathname==='/ventas.html')
  const [unit]=await items()
  // La vista previa de la unidad sigue disponible desde Mis proyectos.
  await page.goto(root+'/?s='+unit.id+'&vista=planta&vacio=1&desde=lista')
  await page.locator('.opening .catalogue').waitFor()
  assert.equal(unit.geometry.width,10)
  assert.equal(unit.geometry.rooms.length,4)
  const state=()=>page.request.get(root+'/api/'+unit.id).then(r=>r.json())
  assert.equal(await page.locator('canvas[aria-label^="Planta 3D ·"]').count(),1)
  await shot('planta',record?3200:1850)
  await click('lens:vacant')
  await shot('planta-vacia',950)
  assert.equal(await page.locator('#stage canvas').getAttribute('aria-description'),'Unidad sin amoblar')
  await click('lens:furnished')
  await page.waitForTimeout(630)
  await click('lens:inside')
  await shot('interior',record?2900:1450)
  if(live) {
    await click('chat')
    const response=page.waitForResponse(r=>r.request().method()==='POST' && r.request().postDataJSON()?.type==='interpret',{timeout:99000})
    await click('suggest:0')
    const advice=await (await response).json()
    assert.equal(advice.logistics,true)
    await page.locator('.chat-log .reply').first().waitFor()
    const initial=await state()
    assert.equal(initial.configured,false)
    report.advice=advice
    console.log(advice.message)
    await shot('atraso',record?4500:1650)
    if(advice.comparison) {
      assert.equal(advice.comparison.district,'Ñuñoa')
      assert.ok(advice.comparison.from.date>advice.patch.deadline && advice.comparison.to.date<=advice.patch.deadline)
      assert.ok(advice.patch.choices.bed && initial.settings.choices.bed!==advice.patch.choices.bed)
    }
    if(advice.delay) {
      assert.ok(advice.delay.to.date>advice.patch.deadline)
      assert.equal(initial.settings.choices.bed,advice.delay.original)
      assert.ok(!advice.patch.choices.bed)
      await click('later')
      await page.locator('.chat-log .reply').first().filter({hasText:'Borrador al'}).waitFor()
      assert.equal((await state()).configured,false)
      await shot('reprogramacion',record?2700:950)
    }
    await page.locator('#request [type=submit]').click()
  } else {
    await click('sample:japandi')
    await page.locator('[data-action="sample:japandi"][aria-pressed=true]').waitFor()
    await shot('japandi',1250)
    await click('lens:vacant')
    await shot('interior-vacio',910)
    await click('lens:furnished')
    await page.waitForTimeout(800)
    await click('start')
  }
  await page.locator('.quote').waitFor()
  for(const [name,room] of [['dormitorio','bedroom'],['cocina','kitchen'],['comedor','living']]) {
    await click('view:'+room)
    await shot(name,record?2700:1250)
  }
  const draft=await state()
  if(live) {
    if(report.advice.comparison) assert.equal(draft.settings.choices.bed,report.advice.patch.choices.bed)
    if(report.advice.delay)assert.equal(draft.settings.choices.bed,report.advice.delay.sku)
    assert.equal(draft.settings.deadline,report.advice.delay?.to.date || report.advice.patch.deadline)
    assert.equal(draft.prepared,null)
  } else assert.equal(draft.settings.style,'japandi')
  assert.equal(draft.quote.feasible,true)
  assert.equal(draft.placements.length+1,draft.quote.units)
  report.plan={width:draft.unit.geometry.width,depth:draft.unit.geometry.depth,walls:draft.unit.geometry.walls.length,
    area:draft.unit.area,rooms:draft.unit.geometry.rooms.length,units:draft.quote.units,total:draft.quote.total}
  if(record) {
    const video=page.video()
    await page.close()
    await video.saveAs(join(folder,'recorrido.webm'))
  } else {
    await page.goto(root+'/unidades.html?unidad='+unit.id)
    await waitModel()
    await click('plan')
    await page.getByRole('button',{name:'Cerrar',exact:true}).click()
    await fill('area','52')
    // Una superficie nueva no reescala sola un plano medido. Se vuelve a estimar por superficie.
    await view('calibrate')
    await view('area')
    await view('rooms')
    await page.locator('[data-room="1"]').click()
    await zone('primary')
    await next()
    await page.getByText('Cambios guardados').waitFor()
    const edited=await state()
    assert.ok(edited.unit.geometry.width<10)
    assert.ok(edited.placements.find(p=>p.kind==='bed').z<0)
    assert.equal(edited.unit.geometry.primary,1)
    assert.equal(edited.placements.filter(p=>p.kind==='bed').length,2)
    const desk=edited.placements.find(p=>p.kind==='desk')
    if(desk)assert.ok(desk.z>0 || desk.x>0)
    await start('floors','Mirador','Providencia')
    await fill('first','1')
    await fill('last','2')
    await fill('count','2')
    await next()
    await fill('area','65')
    await fill('bedrooms','2')
    await page.locator('input[name=drawing]').setInputFiles('public/atelier/plano-ejemplo.png')
    await waitModel()
    await shot('pisos')
    await next()
    await click('save')
    await page.waitForURL(u=>u.pathname==='/ventas.html')
    const batch=(await items()).filter(u=>u.project==='Mirador')
    assert.equal(batch.length,4)
    assert.ok(batch.every(u=>u.geometry.walls.length===15))
    await page.setViewportSize({width:390,height:844})
    await page.goto(root+'/?s='+batch[1].id+'&vista=planta')
    await page.locator('.catalogue').waitFor()
    await shot('planta-movil',1500)
  }
  if(!record) {
    await page.setViewportSize(viewport)
    const seal=()=>page.locator('.plan-seal').innerText().then(text=>text.trim().toLowerCase())
    const post=async body=>{
      const response=await page.request.post(root+'/api/properties',{headers:{Origin:root},data:body})
      const result=await response.json()
      assert.equal(response.status(),200,JSON.stringify(result))
      return result.units
    }
    const unitsOf=project=>items().then(rows=>rows.filter(u=>u.project===project))
    const example=fileURLToPath(new URL('../public/atelier/plano-ejemplo.png',import.meta.url))

    // Un trazado nuevo de 70 m² con una cocina de 12 m² separada del estar.
    const buffer=await kitchenPNG()
    writeFileSync(join(folder,'plano-cocina-separada-sintetico.png'),buffer)
    await start('floors','Los Abedules','Ñuñoa')
    await fill('first','1')
    await fill('last','1')
    await fill('count','2')
    await next()
    await fill('area','70')
    await fill('bedrooms','2')
    await page.locator('input[name=drawing]').setInputFiles({name:'cocina-separada.png',mimeType:'image/png',buffer})
    await waitModel()
    await view('rooms')
    assert.equal(await page.locator('[data-room]').count(),5)
    const select=page.getByRole('combobox',{name:'Tipo de recinto'})
    await page.locator('[data-room="3"]').click()
    assert.equal(await select.inputValue(),'kitchen')
    await select.selectOption('office')
    assert.equal(await select.inputValue(),'office')
    await select.selectOption('kitchen')
    await zone('kitchen')
    await page.locator('[data-segment="0"] rect').click()
    await zone('entrance')
    await page.locator('[data-segment="0"] rect').click()
    await shot('recintos-cocina-separada')
    await view('mirror:x')
    await next()
    await click('save')
    await page.waitForURL(u=>u.pathname==='/ventas.html')
    const replicated=await unitsOf('Los Abedules')
    assert.equal(replicated.length,2)
    const [{id,geometry:{program}}]=replicated
    assert.ok(program.kitchen.x<0 && program.entrance.x>0)
    assert.deepEqual(replicated[1].geometry.program,program)
    await page.goto(root+'/unidades.html?unidad='+id)
    await waitModel()
    await view('rooms')
    assert.equal(await page.locator('.room-pin').count(),2)
    await shot('cocina-separada-reflejada')

    // 1. El ejemplo intacto llega verificado con su cota de 10 m sobre 1.000 px.
    // El mismo archivo subido como plano propio no hereda la medición: queda
    // estimado hasta medir una cota en el dibujo.
    await openExample('Torre Plano','201')
    await view('map')
    assert.equal(await seal(),'plano verificado')
    assert.match(await page.locator('.plan-outline').innerText(),/Escala por cota[\s\S]*10,00 × 6,50 m[\s\S]*10,00 m = 1\.000 px/i)
    await click('remove-plan')
    await page.locator('input[name=drawing]').setInputFiles(example)
    await waitModel()
    await view('map')
    assert.equal(await seal(),'plano pendiente')
    assert.match(await page.locator('.plan-reasons').innerText(),/calibrar[\s\S]*Muros → Cota/)
    await view('measure')
    const box=await page.locator('.plan-frame svg').boundingBox()
    const top=box.y+(box.height-box.width*6.5/10)/2
    await page.mouse.click(box.x+2,top+2)
    await page.mouse.click(box.x+box.width-2,top+2)
    await page.locator('[name=meters]').fill('10')
    await shot('cota')
    await page.locator('.plan-cota [type=submit]').click()
    assert.equal(await seal(),'plano verificado')
    assert.match(await page.locator('.plan-outline').innerText(),/10,00 × 6,50 m[\s\S]*65,00 m² de 65,00 m²[\s\S]*10,00 m = 1\.000 px/)
    await shot('cota-verificado')
    // El espejo se ve en el contorno y se puede quitar; el plano guardado no lo conserva.
    await view('mirror:x')
    assert.equal(await page.locator('[data-view="mirror:x"]').getAttribute('aria-pressed'),'true')
    assert.equal(await page.locator('.plan-mirror-preview .mp').count(),2)
    await shot('espejo')
    await view('mirror:x')
    assert.equal(await page.locator('.plan-mirror-preview').count(),0)
    await next()
    await click('save')
    await page.waitForURL(u=>u.pathname==='/ventas.html')
    const [typical]=await unitsOf('Torre Plano')
    assert.deepEqual(typical.plan,{status:'verified',source:'unit',mirror:'none',calibration:{pixels:1000,meters:10}})

    // 2. Planta tipo (piso): un recuadro erróneo sobre el 60 % del plano se traza, pero queda pendiente.
    await openExample('Torre Piso','301')
    await click('origin:floor')
    await page.locator('.plan-floor .crop-box').waitFor()
    assert.equal(await page.locator('[data-action="origin:floor"]').getAttribute('aria-pressed'),'true')
    await shot('planta-piso')
    await next()
    await page.locator('#entry .error:visible').waitFor()
    assert.match(await page.locator('#entry .error').innerText(),/Traza la unidad/)
    await page.locator('.crop-box').focus()
    for(let n=0;n<33;n++)await page.keyboard.press('Shift+ArrowLeft')
    await shot('recuadro-erroneo')
    await page.locator('[data-view=trace]').click()
    await view('map')
    assert.equal(await seal(),'plano pendiente')
    assert.doesNotMatch(await page.locator('.plan-outline').innerText(),/10,00 ×/)
    await shot('recorte-pendiente')
    // Con el recuadro completo se traza la unidad y el origen vuelve a «de esta unidad».
    await openExample()
    await click('origin:floor')
    await page.locator('[data-view=trace]').click()
    await waitModel()
    assert.equal(await page.locator('[data-wall]').count()+await page.locator('.plan-frame canvas').count()>0,true)
    await click('origin:unit')
    await waitModel()
    assert.equal(await page.locator('[data-action="origin:unit"]').getAttribute('aria-pressed'),'true')

    // 3. PDF de dos páginas: se listan con miniaturas y se traza la segunda.
    const sheet=await browser.newPage()
    const png=(await sharp(example).toBuffer()).toString('base64')
    await sheet.setContent(`<style>@page{size:A4 landscape;margin:0}body{margin:0}section{height:210mm;width:297mm;break-after:page;display:grid;place-items:center;font:40px sans-serif}
      img{width:297mm;height:210mm;object-fit:contain}</style><section>Portada del proyecto</section><section><img src="data:image/png;base64,${png}"></section>`)
    const pdf=await sheet.pdf({preferCSSPageSize:true,printBackground:true})
    await sheet.close()
    await start('single','Torre PDF','Ñuñoa')
    await fill('unit','401')
    await fill('area','65')
    await next()
    await page.locator('input[name=drawing]').setInputFiles({name:'planos.pdf',mimeType:'application/pdf',buffer:pdf})
    await page.locator('.pdf-pages [data-page]').first().waitFor()
    assert.equal(await page.locator('.pdf-pages [data-page]').count(),2)
    await page.locator('.pdf-thumb img').nth(1).waitFor()
    assert.equal(await page.locator('.pdf-thumb img').count(),2)
    await shot('pdf-paginas',500)
    await page.locator('[data-page="2"]').click()
    await waitModel()
    await view('map')
    assert.ok(await page.locator('[data-wall]').count()>=8,'No se trazó la página del plano')
    assert.match(await page.locator('.plan-outline output').innerText(),/\d+,\d{2} × \d+,\d{2} m/)
    assert.equal(await seal(),'plano pendiente')
    await shot('pdf-trazado')
    // Un archivo que no es PDF con extensión .pdf se rechaza con un mensaje.
    await page.locator('input[name=drawing]').setInputFiles({name:'falso.pdf',mimeType:'application/pdf',buffer:Buffer.from('no soy un pdf')})
    await page.locator('#entry .error:visible').waitFor()
    assert.match(await page.locator('#entry .error').innerText(),/no es un PDF/)
    // Un reemplazo inválido conserva la página seleccionada y el PDF íntegro.
    await next()
    await click('save')
    await page.waitForURL(url=>url.pathname==='/ventas.html')
    const [pdfUnit]=await unitsOf('Torre PDF')
    const pdfRoute=root+'/api/units/'+pdfUnit.id+'/plan'
    const source=await page.request.get(pdfRoute+'/original')
    assert.equal(source.headers()['content-type'],'application/pdf')
    assert.deepEqual(await source.body(),pdf)
    assert.match((await page.request.get(pdfRoute)).headers()['content-type'],/^image\//)

    // 4. Replicar la planta tipo por terminación, con espejo, sin tocar la excepción.
    const {data,info:{width,height}}=await sharp(example).ensureAlpha().raw().toBuffer({resolveWithObject:true})
    const traced=tracePlan({data:new Uint8ClampedArray(data),width,height},65)
    const geometry={width:traced.width,depth:traced.depth,height:2.55,scale:'area',walls:traced.walls}
    const rows=[]
    for(let floor=2;floor<=6;floor++)for(let n=1;n<=4;n++)rows.push({unit:String(floor*100+n),floor,area:65,bedrooms:2,bathrooms:1})
    const tower=await post({type:'create',project:'Torre Réplica',district:'Ñuñoa',units:rows})
    const code=Object.fromEntries(tower.map(u=>[u.unit,u]))
    await post({type:'update',id:code['201'].id,geometry,solar:{lat:-33.454,lon:-70.5936,north:30},
      plan:{source:'unit',calibration:{pixels:1000,meters:10}}})
    const own={...geometry,scale:'width',walls:geometry.walls.map(w=>({...w,thickness:.2}))}
    const [exception]=await post({type:'update',id:code['503'].id,geometry:own,plan:{source:'unit'}})
    const replicate=async(chip,{mirror,tick}={})=>{
      await page.goto(root+'/unidades.html?unidad='+code['201'].id)
      await waitModel()
      await click('replicate')
      const dialog=page.locator('dialog.replicate')
      await dialog.waitFor()
      if(chip)await dialog.locator('[data-chip="'+chip+'"]').click()
      if(tick)await dialog.locator('[value="'+tick+'"]').check()
      if(mirror)await dialog.locator('[name=mirror]').selectOption(mirror)
      return dialog
    }
    let dialog=await replicate('col:01')
    assert.equal(await dialog.locator('[data-chip^="col:"]').count(),4)
    assert.equal(await dialog.locator('label.exception input').isChecked(),false)
    assert.match(await dialog.locator('label.exception').innerText(),/503[\s\S]*Plano propio/)
    assert.deepEqual(await dialog.locator('[name=unit]:checked').evaluateAll(boxes=>boxes.map(b=>b.closest('label').innerText.split('\n')[0])),['301','401','501','601'])
    await shot('replicar')
    await dialog.locator('[type=submit]').click()
    await page.locator('#notice:has-text("Plano replicado en 4 unidades")').waitFor()
    let now=Object.fromEntries((await unitsOf('Torre Réplica')).map(u=>[u.unit,u]))
    for(const unit of ['301','401','501','601']) {
      assert.equal(now[unit].plan.source,'typical')
      assert.equal(now[unit].plan.status,'verified')
      assert.equal(now[unit].plan.typicalId,code['201'].id)
      assert.deepEqual(now[unit].geometry,now['201'].geometry)
    }
    // La terminación 04 es el espejo de la 01.
    dialog=await replicate('col:04',{mirror:'x'})
    await dialog.locator('[type=submit]').click()
    await page.locator('#notice:has-text("Plano replicado en 5 unidades")').waitFor()
    now=Object.fromEntries((await unitsOf('Torre Réplica')).map(u=>[u.unit,u]))
    const mirrored=mirrorPlan(now['201'].geometry,'x')
    for(const unit of ['204','304','404','504','604']) {
      assert.deepEqual(now[unit].geometry.walls,mirrored.walls)
      assert.equal(now[unit].plan.mirror,'x')
      assert.equal(now[unit].solar.north,330)
    }
    // La terminación 03 incluye la excepción 503, que queda sin marcar y no cambia.
    dialog=await replicate('col:03')
    assert.equal(await dialog.locator('[value="'+exception.id+'"]').isChecked(),false)
    await dialog.locator('[type=submit]').click()
    await page.locator('#notice:has-text("Plano replicado en 4 unidades")').waitFor()
    now=Object.fromEntries((await unitsOf('Torre Réplica')).map(u=>[u.unit,u]))
    assert.deepEqual(now['503'],exception)
    assert.equal(now['603'].plan.source,'typical')
    // Una terminación de otra superficie no se ofrece y las unidades sin tocar siguen sin plano.
    assert.equal(now['202'].geometry,undefined)
    // Solo una selección explícita reemplaza la excepción.
    dialog=await replicate(null,{tick:exception.id})
    await dialog.locator('[type=submit]').click()
    await page.locator('#notice:has-text("Plano replicado en 1 unidad")').waitFor()
    assert.equal((await unitsOf('Torre Réplica')).find(u=>u.unit==='503').plan.source,'typical')
    // La biblioteca muestra el sello de cada plano.
    await page.goto(root+'/unidades.html?proyecto='+code['201'].id)
    await page.locator('.seal-mini').first().waitFor()
    assert.ok(await page.locator('.seal-mini[data-status=verified]').count()>=1)
    assert.equal(await page.locator('.seal-mini[data-status=pending]').count(),0)
    await shot('biblioteca-sellos')
    await page.goto(root+'/unidades.html?disenar='+code['301'].id)
    await page.locator('.property-card .seal-mini').waitFor()
    assert.equal((await page.locator('.property-card .seal-mini').innerText()).trim(),'Plano verificado')
  }
  assert.deepEqual(report.errors,[])
  writeFileSync(join(folder,'verificacion.json'),JSON.stringify(report,null,2))
  console.log(report.plan)
} catch(e) {
  console.log(report.errors)
  if(page && !page.isClosed())await page.screenshot({path:join(folder,'error.png')})
  throw e
} finally {
  await browser?.close()
  server.closeAllConnections()
  server.close()
}
