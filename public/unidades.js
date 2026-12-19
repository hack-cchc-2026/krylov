import {designBrief} from './design-brief.js'
import {unitBrowser,reviewPlan} from './unit-review.js'
import {building,levelMap} from './unit-building.js'
import {confirmLeave,esc,icon,salesEnabled} from './ui.js'
import {libraryCover} from './site-header.js'
import {hasPlan,openPlan,savePlan,preparePlan,viewPlan,readPlan} from './unit-plan.js'
import {planEditor,raster,meters} from './plan-editor.js'
import {editSolarSite,solarButton} from './solar-site.js'

const clean=value=>String(value).normalize('NFD').replace(/\p{Mark}/gu,'').trim().toLowerCase()
const columns={unidad:'unit',piso:'floor',tipologia:'layout',m2:'area',dormitorios:'bedrooms',banos:'bathrooms'}
export const template='\ufeffunidad;piso;tipología;m²;dormitorios;baños\r\n201;2;A;42,6;1;1\r\n202;2;B;63,25;2;2\r\n'
export function readCSV(text) {
  const source=text.replace(/^\ufeff/,'').replace(/\r\n?/g,'\n').trim()
  if (!source || source.length>1_000_000) throw new Error('Selecciona un CSV de hasta 1 MB con sus encabezados.')
  const first=source.split('\n',1)[0]
  const separator=first.includes(';')?';':first.includes('\t')?'\t':','
  const rows=[]
  let field='',row=[],quoted=false,closed=false
  const error=()=>new Error('Fila '+(rows.length+1)+' · Revisa las comillas y el separador del archivo.')
  for (let i=0;i<=source.length;i++) {
    const char=source[i] ?? '\n'
    if (quoted) {
      if (char==='"' && source[i+1]==='"') {field+='"';i++}
      else if (char==='"') {quoted=false; closed=true}
      else field+=char
    } else if (char===separator || char==='\n') {
      row.push(field.trim())
      field='';closed=false
      if (char==='\n') {
        if (row.some(Boolean)) rows.push(row)
        row=[]
      }
    } else if (char==='"' && !field && !closed) quoted=true
    else if (char==='"' || closed) throw error()
    else field+=char
  }
  if (quoted) throw error()
  const header=(rows.shift() || []).map(name=>columns[clean(name).replace('²','2')])
  if (header.length!==6 || new Set(header).size!==6 || !header.every(name=>typeof name==='string'))
    throw new Error('Usa las seis columnas de la plantilla. Puedes cambiar su orden.')
  if (!rows.length || rows.length>1000) throw new Error('Carga entre 1 y 1.000 unidades a la vez.')
  return rows.map((values,i)=>{
    if (values.length!==header.length) throw new Error('Fila '+(i+1)+' · Se necesitan seis columnas. Para decimales con coma usa el separador de la plantilla.')
    return Object.fromEntries(header.map((k,index)=>[k,values[index]]))
  })
}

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
const href=u=>'/?s='+u.id+'&vista=planta'
const unique=(list,k)=>new Set(list.map(u=>u[k]))
const getValues=form=>Object.fromEntries(new FormData(form).entries())
const button=(action,text,graphic='',cls='')=>`<button type="button" class="${cls}" data-action="${action}">${graphic?icon(graphic):''}${text}</button>`
const returnPath=(u,group=false)=>'/unidades.html'+(u?'?proyecto='+u.id+(group?'&todos=1':''):'')
const link=(u,label='Abrir en 3D')=>`<a href="${href(u)}" class="open">${label}${icon('open')}</a>`
const note='Las unidades sin trazado usan Olivo 604 como referencia.'
const disclosure='La imagen queda en este navegador. La propuesta guarda las medidas y los muros. Vanos, cocina y vista exterior son orientativos.'
const errorBox='<p class="error" role="alert" hidden></p>'

async function api(action) {
  const response=await fetch('/api/properties',action?{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(action)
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
  sheet:'M5 3h14a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Zm-1 5h16M4 14h16M10 8v13',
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
    if(layout)layout.placeholder=bedrooms.value && bathrooms.value?autoLayout(bedrooms.value,bathrooms.value):'Automática'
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

function planControl() {
  return `<div class="plan-tools">
    <label class="upload">${glyph('upload')}<span>Adjuntar plano <small>JPG, PNG o WebP</small></span>
    <input type="file" accept="image/jpeg,image/png,image/webp" aria-label="Adjuntar plano" name="drawing"></label>
    ${button('example','Usar ejemplo · 65 m²','plan')}
    <div class="plan-actions" hidden>${button('plan','Ver plano','eye')}${button('remove-plan','Quitar','close')}</div>
  </div><div class="plan-status" role="status"></div>`
}

function importExample(target){
  // La muestra y el archivo descargable comparten la misma fuente.
  const sample=template.trim().split('\r\n').map(row=>row.split(';'))
  const [head,...body]=sample
  target.innerHTML=`<div class="csv-preview"><div>
    <p class="kicker">Plantilla CSV</p><h2>Una fila por unidad</h2>
    <p>Conserva los seis encabezados, en el orden que prefieras.</p></div>
    <div class="sample-sheet">
      <div>${glyph('sheet')}plantilla-habita.csv</div>
      <table><thead><tr>${head.map(h=>'<th scope="col">'+esc(h)+'</th>').join('')}</tr></thead>
      <tbody>${body.map(row=>'<tr>'+row.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')}</tbody></table>
    </div>
    <p>Para superficies con coma decimal, separa las columnas con punto y coma.</p></div>`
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

const modeLabels={floors:'Por pisos',single:'Una unidad',csv:'Importar CSV'}
const modeIcons={floors:'layers',single:'home',csv:'sheet'}
function entry(mode,data,csvTitle) {
  if (mode==='csv') return `<div class="csv">
    <label class="drop">${glyph('upload')}<strong>${esc(csvTitle || 'Seleccionar o arrastrar un CSV')}</strong>
    <small>Hasta 1.000 unidades · UTF-8 · 1 MB</small>
    <input type="file" name="csv" aria-label="Importar archivo CSV" accept=".csv,text/csv"></label>
    <div class="csv-actions"><a href="data:text/csv;charset=utf-8,${encodeURIComponent(template)}" download="plantilla-habita.csv">${icon('save')}Descargar plantilla CSV</a>
      <button type="button" data-action="remove-csv" ${csvTitle?'':'hidden'}>${icon('close')}Quitar archivo</button>
    </div></div>`
  if (mode==='single') return single(data,true)+planControl()
  return `<div class="grid three">${number('first','Primer piso',data.first,1,200)}${number('last','Último piso',data.last,1,200)}${number('count','Unidades por piso',data.count,1,99)}</div>
    ${essentials(data)}
    ${planControl()}`
}

function rowsTable(rows,review=false) {
  const columns=['Unidad','Piso','Tipología','Superficie','Acciones']
  return `<div class="table" role="table" aria-label="Unidades de ${esc(rows[0].project)}">
    <div class="labels" role="row">${columns.map(c=>`<span role="columnheader">${c}</span>`).join('')}</div>${rows.map(u=>{
      const code=esc(u.unit)
      const details=u.role==='inversionista'?returnPath(u):'/unidades.html?disenar='+u.id
      const identity=!review?`<a href="${details}" aria-label="Ver departamento ${code}">${code} ${icon('chevron')}</a>`:code
      const index=review && review.get(u)
      const remove=review?.size>1?`<button type="button" class="remove" data-action="omit:${index}" aria-label="Quitar unidad ${code}" title="Quitar unidad ${code}">${icon('close')}<span>Quitar</span></button>`:''
      return `<article class="row" role="row" ${review?'':'id="unit-'+u.id+'"'}>
        <strong role="rowheader">${identity}${u.geometry?'<small>Plano 3D</small>':''}${u.solar?'<small>N a '+u.solar.north.toLocaleString('es-CL')+'°</small>':''}</strong>
        <span role="cell" class="floor"><i>Piso </i>${u.floor}</span>
        <div class="unit-layout" role="cell"><span class="layout">${esc(u.layout)}</span>
          ${u.layout!==autoLayout(u.bedrooms,u.bathrooms)?'<small class="rooms">'+roomCount(u)+'</small>':!u.bedrooms?'<small class="rooms">'+count(u.bathrooms,'baño')+'</small>':''}</div>
        <span role="cell" class="area">${formatArea(u.area)}</span>
        <div class="actions" role="cell">${review?
          `<button type="button" data-action="edit:${index}" aria-label="Editar unidad ${code}">${icon('edit')}Editar</button>${remove}`:
          `<a href="/unidades.html?unidad=${u.id}" class="edit" aria-label="Ficha de ${code}">${icon('edit')}Ficha</a>
          ${salesEnabled && u.role==='inmobiliaria'
            ? `<a href="/ventas.html?unidad=${u.id}" class="open" aria-label="Propuestas de la unidad ${code}">Propuestas${icon('open')}</a>`
            : `<a href="${href(u)}" class="open" aria-label="Abrir en 3D la unidad ${code}">Abrir en 3D${icon('open')}</a>`}`}</div>
      </article>`
    }).join('')}</div>`
}

// Los valores internos conservan el formato de las unidades ya guardadas.
const entries=[
  {name:'proyecto',role:'inmobiliaria'},
  {name:'departamento',role:'inversionista'}
]
const extendLink=u=>`<a class="secondary" href="/unidades.html?ampliar=${u.id}">${icon('plus')}Agregar unidades</a>`
const orderedUnits=(a,b)=>a.floor-b.floor || a.unit.localeCompare(b.unit,'es-CL',{numeric:true})

function homeDetails(list,u,siblings) {
  const building=u.role==='inmobiliaria'
  const back=building?returnPath(u):returnPath()
  document.title=u.label+' · HABITA'
  list.innerHTML=`<section class="group property-card">
    ${reviewPlan(u)}
    <div class="property-summary">
      ${siblings?'':`<a class="back" href="${back}">${icon('arrow')}${building?'Volver al proyecto':'Todos los proyectos'}</a>`}
      <p class="unit-location">${glyph('pin')}${esc(u.district)}
        ${salesEnabled?`<a class="sales-link" href="/ventas.html?unidad=${u.id}">Propuestas de venta ${icon('open')}</a>`:''}</p>
      <div class="property-title">
        <h1 id="library-title">${esc(u.label)}</h1>
        ${siblings?.length>1?`${icon('chevron')}<select aria-label="Cambiar departamento">
          ${siblings.map(other=>`<option value="${other.id}" ${other.id===u.id?'selected':''}>${esc(other.label)}</option>`).join('')}
        </select>`:''}
      </div>
      <dl><div><dt>Piso</dt><dd>${u.floor}</dd></div>
        <div><dt>Superficie útil</dt><dd>${formatArea(u.area)}</dd></div>
        <div><dt>Distribución</dt><dd>${roomCount(u)}</dd></div>
        ${u.solar?'<div><dt>Norte del plano</dt><dd>'+u.solar.north.toLocaleString('es-CL')+'°</dd></div>':''}
      </dl>
      <div class="unit-design"></div>
      <div class="row">${link(u,'Ver diseño actual')}<a href="/unidades.html?unidad=${u.id}" class="edit">${icon('edit')}Editar ficha</a></div>
    </div>
  </section>`
  designBrief(list.querySelector('.unit-design'),{unit:u})
  const switcher=list.querySelector('.property-title select')
  if(switcher)switcher.onchange=()=>location.assign(returnPath({id:switcher.value}))
  // La ficha mantiene el trazado acotado si WebGL no está disponible.
  if(u.geometry) {
    const figure=list.querySelector('figure')
    const frame=document.createElement('div')
    frame.className='portfolio-model'
    figure.prepend(frame)
    import('./plan-preview.js').then(({previewModel})=>{
      if(!frame.isConnected)return
      previewModel(frame,u.geometry)
      figure.querySelector('svg[role=img]').remove()
      figure.querySelector('figcaption').innerHTML=icon('orbit')+'Arrastra para girar tu plano'
    }).catch(()=>frame.remove())
  }
}

function portfolio(main,units,added=[]) {
  const params=new URLSearchParams(location.search)
  const selected=units.find(u=>u.id===params.get('proyecto'))
  if(!units.length)return location.replace('/inicio.html#empezar')
  document.title='Proyectos · HABITA'
  main.innerHTML=`<section class="unit-library" aria-labelledby="library-title">
    <div class="library-content">
      ${added.length && added[0].role==='inmobiliaria'?`<div class="saved-units">
        <span role="status">${icon('check')}${added.length===1?'Unidad guardada':unitCount(added.length)+' guardadas'}</span>
        ${salesEnabled
          ? `<a href="/ventas.html?unidad=${added[0].id}&amp;nueva=1">Nueva propuesta para ${esc(added[0].unit)} ${icon('arrow')}</a>`
          : `<a href="${href(added[0])}">Amoblar unidad ${esc(added[0].unit)} ${icon('arrow')}</a>`}
      </div>`:''}
      <div class="portfolio-list"></div>
    </div>
  </section>`
  const list=main.querySelector('.portfolio-list')
  const design=units.find(u=>u.id===params.get('disenar'))
  const groups=Map.groupBy(units,groupKey)
  const singleBuilding=groups.size===1 && units.length<=10 && units.every(u=>u.role==='inversionista')
  if(singleBuilding)return homeDetails(list,design || selected || units[0],[...units].sort(orderedUnits))
  if(design || (selected?.role==='inversionista' && !params.has('todos')))return homeDetails(list,design || selected)
  list.insertAdjacentHTML('beforebegin','<h1 class="project-title" id="library-title">Elige un departamento</h1>')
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
      <div class="tower" aria-hidden="true"></div>
      <div class="project-actions">${floors>1?'<small></small>':''}${extendLink(u)}</div>`
      if(floors>1)model.querySelector('.tower').onclick=event=>{
        const level=event.target.closest('[data-level]')
        if(!level)return
        const floor=results.querySelector('[data-filter=floor]')
        floor.value=floor.value===level.dataset.level?'':level.dataset.level
        floor.dispatchEvent(new Event('input',{bubbles:true}))
      }
    }
    draw(model.querySelector('.tower'),filters.floor)
    const tip=model.querySelector('small')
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
  if(focus) {
    const row=document.getElementById('unit-'+focus.id)
    row?.setAttribute('aria-current','true')
    row?.scrollIntoView({block:'nearest'})
  }
  const project=results.querySelector('[data-filter=project]')
  function syncPath(){
    main.querySelector('.saved-units')?.remove()
    const first=groups.get(project?.value)?.[0]
    const path=returnPath(first,true)
    if(location.pathname+location.search!==path)history.replaceState(null,'',path)
  }
  results.querySelector('.filters').addEventListener('input',syncPath)
  results.querySelector('.clear-match').addEventListener('click',syncPath)
  if(units.some(u=>!u.geometry))results.insertAdjacentHTML('beforeend','<p class="note">'+note+'</p>')
}

async function editor(main,all,role,current,extend) {
  const bulk=role==='inmobiliaria' && !current
  const lastFloor=extend?Math.max(...all.units.filter(u=>groupKey(u)===groupKey(extend)).map(u=>u.floor)):0
  const defaults={first:lastFloor+1,last:lastFloor+(extend?1:6),count:4,bedrooms:1,bathrooms:1}
  let data={...defaults,...(current || (extend?{project:extend.project,district:extend.district}:{}))}
  const initial=data
  let site=current?.solar, siteDistrict=current?.district
  const params=new URLSearchParams(location.search)
  const importCSV=bulk && !extend && !params.has('ejemplo') && params.get('modo')==='csv'
  let mode=importCSV?'csv':bulk?'floors':'single',preview=[],csvRows=[],csvTitle='',saving=false
  let file,thumbnail,sample,previousRows,originalFields,attached=!!current && await hasPlan(current.id)
  const validDistrict=new Map(all.districts.map(name=>[clean(name),name]))
  const drawing=planEditor(()=>planActions())
  if(current?.geometry || attached) {
    if(attached) thumbnail=await readPlan(current.id).catch(()=>null)
    drawing.read(thumbnail?await raster(thumbnail):null,current.area,current.geometry)
  }
  const title=current?'Ficha de unidad':extend?'Agregar unidades':bulk?'Nuevo proyecto':'Nuevo departamento'
  document.title=title+' · HABITA'
  function proposed(values=data) {
    if (mode==='floors') return generate(values)
    if (mode==='csv') {
      if (!csvRows.length) throw new Error('Selecciona el archivo CSV con las unidades del proyecto.')
      return csvRows
    }
    return [{unit:values.unit,floor:values.floor,...dimensions(values)}]
  }
  function payload(type,rows=preview) {
    const project=data.project.trim() || 'Departamento'
    const geometry=mode==='csv'?undefined:drawing.getPlan(rows[0]?.area) || undefined
    return {type,role,project,district:data.district,geometry,units:rows.map(u=>({unit:u.unit,floor:u.floor,...dimensions(u),solar:u.solar}))}
  }
  function draw() {
    const form=main.querySelector('#entry')
    data={...data,...getValues(form)}
    let rows=[]
    try {rows=proposed()} catch { /* La validación se muestra al revisar. */ }
    const visual=main.querySelector('.visual')
    if(mode==='csv' && !rows.length){
      if(!visual.querySelector('.csv-preview'))importExample(visual)
    } else if(mode==='csv' || !drawing.render(visual,data.area)){
      const district=validDistrict.get(clean(data.district))
      studio(visual,{...data,district},rows,bulk && mode!=='single')
    }
    planActions()
    const label=main.querySelector('#next span')
    const needsCSV=mode==='csv' && !csvRows.length
    label.parentElement.type=needsCSV?'button':'submit'
    label.textContent=needsCSV?'Elegir archivo CSV':current?'Guardar cambios':!rows.length?'Revisar unidades':rows.length===1?'Revisar unidad':'Revisar '+unitCount(rows.length)
  }
  function pendingChanges(form) {
    if(!form)return !!main.querySelector('.review')
    if(site!==current?.solar || drawing.hasWalls && drawing.dirty)return true
    const values=getValues(form)
    if(current)return file!==undefined || originalFields!==JSON.stringify(values)
    if(file || csvRows.length)return true
    return Object.entries({...data,...values}).some(([key,value])=>
      typeof value!=='object' && String(value??'')!==String(initial[key]??''))
  }
  // No descartamos un plano o una revisión al cambiar de sección.
  function checkExit(event) {
    if(event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey)return
    const exit=event.target.closest('.site-header a,.heading .back,.bottom a:not(.open)')
    if(!exit)return
    if(saving) {
      event.preventDefault()
      notice('Espera a que termine la operación.')
    } else if(pendingChanges(main.querySelector('#entry'))) {
      event.preventDefault()
      confirmLeave(exit.href)
    }
  }
  document.addEventListener('click',checkExit)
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
    actions.hidden=!drawing.hasWalls && !thumbnail && !(attached && file!==null)
    actions.querySelector('[data-action=plan]').hidden=!thumbnail && !attached
    main.querySelector('[data-action=example]').hidden=!!current || !actions.hidden || !!extend
    main.querySelector('.upload span').innerHTML=actions.hidden?'Subir plano <em>Opcional</em><small>JPG, PNG o WebP · Hasta 8 MB</small>':'Cambiar plano <small>Solo en este navegador</small>'
    const status=main.querySelector('.plan-status')
    status.innerHTML=drawing.error?'<strong>Solo como imagen.</strong> '+esc(drawing.error):
      drawing.hasWalls && !Number(String(data.area).replace(",","."))?'Ingresa la superficie para levantar los muros.':''
    main.querySelector('.note').textContent=drawing.hasWalls?(mode==='floors'?'El plano se aplica a las unidades de igual superficie. ':'')+disclosure:
      thumbnail?'El 3D usará Olivo 604 como referencia.':'Sin plano se mostrará Olivo 604 como referencia.'
  }
  // Retirar el ejemplo recupera los datos previos y conserva cambios posteriores.
  function revertSample() {
    if(!sample)return
    for(const keys of [['project'],['district'],['unit','floor'],['area'],['bedrooms','bathrooms','layout']]){
      if(keys.every(key=>String(data[key]??'')===String(sample.applied[key]??'')))
        for(const key of keys)data[key]=sample.previous[key]
    }
    sample=null
  }
  async function attach(blob,isSample=false) {
    const image=await preparePlan(blob)
    const pixels=await raster(image)
    if(!isSample)revertSample()
    drawing.read(pixels,isSample?65:data.area)
    thumbnail=image
    file=blob
  }
  async function example() {
    if(current || extend || mode==='csv' || file || saving)return
    saving=true
    const form=main.querySelector('#entry')
    form.querySelector('#next').disabled=true
    try {
      const response=await fetch('/atelier/plano-ejemplo.png')
      if(!response.ok)throw new Error('No se pudo abrir la planta de ejemplo.')
      await attach(await response.blob(),true)
      const staged={...data,project:data.project||'Arrayán',district:data.district||'Ñuñoa',area:65,bedrooms:2,bathrooms:1,layout:''}
      let floor=8
      while(all.units.some(u=>u.project===staged.project && u.unit===floor+'03'))floor++
      if(mode==='single' && !staged.unit) Object.assign(staged,{unit:floor+'03',floor})
      sample={previous:data,applied:staged}
      data=staged
      render()
      if(matchMedia('(max-width:830px)').matches)main.querySelector('.visual').scrollIntoView({block:'center'})
    } catch(e){showError(form,e)}
    finally {saving=false;form.querySelector('#next').disabled=false}
  }
  function progress(step) {
    return `<p class="kicker entry-progress">${bulk?'Por proyecto':'Unidad individual'}
      <span>Paso ${step} de 2 · ${step===1?'Datos':'Revisión'}</span></p>`
  }
  function render() {
    drawing.unmount()
    main.innerHTML=`<section class="workspace" data-mode="${mode}"><div class="panel">
      <div class="heading">
        ${current?`<a class="back" href="${returnPath(current,!!extend)}">${icon('arrow')}Volver al proyecto</a>`:progress(1)}
        <h1>${title}</h1>
      </div>
      <form id="entry" autocomplete="off">
        <div class="grid">${field('project',role==='inmobiliaria'?'Nombre del proyecto':'Edificio (opcional)',data.project,'Ej. Los Aromos',(role==='inmobiliaria'?'required ':'')+'maxlength="70"'+(extend?' readonly':''),'building')}
        ${field('district','Comuna',data.district,'Ej. Ñuñoa','required '+(current||extend?'readonly':''),'pin')}</div>
        ${bulk?`<div class="segments" role="group" aria-label="Forma de ingreso">${Object.entries(modeLabels).map(([key,label])=>`<button type="button" data-action="mode:${key}" aria-pressed="${key===mode}">${glyph(modeIcons[key])}${label}</button>`).join('')}</div>`:''}
        <div id="details">${entry(mode,data,csvTitle)}</div>
        ${solarButton(site,mode!=='single')}
        ${errorBox}
        <div class="bottom"><button class="primary" id="next" type="submit"><span>Revisar unidad</span>${icon('arrow')}</button>
        ${current?link(current):`<a href="${returnPath(extend,!!extend)}">Cancelar</a>`}</div>
      </form><p class="note">${mode==='csv'?'Puedes adjuntar un plano por unidad después de importar.':note}</p>
    </div><aside class="visual"></aside></section>`
    const form=main.querySelector('#entry')
    const unit=form.elements.unit
    form.querySelector('[data-site]').onclick=async()=>{
      if(saving)return
      draw()
      const district=validDistrict.get(clean(data.district))
      if(!district) {
        form.elements.district.focus()
        return showError(form,new Error('Primero selecciona la comuna del departamento.'))
      }
      let geometry
      try {geometry=mode==='csv'?null:drawing.getPlan(data.area || 50)}
      catch(error) {return showError(form,error)}
      const solar=await editSolarSite({district,solar:site,geometry,multi:mode!=='single',canRemove:preview.some(u=>u.solar)})
      if(solar===undefined)return
      site=solar
      siteDistrict=district
      for(const row of preview)row.solar=site
      form.querySelector('.error').hidden=true
      render()
      main.querySelector('[data-site]').focus({preventScroll:true})
    }
    if(mode==='csv')form.querySelector('#next').onclick=()=>{
      if(!csvRows.length)form.elements.csv.click()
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
    for(const area of form.querySelectorAll('.plan-tools,.drop')){
      if(area.matches('.plan-tools'))area.onclick=e=>{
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
      if (input.type!=='file') return
      const chosen=input.files[0]
      if (!chosen || saving) return
      saving=true
      const next=form.querySelector('#next')
      form.querySelector('.error').hidden=true
      next.disabled=true
      try {
        if (input.name==='csv') {
          csvRows=[];csvTitle=''
          previousRows=undefined
          if (chosen.size>1_000_000) throw new Error('Carga un CSV de hasta 1 MB.')
          const text=await chosen.text()
          if (text.includes('\ufffd')) throw new Error('Guarda el archivo en formato UTF-8.')
          csvRows=readCSV(text)
          csvTitle=chosen.name+' · '+unitCount(csvRows.length)
        } else {
          const replacing=!!sample
          await attach(chosen)
          if(replacing)render()
        }
      } catch (error) { showError(form,error) }
      finally {
        saving=false
        input.value=''
        if (input.name==='csv') {
          form.querySelector('.drop strong').textContent=csvTitle || 'Seleccionar o arrastrar un CSV'
          form.querySelector('[data-action=remove-csv]').hidden=!csvTitle
        }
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
        if (current) {
          const change={type:'update',id:current.id,project:data.project.trim() || 'Departamento',...proposed()[0]}
          if(site!==current.solar)change.solar=site
          if(file!==undefined || drawing.dirty || current.geometry && Number(String(data.area).replace(',','.'))!==current.area)
            change.geometry=drawing.getPlan(data.area)
          const {units:[updated]}=await api(change)
          current=updated
          site=updated.solar
          data={...data,...updated}
          await persistPlan(updated)
          if(event.submitter?.matches('.save-open'))return location.assign(href(updated))
          drawing.read(thumbnail?await raster(thumbnail):null,updated.area,updated.geometry)
          originalFields=undefined
          render()
          notice('Cambios guardados')
        } else {
          const district=validDistrict.get(clean(data.district))
          if(siteDistrict && district!==siteDistrict && (site || preview.some(row=>row.solar)))
            throw new Error('Cambiaste la comuna. Actualiza o quita la orientación solar.')
          const raw=proposed()
          const snapshot=JSON.stringify(raw)
          // Volver para corregir el nombre o la comuna mantiene las ediciones por fila.
          const rows=previousRows===snapshot?preview:raw.map(row=>({...row,solar:site}))
          preview=(await api(payload('preview',rows))).units
          previousRows=snapshot
          review()
          const title=main.querySelector('h1')
          title.tabIndex=-1
          title.focus({preventScroll:true})
          window.scrollTo(0,0)
        }
      } catch (error) {showError(form,error)}
      finally {saving=false;next.disabled=false}
    }
    draw()
    planActions()
  }
  async function persistPlan(unit) {
    if (mode==='csv' || file===undefined) return
    await savePlan(unit.id,file)
    attached=!!file
    file=undefined
  }
  function review() {
    drawing.unmount()
    const prior=main.querySelector('.review')
    const previousScroll=prior?.querySelector('.unit-results')?.scrollTop || 0
    const removed=prior?.removed
    const unit=preview[0]
    const singleUnit=preview.length===1
    const area=preview.reduce((total,u)=>total+u.area,0)
    const layouts=Map.groupBy(preview,u=>u.layout)
    const saveLabel=singleUnit?unit.geometry?'Guardar y abrir en 3D':'Guardar unidad':'Guardar '+unitCount(preview.length)
    const view=mode!=='csv' && thumbnail?button('plan','Ver plano adjunto','plan'):''
    const extra=unit.geometry?
      (singleUnit?'Verifica las medidas y conexiones antes de comprar.':'El plano se aplica a todo el grupo.') :
      (singleUnit?view?'El adjunto se guardará como imagen, sin trazado 3D.':'':note)
    const details=singleUnit?
      [['Piso',unit.floor],['Superficie útil',formatArea(unit.area)],['Dormitorios',unit.bedrooms || 'Estudio'],['Baños',unit.bathrooms]]:
      [['Pisos',unique(preview,'floor').size],['Unidades',preview.length.toLocaleString('es-CL')],['Superficie útil total',formatArea(area)]]
    if(singleUnit && unit.layout!==autoLayout(unit.bedrooms,unit.bathrooms))details.push(['Tipología',esc(unit.layout)])
    main.innerHTML=`<section class="review ${singleUnit?'property-card':'lot-review'}">
      ${singleUnit?reviewPlan(unit):''}
      <div class="property-summary">
        ${button('back','Volver a los datos','arrow','back')}
        ${progress(2)}
        <h1>${esc(unit.project)}${singleUnit?' '+esc(unit.unit):''}</h1>
        <p class="unit-location">${glyph('pin')}${esc(unit.district)}</p>
        <dl>${details.map(([name,value])=>`<div><dt>${name}</dt><dd>${value}</dd></div>`).join('')}</dl>
        ${singleUnit?solarButton(unit.solar):''}
        ${singleUnit?`<div class="row">${button('edit:0','Editar unidad','edit')}${view}</div>`:`
          <details class="layout-counts"${layouts.size<5?' open':''}>
            <summary>${count(layouts.size,'tipología')}${icon('chevron')}</summary>
            <dl>${[...layouts].map(([name,group])=>`<div><dt>${esc(name)}</dt><dd>${unitCount(group.length)}</dd></div>`).join('')}</dl>
          </details>`}
        ${singleUnit?'':view}
        ${errorBox}
        <div class="confirm">${extra?'<p class="note">'+extra+'</p>':''}
          ${button('save',saveLabel,unit.geometry?'arrow':'check','primary')}</div>
      </div>
      ${singleUnit?'':'<div class="review-list"></div>'}
    </section>`
    const stage=main.querySelector('.review')
    if(singleUnit)stage.querySelector('[data-site]').onclick=async()=>{
      if(saving)return
      const solar=await editSolarSite({unit})
      if(solar===undefined)return
      unit.solar=solar
      site=solar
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
    bindFields(form,all.districts)
    bindLayout(form)
    form.querySelector('[aria-label="Cerrar"]').onclick=()=>dialog.close()
    form.querySelector('[data-site]').onclick=async()=>{
      const value=await editSolarSite({district:preview[index].district,solar,geometry:preview[index].geometry})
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
      const rows=preview.map(u=>column(u)?{
        ...u,...(changed.repeat?dimensions(changed):{}),...(changed.repeatSolar && solar?{solar}:{})
      }:u)
      rows[index]={...changed,solar}
      const submit=form.querySelector('[type="submit"]')
      submit.disabled=true
      try {
        const validated=await api(payload('preview',rows))
        if (!dialog.open) return
        preview=validated.units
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
      ;({units}=await api(payload('create')))
    } catch (error) {
      showError(main,error)
      controls.forEach(control=>control.disabled=false)
      return
    } finally {saving=false}
    let problem=''
    try {
      if(mode!=='csv' && thumbnail && units.length>1) {
        const {saveImage}=await import('./unit-plan.js')
        await saveImage(units.map(u=>u.id),thumbnail)
      } else await persistPlan(units[0])
    }
    catch {problem='Unidad guardada. El plano no pudo guardarse. Puedes adjuntarlo en la ficha.'}
    if(!problem && units.length===1 && units[0].geometry) {
      location.replace(href(units[0]))
      return
    }
    const saved=[...all.units,...units]
    main.onclick=null
    document.removeEventListener('click',checkExit)
    history.replaceState(null,'',returnPath(units[0],bulk))
    portfolio(main,saved,units)
    window.scrollTo(0,0)
    main.querySelector('.saved-units a,.property-summary .open')?.focus({preventScroll:true})
    if(problem || !bulk)notice(problem || 'Unidad guardada')
  }
  main.onclick=async event=>{
    const target=event.target.closest('[data-action]')
    if (!target || saving) return
    const [action,index]=target.dataset.action.split(':')
    if (action==='mode' && mode!==index) {
      draw()
      mode=index
      render()
      main.querySelector('.segments [aria-pressed=true]').focus({preventScroll:true})
    }
    if (action==='plan') {
      if (thumbnail) viewPlan(thumbnail)
      else if (!await openPlan(current.id)) notice('No se encontró el plano en este navegador.')
    }
    if (action==='example') await example()
    if (action==='remove-csv') {
      csvRows=[]
      csvTitle=''
      previousRows=undefined
      render()
      main.querySelector('[name=csv]').focus()
    }
    if (action==='remove-plan') {
      file=null
      thumbnail=undefined
      drawing.reset()
      if(sample){revertSample();render()}
      else draw()
      main.querySelector('[name=drawing]')?.focus({preventScroll:true})
    }
    if (action==='back') {
      render()
      main.querySelector('h1').setAttribute('tabindex','-1')
      main.querySelector('h1').focus({preventScroll:true})
      window.scrollTo(0,0)
    }
    if (action==='edit') editRow(Number(index))
    if (action==='omit' && preview.length>1) {preview.splice(Number(index),1);review()}
    if (action==='save') await save()
  }
  render()
  if(params.get('ejemplo')==='1')await example()
}

async function start() {
  const header=document.querySelector('.site-header')
  header.insertAdjacentHTML('beforebegin','<div class="site-scene" aria-hidden="true">'+libraryCover().image+'</div>')
  const main=document.querySelector('main')
  const params=new URLSearchParams(location.search)
  // Los enlaces antiguos conducen a la tarea original sin separar el inventario.
  if(params.has('perfil') || params.has('rol')){
    const entry=entries.find(item=>item.role===params.get('rol'))
    if(entry && !['nuevo','unidad','ampliar','proyecto'].some(key=>params.has(key)))params.set('nuevo',entry.name)
    params.delete('perfil')
    params.delete('rol')
    history.replaceState(null,'',location.pathname+(params.size?'?'+params:'')+location.hash)
  }
  try {
    const all=await api()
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
if (typeof document!=='undefined') start()
