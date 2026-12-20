import {unitThumbnail} from './unit-thumbnail.js'
import {coverDraft,manageCover,projectCover} from './project-cover.js'
import {assignTypes} from './project-assignment.js'
import {unitBrowser,reviewPlan,planSeal} from './unit-review.js'
import {building,levelMap} from './unit-building.js'
import {construction} from './unit-construction.js'
import {confirmLeave,esc,icon,salesEnabled,pilotId,tourId} from './ui.js'
import {connectHeader,libraryCover} from './site-header.js'
import {filePath,recoverImages,openPlan,preparePlan,viewPlan,readPlan} from './unit-plan.js'
import {planEditor,raster,loadPdf} from './plan-editor.js'
import {commonPoint,editSolarSite,solarButton} from './solar-site.js'

const clean=value=>String(value).normalize('NFD').replace(/\p{Mark}/gu,'').trim().toLowerCase()
const dimensions=({layout,area,bedrooms,bathrooms})=>({layout,area,bedrooms,bathrooms})
export function generate(data) {
  const first=Number(data.first),last=Number(data.last),count=Number(data.count)
  if (![first,last,count].every(Number.isInteger) || first<1 || last<first || last>200 || count<1 || count>99)
    throw new Error('Revisa el primer y último piso. Admite hasta 99 unidades por piso.')
  const total=(last-first+1)*count
  if (total>1000) throw new Error('Divide la carga en grupos de hasta 1.000 unidades.')
  return Array.from({length:total},(_,i)=>{
    const floor=first+Math.floor(i/count)
    return {floor,unit:String(floor*100+1+i%count),...dimensions(data)}
  })
}

const count=(n,s,p=s+'s')=>n.toLocaleString('es-CL')+' '+(n===1?s:p)
const unitCount=n=>count(n,'unidad','unidades')
const formatArea=n=>Number(n).toLocaleString('es-CL',{maximumFractionDigits:2})+' m²'
const roomCount=u=>(u.bedrooms>0?u.bedrooms+'D':'Estudio')+' · '+u.bathrooms+'B'
const groupKey=u=>[clean(u.project),u.district].join('/')
// Solo las dos visitas de ejemplo tienen un diseño compartido. Nunca elegimos
// automáticamente una propuesta de comprador para abrir una unidad.
const {pilotUnit,tourUnit}=globalThis.document?.documentElement?.dataset ?? {}
const designId=u=>u.id===tourUnit?tourId:u.id===pilotUnit?pilotId:u.id
const href=(u,origin='')=>{
  const id=origin==='ficha'?u.id:designId(u)
  return '/?s='+id+'&vista=planta'+(id===u.id?'&vacio=1':'')+(salesEnabled && origin?'&desde='+origin:'')
}
const unique=(list,k)=>new Set(list.map(u=>u[k]))
const getValues=form=>Object.fromEntries(new FormData(form).entries())
const button=(action,text,graphic='',cls='')=>`<button type="button" class="${cls}" data-action="${action}">${graphic?icon(graphic):''}${text}</button>`
const returnPath=(u,group=false)=>'/unidades.html'+(u?'?proyecto='+u.id+(group?'&todos=1':''):'')
// Propuestas del edificio. Cualquier unidad del grupo sirve para encontrarlo.
const proposalsPath=u=>'/ventas.html?proyecto='+u.id
const proposalsLink=(u,cls='')=>salesEnabled?`<a class="${cls}" href="${proposalsPath(u)}" aria-label="Propuestas de ${esc(u.project)}">${icon('layers')}Propuestas</a>`:''
const link=(u,label='Abrir en 3D')=>`<a href="${href(u,'ficha')}" class="open">${label}${icon('open')}</a>`
const note='Las unidades sin trazado usan Olivo 604 como referencia.'
// El PNG del ejemplo mide 10,00 m de ancho en un marco trazado de 1.000 × 650 px.
// La cota solo se aplica si el trazado conserva ese marco completo.
const sampleFrame={width:1000,height:650},sampleCalibration={pixels:1000,meters:10}
const disclosure='El proyecto guarda el original, los muros y tus marcas. Vanos, cocina y vista exterior son orientativos.'
const errorBox='<p class="error" role="alert" hidden></p>'

async function api(action,files) {
  const upload=files && !files.keys().next().done
  if(upload)files.set('action',JSON.stringify(action))
  const response=await fetch(upload?'/api/properties/files':'/api/properties',action?{
    method:'POST',headers:upload?{}:{'Content-Type':'application/json'},body:upload?files:JSON.stringify(action)
  }:{cache:'no-store'})
  const result=await response.json().catch(()=>({}))
  if (!response.ok) throw new Error(result.error || 'No se pudo acceder al portafolio. Comprueba el servidor.')
  return result
}
function showError(target,error) {
  const message=target.querySelector('.error')
  message.hidden=false
  message.textContent=error.message
  message.scrollIntoView({block:'nearest'})
}
let noticeTimer
function notice(text) {
  const el=document.querySelector('#notice')
  clearTimeout(noticeTimer)
  el.textContent=text
  noticeTimer=setTimeout(()=>el.textContent='',5500)
}

const glyphs={
  building:'M2 21h20M4 21V5l10-3v19m0-12 6 2v10M8 8h2m-2 4h2m-2 4h2m7-2v1m0 2v1',
  pin:'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  bath:'M3 13h18v2a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5zM2 13h20M5 13V5a2 2 0 0 1 4 0M7 7h4M7 20l-1 2m11-2 1 2',
  search:'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0ZM15 15l6 6',
  upload:'M12 16V3M6 9l6-6 6 6M3 15v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4',
}
function glyph(id) {
  if(!glyphs[id])return icon(id)
  return `<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="${glyphs[id]}"/></svg>`
}

function control(name,title,content){
  return `<div class="unit-field ${name}">
    <label for="unit-${name}">${title}</label>
    <div class="unit-box">${content}</div>
    <small id="${name}-error" role="alert" hidden></small></div>`
}

function field(name,title,value='',placeholder='',options='',graphic='',suffix='') {
  const readonly=options.includes('readonly')
  const district=name==='district' && !readonly
  return control(name,title,
    (graphic?glyph(graphic):'')+
    `<input id="unit-${name}" name="${name}" value="${esc(value ?? '')}" placeholder="${esc(placeholder)}" ${options}
    aria-describedby="${name}-error" ${suffix?'aria-label="'+title+' en metros cuadrados"':''} ${district?'role="combobox" aria-controls="districts" aria-autocomplete="list" aria-expanded="false"':''}>`+
    (suffix?`<span aria-hidden="true">${suffix}</span>`:'')+
    (readonly?icon('lock'):district?'<button type="button" class="show-list" aria-label="Ver comunas" tabindex="-1">'+icon('chevron')+'</button>':''))
}
function number(name,title,value,min,max) {
  const step=(d,label)=>`<button type="button" aria-label="${label} · ${title}" data-count="${d}">${icon(d<0?'minus':'plus')}</button>`
  return control(name,title,step(-1,'Disminuir')+
    `<input id="unit-${name}" name="${name}" type="number" required inputmode="${min<0?'decimal':'numeric'}" step="1"
    min="${min}" max="${max}" value="${esc(value??'')}" placeholder="${name==='floor'?'Auto':'—'}" aria-describedby="${name}-error">`+step(1,'Aumentar'))
}
const autoLayout=(bedrooms,bathrooms)=>Number(bedrooms)===0?'Estudio':bedrooms+'D'+bathrooms+'B'
function geometry(data) {
  // Al editar una tipología automática, la sugerencia sigue los ambientes.
  const suggested=autoLayout(data.bedrooms,data.bathrooms)
  const layout=data.layout===suggested?'':data.layout
  return `<div class="grid specs">
    ${field('area','Superficie útil',String(data.area ?? '').replace('.',','),'42,6','required inputmode="decimal" maxlength="9"','', 'm²')}
    ${number('bedrooms','Dormitorios',data.bedrooms ?? 1,0,30)}
    ${number('bathrooms','Baños',data.bathrooms ?? 1,1,30)}
    ${field('layout','Tipología',layout,suggested,'maxlength="36"')}
  </div>`
}
const presets=[[0,1],[1,1],[2,1],[2,2],[3,2]]
function layoutChoice(data) {
  const bedrooms=Number(data.bedrooms),bathrooms=Number(data.bathrooms)
  const code=autoLayout(bedrooms,bathrooms)
  const custom=data.layout?.trim() || ''
  return `<div class="unit-field distribution">
    <label for="change-layout">Distribución <span>${esc(custom || code)}</span></label>
    <button id="change-layout" type="button" class="unit-box" aria-haspopup="dialog" data-layout-open>
      <span>${icon('bed')}${bedrooms?bedrooms+' dorm.':'Estudio'}</span>
      <span>${glyph('bath')}${count(bathrooms,'baño')}</span>${icon('chevron')}
    </button>
    <input type="hidden" name="bedrooms" value="${bedrooms}"><input type="hidden" name="bathrooms" value="${bathrooms}">
    <input type="hidden" name="layout" value="${esc(custom===code?'':custom)}">
  </div>`
}

// El diálogo conserva una copia de trabajo. Escape no modifica el lote.
function bindLayout(entry) {
  const trigger=entry.querySelector('[data-layout-open]')
  if(!trigger)return
  trigger.onclick=()=>{
    const {bedrooms,bathrooms,layout}=entry.elements
    const dialog=document.createElement('dialog')
    dialog.setAttribute('aria-labelledby','layout-title')
    dialog.className='unit-dialog distribution-editor'
    dialog.innerHTML=`<form>
      <div class="group-title"><h2 id="layout-title">Distribución</h2><button type="button" aria-label="Cerrar">${icon('close')}</button></div>
      <div class="presets" role="group" aria-label="Distribuciones frecuentes">
        ${presets.map(([d,b])=>{
          const code=autoLayout(d,b)
          return `<button type="button" data-preset="${code}" aria-label="${d?count(d,'dormitorio'):'Estudio'}, ${count(b,'baño')}">${code}</button>`
        }).join('')}
      </div>
      <div class="grid">${number('bedrooms','Dormitorios',bedrooms.value,0,30)}${number('bathrooms','Baños',bathrooms.value,1,30)}</div>
      ${field('layout','Nombre de la tipología (opcional)',layout.value,'','maxlength="36"')}
      <div class="layout-save"><button type="button" data-dismiss>Cancelar</button><button type="submit" class="primary" data-layout-apply>Aplicar distribución ${icon('check')}</button></div>
    </form>`
    document.body.appendChild(dialog)
    const draft=dialog.querySelector('form')
    const fields=draft.elements
    bindFields(draft,[])
    const choices=Array.from(draft.querySelectorAll('[data-preset]'))
    const sync=()=>choices.forEach((button,i)=>button.setAttribute('aria-pressed',
      fields.bedrooms.value===String(presets[i][0]) && fields.bathrooms.value===String(presets[i][1])))
    for(const [i,button] of choices.entries())button.onclick=()=>{
      fields.bedrooms.value=presets[i][0]
      fields.bathrooms.value=presets[i][1]
      fields.bedrooms.dispatchEvent(new Event('input',{bubbles:true}))
    }
    draft.addEventListener('input',sync)
    sync()
    dialog.querySelector('[aria-label=Cerrar]').onclick=draft.querySelector('[data-dismiss]').onclick=()=>dialog.close()
    dialog.onclick=event=>{
      if(event.target!==dialog)return
      const {left,right,top,bottom}=dialog.getBoundingClientRect()
      if(event.clientX<left || event.clientX>right || event.clientY<top || event.clientY>bottom)dialog.close()
    }
    dialog.onclose=()=>dialog.remove()
    draft.onsubmit=event=>{
      event.preventDefault()
      const values=getValues(draft)
      dialog.close()
      trigger.closest('.distribution').outerHTML=layoutChoice(values)
      bindLayout(entry)
      const changed=entry.querySelector('[data-layout-open]')
      changed.dispatchEvent(new Event('input',{bubbles:true}))
      changed.focus({preventScroll:true})
    }
    dialog.showModal()
  }
}

function essentials(data) {
  return `<div class="grid essentials">
    ${field('area','Superficie útil',String(data.area ?? '').replace('.',','),'Ej. 42,6','required inputmode="decimal" maxlength="9"','', 'm²')}
    ${layoutChoice(data)}
  </div>`
}

function single(data,compact=false) {
  return `<div class="grid">${field('unit','N.º de unidad',data.unit,'Ej. 604','required maxlength="24" autocomplete="off"','home')}
  ${number('floor','Piso',data.floor,-10,200)}</div>${compact?essentials(data):geometry(data)}`
}

function bindDistrict(form,districts) {
  const input=form.elements.district
  if(!input || input.readOnly)return
  const field=input.closest('.unit-field')
  const toggle=field.querySelector('.show-list')
  const sorted=districts.slice().sort((a,b)=>a.localeCompare(b,'es-CL'))
  const list=document.createElement('div')
  list.id='districts'
  list.setAttribute('role','listbox')
  list.setAttribute('aria-label','Comunas de Chile')
  list.hidden=true
  field.append(list)
  let matches=[],active=-1
  function close() {
    list.hidden=true
    input.setAttribute('aria-expanded','false')
    input.removeAttribute('aria-activedescendant')
    active=-1
  }
  function move(index) {
    if(!matches.length)return
    if(active>=0)list.children[active].setAttribute('aria-selected','false')
    active=(index+matches.length)%matches.length
    const selected=list.children[active]
    selected.setAttribute('aria-selected','true')
    input.setAttribute('aria-activedescendant',selected.id)
    if(selected.offsetTop<list.scrollTop)list.scrollTop=selected.offsetTop
    else if(selected.offsetTop+selected.offsetHeight>list.scrollTop+list.clientHeight)
      list.scrollTop=selected.offsetTop+selected.offsetHeight-list.clientHeight
  }
  function show(all=false) {
    const query=clean(input.value)
    matches=all?sorted:sorted.filter(name=>clean(name).includes(query))
    if(query && !all)matches.sort((a,b)=>Number(clean(b).startsWith(query))-Number(clean(a).startsWith(query)))
    list.hidden=false
    list.innerHTML=matches.map((name,i)=>`<div id="commune-${i}" data-index="${i}" role="option" aria-selected="false">${esc(name)}${clean(name)===query?icon('check'):''}</div>`).join('') ||
      '<p role="status">Sin coincidencias. Revisa la comuna.</p>'
    active=-1
    input.removeAttribute('aria-activedescendant')
    input.setAttribute('aria-expanded','true')
    list.scrollTop=0
    if(query && matches.length===1 && !all)move(0)
    if(all && query && matches.some(name=>clean(name)===query))move(matches.findIndex(name=>clean(name)===query))
  }
  let picked=false
  function select(value) {
    if(!value)return
    picked=true
    input.value=value
    input.dispatchEvent(new Event('input',{bubbles:true}))
    picked=false
    close()
  }
  input.oninput=e=>{if(!picked && !e.isComposing)show()}
  input.onclick=()=>{if(list.hidden)show(true)}
  input.onblur=()=>{
    const exact=sorted.find(name=>clean(name)===clean(input.value))
    if(exact && exact!==input.value)select(exact)
    close()
  }
  input.onkeydown=e=>{
    if(e.isComposing)return
    if(e.key==='ArrowDown' || e.key==='ArrowUp'){
      e.preventDefault()
      if(list.hidden)show(true)
      move(e.key==='ArrowDown'?active+1:active<0?matches.length-1:active-1)
    } else if(e.key==='Escape' && !list.hidden){
      e.preventDefault()
      close()
    } else if(e.key==='Enter' && !list.hidden) {
      e.preventDefault()
      if(active>=0)select(matches[active])
      else if(matches.length && clean(input.value)===clean(matches[0]))select(matches[0])
      else if(matches.length)move(0)
    } else if(e.key==='Tab' && active>=0)select(matches[active])
  }
  // Mantener el foco en el campo mientras se elige una opción con el ratón.
  list.onmousedown=toggle.onmousedown=e=>e.preventDefault()
  list.onclick=e=>{
    const option=e.target.closest('[data-index]')
    if(option)select(matches[Number(option.dataset.index)])
  }
  toggle.onclick=()=>{
    if(list.hidden){input.focus();show(true)}
    else close()
  }
}

function bindFields(form,districts) {
  form.noValidate=true
  const {bedrooms,bathrooms,layout,district,first,last,count}=form.elements
  bindDistrict(form,districts)
  const controls=Array.from(form.querySelectorAll('.unit-box input'))
  function synchronize(){
    if(layout?.tagName==='INPUT')layout.placeholder=bedrooms.value && bathrooms.value?autoLayout(bedrooms.value,bathrooms.value):'Automática'
    for(const input of controls) {
      if(input.type!=='number')continue
      input.previousElementSibling.disabled=input.value!=='' && Number(input.value)<=Number(input.min)
      input.nextElementSibling.disabled=input.value!=='' && Number(input.value)>=Number(input.max)
    }
  }
  function issue(input){
    const value=input.value.trim()
    if(input.validity.badInput || input.validity.stepMismatch)return 'Usa un número entero.'
    if(!value && input.required)return 'Completa este campo.'
    if(input.validity.rangeUnderflow || input.validity.rangeOverflow)return 'Entre '+input.min+' y '+input.max+'.'
    if(input===district && !districts.some(d=>clean(d)===clean(value)))return 'Elige una comuna de Chile.'
    if(['layout','project'].includes(input.name) && value && !/^[\p{Letter}\d][\p{Letter}\d '&.,()º°’+-]*$/u.test(value))
      return 'Empieza con una letra o número y evita símbolos especiales.'
    if(input.name==='area') {
      const area=Number(value.replace(',','.'))
      if(!/^\d+([.,]\d{1,2})?$/.test(value) || area<5 || area>9999)return 'De 5 a 9.999 m², hasta dos decimales.'
    }
    if(input===last && Number(last.value)<Number(first.value))return 'Debe ser igual o mayor al primer piso.'
    if(input===count && (1+Number(last.value)-Number(first.value))*Number(count.value)>1000)return 'Máximo 1.000 unidades por carga.'
    return ''
  }
  function check(input) {
    const error=issue(input)
    const description=input.closest('.unit-field').querySelector('small')
    description.textContent=error
    description.hidden=!error
    if(error)input.setAttribute('aria-invalid','true')
    else input.removeAttribute('aria-invalid')
    return !error
  }
  for(const input of controls)input.addEventListener('blur',()=>{if(input.value)check(input)})
  form.addEventListener('input',()=>{
    synchronize()
    for(const input of controls)if(input.hasAttribute('aria-invalid'))check(input)
  })
  for(const step of form.querySelectorAll('[data-count]'))step.onclick=()=>{
    const input=step.parentElement.querySelector('input')
    if(input.value==='')input.value=Math.max(Number(step.dataset.count),Number(input.min))
    else input.stepUp(Number(step.dataset.count))
    input.dispatchEvent(new Event('input',{bubbles:true}))
    input.dispatchEvent(new Event('change',{bubbles:true}))
  }
  form.addEventListener('submit',e=>{
    const invalid=controls.filter(input=>!check(input))
    if(!invalid.length)return
    e.preventDefault()
    e.stopImmediatePropagation()
    invalid[0].focus()
  })
  synchronize()
}

function planControl(id) {
  return `<div class="plan-origin" role="group" aria-label="Origen del plano">
    <button type="button" data-action="origin:unit" aria-pressed="true">Solo el departamento</button>
    <button type="button" data-action="origin:floor" aria-pressed="false">Piso completo</button></div>
  <div class="plan-tools">
    <label class="upload">${glyph('upload')}<span>Adjuntar plano <small>JPG, PNG, WebP o PDF</small></span>
    <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" aria-label="Adjuntar plano" name="drawing"></label>
    ${button('example','Usar ejemplo · 65 m²','plan')}
    <div class="plan-actions" hidden>${button('plan','Ver plano','eye')}${id?'<a hidden download href="'+filePath(id,'plan')+'/original">Descargar original</a>':''}${button('replicate','Replicar a…','layers')}${button('remove-plan','Quitar','close')}</div>
  </div><div class="plan-status" role="status"></div>`
}

// Un PDF puede traer varias láminas: se elige la página del plano con miniaturas.
// Se prepara una vista de la página y se conserva el PDF al guardar.
async function choosePdf(file) {
  const pdf=await loadPdf(file)
  try {
    if(pdf.count===1)return await pdf.blob(1)
    const dialog=document.createElement('dialog')
    dialog.className='unit-dialog pdf-pages'
    dialog.setAttribute('aria-labelledby','pdf-title')
    dialog.innerHTML=`<form method="dialog"><div class="group-title"><h2 id="pdf-title">Elige la página del plano</h2>
      <button type="button" data-close aria-label="Cerrar">${icon('close')}</button></div>
      <p>${esc(file.name)} · ${pdf.count} páginas</p>
      <div class="pdf-grid">${Array.from({length:pdf.count},(_,i)=>
        `<button type="button" data-page="${i+1}" aria-label="Página ${i+1}"><span class="pdf-thumb"></span><b>Página ${i+1}</b></button>`).join('')}</div></form>`
    document.body.append(dialog)
    dialog.showModal()
    // Las miniaturas se dibujan una a una, sin bloquear la elección.
    ;(async()=>{
      for(let n=1;n<=pdf.count && dialog.isConnected;n++) {
        try {
          const url=await pdf.thumbnail(n)
          const holder=dialog.querySelector(`[data-page="${n}"] .pdf-thumb`)
          if(holder)holder.innerHTML=`<img alt="Miniatura de la página ${n}" src="${url}">`
        } catch {break}
      }
    })()
    const page=await new Promise(resolve=>{
      dialog.onclick=e=>{
        const choice=e.target.closest('[data-page]')
        if(choice)return resolve(Number(choice.dataset.page))
        if(e.target.closest('[data-close]') || e.target===dialog)resolve(null)
      }
      dialog.oncancel=()=>resolve(null)
    })
    dialog.close()
    dialog.remove()
    return page?await pdf.blob(page):null
  } finally {pdf.destroy()}
}

// Replica el plano de una unidad (la planta tipo) a otras del mismo proyecto. Las unidades con
// plano propio se muestran marcadas y solo se reemplazan si se eligen de forma explícita.
function replicateDialog(source,units,onDone) {
  const same=units.filter(u=>u.id!==source.id && groupKey(u)===groupKey(source) && u.role==='inmobiliaria')
  const column=u=>String(u.unit).replace(/\D/g,'').slice(-2)
  const own=u=>!!u.geometry && (u.plan?.source ?? 'unit')==='unit'
  const fits=u=>Math.abs(u.area-source.area)<=Math.max(.05,.01*u.area)
  const sorted=[...same].sort(orderedUnits)
  const columns=[...new Set(sorted.map(column))].sort()
  const floors=[...new Set(sorted.map(u=>u.floor))].sort((a,b)=>a-b)
  const dialog=document.createElement('dialog')
  dialog.className='unit-dialog replicate'
  dialog.setAttribute('aria-labelledby','replicate-title')
  dialog.innerHTML=`<form><div class="group-title"><h2 id="replicate-title">Replicar el plano de ${esc(source.unit)} a…</h2>
    <button type="button" data-close aria-label="Cerrar">${icon('close')}</button></div>
    <p>Solo cambia el plano de las unidades marcadas. El diseño y el presupuesto de cada visita no se modifican.</p>
    <div class="chips" role="group" aria-label="Elegir por terminación">${columns.map(c=>
      `<button type="button" data-chip="col:${c}" aria-pressed="false">Terminación ${esc(c)}</button>`).join('')}</div>
    <div class="chips" role="group" aria-label="Elegir por piso">${floors.map(f=>
      `<button type="button" data-chip="floor:${f}" aria-pressed="false">Piso ${f}</button>`).join('')}</div>
    <div class="replicate-list" role="group" aria-label="Unidades">${sorted.map(u=>{
      const note=!fits(u)?'Otra superficie ('+formatArea(u.area)+')':own(u)?'Plano propio · excepción':u.geometry?'Plano replicado':'Sin plano'
      return `<label class="${own(u)?'exception':''}"><input type="checkbox" name="unit" value="${u.id}" data-col="${column(u)}" data-floor="${u.floor}"
        data-own="${own(u)}" ${fits(u)?'':'disabled'}><span>${esc(u.unit)}</span><small>${note}</small></label>`}).join('')}</div>
    <label class="mirror-choice">Espejo <select name="mirror"><option value="none">Sin espejo</option>
      <option value="x">Reflejar ↔ (izquierda y derecha)</option><option value="z">Reflejar ↕ (arriba y abajo)</option></select></label>
    ${errorBox}<button class="primary" type="submit">Replicar plano</button></form>`
  document.body.append(dialog)
  dialog.showModal()
  const form=dialog.querySelector('form')
  const boxes=[...form.querySelectorAll('[name=unit]')]
  const chips=[...form.querySelectorAll('[data-chip]')]
  const members=chip=>{
    const [kind,value]=chip.dataset.chip.split(':')
    return boxes.filter(b=>!b.disabled && b.dataset.own!=='true' && b.dataset[kind==='col'?'col':'floor']===value)
  }
  // Un chip marca o desmarca su grupo; las excepciones nunca se marcan por esta vía.
  for(const chip of chips)chip.onclick=()=>{
    const on=chip.getAttribute('aria-pressed')!=='true'
    chip.setAttribute('aria-pressed',String(on))
    for(const box of members(chip))box.checked=on
  }
  const close=()=>{dialog.close();dialog.remove()}
  dialog.onclick=e=>{if(e.target.closest('[data-close]') || e.target===dialog)close()}
  dialog.oncancel=close
  form.onsubmit=async e=>{
    e.preventDefault()
    const chosen=boxes.filter(b=>b.checked)
    const submit=form.querySelector('[type=submit]')
    form.querySelector('.error').hidden=true
    if(!chosen.length)return showError(form,new Error('Elige al menos una unidad.'))
    submit.disabled=true
    try {
      const {units:updated}=await api({type:'applyTypical',typicalId:source.id,unitIds:chosen.map(b=>b.value),
        mirror:form.elements.mirror.value,overwrite:chosen.filter(b=>b.dataset.own==='true').map(b=>b.value)})
      close()
      onDone(updated)
    } catch(error) {
      showError(form,error)
      submit.disabled=false
    }
  }
}

function studio(target,data,rows,bulk) {
  const title=data.project?.trim()
  const district=data.district?.trim()
  if(bulk)return building(target,rows,title,district)
  if(!target.querySelector('figure')){
    let {rooms,position}=libraryCover()
    target.innerHTML=`<figure>
      <img alt="">
      <figcaption><div><small>Olivo 604 · Imagen de referencia</small><h2 aria-live="polite"></h2></div>
        <div class="arrows">${['anterior','siguiente'].map((label,index)=>`<button type="button" aria-label="Ambiente ${label}" data-room-step="${index?1:-1}">${icon('chevron')}</button>`).join('')}</div>
      </figcaption></figure>`
    function room(step){
      position=(position+step+rooms.length)%rooms.length
      const [name,file]=rooms[position]
      const photo=target.querySelector('img')
      const path='/atelier/portada/'+file
      photo.sizes='(max-width:830px) 100vw, 48vw'
      photo.srcset=path+'-sm.webp '+(position?1062:1616)+'w, '+path+'.webp '+(position?2088:3264)+'w'
      photo.src=path+'.webp'
      photo.classList.toggle('living',position===0)
      photo.alt=name+' de referencia de Olivo 604'
      target.querySelector('h2').textContent=name
    }
    for(const button of target.querySelectorAll('[data-room-step]'))button.onclick=()=>room(Number(button.dataset.roomStep))
    room(0)
  }
}

function rowsTable(rows,review=false) {
  const columns=['Unidad','Piso','Tipología','Superficie','Acciones']
  return `<div class="table" role="table" aria-label="Unidades de ${esc(rows[0].project)}">
    <div class="labels" role="row">${columns.map(c=>`<span role="columnheader">${c}</span>`).join('')}</div>${rows.map(u=>{
      const code=esc(u.unit)
      const identity=review?code:`<a href="/unidades.html?disenar=${u.id}" aria-label="Vista previa de la unidad ${code}"><span>${code} ${icon('open')}</span>${salesEnabled?'<small class="view-caption">Vista previa</small>':''}</a>`
      const index=review && review.get(u)
      const remove=review?.size>1?`<button type="button" class="remove" data-action="omit:${index}" aria-label="Quitar unidad ${code}" title="Quitar unidad ${code}">${icon('close')}<span>Quitar</span></button>`:''
      return `<article class="row" role="row" ${review?'':'id="unit-'+u.id+'"'}>
        <strong role="rowheader">${identity}${u.geometry && (review || !salesEnabled)?'<small>Plano 3D</small>':''}${review?'':planSeal(u)}${u.solar?'<small>N a '+u.solar.north.toLocaleString('es-CL')+'°</small>':''}</strong>
        <span role="cell" class="floor"><i>Piso </i>${u.floor}</span>
        <div class="unit-layout" role="cell"><span class="layout">${esc(u.layout)}</span>
          ${u.layout!==autoLayout(u.bedrooms,u.bathrooms)?'<small class="rooms">'+roomCount(u)+'</small>':!u.bedrooms?'<small class="rooms">'+count(u.bathrooms,'baño')+'</small>':''}</div>
        <span role="cell" class="area">${formatArea(u.area)}</span>
        <div class="actions" role="cell">${review?
          `<button type="button" data-action="edit:${index}" aria-label="Editar unidad ${code}">${icon('edit')}Editar</button>${remove}`:
          `<a href="/unidades.html?unidad=${u.id}" class="edit" aria-label="Ficha de ${code}">${icon('edit')}Ficha</a>
          <a href="${href(u,'proyectos')}" class="open" aria-label="Ver en 3D la unidad ${code}">Ver en 3D${icon('open')}</a>`}</div>
      </article>`
    }).join('')}</div>`
}

// Los valores internos conservan el formato de las unidades ya guardadas.
// Las unidades se cargan siempre dentro de un proyecto. Los enlaces antiguos
// a la alta individual se redirigen a la carga por proyecto.
const entries=[{name:'proyecto',role:'inmobiliaria'}]
const extendLink=u=>`<a class="secondary" href="/unidades.html?ampliar=${u.id}">${icon('plus')}Agregar unidad</a>`
const orderedUnits=(a,b)=>a.floor-b.floor || a.unit.localeCompare(b.unit,'es-CL',{numeric:true})

function homeDetails(list,u) {
  document.title=u.label+' · HABITA'
  list.innerHTML=`<section class="group property-card">
    ${unitThumbnail(u,designId(u),{interactive:true})}
    <div class="property-summary">
      <p class="unit-location">${glyph('pin')}${esc(u.district)} ${planSeal(u)}</p>
      <div class="property-title">
        <h1 id="library-title">${esc(u.label)}</h1>
      </div>
      <dl><div><dt>Piso</dt><dd>${u.floor}</dd></div>
        <div><dt>Superficie útil</dt><dd>${formatArea(u.area)}</dd></div>
        <div><dt>Distribución</dt><dd>${roomCount(u)}</dd></div>
        ${u.solar?'<div><dt>Norte del plano</dt><dd>'+u.solar.north.toLocaleString('es-CL')+'°</dd></div>':''}
      </dl>
      <div class="row"><a href="${href(u,'proyectos')}" class="open">Abrir en 3D ${icon('open')}</a><a href="/unidades.html?unidad=${u.id}" class="edit">${icon('edit')}Editar ficha</a></div>
    </div>
  </section>`
}

// Una tarjeta por edificio. Si tiene una sola unidad se abre directamente
// su recorrido. El inventario completo queda disponible en el mismo lugar.
function projectGallery(list,units){
  const projects=[...Map.groupBy(units,groupKey).values()].reverse()
  list.innerHTML=`<div class="library-heading"><h1 id="library-title">Mis proyectos</h1>
    <a class="add-project" href="/unidades.html?nuevo=proyecto">${icon('plus')}Cargar proyecto</a></div>
    ${projects.length>3?`<label class="project-search">${glyph('search')}<input type="search" aria-label="Buscar proyecto" placeholder="Buscar proyecto, comuna o unidad"></label>`:''}
    <div class="project-grid"></div><p role="status" hidden>No encontramos proyectos con ese nombre o unidad.</p>`
  const grid=list.querySelector('.project-grid')
  const search=list.querySelector('input')
  function tile(group){
    const unit=group.find(u=>u.geometry) || group[0]
    const single=group.length===1
    const floors=unique(group,'floor').size
    const more=returnPath(unit,true)
    const target=single?href(unit,'lista'):more
    const label=single?'Ver en 3D':'Ver unidades'
    const detail=single?`Unidad ${esc(unit.unit)} · ${formatArea(unit.area)} · ${roomCount(unit)}`:
      `${unitCount(group.length)} · ${count(floors,'piso')}`
    return `<article class="project-tile" id="unit-${unit.id}">
      <a class="tile-body" href="${target}" aria-label="${label} · ${esc(single?unit.label:unit.project)}">
        ${single?unitThumbnail(unit,designId(unit)):'<figure class="unit-illustration"></figure>'}
        <div class="tile-text">
          <p>${esc(unit.district)}</p>
          <h2>${esc(unit.project)}</h2>
          <p>${detail}</p>
          ${single && !unit.geometry && unit.id!==pilotUnit?'<p>Plano de referencia</p>':''}
        </div>
        <span class="tile-open">${label} ${icon('arrow')}</span>
      </a>
      ${single || salesEnabled?`<div class="tile-links">${proposalsLink(unit,'tile-sales')}
        ${single?`<a class="tile-manage" href="${more}" aria-label="Gestionar ${esc(unit.project)}">${icon('plan')}Gestionar</a>`:''}</div>`:''}
    </article>`
  }
  function show(){
    const term=clean(search?.value || '')
    const visible=term?projects.filter(rows=>rows.some(u=>clean(u.label+' '+u.district).includes(term))):projects
    grid.innerHTML=visible.map(tile).join('')
    visible.forEach((group,i)=>{
      if(group.length>1)projectCover(grid.children[i].querySelector('figure'),group)
    })
    list.querySelector(':scope > [role=status]').hidden=!!visible.length
  }
  show()
  if(search)search.oninput=show
  const item=document.getElementById(location.hash.slice(1))
  if(item?.classList.contains('project-tile'))item.scrollIntoView({block:'nearest'})
}

function portfolio(main,units,added=[]) {
  connectHeader()
  const params=new URLSearchParams(location.search)
  const selected=units.find(u=>u.id===params.get('proyecto'))
  document.title='Proyectos · HABITA'
  if(!units.length){
    if(!salesEnabled)return location.replace('/inicio.html#inicio')
    main.innerHTML=`<section class="empty"><div><h1>Proyectos</h1>
      <p>Empieza con un departamento o agrega varios pisos de un edificio.</p>
      <a href="/unidades.html?nuevo=proyecto">Cargar proyecto ${icon('arrow')}</a></div></section>`
    return
  }
  main.innerHTML=`<section class="unit-library" aria-labelledby="library-title">
    <div class="library-content">
      ${added.length && added[0].role==='inmobiliaria'?`<div class="saved-units">
        <span role="status">${icon('check')}${added.length===1?'Unidad guardada':unitCount(added.length)+' guardadas'}</span>
        <a href="${href(added[0],'proyectos')}">Abrir unidad ${esc(added[0].unit)} en 3D ${icon('arrow')}</a>
      </div>`:''}
      <div class="portfolio-list"></div>
    </div>
  </section>`
  const list=main.querySelector('.portfolio-list')
  const design=units.find(u=>u.id===params.get('disenar'))
  if(design)return homeDetails(list,design)
  if(salesEnabled && !selected)return projectGallery(list,units)
  if(salesEnabled)units=units.filter(u=>groupKey(u)===groupKey(selected))
  const groups=Map.groupBy(units,groupKey)
  list.insertAdjacentHTML('beforebegin',`<h1 class="project-title" id="library-title">${units.length===1?'Gestionar proyecto':'Elige un departamento'}</h1>`)
  // El edificio reúne todas las altas. La fila del lote conserva el acceso a su ampliación.
  const projects=new Map()
  for(const [key,group] of groups){
    const source=group.find(u=>u.role==='inmobiliaria')
    if(source)projects.set(key,source)
  }
  const ordered=[...groups.values()].reverse().flatMap(group=>group.sort(orderedUnits))
  const focus=selected && !added.length && !params.has('todos')?selected:null
  const prior=focus?{floor:String(focus.floor),highlight:focus.id}:undefined
  let currentGroup,draw
  list.innerHTML='<aside class="project-model" hidden></aside><div class="project-units"></div>'
  const model=list.querySelector('.project-model')
  const results=list.querySelector('.project-units')
  // Elegir un piso de la maqueta y usar el selector son la misma operación.
  function sync(rows,filters) {
    const u=projects.get(groupKey(rows[0]))
    model.hidden=!u || (groups.size>1 && rows===ordered)
    if(model.hidden)return
    if(currentGroup!==rows){
      currentGroup=rows
      draw=levelMap(rows)
      const floors=unique(rows,'floor').size
      model.innerHTML=`<div>
        <h2 title="${esc(u.project)}">${esc(u.project)}</h2>
        <p>${esc(u.district)} · ${count(floors,'piso')} · ${unitCount(rows.length)}</p>
      </div>
      ${rows.length===1?`<a class="tower unit-tower" href="/unidades.html?disenar=${u.id}" aria-label="Vista previa de ${esc(u.label)}">${unitThumbnail(u,designId(u))}</a>`:'<div class="tower" aria-hidden="true"></div>'}
      ${rows.length>1?'<div data-cover></div>':''}
      ${solarButton(u.solar,rows.length>1,rows.length>1?rows:null)}
      <div class="project-actions">${floors>1?'<small></small>':''}<div class="project-links">${proposalsLink(u,'sales-entry')}${extendLink(u)}</div></div>`
      if(rows.length>1)manageCover(model.querySelector('[data-cover]'),rows)
      model.querySelector('[data-site]').onclick=async()=>{
        const change=rows.length>1
          ?await editSolarSite({rows,district:u.district,persist:true})
          :await editSolarSite({unit:u})
        if(change===undefined)return
        const targets=rows.length>1?change.rows:rows
        const value=rows.length>1?change.solar:change
        for(const target of targets)target.solar=value
        currentGroup=null
        results.querySelector('.filters').dispatchEvent(new Event('input'))
        model.querySelector('[data-site]').focus({preventScroll:true})
        notice((value?'Orientación guardada en ':'Se quitó la orientación de ')+unitCount(targets.length))
      }
      if(floors>1)model.querySelector('.tower').onclick=event=>{
        const level=event.target.closest('[data-level]')
        if(!level)return
        const floor=results.querySelector('[data-filter=floor]')
        floor.value=floor.value===level.dataset.level?'':level.dataset.level
        floor.dispatchEvent(new Event('input',{bubbles:true}))
      }
    }
    if(rows.length>1)draw(model.querySelector('.tower'),filters.floor)
    const tip=model.querySelector('.project-actions small')
    if(tip)tip.textContent=filters.floor?'Piso '+filters.floor+' seleccionado':'Toca un piso para filtrar'
  }
  unitBrowser(results,ordered,{groupKey,selected,prior,searchIcon:glyph('search'),onChange:sync,render:rows=>{
    if(projects.has(groupKey(rows[0])) && (groups.size===1 || results.querySelector('[data-filter=project]').value))
      return '<section class="group">'+rowsTable(rows)+'</section>'
    return [...Map.groupBy(rows,groupKey)].map(([key,group])=>{
      const project=projects.get(key)
      const u=project || group[0]
      return `<section class="group">
        <div class="group-title"><div>
          <h2>${project?`<a href="${returnPath(u,true)}">${esc(u.project)} ${icon('chevron')}</a>`:esc(u.project)}</h2>
          <p>${esc(u.district)} · ${unitCount(groups.get(key).length)}</p></div>
          ${project?extendLink(u):''}</div>
        ${rowsTable(group)}</section>`
    }).join('')
  }})
  if(units.length===1){
    results.querySelector('.filters').hidden=true
    results.querySelector('.unit-navigation').hidden=true
  }
  if(focus) {
    const row=document.getElementById('unit-'+focus.id)
    row?.setAttribute('aria-current','true')
    row?.scrollIntoView({block:'nearest'})
  }
  const project=results.querySelector('[data-filter=project]')
  if(units.some(u=>!u.geometry && u.id!==pilotUnit))results.insertAdjacentHTML('beforeend','<p class="note">'+note+'</p>')
  if(!project)return
  function syncPath(){
    main.querySelector('.saved-units')?.remove()
    const first=groups.get(project?.value)?.[0]
    const path=returnPath(first,true)
    if(location.pathname+location.search!==path)history.replaceState(null,'',path)
  }
  results.querySelector('.filters').addEventListener('input',syncPath)
  results.querySelector('.clear-match').addEventListener('click',syncPath)
}

async function editor(main,all,role,current,extend) {
  const lastFloor=extend?Math.max(...all.units.filter(u=>groupKey(u)===groupKey(extend)).map(u=>u.floor)):0
  const defaults={first:lastFloor+1,last:lastFloor+(extend?1:6),count:4,bedrooms:1,bathrooms:1}
  let data={...defaults,...(current || (extend?{project:extend.project,district:extend.district}:{}))}
  const initial=data
  let site=current?.solar, siteDistrict=current?.district
  const buildingPoint=extend || current?commonPoint(all.units.filter(row=>
    groupKey(row)===groupKey(extend || current))):undefined
  const params=new URLSearchParams(location.search)
  const cancelPath=extend?returnPath(extend,true):params.get('desde')==='inicio'?'/inicio.html':returnPath()
  let mode=params.get('modo')==='floors' && !current?'floors':'single'
  let step=current?'edit':'project',preview=[],saving=false,previousRows,originalFields
  const stored=current && await readPlan(current.id)
  let attached=!!stored
  const cover=coverDraft()
  const validDistrict=new Map(all.districts.map(name=>[clean(name),name]))
  const assignments=new Map()
  const newType=values=>({values:dimensions(values),drawing:planEditor(planActions)})
  const drafts={single:[newType(data)],floors:[newType({...data,layout:'Tipo A'})]}
  let types=drafts[mode]
  let active=types[0]
  data={...data,...active.values}
  if(current?.geometry || attached) {
    if(attached)active.thumbnail=stored
    active.drawing.read(active.thumbnail?await raster(active.thumbnail):null,current.area,current.geometry,current.plan)
  }
  const title=current?'Ficha de unidad':extend?'Agregar unidades':'Nuevo proyecto'
  document.title=title+' · HABITA'
  const multiple=()=>mode==='floors' && types.length>1
  function selectType(type) {
    active.drawing.unmount()
    active=type
    data={...data,...type.values}
  }
  function proposed() {
    if(mode==='single')return [{unit:data.unit,floor:data.floor,...dimensions(data)}]
    return generate(data).map(row=>{
      const model=assignments.get(row.unit) ?? 0
      return {...row,...types[model].values,model}
    })
  }
  function payload(type,rows=preview) {
    const project=data.project.trim() || 'Departamento'
    const units=rows.map(u=>({unit:u.unit,floor:u.floor,...dimensions(u),solar:u.solar}))
    // Cada plano se transmite una vez. El vínculo sigue a la unidad incluso
    // si se renumera, se filtran los resultados o se quitan departamentos.
    const plans=[]
    const groups=Map.groupBy(rows.keys(),i=>rows[i].model ?? 0)
    for(const [model,indices] of groups) {
      const {drawing}=types[model]
      const geometry=drawing.getPlan(rows[indices[0]].area)
      if(geometry)plans.push({indices,geometry,plan:drawing.getMeta()})
    }
    const batch=plans.length?{units,plans}:{units}
    if(extend)return {type:'extend',projectOf:extend.id,preview:type==='preview'||undefined,...batch}
    return {type,role,project,district:data.district,...batch}
  }
  async function validate(rows) {
    const {units}=await api(payload('preview',rows))
    return units.map((unit,i)=>({...unit,model:rows[i].model ?? 0,sourceUnit:rows[i].sourceUnit ?? rows[i].unit}))
  }
  // Se conserva la posición original aunque la revisión cambie el número.
  // Así, corregir otra celda de la tabla no restaura unidades excluidas.
  function reconcile(raw) {
    const reviewed=new Map(preview.map(row=>[row.sourceUnit,row]))
    const rows=[]
    for(const row of raw) {
      const prior=previousRows?.get(row.unit)
      const edited=reviewed.get(row.unit)
      if(!prior)rows.push({...row,solar:site})
      else if(edited) {
        const sameType=prior.type===types[row.model ?? 0] && prior.values===JSON.stringify(dimensions(row))
        rows.push({...row,...(sameType?dimensions(edited):{}),sourceUnit:row.unit,
          unit:edited.unit,floor:prior.floor===row.floor?edited.floor:row.floor,solar:edited.solar})
      }
    }
    return rows.length?rows:raw.map(row=>({...row,solar:site}))
  }
  function capture(form) {
    const values=getValues(form)
    delete values.drawing
    data={...data,...values}
    active.values=dimensions(data)
  }
  function draw() {
    const form=main.querySelector('#entry')
    capture(form)
    if(step==='assign')return
    const visual=main.querySelector('.visual')
    let rows=[]
    try {rows=proposed()} catch { /* Los campos incompletos se validan al avanzar. */ }
    if(!(step==='plans' || current) || !active.drawing.render(visual,data.area,data)) {
      const district=validDistrict.get(clean(data.district))
      studio(visual,{...data,district},rows,mode==='floors')
    }
    const total=form.querySelector('[data-total]')
    const photo=form.querySelector('[data-cover]')
    if(photo)photo.hidden=rows.length<2
    if(total)total.textContent=rows.length?unitCount(rows.length)+' · '+rows[0].unit+' a '+rows.at(-1).unit:'Revisa el rango de pisos'
    const tab=form.querySelector('[data-action^="type:"][aria-pressed=true]')
    if(tab)tab.textContent=data.layout || 'Sin nombre'
    planActions()
  }
  // El ejemplo ya incluye campos y muros. Solo se protege lo que el usuario cambió.
  const changedFields=(values,base)=>Object.entries(values).some(([key,value])=>
    typeof value!=='object' && String(value??'')!==String(base[key]??''))
  const reviewValues=()=>JSON.stringify(preview.map(({unit,floor,area,layout,bedrooms,bathrooms,solar})=>
    [unit,floor,area,layout,bedrooms,bathrooms,solar]))
  let originalRows
  function drawingValues() {
    try {return JSON.stringify([active.drawing.origin,active.drawing.getPlan(data.area),active.drawing.getMeta()])}
    catch {return null}
  }
  let originalDrawing=current && drawingValues()
  function pendingChanges(form=main.querySelector('#entry')) {
    if(JSON.stringify(site??null)!==JSON.stringify(current?.solar??null))return true
    const values=form?getValues(form):{}
    if(current)return active.file!==undefined || originalFields!==JSON.stringify(values) ||
      active.drawing.dirty && drawingValues()!==originalDrawing
    if(Object.values(drafts).some(group=>group!==types && group.some(type=>type.file || type.values.area)))return true
    if(cover.dirty || types.length>1 || active.file && !active.sample)return true
    if(active.sample && (changedFields(active.sample.previous,initial) || drawingValues()!==active.sample.drawing))return true
    return changedFields({...data,...values},active.sample?.applied || (mode==='floors'?{...initial,layout:'Tipo A'}:initial)) ||
      originalRows!==undefined && originalRows!==reviewValues()
  }
  // No descartamos un plano o una revisión al cambiar de sección.
  function checkExit(event) {
    if(event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey)return
    const exit=event.target.closest('a[href]')
    if(!exit || exit.hasAttribute('download') || exit.target==='_blank')return
    if(saving || cover.busy) {
      event.preventDefault()
      notice('Espera a que termine la operación.')
    } else if(pendingChanges()) {
      event.preventDefault()
      confirmLeave(()=>{
        stopWatching()
        location.assign(exit.href)
      })
    }
  }
  function beforeUnload(event) {
    if(!pendingChanges())return
    event.preventDefault()
    event.returnValue=true
  }
  function stopWatching() {
    document.removeEventListener('click',checkExit)
    window.removeEventListener('beforeunload',beforeUnload)
  }
  document.addEventListener('click',checkExit)
  window.addEventListener('beforeunload',beforeUnload)
  function planActions() {
    const actions=main.querySelector('.plan-actions')
    if (!actions) return
    // Abrir una ficha modificada guarda primero los cambios y valida el formulario.
    if(current){
      const form=main.querySelector('#entry')
      const changed=pendingChanges(form)
      const control=form.querySelector('.bottom .open,.bottom .save-open')
      if(changed && control.matches('a'))control.outerHTML='<button class="save-open" type="submit">Guardar y abrir en 3D '+icon('arrow')+'</button>'
      else if(!changed && control.matches('button'))control.outerHTML=link(current)
    }
    actions.hidden=!active.drawing.hasWalls && !active.thumbnail && !(attached && active.file!==null) && !current?.geometry
    actions.querySelector('[data-action=plan]').hidden=!active.thumbnail && !attached
    if(current)actions.querySelector('a[download]').hidden=!attached || active.file!==undefined
    // Replicar parte de un plano ya guardado: no se ofrece con cambios sin guardar.
    actions.querySelector('[data-action=replicate]').hidden=!current?.geometry || active.drawing.dirty || active.file!==undefined
    for(const origin of main.querySelectorAll('[data-action^="origin:"]'))
      origin.setAttribute('aria-pressed',String(origin.dataset.action.slice(7)===active.drawing.origin))
    main.querySelector('[data-action=example]').hidden=!!current || !actions.hidden || !!extend
    main.querySelector('.upload span').innerHTML=actions.hidden?'Subir plano <em>Opcional</em><small>JPG, PNG, WebP o PDF · Hasta 8 MB</small>':'Cambiar plano <small>Original en el proyecto</small>'
    const reuse=main.querySelector('.reuse-plan')
    if(reuse)reuse.hidden=!actions.hidden
    const status=main.querySelector('.plan-status')
    status.innerHTML=active.drawing.error?'<strong>Solo como imagen.</strong> '+esc(active.drawing.error):
      active.drawing.hasWalls && !Number(String(data.area).replace(",","."))?'Ingresa la superficie para levantar los muros.':''
    main.querySelector('.note').textContent=active.drawing.origin==='floor' && !active.drawing.hasWalls?
      'Sube la planta del piso y encierra un departamento con el recuadro.'+
        (mode==='floors'?' Para otra distribución, agrega una tipología y reutiliza la misma lámina.':''):
      active.drawing.hasWalls?disclosure:
      active.thumbnail?'El 3D usará Olivo 604 como referencia.':'Sin plano se mostrará Olivo 604 como referencia.'
  }
  // Retirar el ejemplo recupera los datos previos y conserva cambios posteriores.
  function revertSample() {
    if(!active.sample)return
    // El nombre, la ubicación y el número ya se confirmaron en pasos previos.
    const restore=mode==='floors' || active.sample.previous.area
    if(restore)for(const keys of [['area'],['bedrooms','bathrooms','layout']]){
      if(keys.every(key=>String(data[key]??'')===String(active.sample.applied[key]??'')))
        for(const key of keys)data[key]=active.sample.previous[key]
    }
    active.sample=null
  }
  async function attach(blob,isSample=false,original=blob) {
    const image=await preparePlan(blob)
    // Leer el original para no alterar la tinta de un tabique fino.
    const pixels=await raster(blob)
    if(!isSample)revertSample()
    active.drawing.read(pixels,isSample?65:data.area)
    if(isSample)active.drawing.applyCalibration(sampleCalibration,sampleFrame)
    active.thumbnail=image
    active.file=original
  }
  async function example() {
    if(current || extend || active.file || saving)return
    saving=true
    const form=main.querySelector('#entry')
    form.querySelector('#next').disabled=true
    try {
      const response=await fetch('/atelier/plano-ejemplo.png')
      if(!response.ok)throw new Error('No se pudo abrir la planta de ejemplo.')
      await attach(await response.blob(),true)
      const staged={...data,district:data.district?.trim()||'Ñuñoa',area:65,bedrooms:2,bathrooms:1,layout:mode==='floors'?data.layout || 'Tipo A':''}
      if(!staged.project?.trim()) {
        const names=new Set(all.units.filter(u=>clean(u.district)===clean(staged.district)).map(u=>clean(u.project)))
        staged.project='Arrayán'
        for(let i=2;names.has(clean(staged.project));i++)staged.project='Arrayán '+i
      }
      let floor=8
      while(all.units.some(u=>u.project===staged.project && u.unit===floor+'03'))floor++
      if(mode==='single' && !staged.unit) Object.assign(staged,{unit:floor+'03',floor})
      const previous=data
      data=staged
      active.sample={previous,applied:staged,drawing:drawingValues()}
      active.values=dimensions(data)
      move(step==='project' && !params.has('ejemplo')?'structure':'plans')
      if(matchMedia('(max-width:830px)').matches)main.querySelector('.visual').scrollIntoView({block:'center'})
    } catch(e){showError(form,e)}
    finally {saving=false;form.querySelector('#next').disabled=false}
  }
  function progress(scene) {
    const steps=['project','structure','plans',...(multiple()?['assign']:[]),'review']
    const index=steps.indexOf(scene)+1
    return `<div class="step-marker"><p class="kicker entry-progress">${title}
      <span>Paso ${index} de ${steps.length}</span></p>
      <div aria-hidden="true">${steps.map((_,i)=>`<i class="${i<index?'done':''}"></i>`).join('')}</div></div>`
  }
  function move(scene) {
    step=scene
    render()
    focusTitle()
  }
  function focusTitle() {
    const heading=main.querySelector('h1')
    heading.tabIndex=-1
    heading.focus({preventScroll:true})
    window.scrollTo(0,0)
  }
  function identity() {
    return `<div class="grid">${field('project','Nombre del proyecto',data.project,'Ej. Los Aromos','required maxlength="70"'+(extend?' readonly':''),'building')}
      ${field('district','Comuna',data.district,'Ej. Ñuñoa','required '+(current||extend?'readonly':''),'pin')}</div>`
  }
  function content() {
    const floors=mode==='floors'
    if(current)return [title,'',identity()+'<div id="details">'+single(data,true)+planControl(current.id)+'</div>','Guardar cambios']
    if(step==='project'){
      const choice=(key,name,graphic,detail)=>`<button type="button" data-action="mode:${key}" aria-pressed="${mode===key}">
        ${glyph(graphic)}<span><strong>${name}</strong><small>${detail}</small></span>${icon('check')}</button>`
      return [extend?'¿Qué quieres agregar?':'¿Qué quieres cargar?',extend?esc(extend.project)+' · '+esc(extend.district):'Elige cómo empezar y ubica tu proyecto.',
        `<div class="mode-options" role="group" aria-label="Forma de ingreso">
          ${choice('single','Una unidad','home','Un departamento con su plano')}
          ${choice('floors','Por pisos','building','Varias unidades y tipologías')}
        </div>${extend?'':identity()}`,'Continuar']
    }
    if(step==='structure'){
      if(!floors)return ['¿Cómo es el departamento?',esc(data.project)+' · '+esc(data.district),single(data,true),'Continuar al plano']
      return ['¿Qué pisos vas a cargar?', 'Elige un tramo de pisos con la misma cantidad de departamentos. Puedes agregar otros tramos después.',
        `<div class="grid three">${number('first','Primer piso',data.first,1,200)}${number('last','Último piso',data.last,1,200)}${number('count','Unidades por piso',data.count,1,99)}</div>
        <p data-total aria-live="polite"></p>${extend?'':'<div data-cover></div>'}`,'Definir tipologías']
    }
    if(step==='assign')return ['¿Dónde va cada tipología?', 'Elige una tipología y aplícala a un piso, una terminación o un departamento. El resto conserva la primera.',
      '<div class="type-palette" role="group" aria-label="Tipología para asignar"></div>','Revisar unidades']
    if(!floors)return ['¿Tienes el plano?',`Unidad ${esc(data.unit)} · Piso ${esc(data.floor)} · ${formatArea(Number(String(data.area).replace(',','.')))} · ${roomCount(data)}`,planControl(),'Revisar unidad']
    const sheets=types.flatMap((type,i)=>type!==active && type.thumbnail && type.drawing.origin==='floor'?[i]:[])
    const reuse=sheets.length?`<label class="reuse-plan">${icon('plan')}Reutilizar planta de piso
      <select aria-label="Reutilizar planta de piso"><option value="">Elegir lámina</option>${sheets.map(i=>
        `<option value="${i}">${esc(types[i].values.layout)}</option>`).join('')}</select></label>`:''
    return ['¿Qué tipologías hay?',multiple()?'Cada tipología tiene su propio plano. En el siguiente paso podrás asignarlas.':'Usa un plano para todas las unidades o agrega otra tipología si cambia la distribución.',
      `<div class="type-tabs" role="group" aria-label="Tipologías">
        ${types.map((type,i)=>`<button type="button" data-action="type:${i}" aria-pressed="${active===type}">${esc(type.values.layout)}</button>`).join('')}
        ${button('add-type','Agregar tipología','plus')}
        ${multiple()?button('remove-type','Quitar','close'):''}
      </div>
      <div class="grid type-fields">
        ${field('layout','Nombre de la tipología',data.layout,'Ej. Tipo A','required maxlength="36"')}
        ${field('area','Superficie útil',String(data.area ?? '').replace('.',','),'Ej. 42,6','required inputmode="decimal" maxlength="9"','', 'm²')}
        ${number('bedrooms','Dormitorios',data.bedrooms,0,30)}
        ${number('bathrooms','Baños',data.bathrooms,1,30)}
      </div>${planControl()}${reuse}`,multiple()?'Asignar tipologías':'Revisar unidades']
  }
  function render() {
    active.drawing.unmount()
    const [question,hint,fields,next]=content()
    const plans=step==='plans' || current
    main.innerHTML=`<section class="workspace" data-mode="${mode}" data-step="${step}"><div class="panel">
      <div class="heading">
        ${current?'':progress(step)}
        <h1>${question}</h1>
        ${hint?`<p class="step-hint">${hint}</p>`:''}
      </div>
      <form id="entry" autocomplete="off">
        ${fields}
        ${plans?solarButton(site,mode!=='single'):''}
        ${errorBox}
        <div class="bottom"><button class="primary" id="next" type="submit"><span>${next}</span>${icon('arrow')}</button>
        ${current?link(current):step==='project'?`<a href="${cancelPath}">Cancelar</a>`:button('previous','Atrás','arrow','previous')}</div>
        ${step==='project' && !extend && !active.file?button('example','Usar ejemplo de 65 m²','plan','start-example'):''}
      </form>${plans?'<p class="note"></p>':''}
    </div><aside class="visual"></aside></section>`
    const form=main.querySelector('#entry')
    if(form.querySelector('[data-cover]'))cover.mount(form.querySelector('[data-cover]'))
    if(step==='assign')assignTypes(form,main.querySelector('.visual'),generate(data),types,assignments)
    const reuse=form.querySelector('.reuse-plan select')
    if(reuse)reuse.onchange=async()=>{
      if(saving || reuse.value==='')return
      const source=types[Number(reuse.value)]
      saving=true
      try {
        const pixels=await raster(source.thumbnail)
        active.drawing.setOrigin('floor')
        active.drawing.read(pixels,data.area)
        active.thumbnail=source.thumbnail
        active.file=source.file
        draw()
      } catch(error) {showError(form,error)}
      finally {saving=false;reuse.value=''}
    }
    const unit=form.elements.unit
    if(plans)form.querySelector('[data-site]').onclick=async()=>{
      if(saving)return
      draw()
      const district=validDistrict.get(clean(data.district))
      if(!district) {
        form.elements.district?.focus()
        return showError(form,new Error('Primero selecciona la comuna del departamento.'))
      }
      let geometry
      try {geometry=active.drawing.getPlan(data.area || 50)}
      catch(error) {return showError(form,error)}
      const sameDistrict=!siteDistrict || siteDistrict===district
      const solar=await editSolarSite({district,solar:sameDistrict?site:null,geometry,
        point:sameDistrict?commonPoint(preview) || buildingPoint:null,
        total:mode==='floors'?reconcile(proposed()).length:1,
        image:active.thumbnail,mirror:active.drawing.getMeta()?.mirror,canRemove:!!site || preview.some(u=>u.solar)})
      if(solar===undefined)return
      site=solar
      siteDistrict=district
      for(const row of preview)row.solar=site
      form.querySelector('.error').hidden=true
      render()
      main.querySelector('[data-site]').focus({preventScroll:true})
    }
    if(current)originalFields??=JSON.stringify(getValues(form))
    if (unit && !current) {
      let manual=!!data.floor && data.floor!==String(Math.floor(Number(data.unit)/100))
      form.elements.floor.addEventListener('input',()=>{manual=form.elements.floor.value!==''})
      unit.addEventListener('input',()=>{
        if (!manual) {
          const numeric=unit.value.match(/^\D*(\d{3,5})\D*$/)
          form.elements.floor.value=numeric?String(Math.floor(+numeric[1]/100)):''
        }
      })
    }
    bindFields(form,all.districts)
    bindLayout(form)
    form.addEventListener('input',e=>{
      if (e.target.type==='file') return
      form.querySelector('.error').hidden=true
      draw()
    })
    for(const area of form.querySelectorAll('.plan-tools')){
      area.onclick=e=>{
        if(e.target===area)area.querySelector('input[type=file]').click()
      }
      area.ondragover=e=>{e.preventDefault();area.classList.add('over')}
      area.ondragleave=e=>{if(!area.contains(e.relatedTarget))area.classList.remove('over')}
      area.ondrop=e=>{
        e.preventDefault()
        area.classList.remove('over')
        const input=area.querySelector('input')
        if(e.dataTransfer.files.length!==1)return showError(form,new Error('Arrastra un archivo a la vez.'))
        input.files=e.dataTransfer.files
        input.dispatchEvent(new Event('change',{bubbles:true}))
      }
    }
    form.addEventListener('change',async event=>{
      const input=event.target
      if (input.name!=='drawing') return
      const chosen=input.files[0]
      if (!chosen || saving) return
      saving=true
      const next=form.querySelector('#next')
      form.querySelector('.error').hidden=true
      next.disabled=true
      try {
        const replacing=!!active.sample
        const source=chosen.type==='application/pdf' || /\.pdf$/i.test(chosen.name)?await choosePdf(chosen):chosen
        if(source) {
          await attach(source,false,chosen)
          if(replacing)render()
        }
      } catch (error) { showError(form,error) }
      finally {
        saving=false
        input.value=''
        next.disabled=false
        if (form.isConnected) draw()
      }
    })
    form.onsubmit=async event=>{
      event.preventDefault()
      if (saving) return
      const next=form.querySelector('#next')
      if (next.disabled) return
      saving=true; next.disabled=true
      try {
        draw()
        if(cover.busy)throw new Error('Espera a que termine de cargar la foto.')
        if(step==='project'){
          data.district=validDistrict.get(clean(data.district))
          if(!data.district)throw new Error('Selecciona una comuna.')
          return move('structure')
        }
        if(step==='structure'){
          proposed()
          return move('plans')
        }
        if(step==='plans' && mode==='floors'){
          for(const type of types) {
            const {layout,area}=type.values
            if(!layout?.trim() || !/^\d+([.,]\d{1,2})?$/.test(area) || !(Number(String(area).replace(',','.'))>=5 && Number(String(area).replace(',','.'))<=9999) || type.drawing.staged){
              selectType(type)
              render()
              return showError(main,new Error('Completa la tipología y el recorte de su plano antes de continuar.'))
            }
          }
          if(new Set(types.map(type=>clean(type.values.layout))).size!==types.length)
            throw new Error('Cada tipología necesita un nombre distinto.')
          if(multiple())return move('assign')
        }
        if (active.drawing.staged) throw new Error('Traza la unidad con el recuadro antes de continuar.')
        if (current) {
          const change={type:'update',id:current.id,project:data.project.trim() || 'Departamento',...proposed()[0]}
          if(site!==current.solar)change.solar=site
          if(active.file!==undefined || active.drawing.dirty || current.geometry && Number(String(data.area).replace(',','.'))!==current.area)
            {change.geometry=active.drawing.getPlan(data.area);if(change.geometry)change.plan=active.drawing.getMeta()}
          const files=new FormData()
          let image=active.thumbnail
          if(active.file===null)files.set('remove','plan')
          else if(active.file || active.drawing.origin==='floor' && image){
            image=await active.drawing.unitImage(image)
            files.set('groups','[[0]]')
            files.set('plan0',image)
            files.set('plan0-original',active.file || 'keep')
          }
          const {units:[updated]}=await api(change,files)
          current=updated
          site=updated.solar
          data={...data,...updated}
          active.thumbnail=image
          active.file=undefined
          attached=!!image
          if(event.submitter?.matches('.save-open')){
            stopWatching()
            return location.assign(href(updated,'ficha'))
          }
          active.drawing.read(active.thumbnail?await raster(active.thumbnail):null,updated.area,updated.geometry,updated.plan)
          originalDrawing=drawingValues()
          originalFields=undefined
          render()
          notice('Cambios guardados')
        } else {
          const district=validDistrict.get(clean(data.district))
          if(siteDistrict && district!==siteDistrict && (site || preview.some(row=>row.solar)))
            throw new Error('Cambiaste la comuna. Actualiza o quita la orientación solar.')
          const raw=proposed()
          const used=unique(raw,'model')
          const unused=types.findIndex((_,i)=>!used.has(i))
          if(multiple() && unused>=0)throw new Error('Asigna '+types[unused].values.layout+' a una unidad o vuelve atrás para quitarla.')
          preview=await validate(reconcile(raw))
          if(!previousRows)originalRows=reviewValues()
          previousRows=new Map(raw.map(row=>[row.unit,{
            type:types[row.model ?? 0],floor:row.floor,values:JSON.stringify(dimensions(row))
          }]))
          review()
          focusTitle()
        }
      } catch (error) {showError(form,error)}
      finally {saving=false;next.disabled=false}
    }
    draw()
    planActions()
  }
  function review() {
    active.drawing.unmount()
    const prior=main.querySelector('.review')
    const previousScroll=prior?.querySelector('.unit-results')?.scrollTop || 0
    const removed=prior?.removed
    const unit=preview[0]
    const singleUnit=preview.length===1
    const area=preview.reduce((total,u)=>total+u.area,0)
    const layouts=Map.groupBy(preview,u=>u.layout)
    // Con la sala habilitada, toda alta termina en las propuestas del edificio.
    const saveLabel=salesEnabled?(singleUnit?'Guardar e ir a propuestas':'Guardar '+unitCount(preview.length)+' e ir a propuestas'):
      singleUnit?unit.geometry?'Guardar y abrir en 3D':'Guardar unidad':'Guardar '+unitCount(preview.length)
    const view=types[unit.model].thumbnail && !multiple()?button('plan','Ver plano adjunto','plan'):''
    const traced=preview.filter(u=>u.geometry).length
    const extra=singleUnit?(unit.geometry?'Verifica las medidas y conexiones antes de comprar.':view?'Se guardará la imagen sin trazado 3D. '+note:note):
      (traced?unitCount(traced)+' con plano 3D. ':'')+(traced<preview.length?note:'')
    const details=singleUnit?
      [['Piso',unit.floor],['Superficie útil',formatArea(unit.area)],['Dormitorios',unit.bedrooms || 'Estudio'],['Baños',unit.bathrooms]]:
      [['Pisos',unique(preview,'floor').size],['Unidades',preview.length.toLocaleString('es-CL')],['Superficie útil total',formatArea(area)]]
    if(singleUnit && unit.layout!==autoLayout(unit.bedrooms,unit.bathrooms))details.push(['Tipología',esc(unit.layout)])
    main.innerHTML=`<section class="review ${singleUnit?'property-card':'lot-review'}">
      ${singleUnit?reviewPlan(unit):''}
      <div class="property-summary">
        ${button('back','Volver a los datos','arrow','back')}
        ${progress('review')}
        <h1>${esc(unit.project)}${singleUnit?' '+esc(unit.unit):''}</h1>
        <p class="unit-location">${glyph('pin')}${esc(unit.district)}</p>
        <dl>${details.map(([name,value])=>`<div><dt>${name}</dt><dd>${value}</dd></div>`).join('')}</dl>
        ${solarButton(unit.solar,!singleUnit,singleUnit?null:preview)}
        ${singleUnit?`<div class="row">${button('edit:0','Editar unidad','edit')}${view}</div>`:`
          <details class="layout-counts"${layouts.size<5?' open':''}>
            <summary>${count(layouts.size,'tipología')}${icon('chevron')}</summary>
            <dl>${[...layouts].map(([name,group])=>`<div><dt>${esc(name)}</dt><dd>${unitCount(group.length)}</dd></div>`).join('')}</dl>
          </details>`}
        ${singleUnit?'':view}
        ${errorBox}
        <div class="confirm">${extra?'<p class="note">'+extra+'</p>':''}
          ${button('save',saveLabel,salesEnabled || unit.geometry?'arrow':'check','primary')}</div>
      </div>
      ${singleUnit?'':'<div class="review-list"></div>'}
    </section>`
    const stage=main.querySelector('.review')
    stage.querySelector('[data-site]').onclick=async()=>{
      if(saving)return
      const imageFor=row=>types[row.model].thumbnail
      const change=singleUnit
        ?await editSolarSite({unit,image:imageFor(unit),point:buildingPoint})
        :await editSolarSite({rows:preview,district:unit.district,point:buildingPoint,imageFor})
      if(change===undefined)return
      if(singleUnit)unit.solar=site=change
      else {
        for(const row of change.rows)row.solar=change.solar
        if(change.rows.length===preview.length)site=change.solar
      }
      siteDistrict=unit.district
      review()
      main.querySelector('[data-site]').focus({preventScroll:true})
    }
    if(!singleUnit) {
      const indices=new Map(preview.map((u,i)=>[u,i]))
      const list=stage.querySelector('.review-list')
      unitBrowser(list,preview,{prior:prior?.querySelector('.review-list')?.filters,
        searchIcon:glyph('search'),render:rows=>rowsTable(rows,indices)})
      list.querySelector('.unit-results').scrollTop=previousScroll
    }
    if(prior?.lastEdit && !removed)stage.querySelector(`[data-action="${prior.lastEdit}"]`)?.focus({preventScroll:true})
    // «Quitar» solo afecta esta revisión y se puede deshacer antes de guardar.
    if(removed){
      const target=stage.querySelector('.review-list') || stage.querySelector('.property-summary')
      target.insertAdjacentHTML('afterbegin',`<div role="status" class="undo-unit">
        <span>Se quitó la unidad ${esc(removed.unit.unit)}.</span><button type="button">${icon('undo')}Deshacer</button></div>`)
      target.querySelector('.undo-unit').scrollIntoView({block:'nearest'})
      target.querySelector('.undo-unit button').onclick=()=>{
        if(saving)return
        preview.splice(removed.index,0,removed.unit)
        review()
      }
    }
    stage.addEventListener('click',event=>{
      const key=event.target.closest('[data-action]')?.dataset.action
      if(saving || !key)return
      if(key.startsWith('edit:'))stage.lastEdit=key
      if(key.startsWith('omit:')){
        const index=Number(key.split(':')[1])
        stage.removed={index,unit:preview[index]}
      }
      if(key==='back')window.scrollTo(0,0)
    })
  }
  function editRow(index) {
    const dialog=document.createElement('dialog')
    dialog.className='unit-dialog'
    dialog.setAttribute('aria-labelledby','edit-unit')
    const code=preview[index].unit.slice(-2)
    const column=u=>u.unit===u.floor+code
    const repeat=mode==='floors' && column(preview[index])?preview.filter(column).length:0
    let solar=preview[index].solar
    dialog.innerHTML=`<form><div class="group-title"><h2 id="edit-unit">Editar unidad</h2><button type="button" aria-label="Cerrar">${icon('close')}</button></div>
      ${single(preview[index])}
      ${solarButton(solar)}
      ${repeat>1?`<label class="repeat site-repeat" ${solar?'':'hidden'}><input type="checkbox" name="repeatSolar">Aplicar ubicación y norte a las ${repeat} unidades terminadas en ${esc(code)}</label>`:''}
      ${repeat>1?`<label class="repeat"><input type="checkbox" name="repeat">Aplicar esta tipología y medidas a las ${repeat} unidades terminadas en ${esc(code)}</label>`:''}
      ${errorBox}<button class="primary" type="submit">Actualizar unidad</button></form>`
    document.body.append(dialog)
    const form=dialog.querySelector('form')
    if(multiple()){
      const layout=form.elements.layout
      layout.outerHTML=`<select id="unit-layout" name="layout" aria-label="Tipología de la unidad">${types.map((type,i)=>
        `<option ${i===preview[index].model?'selected':''}>${esc(type.values.layout)}</option>`).join('')}</select>`
      form.elements.layout.onchange=()=>{
        const type=types[form.elements.layout.selectedIndex]
        for(const name of ['area','bedrooms','bathrooms'])form.elements[name].value=type.values[name]
        form.elements.area.dispatchEvent(new Event('input',{bubbles:true}))
      }
    }
    bindFields(form,all.districts)
    bindLayout(form)
    form.querySelector('[aria-label="Cerrar"]').onclick=()=>dialog.close()
    form.querySelector('[data-site]').onclick=async()=>{
      const model=multiple()?form.elements.layout.selectedIndex:preview[index].model
      const type=types[model]
      const value=await editSolarSite({district:preview[index].district,solar,point:commonPoint(preview) || buildingPoint,
        geometry:model===preview[index].model?preview[index].geometry:type.drawing.getPlan(type.values.area),
        image:type.thumbnail,mirror:type.drawing.getMeta()?.mirror})
      if(value===undefined)return
      solar=value
      form.querySelector('[data-site] small').textContent=solar?'N a '+solar.north+'°':'Opcional'
      if(form.elements.repeatSolar) {
        form.querySelector('.site-repeat').hidden=!solar
        form.elements.repeatSolar.checked=false
      }
    }
    form.onsubmit=async event=>{
      event.preventDefault()
      const changed=getValues(form)
      const model=multiple()?form.elements.layout.selectedIndex:preview[index].model
      const rows=preview.map(u=>column(u)?{
        ...u,...(changed.repeat?{...dimensions(changed),model}:{}),...(changed.repeatSolar && solar?{solar}:{})
      }:u)
      rows[index]={...changed,model,solar,sourceUnit:preview[index].sourceUnit}
      const submit=form.querySelector('[type="submit"]')
      submit.disabled=true
      try {
        const validated=await validate(rows)
        if (!dialog.open) return
        preview=validated
        if(multiple())for(const row of preview)assignments.set(row.sourceUnit,row.model)
        if(solar)siteDistrict=preview[index].district
        if(preview.length===1)site=solar
        dialog.close()
        review()
      } catch (error) {showError(dialog,error)}
      finally {submit.disabled=false}
    }
    dialog.onclose=()=>dialog.remove()
    dialog.showModal()
  }
  async function save() {
    saving=true
    const controls=main.querySelectorAll('button')
    controls.forEach(control=>control.disabled=true)
    let units
    try {
      // Una sola confirmación guarda las fichas con sus adjuntos. Si falla,
      // el borrador sigue abierto para reintentar sin duplicar unidades.
      const files=new FormData(),groups=[]
      for(const [model,indices] of Map.groupBy(preview.keys(),i=>preview[i].model)){
        const {thumbnail,drawing,file}=types[model]
        if(!thumbnail)continue
        const key='plan'+groups.length
        files.set(key,await drawing.unitImage(thumbnail))
        files.set(key+'-original',file)
        groups.push(indices)
      }
      if(groups.length)files.set('groups',JSON.stringify(groups))
      if(mode==='floors' && preview.length>1)cover.append(files)
      ;({units}=await api(payload('create'),files))
    } catch (error) {
      showError(main,error)
      saving=false
      controls.forEach(control=>control.disabled=false)
      return
    }
    saving=false
    stopWatching()
    if(salesEnabled) {
      main.onclick=null
      // La construcción del lote es solo presentación. Después se abre la
      // lista del edificio, sin crear propuestas ni abrir el diseño base.
      if(mode==='floors' && units.length>1) {
        saving=true
        try {await construction(main,units)}
        catch {/* sin animación, se continúa a las propuestas */}
      }
      try {sessionStorage.setItem('habita.saved',units.length===1?'Unidad '+units[0].unit+' guardada':unitCount(units.length)+' guardadas')} catch {}
      location.replace(proposalsPath(units[0]))
      return
    }
    if(units.length===1 && units[0].geometry) {
      const existing=all.units.some(u=>groupKey(u)===groupKey(units[0]))
      location.replace(href(units[0],existing?'proyectos':'lista'))
      return
    }
    const saved=[...all.units,...units]
    main.onclick=null
    // Los pisos se «construyen» antes de mostrar la lista. Es solo presentación.
    if(mode==='floors' && units.length>1) {
      saving=true
      try {await construction(main,units)}
      catch {/* sin animación, la lista sigue su curso */}
      finally {saving=false}
    }
    history.replaceState(null,'',returnPath(units[0],true))
    portfolio(main,saved,units)
    window.scrollTo(0,0)
    main.querySelector('.saved-units a,.property-summary .open')?.focus({preventScroll:true})
  }
  main.onclick=async event=>{
    const target=event.target.closest('[data-action]')
    if (!target || saving) return
    const [action,index]=target.dataset.action.split(':')
    if(cover.busy)return notice('Espera a que termine de cargar la foto.')
    if(action==='previous'){
      capture(main.querySelector('#entry'))
      return move(({structure:'project',plans:'structure',assign:'plans'})[step])
    }
    if(action==='type' || action==='add-type' || action==='remove-type'){
      capture(main.querySelector('#entry'))
      if(action==='add-type'){
        if(types.length>=generate(data).length)return notice('Ya tienes una tipología por unidad.')
        let i=0,name
        do {name='Tipo '+(i<26?String.fromCharCode(65+i):String(i+1));i++}
        while(types.some(type=>type.values.layout===name))
        types.push(newType({layout:name,bedrooms:1,bathrooms:1}))
        selectType(types.at(-1))
      }else if(action==='remove-type'){
        if(!multiple())return
        if((active.file || data.area) && !window.confirm('¿Quitar esta tipología y su plano? Sus unidades pasarán a la primera tipología disponible.'))return
        const removed=types.indexOf(active)
        types.splice(removed,1)
        for(const [unit,model] of assignments)
          assignments.set(unit,model===removed?0:model>removed?model-1:model)
        selectType(types[0])
      }else selectType(types[Number(index)])
      render()
      main.querySelector(action==='add-type'?'[name=layout]':'.type-tabs [aria-pressed=true]').focus({preventScroll:true})
      return
    }
    if (action==='mode' && mode!==index) {
      capture(main.querySelector('#entry'))
      previousRows=originalRows=undefined
      preview=[]
      mode=index
      types=drafts[mode]
      selectType(types[0])
      render()
      main.querySelector('.mode-options [aria-pressed=true]').focus({preventScroll:true})
    }
    if (action==='plan') {
      if (active.thumbnail) viewPlan(active.thumbnail)
      else if (!await openPlan(current.id)) notice('No se encontró el plano en el proyecto.')
    }
    if (action==='example') await example()
    if (action==='origin') {
      active.drawing.setOrigin(index)
      draw()
    }
    if (action==='replicate' && current?.geometry) {
      replicateDialog(current,all.units,async updated=>{
        all.units=(await api()).units
        notice('Plano replicado en '+unitCount(updated.length))
        planActions()
      })
    }
    if (action==='remove-plan') {
      active.file=null
      active.thumbnail=undefined
      active.drawing.reset()
      if(active.sample){revertSample();render()}
      else draw()
      main.querySelector('[name=drawing]')?.focus({preventScroll:true})
    }
    if (action==='back')move(multiple()?'assign':'plans')
    if (action==='edit') editRow(Number(index))
    if (action==='omit' && preview.length>1) {preview.splice(Number(index),1);review()}
    if (action==='save') await save()
  }
  render()
  if(params.get('ejemplo')==='1')await example()
}

async function start() {
  const main=document.querySelector('main')
  const params=new URLSearchParams(location.search)
  // Los enlaces antiguos conducen a la tarea original sin separar el inventario.
  const legacy=params.get('nuevo')==='departamento'
  if(params.has('perfil') || params.has('rol') || legacy){
    const entry=['inmobiliaria','inversionista'].includes(params.get('rol')) && entries[0]
    if(entry && !['nuevo','unidad','ampliar','proyecto'].some(key=>params.has(key)))params.set('nuevo',entry.name)
    if(legacy)params.set('nuevo',entries[0].name)
    params.delete('perfil')
    params.delete('rol')
    history.replaceState(null,'',location.pathname+(params.size?'?'+params:'')+location.hash)
  }
  try {
    const all=await api()
    if(await recoverImages(all,groupKey))notice('No se pudieron recuperar todos los adjuntos anteriores. Vuelve a abrir Mis proyectos para reintentar.')
    const current=all.units.find(u=>u.id===params.get('unidad'))
    const extend=all.units.find(u=>u.id===params.get('ampliar') && u.role==='inmobiliaria')
    const role=current?.role || extend?.role || entries.find(item=>item.name===params.get('nuevo'))?.role
    if ((params.has('unidad') && !current) || (params.has('ampliar') && !extend) ||
        (params.has('proyecto') && !all.units.some(u=>u.id===params.get('proyecto')))) {
      history.replaceState(null,'',returnPath())
      portfolio(main,all.units)
      notice('No encontramos esa unidad. Puedes elegir otra o agregar una nueva.')
    } else if (role) {
      await editor(main,all,role,current,extend)
    } else portfolio(main,all.units)
  } catch(error) {
    main.innerHTML=`<section class="empty"><div><h2>No pudimos abrir tus unidades.</h2><p>${esc(error.message)}</p><a href="">Reintentar ${icon('arrow')}</a></div></section>`
  } finally {main.removeAttribute('aria-busy')}
}
if (typeof document!=='undefined') {
  start()
  window.addEventListener('pageshow',event=>{
    if(event.persisted && document.querySelector('.unit-library'))start()
  })
}
