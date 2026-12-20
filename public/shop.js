import { spaces } from './room-space.js'
import { canUseInDesign } from './host/products.js'
import { btn, day, icon, money, delta, product, esc } from './ui.js'

const close = btn('home','','close','round','Volver al departamento')
const time = new Intl.DateTimeFormat('es-CL',{timeZone:'America/Santiago',dateStyle:'short',timeStyle:'short'})
const link = (url,label) => `<a href="${esc(url)}" class="source-link" target="_blank" rel="noopener noreferrer">${esc(label)} ${icon('open')}</a>`
const priorities={style:'Estilo y cercanía',near:'Cercanía y estilo',price:'Menor precio'}
const normalize=word=>word.toLowerCase().trim().normalize('NFD').replace(/\p{Mark}/gu,'')

// Se conserva un control de búsqueda y un datalist nativo como respaldo.
// Al montar la vista, el filtro acepta comunas con y sin tildes.
function bindDistrict(container) {
  const input=container.querySelector('input')
  const names=Array.from(container.querySelector('datalist').options,o=>o.value)
  const panel=container.querySelector('[role=listbox]')
  const trigger=container.querySelector('button')
  input.removeAttribute('list')
  let selected=-1
  const close=()=>{
    panel.hidden=true
    input.setAttribute('aria-expanded','false')
    input.removeAttribute('aria-activedescendant')
    selected=-1
  }
  const highlight=item=>{
    const options=panel.children
    options[selected]?.setAttribute('aria-selected','false')
    selected=item
    options[item].setAttribute('aria-selected','true')
    input.setAttribute('aria-activedescendant',options[item].id)
    options[item].scrollIntoView({block:'nearest'})
  }
  const choose=item=>{
    input.value=panel.children[item].textContent
    input.focus({preventScroll:true})
    input.dispatchEvent(new Event('input',{bubbles:true}))
    input.setSelectionRange(input.value.length,input.value.length)
    close()
  }
  function search(all=false) {
    const value=normalize(input.value)
    const matches=all?names:names.filter(n=>normalize(n).includes(value))
      .sort((a,b)=>Number(normalize(b).startsWith(value))-Number(normalize(a).startsWith(value)))
    close()
    if(!matches.length || (!all && matches.length===1 && normalize(matches[0])===value))return
    panel.innerHTML=matches.map((name,i)=>'<div id="district-'+i+'" role="option" aria-selected="false">'+esc(name)+'</div>').join('')
    const frame=container.closest('.brief-options').getBoundingClientRect()
    const rect=container.getBoundingClientRect()
    const roomBelow=frame.bottom-rect.bottom
    const roomAbove=rect.top-frame.top
    const above=roomBelow<190 && roomAbove>roomBelow
    panel.classList.toggle('above',above)
    panel.style.maxHeight=Math.max(54,Math.min(188,(above?roomAbove:roomBelow)-11))+'px'
    panel.hidden=false
    input.setAttribute('aria-expanded','true')
    panel.scrollTop=0
    if(all && names.includes(input.value))highlight(names.indexOf(input.value))
  }
  trigger.onpointerdown=e=>e.preventDefault()
  trigger.onclick=()=>{
    input.focus({preventScroll:true})
    if(panel.hidden)search(true)
    else close()
  }
  input.oninput=()=>search()
  input.onblur=()=>{
    const match=names.find(n=>normalize(n)===normalize(input.value))
    if(match)input.value=match
    close()
  }
  input.onkeydown=e=>{
    if(e.isComposing)return
    const key=e.key
    if(key==='ArrowDown' || key==='ArrowUp'){
      e.preventDefault()
      e.stopPropagation()
      if(panel.hidden)search(true)
      const n=panel.children.length
      if(n)highlight(selected<0?(key==='ArrowDown'?0:n-1):(selected+(key==='ArrowDown'?1:n-1))%n)
    } else if(!panel.hidden && (key==='Escape' || key==='Enter')){
      e.preventDefault()
      e.stopPropagation()
      if(key==='Escape')close()
      else choose(Math.max(0,selected))
    }
  }
  panel.onpointerdown=e=>e.preventDefault()
  panel.onclick=e=>{
    if(e.target.matches('[role=option]'))choose(Array.from(panel.children).indexOf(e.target))
  }
}

if(typeof customElements!=='undefined')customElements.define('delivery-district',class extends HTMLElement {
  connectedCallback() { bindDistrict(this) }
})

// Las selecciones se identifican por dormitorio. Se pueden volver a
// delegar al distribuidor sin perder el resto de la propuesta.
function roomFurniture(s,data) {
  const plan=s.unit?.geometry
  if(!plan || !s.placements?.some(p=>p.id))return ''
  const {rooms,primary}=spaces(plan)
  const beds=rooms.filter(room=>room.type==='bedroom' || room.type==='studio')
    .sort((a,b)=>Number(b===rooms[primary])-Number(a===rooms[primary]) || a.id.localeCompare(b.id))
  const models=s.catalog.filter(item=>item.kind==='bed').sort((a,b)=>b.width-a.width || b.depth-a.depth)
  const twin=models.find(m=>m.planSize && m.width<=100)
  const options=beds.map((room,index)=>{
    const id=room.id+':bed:0',selected=data.twins?.includes(room.id)?'twins':data.bedChoices?.[id]
    const active=s.placements.find(p=>p.id===id)
    const current=active && models.find(m=>m.sku===(active.sku ?? s.settings.choices.bed))
    const title=room.type==='studio'?'Estudio':index?'Dormitorio '+(index+1):'Dormitorio principal'
    const cards=models.map(m=>`<option value="${esc(m.sku)}" ${m.sku===selected?'selected':''}>${m.width} × ${m.depth} cm · ${esc(m.name.replace('Cama Europea ',''))} · ${money(m.price)}</option>`).join('')
    return `<div class="bed-row"><label>${title}<span class="brief-control">
      <select data-bed-id="${esc(id)}" ${data.locks.includes('bed')?'disabled':''}>
        <option value="">Automática${current && !selected?' · '+current.width+' × '+current.depth+' cm':''}</option>${cards}
        ${twin?`<option value="twins" ${selected==='twins'?'selected':''}>Dos camas gemelas · ${twin.width} × ${twin.depth} cm · ${money(2*twin.price)}</option>`:''}
      </select>${icon('chevron')}</span></label>
      ${active?`<button type="button" data-action="moveFurniture" data-index="${s.placements.indexOf(active)}" aria-label="Mover cama · ${title}">${icon('orbit')}</button>`:''}</div>`
  }).join('')
  const dining=rooms.some(r=>['living','dining','studio'].includes(r.type))
  const kitchen=rooms.some(r=>['living','kitchen','studio'].includes(r.type))
  if(!options && !dining && !kitchen)return ''
  return `<details class="room-furniture"><summary>Muebles y cocina por recinto</summary>
    ${options}
    ${dining?`<label>Comedor<span class="brief-control"><select name="seats" ${data.locks.includes('dining')?'disabled':''}>
      ${[2,4,6].map(n=>`<option value="${n}" ${n===(data.seats??2)?'selected':''}>Hasta ${n} puestos</option>`).join('')}
    </select>${icon('chevron')}</span></label>`:''}
    ${kitchen?`<label>Cocina<span class="brief-control"><select name="kitchenShape">
      <option value="linear">Lineal</option>
      <option value="l" ${data.kitchenShape==='l'?'selected':''}>En L</option>
      <option value="island" ${data.kitchenShape==='island'?'selected':''}>Con isla</option>
    </select>${icon('chevron')}</span></label><small>La cubierta es referencial y queda fuera del precio.</small>`:''}
    <label>Mobiliario<span class="brief-control"><select name="compact">
      <option value="false">Según el estilo</option>
      <option value="true" ${data.compact?'selected':''}>Preferir modelos compactos</option>
    </select>${icon('chevron')}</span></label>
  </details>`
}
export function preferences(s,data) {
  const options=Object.entries(priorities).map(([key,title])=>
    '<option value="'+key+'" '+(data.priority===key?'selected':'')+'>'+title+'</option>').join('')
  return `<div class="fields commerce">
    <delivery-district>
      <label for="district">Comuna de entrega</label>
      <div class="brief-control">
        <input id="district" name="district" type="search" required role="combobox" aria-autocomplete="list" aria-expanded="false"
          aria-controls="district-options" autocomplete="off" list="destinations" value="${esc(data.district)}" placeholder="Comuna">
        <button type="button" tabindex="-1" aria-label="Ver comunas">${icon('chevron')}</button>
      </div>
      <datalist id="destinations">${s.districts.map(d=>`<option value="${esc(d)}"></option>`).join('')}</datalist>
      <div id="district-options" role="listbox" aria-label="Comunas" hidden></div>
    </delivery-district>
    <label>Priorizar<span class="brief-control"><select name="priority">${options}</select>${icon('chevron')}</span></label>
  </div>${roomFurniture(s,data)}`
}
// Piezas externas, directas y propias (state.quote.externalLines, de la tienda de Clemente).
// Sin ese campo todo vale cero y las pantallas quedan igual que antes.
// Los servicios se suman una sola vez: los de las tiendas vienen de los costos preparados y los
// de las piezas externas, de su propia línea. Los gastos directos son del comprador y van aparte.
export function externalSummary(q) {
  const rows=q.externalLines ?? []
  const known=row=>[row.unitClp===null?null:row.unitClp*row.qty,row.deliveryClp,row.assemblyClp]
  let external=0,direct=0,pending=0
  for(const row of rows) {
    if(row.mode==='owned')continue
    const parts=known(row)
    const open=parts.some(n=>n===null || n===undefined) || row.mode==='external' && row.status!=='confirmed'
    const sum=parts.reduce((n,v)=>n+(v ?? 0),0)
    if(row.mode==='direct')direct+=sum
    else {external+=sum;if(open)pending++}
  }
  return {external,direct,pending,any:rows.some(r=>r.mode!=='owned')}
}
// «Total verificado» solo cuando no queda ningún precio, stock ni costo por confirmar.
export const priceState=(q,complete=true)=>!q.unverified && complete && q.lines.every(l=>l.status==='listed') && !externalSummary(q).pending
  ?'Total verificado':q.unverified?'Precios de referencia':'Precio provisional'
export function marketCost(draft) {
  const {quote:q}=draft
  const oldest = Math.min(...q.lines.map(l=>Date.parse(product(draft,l.sku).checkedAt)))
  const confirmed = q.lines.length>0 && !q.unverified && q.lines.every(l=>l.status==='listed')
  return `<div aria-live="polite">
    <div class="installation">${icon('layers')} ${q.units} productos <b>${q.schedule.length} vendedores</b></div>
    ${draft.missing?.length?'<a class="danger" href="/unidades.html?unidad='+esc(draft.unit?.id || draft.id)+'" target="_top">Revisar muros y medidas</a>':''}
    <div class="sum"><span>Subtotal</span><strong>${money(q.total)}</strong></div>
    <small>Despacho y montaje por cotizar</small>
    ${q.feasible?'':`<small class="danger">${esc(q.reasons[0])}</small>`}
    <button type="button" class="check-price" data-action="refresh">
    ${icon('undo')}${confirmed?'Precios del '+time.format(oldest):'Precios de referencia · Actualizar'}</button>
    </div>${btn('start',(draft.sale?'Guardar propuesta':q.feasible?'Crear propuesta':'Revisar propuesta')+icon('arrow'),'','primary')}`
}
// El carrito de invitado es temporal. Solo cuentan las tarifas guardadas por vendedor.
export function orderFees(orders) {
  const saved=orders.map(group=>group.costs).filter(Boolean)
  return {
    delivery:saved.reduce((sum,c)=>sum+c.delivery,0),
    assembly:saved.reduce((sum,c)=>sum+c.assembly,0),
    pending:orders.length-saved.length,
    ready:orders.length>0 && saved.length===orders.length,
  }
}
export function marketDock(s) {
  const {quote:q,settings:p,prepared}=s
  const {ready:complete,delivery,assembly}=orderFees(prepared?.orders ?? q.schedule)
  const total = complete ? q.total+delivery+assembly : q.total
  const extras=externalSummary(q)
  return `<section class="intro quote">
    <div class="unit-name"><strong>${esc(s.unit?.label || 'Olivo 604')}</strong><small>${q.units} productos · ${p.district}${s.unit?.geometry?' · Plano propio':s.unit?' · Planta referencial':''}</small></div>
    <div class="all-in"><small>${complete?'Con servicios':'Solo productos'} · ${priceState(q,complete)}</small><h1>${money(total+extras.external)}</h1></div>
    ${extras.direct?`<div class="install"><small>Gastos directos</small><b>${money(extras.direct)}</b></div>`:''}
    <div class="install"><small>Fecha objetivo</small><b>${day(p.deadline)}</b></div>
    <span class="balance ${!q.feasible?'danger':''}">${!q.feasible?esc(q.reasons[0]):complete?'Costos ingresados por el usuario':'Despacho y montaje por cotizar'}</span>
    ${prepared?btn('print','Guardar PDF','save','change'):btn('edit','Personalizar','tune','change')}
    ${btn(q.feasible?'review':'resolve',(prepared?'Ver pedidos':q.feasible?'Pedidos':'Ver soluciones')+icon('arrow'),'','primary')}
  </section>`
}
export function sourceLine(item) {
  const seller = item.seller===item.supplier ? item.supplier : item.seller+' en '+item.supplier
  return link(item.url,seller)
}
function deliveredPrice(rate,original) {
  const label=rate.status==='onTime'?'Stock verificado':rate.status==='early'?'Antes de las llaves':'Fuera de plazo'
  const difference=original && original.date===rate.date && original.delivered!==rate.delivered
    ? ' · '+delta(rate.delivered-original.delivered)+' vs. original' : ''
  return `<div class="product-delivery${rate.status==='onTime'?'':' danger'}" aria-live="polite">
    <div><b>${label} · ${day(rate.date)}</b><b>${money(rate.delivered)}</b></div>
    <small>Incluye ${money(rate.cost)} de despacho${difference}</small>
  </div>`
}
export function marketDetail(s,kind,option,after,rates,fromQuote=false,sku=s.settings.choices[kind]) {
  const line=s.quote.lines.find(l=>l.sku===sku && l.kind===kind)
  if(!line)return `<div class="row">${btn('review','Cotización','chevron','quote-back')}${close}</div>
    <p>Esta pieza ya no está en la propuesta.</p>`
  const {qty}=line
  const alternatives=sku===s.settings.choices[kind]?s.alternatives[kind] ?? []:[]
  const alternative=alternatives.find(a=>a.sku===option)
  if(!alternative) {
    option=''
    after=false
  }
  const locked = s.settings.locks.includes(kind)
  const item = product(s,after?option:sku)
  const choices = alternatives.map(a=>{
    const p=product(s,a.sku)
    return `<button type="button" data-action="compare:${p.sku}" class="line ${p.sku===option?'selected':''}">
      <span>${esc(p.name)}<small>${esc(p.finish)} · ${p.width.toLocaleString('es-CL')} cm</small>
      <small>${p.status==='listed'?esc(p.local.text):p.status==='excluded'?'Excluido':p.status==='sold'?'Agotado en línea':'Precio de referencia'}</small></span>
      <b>${money(p.price)}</b></button>`
  }).join('')
  const reference=item.availability==='listed'?'Precio de referencia':esc(item.error || 'Precio de referencia')
  const text = {sold:esc(item.error || 'Sin disponibilidad web'),excluded:'Fuera de tu propuesta en '+esc(s.settings.district),unknown:reference,listed:'Disponible en línea'}[item.status]
  const checked=Date.parse(item.checkedAt)
  const original = product(s,sku)
  const rate=rates?.get(item.sku)
  const status = canUseInDesign(item)?'':'danger'
  const url = item.image
  const units=qty+(qty>1?' unidades':' unidad')
  const header=fromQuote?btn('review','Cotización · '+units,'chevron','quote-back','Volver a la cotización'):
    `<small class="kicker">${esc(s.unit?.label || 'Olivo 604')} · ${units}</small>`
  return `<div class="row">${header}${close}</div>
    <h2 class="product-title">${esc(item.name)}</h2>
    <div class="product-shop">
      ${url?`<a class="product-thumb" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">${icon(kind==='tv'?'console':kind)}<img alt="" referrerpolicy="no-referrer" src="${esc(url)}"></a>`:''}
      <div><b>${money(item.price)}${qty>1?' c/u':''}</b>
      <small>${esc(item.finish)}</small>
      <small>${[item.width,item.depth,item.height].map(n=>n.toLocaleString('es-CL')).join(' × ')} cm</small>
      ${sourceLine(item)}</div>
    </div>
    <p class="${status}">${s.prepared?'Precio al preparar':text}${Number.isFinite(checked)?' · '+time.format(checked):''}</p>
    <small>SKU ${esc(item.sku)} · 3D referencial</small>
    ${rate && rate.subtotal===item.price*qty ? deliveredPrice(rate,after && rates.get(sku)) :
      `${link(item.local.source,[item.local.text,item.local.address].filter(Boolean).join(' · '))}
      <small>Confirmar unidades y entrega para ${esc(s.settings.district)}.</small>`}
    ${s.prepared ? btn('review','Ver pedidos','layers','primary wide') : `
      ${option?`<div class="switch">
        ${btn('before','Original','',after?'':'active')}${btn('after','Alternativa','',after?'active':'')}</div>`:''}
      ${after?`<p>${delta(alternative.total-s.quote.total)} · Productos ${money(alternative.total)}</p>
        ${!alternative.feasible?`<small class="danger">${esc(alternative.reasons[0])}</small>`:''}
        ${btn('accept','Aceptar cambio','check','primary wide','',locked||!canUseInDesign(item)||!alternative.feasible)}`:''}
      ${!after||locked?btn('lock',locked?'Liberar selección':'Conservar esta pieza','lock','soft wide'):''}
      ${original.status==='excluded' ? btn('restore:'+sku,'Volver a incluir '+esc(original.name),'undo','wide')
        : !after && !locked ? `<div class="exclude-piece" data-qty="${qty}">
          ${btn('exclude:'+esc(sku),'Excluir de mi propuesta','minus','wide')}
          <small>Solo en esta propuesta. El inventario de la tienda se mantiene.</small>
        </div>` : ''}
      ${kind==='console'?btn('pick:tv','Ver televisor','console','wide'):''}
      ${!locked && s.discoveryKinds?.includes(kind)?btn('catalog:'+kind,'Buscar en tiendas'+icon('arrow'),'tune','open-catalog'):''}
      <h3>Otras opciones</h3>${choices}
      ${fromQuote?'':btn('review','Ver cotización','layers','soft wide')}
    `}`
}
export function marketIssue(s) {
  const plan=s.savings
  // Sin una sugerencia de compra vigente aún se puede comparar en 3D.
  const replacement=!plan && s.quote.lines.find(({kind,sku,status})=>
    (status==='excluded' || status==='sold') && s.settings.choices[kind]===sku &&
    !s.settings.locks.includes(kind) && s.alternatives[kind]?.some(a=>a.feasible && canUseInDesign(product(s,a.sku))))
  return `<div class="row"><small class="kicker">Revisión de productos</small>${close}</div>
    <h2>Ajustar propuesta</h2><p>${esc(s.quote.reasons.join(' '))}</p>
    ${s.quote.lines.filter(l=>l.status==='excluded').map(l=>btn('restore:'+l.sku,'Volver a incluir '+esc(product(s,l.sku).name),'undo','wide')).join('')}
    ${plan?`<h3>${money(plan.total)} en productos</h3>
      ${Object.entries(plan.choices).map(([kind,sku])=>`<p>${esc(product(s,s.settings.choices[kind]).name)} → <b>${esc(product(s,sku).name)}</b></p>`).join('')}
      ${btn('save','Aplicar cambios','check','primary wide')}`:s.missing?.length?
      '<p>El subtotal incluye piezas todavía sin ubicar. La compra queda bloqueada.</p><a href="/unidades.html?unidad='+esc(s.unit?.id || s.id)+'" target="_top">Revisar mi plano</a>':
      replacement ? btn('pick:'+replacement.kind,'Comparar alternativas','compare','primary wide') :
      '<p>Revisa el tope o las piezas protegidas.</p>'}
    ${btn('edit','Personalizar','tune','soft wide')}${btn('review','Ver todos los productos','layers','wide')}`
}
export const marketFacts=`<details><summary>Qué incluye la propuesta</summary>
  <p>Productos a precios publicados. Cada vendedor confirma stock para la comuna, despacho, armado y fecha.</p>
  <p>El 3D aproxima los modelos a escala. La decoración, ropa de cama y lámparas son referenciales. Revisa cada foto y terminación en la tienda.</p>
  <p>Al cambiar estilo, comuna o prioridad se vuelven a elegir los productos sin protección. La cercanía considera tiendas y puntos de retiro. Las distancias son en línea recta entre municipios.</p>
</details>`
