import {inferProgram} from './room-signals.js'
import {tracePlan,retraceRooms,enclosedArea,transformProgram,mirrorPlan,verifyPlan,cropImage} from './plan-trace.js'
import {roomAt,roomProgram,withRoomCounts} from './room-program.js'
import {drawRooms,reconcileProgram} from './room-editor.js'
import {esc} from './ui.js'

export const meters=value=>Number(value).toLocaleString('es-CL',{minimumFractionDigits:2,maximumFractionDigits:2})
const number=value=>Number(String(value).trim().replace(',','.'))
const round=n=>Math.round(n*1000)/1000
const keys=['x1','z1','x2','z2','thickness']

export async function raster(blob) {
  const bitmap=await createImageBitmap(blob)
  try {
    const ratio=Math.min(1,1500/Math.max(bitmap.width,bitmap.height))
    const canvas=document.createElement('canvas')
    canvas.width=Math.round(bitmap.width*ratio)
    canvas.height=Math.round(bitmap.height*ratio)
    const ctx=canvas.getContext('2d')
    ctx.drawImage(bitmap,0,0,canvas.width,canvas.height)
    return {image:ctx.getImageData(0,0,canvas.width,canvas.height),canvas}
  } finally {bitmap.close()}
}

// PDF de planos: pdf.js se carga solo cuando se elige un PDF. La copia local vive en
// /offers/vendor y la verifica tests/offers-vendor.test.js. La página elegida se
// convierte en una imagen antes de guardar la vista y el PDF en el proyecto.
let pdfLibrary
const pdfFolder=typeof Map.prototype.getOrInsertComputed==='function'?'/offers/vendor':'/plans'
const pdfjs=()=>pdfLibrary??=import(pdfFolder+'/pdf.min.js').then(lib=>{
  lib.GlobalWorkerOptions.workerSrc=pdfFolder+'/pdf.worker.min.js'
  return lib
})

export async function loadPdf(file) {
  if(!file || file.size>8*1024*1024)throw new Error('Elige un PDF de hasta 8 MB.')
  const head=new Uint8Array(await file.slice(0,5).arrayBuffer())
  if(String.fromCharCode(...head)!=='%PDF-')throw new Error('El archivo no es un PDF.')
  // En pdf.js 6 se libera la tarea de carga (que arrastra el documento y su worker).
  let task,doc
  try {
    task=(await pdfjs()).getDocument({data:new Uint8Array(await file.arrayBuffer())})
    doc=await task.promise
  } catch {
    task?.destroy().catch(()=>{})
    throw new Error('No se pudo leer el PDF. Prueba con otro archivo o expórtalo como imagen.')
  }
  if(doc.numPages>40){await task.destroy();throw new Error('El PDF tiene más de 40 páginas. Exporta solo la planta.')}
  async function page(number,longSide) {
    const sheet=await doc.getPage(number)
    const base=sheet.getViewport({scale:1})
    const viewport=sheet.getViewport({scale:Math.min(4,longSide/Math.max(base.width,base.height))})
    const canvas=document.createElement('canvas')
    canvas.width=Math.max(1,Math.ceil(viewport.width))
    canvas.height=Math.max(1,Math.ceil(viewport.height))
    const ctx=canvas.getContext('2d',{willReadFrequently:true})
    ctx.fillStyle='#fff'
    ctx.fillRect(0,0,canvas.width,canvas.height)
    await sheet.render({canvas,viewport}).promise
    sheet.cleanup()
    return canvas
  }
  return {
    count:doc.numPages,
    async thumbnail(number) {return (await page(number,180)).toDataURL('image/png')},
    // La página sube a 1.500 px, igual que una imagen, y de ahí a ImageData para el trazador.
    async raster(number) {
      const canvas=await page(number,1500)
      return {image:canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height),canvas}
    },
    async blob(number) {
      const canvas=await page(number,2400)
      return new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('No se pudo convertir la página.')),'image/png'))
    },
    destroy:()=>task.destroy().catch(()=>{})
  }
}

// Vista previa del espejo: el contorno original y el reflejado, lado a lado.
function mirrorPreview(flat,plan,axis) {
  const shape=(p,name)=>{
    const {width:w,depth:d,walls}=p
    return `<div class="mp"><svg viewBox="${-w/2-.2} ${-d/2-.2} ${w+.4} ${d+.4}" role="img" aria-label="${name}"><g stroke="currentColor" stroke-linecap="square">${
      walls.map(l=>`<line x1="${l.x1}" y1="${l.z1}" x2="${l.x2}" y2="${l.z2}" stroke-width="${l.thickness}"/>`).join('')}</g></svg>
      <span>${name}</span></div>`
  }
  return `<div class="plan-mirror-preview">${shape(flat,'Original')}${shape(plan,axis==='x'?'Reflejado ↔':'Reflejado ↕')}</div>`
}

export function planEditor(onChange) {
  let base,area,node,preview,originalURL,message='',active='model',tool='erase',anchor,primary
  let title='',height=2.55,width=0,calibrate=false,dirty=false
  // origin: «unit» traza la imagen completa; «floor» la trata como la planta de un piso
  // y traza solo el recuadro que el ejecutivo ubica sobre cada unidad.
  let origin='unit',raw,floor,cropped,mirror='none',saved0=null,calibration=null,measure,asking=false
  const history=[]
  let zone={},counts={},pendingImage,reading
  function unmount() {
    preview?.()
    preview=null
    if(node) {node.replaceChildren();node.classList.remove('drawing')}
    node=null
  }
  function reset() {
    unmount()
    base=anchor=raw=floor=cropped=measure=null
    mirror='none'
    saved0=calibration=null
    asking=false
    primary=undefined
    zone={}
    counts={}
    pendingImage=reading=null
    history.length=0
    originalURL=null
    width=0
    height=2.55
    active='model'
    message=title=''
    dirty=false
    calibrate=false
  }
  // `meta` es el registro de plano que guardó el servidor (origen, espejo y cota).
  function read(data,areaValue,saved=null,meta=null) {
    reset()
    area=number(areaValue)
    raw=data
    dirty=!saved
    saved0=meta
    calibration=meta?.calibration ?? null
    try {
      if(saved) {
        base={...saved,area}
        height=saved.height
        primary=saved.primary
        if(saved.scale==='width') width=saved.width
      }
      if(data && origin==='floor' && !saved) {
        // El recuadro parte cubriendo casi toda la planta del piso.
        const {width:w,height:h}=data.image
        floor={x:Math.round(w*.03),y:Math.round(h*.03),width:Math.round(w*.94),height:Math.round(h*.94),
          url:data.canvas.toDataURL('image/webp',.85)}
      } else if(data) trace(data.image,data.canvas)
    } catch(e) {
      if(!base) message=e.message
    }
  }
  function trace(image,canvas) {
    const found=tracePlan(image,area>0?area:50)
    if(!base && found.estimated)pendingImage=image
    base??={...found,area:area>0?area:50}
    const {x,y,width:w,height:h}=found.frame
    const cut=document.createElement('canvas')
    cut.width=w;cut.height=h
    cut.getContext('2d').drawImage(canvas,x,y,w,h,0,0,w,h)
    originalURL=cut.toDataURL('image/webp',.9)
  }
  function getPlan(value=area,mirrored=true) {
    if(!base)return null
    // El primer render ya conoce la ficha. Las sugerencias son editables
    // y no se vuelven a aplicar al corregir, reabrir o reflejar la planta.
    if(pendingImage) {
      reading=inferProgram(pendingImage,base,counts)
      base.program=reading.program
      primary=reading.primary
      pendingImage=null
    }
    const factor=width?width/base.width:Math.sqrt(number(value)/enclosedArea(base))
    if(!Number.isFinite(factor) || factor<=0)throw new Error('Indica la superficie útil para estimar la escala.')
    const scaled=n=>round(n*factor)
    const w=scaled(base.width),d=scaled(base.depth)
    if(!(w>=1 && w<=100 && d>=1 && d<=100 && height>=2 && height<=5))throw new Error('Revisa el ancho y la altura del plano.')
    const walls=base.walls.map(line=>Object.fromEntries(keys.map(key=>[key,
      key==='thickness'?Math.max(.06,Math.min(.4,scaled(line[key]))):scaled(line[key])])))
    let plan={width:w,depth:d,height,walls,scale:width?'width':'area'}
    if(base.program)plan.program=transformProgram(base.program,factor)
    plan=withRoomCounts(plan,counts)
    if(plan.program)plan.program=reconcileProgram(plan)
    if(primary!==undefined && roomProgram(plan).rooms[primary]?.type==='bedroom')plan.primary=primary
    if(mirrored && mirror!=='none') {
      const {rooms,...reflected}=mirrorPlan(plan,mirror)
      return reflected
    }
    return plan
  }
  // Un segundo espejo en el mismo eje devuelve el plano; en ejes distintos queda el último.
  const combine=(a,b)=>a==='none'?b:b==='none'?a:a===b?'none':b
  function getMeta() {
    if(!base)return null
    const meta={source:'unit',mirror:combine(saved0?.mirror ?? 'none',mirror)}
    if(calibration)meta.calibration={pixels:calibration.pixels,meters:calibration.meters}
    return meta
  }
  // Aplica una cota conocida del archivo original. Solo vale para el marco
  // trazado sin recortes que se indica. Otro archivo o un recorte parten sin cota.
  function applyCalibration(value,frame) {
    if(!base?.frame || origin!=='unit' || floor || cropped)return false
    if(frame && (base.frame.width!==frame.width || base.frame.height!==frame.height))return false
    const {pixels,meters:real}=value ?? {}
    if(!(pixels>=8 && real>=.2))return false
    const full=round(base.frame.width*real/pixels),depth=full*base.depth/base.width
    if(!(full>=1 && full<=100 && depth>=1 && depth<=100))return false
    calibration={pixels,meters:real}
    width=full
    return true
  }
  function seal(plan,areaValue=area) {
    if(!plan)return {status:'pending',reasons:['Revisa las medidas del plano.']}
    return verifyPlan({...plan,calibration:calibration||undefined},areaValue)
  }
  function crop() {
    if(!raw || !floor)return
    const {x,y,width:w,height:h}=floor
    try {
      const piece=cropImage(raw.image,{x,y,width:w,height:h})
      const canvas=document.createElement('canvas')
      canvas.width=w;canvas.height=h
      canvas.getContext('2d').drawImage(raw.canvas,x,y,w,h,0,0,w,h)
      base=null
      trace(piece,canvas)
      cropped=canvas
      floor=null
      dirty=true
      title=''
    } catch(e) {title=e.message}
    draw()
    onChange()
  }
  // Al reabrir una unidad, su imagen de referencia debe coincidir con
  // sus muros. La lámina completa sigue disponible para otros recortes.
  function unitImage(original) {
    if(!cropped)return original
    return new Promise((resolve,reject)=>cropped.toBlob(image=>{
      if(image)resolve(image)
      else reject(new Error('No se pudo preparar el recorte de la unidad.'))
    },'image/webp',.95))
  }
  function setOrigin(value) {
    if(!['unit','floor'].includes(value) || value===origin)return
    origin=value
    if(raw)read(raw,area)
    if(node)draw()
    onChange()
  }
  function render(target,areaValue,unit={}) {
    const bedrooms=Number(unit.bedrooms),bathrooms=Number(unit.bathrooms)
    const changed=area!==number(areaValue) || counts.bedrooms!==bedrooms || counts.bathrooms!==bathrooms
    counts={bedrooms,bathrooms}
    area=number(areaValue)
    if(floor) {
      node=target
      draw()
      return true
    }
    if(!base || (!width && !(area>0))) {
      if(node)unmount()
      return false
    }
    if(node===target && !changed)return true
    node=target
    draw()
    return true
  }
  function edit(walls) {
    try {
      if(walls.length>180)throw new Error()
      const rooms=retraceRooms({...base,walls},true)
      const chosen=primary===undefined?null:retraceRooms(base)[primary]
      history.push({walls:base.walls,primary,program:base.program})
      const index=chosen?rooms.indexOf(roomAt(rooms,chosen.x,chosen.z)):-1
      primary=index<0?undefined:index
      base.walls=walls
      if(reading)reading.warnings=[]
      zone={}
      anchor=null
      dirty=true
      title=''
      if(base.program) {
        const next=reconcileProgram(base)
        if(JSON.stringify(base.program)!==JSON.stringify(next))title='Revisa los recintos. Se quitaron marcas sin muro o recinto válido.'
        base.program=next
      }
      draw()
      onChange()
    } catch {
      node.querySelector('.plan-facts').textContent='Conserva el perímetro cerrado y los extremos de la planta.'
    }
  }
  function backdrop(w,d) {
    const x=saved0?.mirror==='x'?-1:1,z=saved0?.mirror==='z'?-1:1
    return originalURL?`<image href="${originalURL}" x="${-w/2}" y="${-d/2}" transform="scale(${x} ${z})" width="${w}" height="${d}" preserveAspectRatio="none"/>`:''
  }
  function overlay(frame) {
    const {width:w,depth:d}=base
    const radius=Math.max(w,d)/85
    frame.innerHTML=`<svg role="group" aria-label="Corregir muros" viewBox="${-w/2} ${-d/2} ${w} ${d}">
      ${backdrop(w,d)}
      ${base.walls.map((wall,i)=>{
        const coords=`x1="${wall.x1}" y1="${wall.z1}" x2="${wall.x2}" y2="${wall.z2}"`
        return `<g data-wall="${i}" tabindex="0" role="button" aria-label="Quitar tramo ${i+1}">
          <line ${coords} stroke-width="${wall.thickness}"/><line class="hit" ${coords}/></g>`
      }).join('')}
      ${anchor?`<circle cx="${anchor.x}" cy="${anchor.z}" r="${radius}"/>`:''}
      ${measure?`<g class="measure" aria-hidden="true">${measure.b?`<line x1="${measure.a.x}" y1="${measure.a.z}" x2="${measure.b.x}" y2="${measure.b.z}" stroke-width="${radius*.5}"/>`:''}
        <circle cx="${measure.a.x}" cy="${measure.a.z}" r="${radius}"/>${measure.b?`<circle cx="${measure.b.x}" cy="${measure.b.z}" r="${radius}"/>`:''}</g>`:''}</svg>`
    const svg=frame.querySelector('svg')
    svg.onkeydown=e=>{if(e.key==='Enter' || e.key===' ') {e.preventDefault();e.target.dispatchEvent(new MouseEvent('click',{bubbles:true}))}}
    svg.onclick=e=>{
      const segment=e.target.closest('[data-wall]')
      if(tool==='erase') {
        if(segment)edit(base.walls.filter((_,i)=>i!==Number(segment.dataset.wall)))
        return
      }
      const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse())
      const snap=(v,axis,limit)=>{
        const nearest=base.walls.flatMap(w=>[w[axis+'1'],w[axis+'2']]).sort((a,b)=>Math.abs(v-a)-Math.abs(v-b))[0]
        return round(Math.abs(nearest-v)<radius?nearest:Math.max(-limit/2,Math.min(limit/2,v)))
      }
      const x=snap(p.x,'x',w),z=snap(p.y,'z',d)
      if(tool==='measure') {
        if(!base.frame) {title='Para medir una cota hace falta el plano original en la ficha.';draw();return}
        if(!measure || measure.b)measure={a:{x,z}}
        else if(Math.hypot(x-measure.a.x,z-measure.a.z)<w*.05) {title='Elige dos puntos más separados.'}
        else {measure.b={x,z};asking=true;title=''}
        draw()
        node.querySelector('[name=meters]')?.focus({preventScroll:true})
        return
      }
      if(!anchor) {anchor={x,z};draw();return}
      const vertical=Math.abs(z-anchor.z)>Math.abs(x-anchor.x)
      if(Math.hypot(x-anchor.x,z-anchor.z)<.13){anchor=null;draw();return}
      const span={x1:anchor.x,z1:anchor.z,x2:vertical?anchor.x:x,z2:vertical?z:anchor.z,thickness:.12}
      edit([...base.walls,span])
    }
  }
  // Planta del piso: un recuadro arrastrable elige la unidad que se traza.
  function drawFloor() {
    const {width:W,height:H}=raw.image
    const handle=Math.max(W,H)/60
    node.classList.add('drawing')
    node.innerHTML=`<div class="plan-nav"><strong>Planta del piso</strong></div>
      <div class="plan-frame"><svg class="plan-floor" role="group" aria-label="Planta del piso. Elige la unidad con el recuadro" viewBox="0 0 ${W} ${H}">
        <image href="${floor.url}" width="${W}" height="${H}"/>
        <path class="crop-shade" fill-rule="evenodd"/>
        <rect class="crop-box" data-crop="move" tabindex="0" role="application"
          aria-label="Recuadro de la unidad. Flechas para mover; Mayús y flechas para cambiar el tamaño"/>
        <circle class="crop-handle" data-crop="size" r="${handle}"/></svg></div>
      <div class="plan-facts" role="status"><span>${esc(title || 'Mueve y ajusta el recuadro hasta que encierre solo una unidad.')}</span> <b data-size></b></div>
      <div class="plan-edits"><button type="button" data-view="trace">Trazar esta unidad</button></div>`
    const svg=node.querySelector('svg')
    const box=svg.querySelector('.crop-box'),grip=svg.querySelector('.crop-handle'),shade=svg.querySelector('.crop-shade')
    const clamp=(n,a,b)=>Math.max(a,Math.min(b,n))
    function place() {
      const {x,y,width:w,height:h}=floor
      box.setAttribute('x',x);box.setAttribute('y',y);box.setAttribute('width',w);box.setAttribute('height',h)
      grip.setAttribute('cx',x+w);grip.setAttribute('cy',y+h)
      shade.setAttribute('d',`M0 0H${W}V${H}H0Z M${x} ${y}V${y+h}H${x+w}V${y}Z`)
      node.querySelector('[data-size]').textContent=`· Recuadro ${Math.round(w)} × ${Math.round(h)} px`
    }
    const move=(dx,dy)=>{
      floor.x=clamp(Math.round(floor.x+dx),0,W-floor.width)
      floor.y=clamp(Math.round(floor.y+dy),0,H-floor.height)
    }
    const size=(dx,dy)=>{
      floor.width=clamp(Math.round(floor.width+dx),16,W-floor.x)
      floor.height=clamp(Math.round(floor.height+dy),16,H-floor.y)
    }
    let drag
    const point=e=>new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse())
    svg.onpointerdown=e=>{
      const kind=e.target.closest('[data-crop]')?.dataset.crop
      if(!kind)return
      svg.setPointerCapture(e.pointerId)
      drag={kind,from:point(e)}
    }
    svg.onpointermove=e=>{
      if(!drag || !svg.hasPointerCapture(e.pointerId))return
      const p=point(e)
      ;(drag.kind==='move'?move:size)(p.x-drag.from.x,p.y-drag.from.y)
      drag.from=p
      place()
    }
    svg.onpointerup=svg.onpointercancel=()=>{drag=null}
    box.onkeydown=e=>{
      const step=(e.altKey?1:Math.max(4,Math.round(Math.max(W,H)/100)))
      const delta={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,-step],ArrowDown:[0,step]}[e.key]
      if(!delta)return
      e.preventDefault()
      ;(e.shiftKey?size:move)(...delta)
      place()
    }
    node.onclick=e=>{if(e.target.closest('[data-view=trace]'))crop()}
    place()
  }
  function draw() {
    preview?.()
    preview=null
    if(!base && floor)return drawFloor()
    let plan,flat
    try {
      plan=getPlan()
      flat=mirror==='none'?plan:getPlan(area,false)
    } catch(e) {title=e.message}
    node.classList.add('drawing')
    const result=seal(plan)
    if(reading && result.status==='pending'){
      result.reasons.unshift('Revisa los muros y vanos estimados.',...reading.warnings)
    }
    const map=active==='map',assign=active==='rooms'
    const toggle=(id,label,pressed)=>`<button type="button" data-view="${id}" aria-pressed="${pressed}">${label}</button>`
    node.innerHTML=`<div class="plan-nav"><strong>Tu planta</strong><div>${toggle('map','Muros',map)}${toggle('rooms','Recintos',assign)}${toggle('model','Maqueta 3D',active==='model')}</div></div>
      <div class="plan-frame"></div>
      ${assign?'<div class="room-controls"></div>':''}
      ${map?`<div class="plan-edits">${toggle('erase','Quitar',tool==='erase')}${toggle('add','Trazar',tool==='add')}${toggle('measure','Cota',tool==='measure')}
        <button data-view="undo" ${history.length?'':'disabled'}>Deshacer</button></div>`:''}
      ${map && asking && measure?.b?`<form class="plan-cota">
        <label>Distancia real entre los dos puntos (m)<input inputmode="decimal" name="meters" required autocomplete="off" placeholder="Ej. 10,00"></label>
        <button type="submit">Aplicar cota</button><button type="button" data-view="cota-cancel">Cancelar</button>
      </form>`:''}
      <div class="plan-facts" role="status">${esc(title || (assign?'':map?
        tool==='erase'?'Toca el tramo que quieras quitar.':tool==='measure'?measure?.a && !measure.b?'Marca el segundo punto de la cota.':
        'Marca los dos extremos de una medida conocida del plano.':anchor?'Marca el extremo final.':'Marca los dos extremos del muro.':
        'Arrastra para girar · '+base.walls.length+' tramos'))}</div>
      <div class="plan-outline">
        <div><strong>${calibration?'Escala por cota':width?'Escala por ancho':'Escala estimada por superficie'}</strong>
        <output>${plan?meters(plan.width)+' × '+meters(plan.depth)+' m':'Revisar medidas'}</output>
        <small>Altura ${meters(height)} m${plan?' · Superficie medida '+meters(enclosedArea(plan))+' m²'+(area>0?' de '+meters(area)+' m² declarados':''):''}</small>
        ${calibration?`<small class="plan-cota-note">Cota: ${meters(calibration.meters)} m = ${Math.round(calibration.pixels).toLocaleString('es-CL')} px</small>`:''}</div>
        <button data-view="calibrate" aria-expanded="${calibrate}">${calibrate?'Cerrar':'Ajustar escala'}</button>
      </div>
      <div class="plan-review">
        <span class="plan-seal" data-status="${result.status}">${result.status==='verified'?'Plano verificado':'Plano pendiente'}</span>
        <div class="plan-mirror" role="group" aria-label="Espejo del plano">
          ${toggle('mirror:x','Reflejar ↔',mirror==='x')}${toggle('mirror:z','Reflejar ↕',mirror==='z')}
          ${plan && mirror!=='none'?mirrorPreview(flat,plan,mirror):''}
        </div>
        ${result.status==='pending'?`<small class="plan-reasons">${esc(result.reasons.join(' '))}${calibration?'':
          ' Para verificarla, abre Muros → Cota y marca los dos extremos de una medida conocida.'}</small>`:''}
      </div>
      ${calibrate?`<form class="plan-metrics">
        <label>Ancho entre ejes (m)<input inputmode="decimal" name="width" required value="${meters(plan?.width||base.width)}"></label>
        <label>Altura libre (m)<input inputmode="decimal" name="height" required value="${meters(height)}"></label>
        <button type="submit">Aplicar medidas</button><button type="button" data-view="area">Usar superficie</button>
      </form>`:''}`
    node.onclick=e=>{
      const action=e.target.closest('[data-view]')?.dataset.view
      if(!action)return
      title=''
      anchor=null
      if(['map','model','rooms'].includes(action)) {
        active=action
        zone.service=null
        calibrate=false
      }
      if(action==='add'||action==='erase'||action==='measure') {
        if(tool!==action){measure=null;asking=false}
        tool=action
        if(action==='measure')active='map'
      }
      if(action==='cota-cancel'){measure=null;asking=false}
      if(action.startsWith('mirror:')) {
        const axis=action.slice(7)
        mirror=mirror===axis?'none':axis
        dirty=true
      }
      if(action==='undo' && history.length){
        const prior=history.pop()
        base.walls=prior.walls
        base.program=prior.program
        primary=prior.primary
        dirty=true
      }
      if(action==='calibrate')calibrate=!calibrate
      if(action==='area'){width=0;calibration=null;calibrate=false;dirty=true}
      draw()
      onChange()
    }
    if(calibrate)node.querySelector('.plan-metrics').onsubmit=e=>{
      e.preventDefault()
      const form=e.target
      const w=number(form.elements.width.value),h=number(form.elements.height.value)
      if(!(h>=2 && h<=5 && w>=1 && w<=100 && w*base.depth/base.width<=100 && w*base.depth/base.width>=1)){
        node.querySelector('.plan-facts').textContent='Ancho y fondo de 1 a 100 m. Altura de 2 a 5 m.'
        return
      }
      // Este formulario viene prellenado con la escala estimada, así que no cuenta como una
      // cota medida: si cambia el ancho, la cota anterior deja de valer. Calibrar es la herramienta «Cota».
      if(Math.abs(round(w)-(getPlan()?.width ?? 0))>.005)calibration=null
      width=round(w);height=round(h);dirty=true;calibrate=false;title=''
      draw()
      onChange()
    }
    if(map && asking && measure?.b)node.querySelector('.plan-cota').onsubmit=e=>{
      e.preventDefault()
      const real=number(e.target.elements.meters.value)
      const pixels=Math.hypot(measure.b.x-measure.a.x,measure.b.z-measure.a.z)*base.frame.width/base.width
      const full=base.frame.width*real/pixels
      const depth=full*base.depth/base.width
      if(!(real>=.2 && real<=200 && full>=1 && full<=100 && depth>=1 && depth<=100)) {
        node.querySelector('.plan-facts').textContent='Revisa la cota: el plano debe medir entre 1 y 100 m por lado.'
        return
      }
      calibration={pixels:Math.round(pixels*10)/10,meters:round(real)}
      width=round(full)
      measure=null;asking=false;tool='erase';dirty=true;title=''
      draw()
      onChange()
    }
    const frame=node.querySelector('.plan-frame')
    if(!plan)return
    if(assign)drawRooms(node,flat,zone,backdrop(flat.width,flat.depth),change=>{
      title=''
      if(change) {
        if('primary' in change)primary=change.primary
        const next=reconcileProgram({...flat,program:change.program})
        title=change.program.kitchen && !next.kitchen?'Se quitó el frente de cocina. Marca un nuevo tramo.':change.message || ''
        base.program=transformProgram(next,base.width/flat.width)
        if(reading)reading.warnings=[]
        dirty=true
      }
      draw()
      onChange()
    })
    else if(map)overlay(frame)
    else {
      frame.textContent='Levantando muros…'
      import('./plan-preview.js').then(({previewModel})=>{
        if(frame.isConnected)preview=previewModel(frame,plan)
      }).catch(()=>{
        if(!frame.isConnected)return
        frame.innerHTML='<small class="plan-error">Activa WebGL para ver la maqueta. Puedes revisar los muros en planta.</small>'
      })
    }
  }
  return {read,render,reset,unmount,getPlan,getMeta,setOrigin,unitImage,applyCalibration,
    get hasWalls(){return !!base},get staged(){return !!floor},get origin(){return origin},get dirty(){return dirty},
    get reading(){return reading},get error(){return message},get calibration(){return calibration},get mirror(){return mirror},
    get status(){return base?seal(getPlan()).status:null}}
}
