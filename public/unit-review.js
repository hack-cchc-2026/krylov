import {esc,icon} from './ui.js'

const fold=s=>String(s).normalize('NFD').replace(/\p{Mark}/gu,'').trim().toLowerCase()
const names=new Intl.Collator('es-CL',{numeric:true})
const perPage=24

// Los filtros afectan solo la vista. El orden del CSV y los índices de edición
// y guardado siguen siendo los del lote de origen.
export function unitBrowser(host,units,{render,groupKey,selected,prior,searchIcon,onChange}){
  const groups=groupKey?Map.groupBy(units,groupKey):null
  const projects=groups?.size>1
  const field=(key,label,options='')=>`<select data-filter="${key}" aria-label="Filtrar por ${label}">${options}</select>`
  const namesakes=projects?Map.groupBy([...groups.values()],([u])=>fold(u.project)):null
  const options=projects?[...groups].map(([key,[u]])=>{
    const district=namesakes.get(fold(u.project)).length>1?' · '+esc(u.district):''
    return `<option value="${esc(key)}">${esc(u.project)}${district}</option>`
  }).join(''):''
  host.innerHTML=`<div class="filters">
    <div class="filter-search">${searchIcon}<input type="search" aria-label="Buscar unidades" autocomplete="off" placeholder="Buscar unidad"></div>
    ${projects?field('project','edificio','<option value="">Todos los edificios</option>'+options):''}
    ${field('floor','piso')}${field('layout','tipología')}
  </div>
  <div class="unit-navigation">
    <span aria-live="polite" role="status"></span>
    <button type="button" class="clear-match" hidden>${icon('close')}Limpiar filtros</button>
    <div class="unit-pages" hidden>
      <button type="button" aria-label="Página anterior">${icon('chevron')}</button>
      <button type="button" aria-label="Página siguiente">${icon('chevron')}</button>
    </div>
  </div>
  <div class="unit-results"${groups?' id="groups"':''}></div>`
  const search=host.querySelector('input')
  const project=host.querySelector('[data-filter=project]')
  const floor=host.querySelector('[data-filter=floor]')
  const layout=host.querySelector('[data-filter=layout]')
  const pages=host.querySelector('.unit-pages')
  const [previous,next]=pages.querySelectorAll('button')
  const clear=host.querySelector('.clear-match')
  const count=host.querySelector('[role=status]')
  const results=host.querySelector('.unit-results')
  let offset=prior?.offset || 0
  let highlight=prior?.highlight
  if(project && selected)project.value=groupKey(selected)
  search.value=prior?.term || ''
  function choices(control,rows,label,value){
    const key=control.dataset.filter
    const values=[...new Set(rows.map(u=>u[key]))].sort((a,b)=>key==='floor'?a-b:names.compare(a,b))
    control.innerHTML=`<option value="">${label}</option>`+values.map(v=>
      `<option value="${esc(v)}">${key==='floor'?'Piso ':''}${esc(v)}</option>`).join('')
    control.value=values.some(v=>String(v)===value)?value:''
    control.hidden=values.length<2
    if(control.hidden)control.value=''
  }
  let subset
  function select(filters={}){
    subset=project?.value?groups.get(project.value):units
    choices(floor,subset,groups?'Todos los pisos':'Pisos',filters.floor)
    choices(layout,subset,'Tipologías',filters.layout)
  }
  function show(){
    const terms=fold(search.value).split(/\s+/)
    const matches=subset.filter(u=>{
      if(floor.value && Number(floor.value)!==u.floor || layout.value && layout.value!==u.layout)return false
      const item=fold([u.unit,u.project,u.district,u.layout].join(' '))
      return terms.every(t=>item.includes(t))
    })
    const n=matches.length
    if(highlight) {
      offset=Math.max(0,Math.floor(matches.findIndex(u=>u.id===highlight)/perPage)*perPage)
      highlight=undefined
    }
    offset=Math.min(offset,Math.max(0,Math.floor((n-1)/perPage)*perPage))
    const end=Math.min(offset+perPage,n)
    pages.hidden=n<=perPage
    previous.disabled=offset===0
    next.disabled=end===n
    clear.hidden=!(search.value || project?.value || floor.value || layout.value)
    const total=n.toLocaleString('es-CL')+(n===1?' unidad':' unidades')
    count.textContent=!pages.hidden?(offset+1)+'–'+end+' de '+total:
      !groups && n<units.length?n+' de '+units.length.toLocaleString('es-CL')+' unidades':total
    host.filters={term:search.value,layout:layout.value,floor:floor.value,offset}
    results.innerHTML=n?render(matches.slice(offset,end),matches):'<p class="no-results">No encontramos unidades con estos filtros.</p>'
    results.scrollTop=0
    onChange?.(subset,host.filters)
  }
  host.querySelector('.filters').oninput=event=>{
    offset=0
    if(event.target===project)select()
    show()
  }
  clear.onclick=()=>{
    search.value=''
    if(project)project.value=''
    offset=0
    select()
    show()
    search.focus({preventScroll:true})
  }
  function move(direction){
    offset+=direction*perPage
    show()
    const focus=direction<0 && !previous.disabled || next.disabled?previous:next
    focus.focus({preventScroll:true})
  }
  previous.onclick=()=>move(-1)
  next.onclick=()=>move(1)
  select(prior)
  show()
}

// Los muros son los ya validados y centrados en el origen por el servidor.
export function reviewPlan(unit){
  if(!unit.geometry)return `<figure class="unit-illustration"><img src="/atelier/portada/furnished.webp" alt="Planta amoblada de Olivo 604">
    <figcaption>${icon('plan')}Planta de referencia · Olivo 604</figcaption></figure>`
  const {width:w,depth:d,walls,scale}=unit.geometry
  const span=Math.max(w,d),margin=span*.1+.22
  const meters=n=>n.toLocaleString('es-CL',{minimumFractionDigits:2,maximumFractionDigits:2})
  // Las cotas corresponden al marco completo del trazado, en metros.
  const dimension=(size,offset,angle)=>{
    if(size<span*.3)return ''
    const edge=size/2,gap=span*.1,tick=span*.015
    return `<g transform="rotate(${angle}) translate(0,${offset/2+margin*.6})">
      <path d="M ${-edge} 0 H ${-gap} M ${gap} 0 H ${edge} M ${-edge} ${-tick} V ${tick} M ${edge} ${-tick} V ${tick}" stroke="currentColor" stroke-width="${span*.003}"/>
      <text text-anchor="middle" y="${span*.014}" font-size="${span*.041}" fill="currentColor" font-weight="650">${meters(size)} m</text>
    </g>`
  }
  const description=scale==='area'?'Escala estimada por superficie':'Escala ajustada por ancho'
  const size=Math.min(w,d)<span*.3?meters(w)+' × '+meters(d)+' m · ':''
  return `<figure class="unit-illustration plan-ready">
    <svg viewBox="${-w/2-margin*.4} ${-d/2-margin*.4} ${w+margin*1.4} ${d+margin*1.4}" aria-label="Planta de la unidad ${esc(unit.unit)}, ${meters(w)} por ${meters(d)} metros" role="img">
      ${dimension(w,d,0)}${dimension(d,w,-90)}
      <g fill="none" stroke="currentColor" stroke-linecap="square">${walls.map(({x1,x2,z1,z2,thickness})=>
        `<line x1="${x1}" x2="${x2}" y1="${z1}" y2="${z2}" stroke-width="${thickness}"/>`).join('')}</g>
    </svg>
    <figcaption>${icon('plan')}${size}${description}</figcaption></figure>`
}
