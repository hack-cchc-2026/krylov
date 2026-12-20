import {connectHeader} from './site-header.js'
import {esc,icon,money,pilotId,tourId} from './ui.js'
import {marketStyles} from './styles.js'
import {salesIntent,storeBrief} from './design-brief.js'

const main=document.querySelector('main')
const createDialog=document.querySelector('#new-sale')
const detail=document.querySelector('#sales-detail')
const confirmation=document.querySelector('#delete-sale')
const message=document.querySelector('#message')
const params=new URLSearchParams(location.search)
const zone='America/Santiago'
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:zone}).format(new Date())
const stamp=value=>new Intl.DateTimeFormat('es-CL',{timeZone:zone,day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(value)).replaceAll('.','')
const day=value=>new Intl.DateTimeFormat('es-CL',{timeZone:zone,day:'numeric',month:'short',year:'numeric'}).format(new Date(value+'T12:00Z')).replaceAll('.','')
const stage={draft:'Borrador',open:'Propuesta guardada',followup:'En seguimiento',reserved:'Reserva registrada',lost:'Descartada'}
const fold=s=>s.toLowerCase().normalize('NFD').replace(/\p{Mark}/gu,'').trim()
const heading=(id,label,title)=>`<div class="dialog-top"><div><p class="eyebrow">${esc(label)}</p><h2 id="${id}">${esc(title)}</h2></div>
  <button type="button" class="close" data-close aria-label="Cerrar">${icon('close')}</button></div>`
const fieldSelect=options=>`<span class="select">${options}${icon('chevron')}</span>`
const createButton=`<button class="primary" data-new-sale>${icon('plus')}Nueva propuesta</button>`
// Mismo agrupamiento que «Mis proyectos»: nombre normalizado y comuna.
const groupKey=u=>[fold(String(u.project ?? '')),u.district].join('/')
const validId=id=>/^[A-Z0-9]{8}$/.test(id ?? '')
// `proyecto` identifica el edificio con cualquiera de sus unidades. Nunca
// elige por el comprador la unidad de la que proviene el identificador.
const anchor=validId(params.get('proyecto'))?params.get('proyecto'):''
let units,sales,selected='',filter='',search='',timer,building=null,missing=false
const byId=new Map()
async function api(path,action){
  const response=await fetch('/api/'+path,action?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(action)}:{cache:'no-store'})
  if(!response.headers.get('content-type')?.includes('application/json'))throw Error('No se pudo abrir la sala de ventas.')
  const data=await response.json()
  if(!response.ok)throw Object.assign(new Error(data.error || 'No se pudo guardar. Vuelve a intentarlo.'),{status:response.status})
  return data
}
function notice(text){
  clearTimeout(timer)
  message.textContent=text
  timer=setTimeout(()=>message.textContent='',4500)
}
function locationFor(sale){
  const query=new URLSearchParams()
  if(building)query.set('proyecto',building.anchor)
  if(selected)query.set('unidad',selected)
  if(sale)query.set('propuesta',sale.id)
  history.replaceState(null,'',location.pathname+(query.size?'?'+query:''))
  connectHeader()
}
// Desde un edificio el visor vuelve a la lista de ese edificio con los
// identificadores de la sesión. Los enlaces por unidad y la lista global se conservan.
function designUrl(id){
  const view=new URL('/?s='+encodeURIComponent(id)+'&vista=planta',location.origin)
  if(building)view.searchParams.set('desde','edificio')
  else if(!selected)view.searchParams.set('desde','propuestas')
  return view
}
const winner=id=>sales.find(s=>s.unitId===id && s.status==='reserved')
function firstAvailable(){
  const booked=new Set(sales.filter(s=>s.status==='reserved').map(s=>s.unitId))
  return units.find(u=>!booked.has(u.id))
}
function unitOptions(id,creating=false){
  const booked=new Set(sales.filter(s=>s.status==='reserved').map(s=>s.unitId))
  return units.map(u=>{
    const reserved=booked.has(u.id)
    return `<option value="${u.id}" ${u.id===id?'selected':''} ${creating && reserved?'disabled':''}>${esc(u.label)} · ${esc(u.district)}${reserved?' · Reservada':''}</option>`
  }).join('')
}
function picker(){
  const all=building?'Todos los departamentos':'Todas las unidades'
  return fieldSelect(`<select id="unit-filter" aria-label="Filtrar por unidad"><option value="">${all}</option>${unitOptions(selected)}</select>`)
}
function title(){
  if(!building)return '<div><p class="eyebrow">Sala de ventas</p><h1>Propuestas</h1></div>'
  return `<div class="building-title"><p class="eyebrow">Propuestas</p><h1>${esc(building.name)}</h1>
    <p class="building-place">${esc(building.district)} · ${units.length===1?'1 departamento':units.length.toLocaleString('es-CL')+' departamentos'}</p></div>`
}
// Una referencia inválida no abre la sala de otro edificio por defecto.
function lost(){
  document.title='Propuestas · HABITA'
  main.innerHTML=`<section class="empty"><p>No encontramos ese edificio. Puede que se haya eliminado.</p>
    <p><a href="/unidades.html">Volver a Mis proyectos ${icon('arrow')}</a></p></section>`
}
// Mismo encuadre del departamento de muestra en dos estilos. Nunca se
// presenta una imagen de ejemplo como si fuera una visita registrada.
function comparison(){
  return `<figure class="sample">
    <img src="/atelier/portada/pilot-natural.webp" alt="Propuesta Natural para Olivo 604">
    <img src="/atelier/portada/swap-olive.webp" alt="Otra propuesta para la misma unidad">
    <span class="seam" aria-hidden="true"><i>${icon('chevron')}${icon('chevron')}</i></span>
    <input aria-label="Comparar dos propuestas para Olivo 604" type="range" min="0" max="100" value="49">
    <figcaption>Olivo 604 · Ejemplo</figcaption>
  </figure>`
}
function welcome(){
  const ready=units.length>0
  main.innerHTML=`<section class="welcome">
    <div class="intro">
      <p class="eyebrow">Sala de ventas</p>
      <h1>${ready?'Una unidad.<br>Varios compradores.':'Empieza con<br>tu proyecto.'}</h1>
      <p>${ready?'Guarda un diseño y un presupuesto por comprador. Programa el próximo contacto y registra quién reservó la unidad.':'Carga una unidad o los pisos de un proyecto. Después podrás diseñar con cada comprador y seguir sus propuestas.'}</p>
      ${ready?`${picker()}<div class="actions">${createButton}</div>`:
        `<div class="actions"><a class="primary" href="/unidades.html?nuevo=proyecto">Cargar proyecto ${icon('arrow')}</a></div>`}
    </div>${comparison()}
  </section>`
  const sample=main.querySelector('.sample')
  sample.querySelector('input').oninput=e=>sample.style.setProperty('--cut',e.target.value+'%')
}
function render(){
  if(missing)return lost()
  if(!sales.length && !building){
    welcome()
    return
  }
  if(building)document.title='Propuestas · '+building.name+' · HABITA'
  const scoped=sales.filter(s=>!selected || s.unitId===selected)
  const saved=scoped.filter(s=>s.saved).length
  const reserved=scoped.filter(s=>s.status==='reserved').length
  const percent=saved?(reserved/saved).toLocaleString('es-CL',{style:'percent',maximumFractionDigits:1}):'—'
  const current=selected && winner(selected)
  const due=scoped.filter(s=>s.next && s.next<=today()).length
  main.innerHTML=`<section class="book">
    <div class="title-line">
      ${title()}
      <div class="actions">${!current && firstAvailable()?createButton:''}</div>
    </div>
    <div class="scope">
      ${picker()}
      <p class="summary">${saved} guardada${saved===1?'':'s'} <span>·</span> ${reserved} reserva${reserved===1?'':'s'} <span>·</span>
        <strong id="conversion">${percent}</strong> de conversión
        <button class="info" aria-label="Cómo se calcula la conversión" aria-expanded="false" aria-controls="calculation">i</button></p>
    </div>
    <p id="calculation" hidden>Reservas vigentes divididas por propuestas guardadas en la selección de unidades. Los borradores sin diseño quedan fuera.</p>
    ${current?`<button class="won" data-winner="${current.id}">${icon('check')}<span>Reserva registrada para ${esc(current.alias)}</span>${icon('chevron')}</button>`:''}
    <div class="toolbar">
      <label class="search"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
        <input type="search" id="search" placeholder="Buscar comprador o unidad" aria-label="Buscar comprador o unidad" autocomplete="off" value="${esc(search)}"></label>
      ${due?`<button id="due" aria-pressed="${filter==='due'}">${icon('calendar')}Por contactar · ${due}</button>`:''}
      ${fieldSelect(`<select id="stage-filter" aria-label="Filtrar por estado">
        <option value="">Todos los estados</option><option value="due">Por contactar</option>
        ${Object.entries(stage).map(([id,label])=>`<option value="${id}">${label}</option>`).join('')}
      </select>`)}
    </div>
    <div id="results"></div>
  </section>`
  const info=main.querySelector('.info')
  info.onclick=()=>{
    const note=main.querySelector('#calculation')
    note.hidden=!note.hidden
    info.setAttribute('aria-expanded',String(!note.hidden))
  }
  const status=main.querySelector('#stage-filter')
  status.value=filter
  status.onchange=()=>{
    filter=status.value
    main.querySelector('#due')?.setAttribute('aria-pressed',String(filter==='due'))
    results(scoped)
  }
  const follow=main.querySelector('#due')
  if(follow)follow.onclick=()=>{
    status.value=filter==='due'?'':'due'
    status.onchange()
  }
  main.querySelector('#search').oninput=e=>{search=e.target.value;results(scoped)}
  results(scoped)
}
function results(scoped){
  const now=today()
  const query=fold(search)
  const matches=scoped.filter(s=>(!filter || (filter==='due'?s.next && s.next<=now:s.status===filter)) &&
    fold([s.alias,byId.get(s.unitId)?.label,byId.get(s.unitId)?.district].join(' ')).includes(query))
  const urgent=s=>s.next && s.next<=now?s.next:'9999'
  matches.sort((a,b)=>urgent(a).localeCompare(urgent(b)))
  const host=main.querySelector('#results')
  if(!matches.length){
    host.innerHTML=scoped.length?'<p class="empty">Sin coincidencias. <button data-clear>Limpiar filtros</button></p>':
      building && !selected?`<p class="empty">Aún no hay propuestas en este edificio.${firstAvailable()?' Crea la primera con <b>Nueva propuesta</b>.':''}</p>`:
      '<p class="empty">Aún no hay propuestas para este departamento.</p>'
    return
  }
  host.innerHTML=`<div class="columns" aria-hidden="true"><span>Comprador</span><span>Unidad</span><span>Productos</span><span>Estado</span><span>Próximo contacto</span></div>
  ${matches.map(s=>{
    const u=byId.get(s.unitId)
    const style=marketStyles[s.saved?.style]
    const late=s.next && s.next<now
    return `<button class="lead" data-sale="${s.id}">
      <span class="buyer">${style?`<img src="/atelier/thumbs/${s.saved.style}.webp" loading="lazy" alt="">`:`<i>${icon('plan')}</i>`}
        <span><b>${esc(s.alias)}</b><small>${style?style.title+(s.saved.work?' · Con escritorio':''):'Diseño pendiente'}</small></span></span>
      <span class="unit">${esc(u.label)}<small>${esc(u.district)}</small></span>
      <span class="price">${s.saved?money(s.saved.total):'—'}</span>
      <span class="stage ${s.status}">${stage[s.status]}</span>
      <span class="next ${!s.next?'no-date':late?'late':''}">${s.next?(s.next===now?'Hoy':day(s.next))+(late?'<small>Vencido</small>':''):'—'}</span>
      ${icon('chevron')}
    </button>`
  }).join('')}`
}

// El alias se guarda en la sala. Solo el encargo va a la conversación
// de la sesión elegida, sin preferencias en la URL.
function newSale(prefill=''){
  const available=firstAvailable()
  if(!available)return notice('Todas las unidades tienen una reserva vigente.')
  // En un edificio con varios departamentos el ejecutivo elige la unidad.
  // Con uno solo, o con la unidad ya filtrada, se muestra seleccionada.
  const first=selected && !winner(selected)?selected:building && units.length>1?'':available.id
  const choose=first?'':'<option value="" disabled selected>Elige el departamento</option>'
  createDialog.innerHTML=`<form autocomplete="off">
    ${heading('new-title',building?building.name:'Sala de ventas','Nueva propuesta')}
    <label>Departamento${fieldSelect(`<select name="unitId" required>${choose}${unitOptions(first,true)}</select>`)}</label>
    <label>Alias del comprador
      <input autofocus required minlength="2" maxlength="40" name="alias" placeholder="Ej. Visita A" aria-describedby="privacy"></label>
    <p class="hint" id="privacy">Usa un alias sin RUT ni datos de contacto.</p>
    <label>¿Qué necesita? (opcional)<textarea name="brief" rows="3" maxlength="1200" placeholder="Ej. Trabajo desde casa y tengo 2,5 millones para amoblar."></textarea></label>
    <p class="error" role="alert"></p>
    <button type="submit" class="primary">Diseñar en 3D ${icon('arrow')}</button>
  </form>`
  const form=createDialog.querySelector('form')
  const field=form.elements.brief
  field.value=prefill
  // El mismo identificador se reutiliza al reintentar sin cambios. Un
  // segundo envío mientras se crea la propuesta no genera otra.
  let key=crypto.randomUUID(),sending=false
  form.oninput=()=>{if(!sending)key=crypto.randomUUID();form.querySelector('.error').textContent=''}
  form.onsubmit=async e=>{
    e.preventDefault()
    if(sending)return
    sending=true
    const text=field.value.trim()
    const {unitId,alias}=Object.fromEntries(new FormData(form))
    const error=form.querySelector('.error')
    busy(form,true)
    try{
      const {sale}=await api('sales',{type:'create',unitId,alias,requestId:key})
      const view=designUrl(sale.id)
      if(text){
        try{storeBrief(sale.id,text)}catch{
          error.textContent='El borrador quedó guardado. El navegador impidió enviar el texto. Cópialo y abre el diseño desde la sala.'
          await synchronize()
          return
        }
        view.searchParams.set('encargo','1')
      }
      createDialog.close()
      form.dataset.leaving='true'
      location.assign(view)
    }catch(err){
      error.textContent=err.message
      if(err.status===409)await synchronize()
    }finally{
      // Al abrir el visor el formulario queda bloqueado hasta salir de la página.
      if(!form.dataset.leaving){busy(form,false);sending=false}
    }
  }
  createDialog.showModal()
  if(!first)form.elements.unitId.focus()
}
function busy(form,flag){
  for(const field of form.elements)field.disabled=flag
  form.setAttribute('aria-busy',String(flag))
}
function showDetails(s){
  if(!s){
    if(confirmation.open)confirmation.close()
    if(detail.open)detail.close()
    locationFor()
    return notice('Esta propuesta ya no está disponible.')
  }
  const u=byId.get(s.unitId)
  const booking=winner(s.unitId)
  const other=booking && booking.id!==s.id
  const saved=s.saved
  const style=marketStyles[saved?.style]
  const current=s.status==='draft'?'open':s.status
  const protectedReason=[pilotId,tourId].includes(s.id)?'Esta propuesta de ejemplo se usa en la portada y no se puede eliminar.':
    current==='reserved'?'Para eliminar esta propuesta, primero quita la reserva registrada.':''
  const actions={open:saved?'Propuesta guardada':'Borrador',followup:'En seguimiento',reserved:'Reserva registrada',lost:'Descartada'}
  const statusOptions=Object.entries(actions).map(([id,title])=>`<option value="${id}" ${id===current?'selected':''} ${id==='reserved' && (!saved||other)?'disabled':''}>${title}</option>`).join('')
  detail.innerHTML=`<form autocomplete="off">
    ${heading('sale-title',u.label+' · '+u.district,s.alias)}
    <a class="design" data-view-design href="${esc(designUrl(s.id).href)}">
      ${style?`<img src="/atelier/thumbs/${saved.style}.webp" alt="">`:icon('plan')}
      <span>${saved?`<b>${style.title} · ${money(saved.total)}</b><small>Tope ${money(saved.budget)}${saved.work?' · Con escritorio':''}</small><small>Guardada el ${stamp(saved.at)}</small>`:'<b>Diseño sin guardar</b>'}
      <span class="view">${saved?'Abrir':'Continuar'} en 3D ${icon('open')}</span></span>
    </a>
    ${other?'<p class="warning">Ya hay una reserva vigente para esta unidad.</p>':!saved?'<p class="hint">Guarda el diseño en 3D para poder registrar una reserva.</p>':''}
    <label>Estado de la visita${fieldSelect(`<select name="status">${statusOptions}</select>`)}</label>
    <label id="next-field" hidden>Próximo contacto<input type="date" name="next" min="${today()}" value="${s.next}"></label>
    <p class="warning" id="consequence" hidden></p>
    <p class="error" role="alert"></p>
    <button class="primary" type="submit">Guardar seguimiento</button>
    <details><summary>Historial de la visita ${icon('chevron')}</summary>
      <ol>${s.history.slice().reverse().map(e=>`<li><b>${stage[e.status]}</b><time>${stamp(e.at)}</time>
        ${e.next?`<small>Contacto previsto · ${day(e.next)}</small>`:''}
        ${e.saved?`<small>Al reservar · ${marketStyles[e.saved.style].title} · ${money(e.saved.total)} en productos</small>`:''}</li>`).join('')}</ol>
    </details>
    ${protectedReason?`<p class="hint">${protectedReason}</p>`:'<button type="button" class="delete-sale">Eliminar propuesta</button>'}
  </form>`
  const form=detail.querySelector('form')
  const {status,next}=form.elements
  const submit=form.querySelector('[type=submit]')
  const consequence=detail.querySelector('#consequence')
  function adjust(){
    const follow=status.value==='followup'
    next.required=follow
    next.disabled=!follow
    form.querySelector('#next-field').hidden=!follow
    const release=current==='reserved' && status.value!==current
    const reserve=current!=='reserved' && status.value==='reserved'
    consequence.hidden=!release && !reserve && current!=='reserved'
    consequence.textContent=release?'Se quitará la reserva activa de esta unidad. El registro anterior quedará en el historial.':
      reserve?'Registra solo una reserva ya confirmada por la inmobiliaria. HABITA no bloquea la propiedad en otros sistemas.':
      'Registro interno del equipo comercial. Para corregirlo, cambia el estado.'
    submit.innerHTML=(release?'Quitar reserva registrada':reserve?'Registrar reserva':'Guardar seguimiento')+icon('check')
    submit.disabled=status.value===current && (!follow || next.value===s.next)
  }
  status.onchange=next.oninput=adjust
  adjust()
  async function save(change){
    busy(form,true)
    try{
      const {sale,deleted}=await api('sales',{id:s.id,version:s.version,...change})
      ++generation
      sales=sales.filter(row=>row.id!==s.id)
      if(!deleted){
        sales.unshift(sale)
        filter=''
      }
      detail.close()
      locationFor()
      render()
      notice(deleted?'Propuesta eliminada':sale.status==='reserved'?'Reserva registrada para '+u.label:'Seguimiento guardado')
    }catch(err){
      if(err.status===409 || err.status===404){
        await synchronize()
        const latest=sales.find(row=>row.id===s.id)
        if(!latest || err.status===404)return showDetails(null)
        showDetails(latest)
      }
      detail.querySelector('.error').textContent=err.message
    }finally{busy(form,false);adjust()}
  }
  form.onsubmit=e=>{
    e.preventDefault()
    save({type:'update',status:status.value,next:status.value==='followup'?next.value:''})
  }
  const remove=form.querySelector('.delete-sale')
  if(remove)remove.onclick=()=>{
    confirmation.querySelector('#delete-buyer').textContent=s.alias+' · '+u.label
    confirmation.returnValue='cancel'
    confirmation.onclose=()=>{
      if(confirmation.returnValue==='delete' && form.isConnected)save({type:'delete'})
    }
    confirmation.showModal()
  }
  locationFor(s)
  if(!detail.open)detail.showModal()
}
for(const dialog of [detail,createDialog]){
  dialog.onclick=e=>{if(e.target.closest('[data-close]'))dialog.close()}
  dialog.oncancel=e=>{if(dialog.querySelector('form[aria-busy=true]'))e.preventDefault()}
  dialog.onclose=()=>{if(!detail.open && !createDialog.open)locationFor()}
}
main.onclick=event=>{
  const control=event.target.closest('button')
  if(!control)return
  if(control.hasAttribute('data-new-sale'))newSale()
  if(control.hasAttribute('data-clear')){filter=search='';render()}
  if(control.dataset.sale || control.dataset.winner)showDetails(sales.find(s=>s.id===(control.dataset.sale||control.dataset.winner)))
}
main.onchange=event=>{
  if(event.target.id!=='unit-filter')return
  selected=event.target.value
  search=filter=''
  locationFor()
  render()
  main.querySelector('#unit-filter')?.focus({preventScroll:true})
}
let generation=0
async function synchronize(initial=false){
  const sequence=++generation
  try{
    // El índice omite el proyecto. Para un edificio se leen las fichas visibles.
    const [plans,data]=await Promise.all([anchor?api('properties').then(r=>r.units):api('properties/index'),api('sales')])
    if(generation!==sequence)return
    let rows=plans
    if(anchor){
      const origin=plans.find(u=>u.id===anchor)
      missing=!origin
      building=origin?{anchor,key:groupKey(origin),name:origin.project,district:origin.district}:null
      rows=origin?plans.filter(u=>groupKey(u)===building.key):[]
    }
    units=rows.map(({id,label,district,unit,role})=>({id,label,district,unit,role}))
      .sort((a,b)=>a.label.localeCompare(b.label,'es-CL',{numeric:true}))
    byId.clear()
    for(const u of units)byId.set(u.id,u)
    sales=data.sales.filter(s=>byId.has(s.unitId))
    if(initial){
      const id=params.get('unidad')
      if(byId.has(id))selected=id
      else if(id)notice('No encontramos esa unidad. Revisa las disponibles.')
      let saved=null
      try{
        saved=sessionStorage.getItem('habita.saved')
        sessionStorage.removeItem('habita.saved')
      }catch{}
      if(saved && building)notice(saved)
    }
    render()
    if(initial){
      const sale=sales.find(s=>s.id===params.get('propuesta'))
      if(params.has('propuesta') && (!sale || (params.has('unidad') && sale.unitId!==selected))){
        notice(building?'No encontramos esa propuesta en este edificio.':'No encontramos esa propuesta en la unidad.')
        locationFor()
      }
      else if(sale)showDetails(sale)
      else if(selected && params.get('nueva')==='1'){
        locationFor()
        if(winner(selected))notice('Esta unidad ya tiene una reserva registrada.')
        else newSale(salesIntent(selected))
      }
    }
  }catch{
    if(!units)main.innerHTML='<p class="empty">No pudimos abrir la sala de ventas. <a href="">Reintentar</a></p>'
    else notice('No pudimos actualizar los datos. Vuelve a cargar la sala.')
  }finally{main.removeAttribute('aria-busy')}
}
window.addEventListener('pageshow',e=>{
  if(e.persisted){
    if(createDialog.open)createDialog.close()
    const current=detail.open && new URLSearchParams(location.search).get('propuesta')
    synchronize().then(()=>{
      if(current && detail.open)showDetails(sales.find(s=>s.id===current))
    })
  }
})
document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='visible' && units && !detail.open && !createDialog.open)synchronize()
})
synchronize(true)
