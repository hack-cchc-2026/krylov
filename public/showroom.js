import { btn, day, esc, icon, money, ref, salesEnabled } from './ui.js'
import { marketCost, marketDock } from './shop.js'
import { marketStyles, styles } from './styles.js'

function swatches({palette:[base,accent,detail]}) {
  return base+' 0 34%,'+accent+' 34% 67%,'+detail+' 67%'
}

function catalogue(selected) {
  return `<div class="samples catalogue" role="group" aria-label="Estilo de muebles">${Object.entries(marketStyles)
    .map(([key, style])=>`<button type="button" data-action="sample:${key}" aria-pressed="${key===selected}" title="${style.description}">
      <span style="--tones:${swatches(style)};background-image:url('/atelier/thumbs/${key}.webp')"></span>${style.title}</button>`).join('')}</div>`
}

function perspectives(view,furnished) {
  const choice=(key,label,active,symbol)=>`<button type="button" class="${active?'current':''}"
    aria-pressed="${active}" data-action="lens:${key}">${symbol?icon(symbol):''}${label}</button>`
  return `<div class="perspectives">
    <div class="lenses" role="group" aria-label="Punto de vista">
      ${choice('home','Planta',view==='home','plan')}
      ${choice('inside','Interior 3D',view==='inside','orbit')}
    </div>
    <div class="lenses" role="group" aria-label="Mostrar muebles">
      ${choice('vacant','Sin muebles',!furnished)}
      ${choice('furnished','Amoblado',furnished)}
    </div>
  </div>`
}

// El plano pertenece a la unidad. Cada visita comercial conserva su propio
// diseño, historial y enlace de regreso, sin añadir el alias al visor.
export function salesHref({unit,sale,id}) {
  return '/ventas.html?unidad='+encodeURIComponent(unit.id)+(sale?'&propuesta='+encodeURIComponent(id):'')
}
export function viewerExit(state,short=false) {
  if(salesEnabled && state.sale)return {href:salesHref(state),label:'Volver a ventas'}
  if(state.unit)return {href:'/unidades.html?proyecto='+encodeURIComponent(state.unit.id),label:short?'Ver proyecto':'Volver al proyecto'}
  return {href:'/inicio.html#empezar',label:'Subir plano'}
}

function identity(draft) {
  const {unit,settings,market,sale}=draft
  if (!market) return `<div class="unit"><small class="kicker">Amoblar para arriendo</small>
    <h1>Olivo 604</h1><div class="meta">Ñuñoa <i>·</i> 42,6 m² <i>·</i> 1 dorm. <i>·</i> 1 baño</div></div>`
  const {label,area,bedrooms,bathrooms} = unit ?? {label:'Olivo 604',area:42.6,bedrooms:1,bathrooms:1}
  const back = unit ? '/unidades.html?unidad='+encodeURIComponent(unit.id) : '/inicio.html'
  const exit=viewerExit(draft)
  const title = unit ? 'Editar unidad' : 'Volver a la portada'
  const size = label.length>28 ? 'long' : label.length>13 ? 'medium' : ''
  const plan = [settings.district,area.toLocaleString('es-CL')+' m²',bedrooms ? bedrooms+' dorm.' : 'Estudio',
    bathrooms+' baño'+(bathrooms!==1?'s':'')].map(esc).join(' <i>·</i> ')
  return `<div class="unit property linked ${size}">
    <a class="kicker" href="${exit.href}" target="_top">${icon('layers')}${exit.label}</a>
    <h1 title="${esc(label)}">${sale?esc(label):`<a href="${back}" target="_top" aria-label="${title} · ${esc(label)}">${esc(label)}${unit?icon('edit'):''}</a>`}</h1>
    <div class="meta">${plan}</div>
  </div>`
}

// Las imágenes son referencias de estilo. El modelo y la cotización usan el
// borrador calculado por el servidor, también si se mueve el stock antes de empezar.
export function samples(selected, action = 'sample') {
  return `<div class="samples" role="group" aria-label="Estilo de muebles">${Object.entries(styles).map(([key, style]) =>
    `<button type="button" data-action="${action}:${key}" aria-pressed="${key === selected}">
      <span style="background-image:url('/atelier/${key}.webp')"></span>${style.title}</button>`
  ).join('')}</div>`
}

export function roomsFor(state) {
  const rooms=[['inside','Living'],['living','Comedor'],['kitchen','Cocina'],['bedroom','Dormitorio']]
  if(state.market && !state.unit?.geometry)rooms.push(['bathroom','Baño'])
  return rooms
}
function roomSelector(state,current) {
  const rooms=roomsFor(state)
  return `<div class="visit-room" role="group" aria-label="Recorrer ambientes">
    ${btn('visit:-1','','chevron','','Ambiente anterior')}
    <label><b>${rooms.find(([k])=>k===current)?.[1] || 'Living'}</b>${icon('chevron')}
      <select name="visit-room" aria-label="Elegir ambiente">${rooms.map(([key,label])=>
        `<option value="${key}" ${key===current?'selected':''}>${label}</option>`).join('')}</select>
    </label>
    ${btn('visit:1','','chevron','','Ambiente siguiente')}
  </div>`
}

export function showroom(draft, sample, view, fixed, furnished=true, current='inside') {
  const { quote: q, settings, placements } = draft
  const photo = view === 'photo'
  const limits = { ...settings, ...fixed }
  const missing = !draft.market && q.lines.some(l => draft.stock[l.sku] < l.qty)
  const late = !missing && q.date > limits.deadline && q.total <= limits.budget
  const reason = late ? 'El plazo del cliente es el ' + day(limits.deadline) + '.' : q.reasons[0]
  const date = draft.market || missing ? 'Por confirmar' : day(q.date)
  const controls = draft.market ? [['inside','Volver al 3D','orbit']] :
    [['photo', 'Referencia', 'photo'], ['vacant', 'Sin muebles', 'plan'], ['inside', 'Interior 3D', 'orbit']]
  return `<section class="gallery">
    ${photo ? `<button type="button" class="reference-shot" data-action="lens:inside" aria-label="Explorar el living en 3D">
      <img crossorigin="anonymous" src="/atelier/${sample}.webp" alt="Living ${styles[sample].title}, imagen referencial generada con IA">
    </button>` : ''}
    <div class="gallery-base">
      ${draft.market && view==='inside'?roomSelector(draft,current):''}
      <span>${photo ? 'Imagen referencial · IA' : draft.unit?.geometry ? '3D según tu plano' : draft.unit ? 'Planta de referencia' : view === 'vacant' ? 'Planta 3D' : draft.market ? '3D referencial' : 'Arrastra para mirar'}${draft.unit ? btn('unitPlan','Ver mi plano','plan','original-plan') : ''}</span>
      ${draft.market && !photo ? perspectives(view,furnished) : `<div class="lenses">${controls.map(([key, label, symbol]) =>
        btn('lens:' + key, label, symbol, view === key ? 'current' : '')).join('')}</div>`}
    </div>
  </section>
  <section class="opening intro${draft.market?' showroom-options':''}">
    ${identity(draft)}
    <div class="selection">
      <h2>${draft.market?'Elige un estilo':'Estilo'}</h2>
      ${draft.market?catalogue(sample):samples(sample)}
      ${draft.market?`<div class="brief-actions">
        <button type="button" data-action="edit" class="client">
          ${icon('tune')}<span>Presupuesto y plazo<small>${money(limits.budget)} · ${day(limits.deadline)}</small></span>
        </button>
        ${btn('chat','Conversar','chat','consult')}
      </div>`:`<button type="button" data-action="edit" class="client">
        ${icon('tune')}<span>Requisitos del cliente<small>Hasta ${money(limits.budget)} · ${day(limits.deadline)}</small></span>${icon('chevron')}
      </button>`}
    </div>
    <div class="cost">
      ${draft.market ? marketCost(draft) : `<div aria-live="polite" aria-atomic="true">
        <div class="installation">${icon('calendar')} Instalación <b>${date}</b></div>
        <div class="sum"><span>Total</span><strong>${money(q.total)}</strong></div>
        <small>${placements.length} piezas · Despacho, armado e IVA incluidos</small>
        ${q.feasible ? '' : `<small class="danger">${reason}</small>`}
      </div>
      ${q.feasible || fixed?.budget ? `<label class="toggle keep-offer"><input name="keep" type="checkbox" ${fixed?.budget ? 'checked' : ''}>Fijar monto y fecha como topes</label>` : ''}
      ${btn(late ? 'extendOffer' : 'start', (late ? 'Ampliar plazo al ' + date : q.feasible ? 'Crear propuesta' : 'Ver soluciones') + icon('arrow'), '', 'primary')}`}
    </div>
  </section>`
}

export function dock(s) {
  if (s.market) return marketDock(s)
  const { settings: p, quote: q, approved: a } = s
  const conflict = !a && !q.feasible
  const short = !a && q.lines.some(l => s.stock[l.sku] < l.qty)
  const reason = a ? ref(s) : conflict ? q.reasons[0] :
    q.total === p.budget ? 'Presupuesto exacto' : money(p.budget - q.total) + ' bajo el tope'
  return `<section class="intro quote">
    <div class="unit-name"><strong>Olivo 604</strong><small>${a ? a.orders.length + ' pedidos simulados' : s.placements.length + ' piezas · Ñuñoa'}</small></div>
    <div class="all-in"><small>Total con servicios e IVA</small><h1>${money(q.total)}</h1></div>
    <div class="install"><small>Instalación</small><b>${short ? 'Por confirmar' : day(q.date)}</b></div>
    <span class="balance ${conflict ? 'danger' : ''}">${reason}</span>
    ${!a ? btn('edit', 'Personalizar', 'tune', 'change') : btn('print', 'Guardar PDF', 'save', 'change')}
    ${btn(conflict ? 'resolve' : 'review', (a ? 'Ver pedidos' : conflict ? 'Ver soluciones' : 'Revisar cotización') + icon('arrow'), '', 'primary')}
  </section>`
}
