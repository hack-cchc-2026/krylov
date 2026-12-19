import {tracePlan,retraceRooms,enclosedArea,bedroomsFor} from './plan-trace.js'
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

export function planEditor(onChange) {
  let base,area,node,preview,originalURL,message='',active='model',tool='erase',anchor,primary
  let title='',height=2.55,width=0,calibrate=false,dirty=false
  const history=[]
  function unmount() {
    preview?.()
    preview=null
    if(node) {node.replaceChildren();node.classList.remove('drawing')}
    node=null
  }
  function reset() {
    unmount()
    base=anchor=null
    primary=undefined
    history.length=0
    originalURL=null
    width=0
    height=2.55
    active='model'
    message=title=''
    dirty=false
    calibrate=false
  }
  function read(data,areaValue,saved=null) {
    reset()
    area=number(areaValue)
    const source=data
    dirty=!saved
    try {
      if(saved) {
        base={...saved,area}
        height=saved.height
        primary=saved.primary
        if(saved.scale==='width') width=saved.width
      }
      if(source) {
        const found=tracePlan(source.image,area>0?area:50)
        base??={...found,area:area>0?area:50}
        const {x,y,width:w,height:h}=found.frame
        const cut=document.createElement('canvas')
        cut.width=w;cut.height=h
        cut.getContext('2d').drawImage(source.canvas,x,y,w,h,0,0,w,h)
        originalURL=cut.toDataURL('image/webp',.9)
      }
    } catch(e) {
      if(!base) message=e.message
    }
  }
  function getPlan(value=area) {
    if(!base)return null
    const factor=width?width/base.width:Math.sqrt(number(value)/enclosedArea(base))
    if(!Number.isFinite(factor) || factor<=0)throw new Error('Indica la superficie útil para estimar la escala.')
    const scaled=n=>round(n*factor)
    const w=scaled(base.width),d=scaled(base.depth)
    if(!(w>=1 && w<=100 && d>=1 && d<=100 && height>=2 && height<=5))throw new Error('Revisa el ancho y la altura del plano.')
    const walls=base.walls.map(line=>Object.fromEntries(keys.map(key=>[key,
      key==='thickness'?Math.max(.06,Math.min(.4,scaled(line[key]))):scaled(line[key])])))
    const plan={width:w,depth:d,height,walls,scale:width?'width':'area'}
    const rooms=retraceRooms(plan)
    if(primary!==undefined && bedroomsFor(rooms).includes(rooms[primary]))plan.primary=primary
    return plan
  }
  function render(target,areaValue) {
    const changed=area!==number(areaValue)
    area=number(areaValue)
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
      retraceRooms({...base,walls})
      history.push({walls:base.walls,primary})
      primary=undefined
      base.walls=walls
      anchor=null
      dirty=true
      title=''
      draw()
      onChange()
    } catch {
      node.querySelector('.plan-facts').textContent='Conserva el perímetro cerrado y los extremos de la planta.'
    }
  }
  function overlay(frame,plan,rooms,bedrooms) {
    const {width:w,depth:d}=base
    const assign=active==='bedroom'
    const chosen=rooms[plan.primary] || bedrooms[0]
    const radius=Math.max(w,d)/85
    frame.innerHTML=`<svg role="group" aria-label="${assign?'Elegir dormitorio':'Corregir muros'}" viewBox="${-w/2} ${-d/2} ${w} ${d}">
      ${originalURL?`<image href="${originalURL}" x="${-w/2}" y="${-d/2}" width="${w}" height="${d}" preserveAspectRatio="none"/>`:''}
      ${base.walls.map((wall,i)=>{
        const coords=`x1="${wall.x1}" y1="${wall.z1}" x2="${wall.x2}" y2="${wall.z2}"`
        if(assign)return `<line ${coords} stroke-width="${wall.thickness}"/>`
        return `<g data-wall="${i}" tabindex="0" role="button" aria-label="Quitar tramo ${i+1}">
          <line ${coords} stroke-width="${wall.thickness}"/><line class="hit" ${coords}/></g>`
      }).join('')}
      ${assign?bedrooms.map((r,i)=>{
        const factor=w/plan.width,rx=r.width*factor/2-.12,rz=r.depth*factor/2-.12
        const font=Math.min(rx*.34,rz*.45,w*.04)
        return `<g role="button" data-room="${rooms.indexOf(r)}" tabindex="0" aria-pressed="${r===chosen}"
          aria-label="Dormitorio ${i+1}" transform="translate(${r.x*factor} ${r.z*factor})">
          <rect x="${-rx}" y="${-rz}" width="${rx*2}" height="${rz*2}" rx=".06"/>
          <text font-size="${font}" y="0" text-anchor="middle">${r===chosen?'Principal':'Elegir'}</text>
          <text font-size="${font*.76}" y="${font*1.2}" text-anchor="middle">${meters(r.width*r.depth)} m²</text></g>`
      }).join(''):''}
      ${anchor?`<circle cx="${anchor.x}" cy="${anchor.z}" r="${radius}"/>`:''}</svg>`
    const svg=frame.querySelector('svg')
    svg.onkeydown=e=>{if(e.key==='Enter' || e.key===' ') {e.preventDefault();e.target.dispatchEvent(new MouseEvent('click',{bubbles:true}))}}
    svg.onclick=e=>{
      if(assign) {
        const option=e.target.closest('[data-room]')
        if(!option)return
        primary=Number(option.dataset.room)
        dirty=true
        draw()
        node.querySelector('[data-room="'+primary+'"]')?.focus({preventScroll:true})
        return
      }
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
      if(!anchor) {anchor={x,z};draw();return}
      const vertical=Math.abs(z-anchor.z)>Math.abs(x-anchor.x)
      if(Math.hypot(x-anchor.x,z-anchor.z)<.13){anchor=null;draw();return}
      const span={x1:anchor.x,z1:anchor.z,x2:vertical?anchor.x:x,z2:vertical?z:anchor.z,thickness:.12}
      edit([...base.walls,span])
    }
  }
  function draw() {
    preview?.()
    preview=null
    let plan
    try {plan=getPlan()} catch(e) {title=e.message}
    node.classList.add('drawing')
    const rooms=plan?retraceRooms(plan):[]
    const bedrooms=bedroomsFor(rooms)
    if(active==='bedroom' && bedrooms.length<2)active='model'
    const map=active==='map',assign=active==='bedroom'
    const toggle=(id,label,pressed)=>`<button type="button" data-view="${id}" aria-pressed="${pressed}">${label}</button>`
    node.innerHTML=`<div class="plan-nav"><strong>Tu planta</strong><div>${toggle('map','Muros',map)}${bedrooms.length>=2?toggle('bedroom','Dormitorio',assign):''}${toggle('model','Maqueta 3D',active==='model')}</div></div>
      <div class="plan-frame"></div>
      ${map?`<div class="plan-edits">${toggle('erase','Quitar',tool==='erase')}${toggle('add','Trazar',tool==='add')}
        <button data-view="undo" ${history.length?'':'disabled'}>Deshacer</button></div>`:''}
      <div class="plan-facts" role="status">${esc(title || (assign?'Elige dónde ubicar la cama y los veladores.':map?
        tool==='erase'?'Toca el tramo que quieras quitar.':anchor?'Marca el extremo final.':'Marca los dos extremos del muro.':
        'Arrastra para girar · '+base.walls.length+' tramos'))}</div>
      <div class="plan-outline">
        <div><strong>${width?'Escala por ancho':'Escala estimada por superficie'}</strong>
        <output>${plan?meters(plan.width)+' × '+meters(plan.depth)+' m':'Revisar medidas'}</output>
        <small>Altura ${meters(height)} m</small></div>
        <button data-view="calibrate" aria-expanded="${calibrate}">${calibrate?'Cerrar':'Ajustar escala'}</button>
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
      if(['map','model','bedroom'].includes(action))active=action
      if(action==='add'||action==='erase')tool=action
      if(action==='undo' && history.length){
        const prior=history.pop()
        base.walls=prior.walls
        primary=prior.primary
        dirty=true
      }
      if(action==='calibrate')calibrate=!calibrate
      if(action==='area'){width=0;calibrate=false;dirty=true}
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
      width=round(w);height=round(h);dirty=true;calibrate=false;title=''
      draw()
      onChange()
    }
    const frame=node.querySelector('.plan-frame')
    if(!plan)return
    if(map || assign)overlay(frame,plan,rooms,bedrooms)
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
  return {read,render,reset,unmount,getPlan,get hasWalls(){return !!base},get dirty(){return dirty},get error(){return message}}
}
