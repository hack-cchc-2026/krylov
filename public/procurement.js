import { btn, day, esc, icon, money, product, ref } from './ui.js'
import { externalSummary, priceState } from './shop.js'

const stamp = new Intl.DateTimeFormat('es-CL', {
  timeZone: 'America/Santiago', dateStyle: 'short', timeStyle: 'short',
})
const orders = (s) => s.prepared?.orders ?? s.quote.schedule
const seller = (g) => g.seller || g.supplier
const marketplace = (g) => seller(g).toLowerCase() !== g.supplier.toLowerCase()
const lineFor = (s, code) => s.quote.lines.find(line => line.sku === code)

const itemCount=n=>n===1?'1 producto':n+' productos'
const thumbnail=sku=>`<img class="piece-thumb" src="/atelier/piezas/${encodeURIComponent(sku)}.webp" alt="" width="54" height="48" decoding="async">`
const clock=new Intl.DateTimeFormat('es-CL',{timeZone:'America/Santiago',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
const localDate=new Intl.DateTimeFormat('es-CL',{timeZone:'America/Santiago',day:'numeric',month:'short'})
const dateKey=new Intl.DateTimeFormat('es-CL',{timeZone:'America/Santiago'})
function checkedAt(date,prepared){
  if(dateKey.format(date)===dateKey.format(new Date()))
    return (prepared?'Preparado a las ':'Precios de las ')+clock.format(date)
  return (prepared?'Preparado el ':'Precios del ')+localDate.format(date)
}

// Las fichas y las ubicaciones provienen del catálogo del servidor.
function link(url, label, title) {
  if (!/^https:\/\//.test(url)) return label
  return `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(title)}">${label} ${icon('open')}</a>`
}

// El resumen identifica los precios de referencia. Reservar los avisos
// individuales para faltantes y problemas concretos de la tienda.
const referencePrice=item=>item.status==='unknown' && item.availability==='listed'
function orderLine(s, sku, sidebar) {
  const item = product(s, sku)
  const { qty, subtotal, status, error } = lineFor(s, sku)
  const warning = !referencePrice(item) && (error || {sold:'Sin disponibilidad',unknown:'Por verificar',excluded:'Excluido'}[status])
  const action = status === 'excluded' ? 'restore' : 'exclude'
  const label = status === 'excluded' ? 'Restaurar' : 'Excluir'
  return `<li class="order-item" data-sku="${esc(sku)}">
    ${sidebar?icon(item.kind === 'tv' ? 'console' : item.kind):thumbnail(sku)}
    <div>
      ${link(item.url, esc(item.name), 'Ver ' + item.name + ', SKU ' + sku + ', en ' + item.supplier + ' en otra pestaña')}
      <small>${esc(item.finish)}</small>
      <small><span class="line-sku">SKU ${esc(sku)} · </span>${qty} × ${money(item.price)}</small>
      ${warning ? `<small class="order-warning">${esc(warning)}</small>` : ''}
    </div>
    <div class="order-cost"><b>${money(subtotal)}</b>
      ${s.prepared ? '' : sidebar ? btn(action+':'+sku, label, '', 'omit-item', label+' '+esc(item.name)+' para '+esc(s.settings.district))
        : btn(item.kind==='bed' && s.placements?.some(p=>p.sku===sku) ? 'pickBed:'+esc(sku) : 'pick:' + esc(item.kind), 'Cambiar', '', 'line-edit', 'Cambiar ' + esc(item.name))}
    </div>
  </li>`
}

const tracking = {
  Electrolux:'https://www.electrolux.cl/seguimiento-pedido',
  Mademsa:'https://www.tiendamademsa.cl/seguimiento-pedido',
  Sodimac:'https://www.sodimac.cl/sodimac-cl/content/estado-pedido',
  'Rosen Chile':'https://www.rosen.cl/seguimiento-de-mi-compra',
  'IKEA Chile':'https://www.ikea.com/cl/es/customer-service/gestiona-y-revisa-el-estado-de-tu-pedido-pubdf1343d0/',
}

function registration(g, i) {
  if (g.reference) return `<div class="order-saved"><span>N.º ingresado <b>${esc(g.reference)}</b></span>
    ${tracking[g.supplier]?link(tracking[g.supplier],'Seguimiento','Consultar en '+g.supplier):''}</div>`
  return `<form data-order="${i}" class="order-code">
    <label class="order-number"><span>N.º de pedido en tienda</span>
    <input name="reference" aria-label="Número de pedido de ${esc(seller(g))}" placeholder="Código del comprobante"
      autocomplete="off" required maxlength="60" minlength="4" pattern="[A-Za-z0-9._\\-]{4,60}"
      title="De 4 a 60 letras, números, puntos, guiones o guiones bajos"></label>
    <button type="submit">Registrar</button>
  </form>`
}

function costLine({delivery, assembly}) {
  return `<small>Costos ingresados · Despacho ${money(delivery)} · Armado ${money(assembly)}</small>`
}

// Solo se permiten pesos enteros. Una coma decimal o un signo menos
// nunca se descartan silenciosamente al pegar una tarifa.
export function serviceAmount(text) {
  const digits=text.trim().replace(/^\$\s*/,'')
  if(!/^(?:\d{1,10}|\d{1,3}(?:\.\d{3}){1,3})$/.test(digits))return null
  const amount=Number(digits.replaceAll('.',''))
  return amount<1e10?amount:null
}
export function updateServices(form,field) {
  const [delivery,assembly]=[form.elements.delivery,form.elements.assembly].map(el=>serviceAmount(el.value))
  const value=serviceAmount(field.value)
  field.setCustomValidity(field.value && value===null?'Ingresa pesos enteros, por ejemplo 19.990.':'')
  const total=form.querySelector('output')
  total.textContent=delivery===null || assembly===null?'Por completar':money(Number(form.dataset.subtotal)+delivery+assembly)
}
function serviceCosts({costs, subtotal}, i) {
  const field = (name, label) => `<label>${label}
    <span class="order-currency"><span aria-hidden="true">$</span>
    <input name="${name}" inputmode="numeric" required autocomplete="off" placeholder="Sin monto"
      title="Monto en pesos chilenos" value="${costs?costs[name].toLocaleString('es-CL'):''}"></span></label>`
  return `${costs ? `<div class="order-services">
      ${costLine(costs)}
      <div class="order-heading"><span>Con servicios</span><strong>${money(subtotal+costs.delivery+costs.assembly)}</strong></div>
    </div>` : ''}
    <details class="order-fees">
      <summary>${costs ? 'Editar' : 'Agregar'} costos de la tienda</summary>
      <form data-costs="${i}" data-subtotal="${subtotal}">
        <div class="fields">${field('delivery','Despacho')}${field('assembly','Armado')}</div>
        <small>Ingresa $0 si el servicio es gratis o no corresponde.</small>
        <div class="order-heading">Total de la tienda <output>${costs?money(subtotal+costs.delivery+costs.assembly):'Por completar'}</output></div>
        <button type="submit" class="soft wide">Guardar costos</button>
      </form>
    </details>`
}

function breakdown(s, sidebar) {
  return orders(s).map((group, i) => {
    const { local, supplier, skus, subtotal } = group
    const source = [local.text, local.address].filter(Boolean).join(' · ')
    const body= `<div class="order-place">${link(local.source, esc(source), 'Ver referencia de ' + source)}</div>
      <ul>${skus.map(sku => orderLine(s, sku, sidebar)).join('')}</ul>
      ${s.prepared ? serviceCosts(group, i) : ''}
      ${s.prepared || sidebar && s.quote.feasible ? btn('copyRequest:' + i, 'Copiar solicitud', 'layers', 'order-copy',
        'Copiar solicitud para ' + esc(seller(group))) : ''}
      ${s.prepared ? registration(group, i) : ''}
    `
    const name=esc(seller(group)),store=marketplace(group) ? `<small>En ${esc(supplier)}</small>` : ''
    if(sidebar)return `<section class="order-group" data-seller="${name}">
      <div class="order-heading"><h3>${name}${store}</h3><strong><small>Subtotal</small>${money(subtotal)}</strong></div>${body}
    </section>`
    const count=skus.reduce((sum,sku)=>sum+lineFor(s,sku).qty,0)
    const cover=skus.find(sku=>['sofa','bed','fridge','washer'].includes(product(s,sku).kind)) || skus[0]
    return `<details class="order-group" data-seller="${name}">
      <summary>${thumbnail(cover)}<span class="store-name">${name}<small>${itemCount(count)}${marketplace(group)?' · '+esc(supplier):''}</small></span>
        <strong>${money(subtotal)}</strong>${icon('chevron')}</summary>
      <div class="store-detail">${body}</div>
    </details>`
  }).join('')
}

// Una misma caída de red o un catálogo antiguo pueden afectar a muchas
// fichas. Agrupar las causas y dejar el detalle junto a cada producto.
function pendingPrices(s) {
  const pending=s.quote.lines.filter(l=>l.status==='unknown' && !referencePrice(product(s,l.sku)))
  const groups=Object.groupBy(pending,l=>l.error || 'Ficha sin verificar')
  return Object.entries(groups).map(([reason,lines])=>{
    const physical=reason==='Solo en tienda física'
    const label=lines.length===1?product(s,lines[0].sku).name:lines.length+' productos'
    const action=physical?'Cambia o excluye el producto para continuar.':
      reason==='Sin conexión con la tienda'?'Pulsa Actualizar para reintentar.':'Actualiza los precios o revisa las alternativas.'
    return `<p role="status" class="order-warning">${esc(label)} · ${esc(reason)}. ${action}</p>`
  }).join('')
}

function summary(s,sidebar=false) {
  const { quote: q, prepared, settings } = s
  const verified = prepared ? new Date(prepared.at) :
    new Date(Math.min(...q.lines.map(({ sku }) => Date.parse(product(s, sku).checkedAt))))
  const count = orders(s).length
  const saved = orders(s).filter(g => g.reference).length
  const fees = prepared ? orders(s).map(g => g.costs).filter(Boolean) : []
  const pending = count - fees.length
  const delivery = fees.reduce((sum,c) => sum + c.delivery, 0)
  const assembly = fees.reduce((sum,c) => sum + c.assembly, 0)
  const ready=fees.length && !pending
  const extras=externalSummary(q)
  const dated=Number.isFinite(verified.getTime())
  const refresh=prepared || !q.lines.length?'':btn('refresh','Actualizar','refresh','exact','Actualizar precios y disponibilidad')
  const top=sidebar ? `<div class="order-heading"><span>Total de la propuesta<small>${q.units} productos · Sin servicios</small></span><strong>${money(q.total)}</strong></div>` :
    `<div class="quote-value"><div><span>Subtotal de productos</span><strong>${money(q.total)}</strong></div>
      <div class="quote-time">${dated?`<time title="${stamp.format(verified)}">${checkedAt(verified,prepared)}</time>`:''}${refresh}</div></div>`
  return `<div class="order-summary">
    ${top}
    ${ready ? `${costLine({delivery, assembly})}
      <div class="order-heading order-total"><span>Total con servicios</span><strong>${money(q.total+delivery+assembly+extras.external)}</strong></div>` : ''}
    <small class="price-state">${priceState(q,ready)}</small>
    ${extras.any?`<div class="order-heading"><span>Piezas externas<small>Incluidas en el total, con su despacho y armado</small></span><strong>${extras.pending?'Por confirmar':money(extras.external)}</strong></div>`:''}
    ${extras.direct?`<div class="order-heading"><span>Gastos directos<small>Los paga el comprador, aparte del total</small></span><strong>${money(extras.direct)}</strong></div>`:''}
    ${sidebar?`<small>${esc(settings.district)} · Fecha objetivo ${day(settings.deadline)}</small>
    <small>${prepared?'Verifica stock y entrega en cada tienda.':'Stock en destino y despacho por confirmar.'}</small>
    <div class="order-date">${dated?`<small>${prepared ? 'Preparados' : 'Precios consultados'} · ${stamp.format(verified)}</small>`:''}${refresh}</div>`:
    `<small class="quote-scope">${itemCount(q.units)} · ${count===1?'1 vendedor':count+' vendedores'}${ready?'':' · Sin despacho ni armado'}</small>
    <small class="printed">${esc(settings.district)} · Fecha objetivo ${day(settings.deadline)} · Stock y entrega por verificar</small>`}
    ${fees.length && pending ? `<small>Faltan los costos de ${pending === 1 ? '1 vendedor' : pending+' vendedores'}.</small>` : ''}
    ${!q.feasible ? `<p role="status" class="order-warning">${esc(q.reasons.join(' '))}</p>` : ''}
    ${s.notice?.startsWith('Cambió el precio') ? `<p role="status" class="order-warning">${esc(s.notice)}</p>` : ''}
    ${q.unverified ? pendingPrices(s) : ''}
    ${!prepared && s.excluded.length ? `<details class="omitted"><summary>Excluidos en ${esc(settings.district)} · ${s.excluded.length}</summary>
      ${s.excluded.map(code => btn('restore:'+code, 'Volver a incluir '+esc(product(s,code).name), 'undo')).join('')}</details>` : ''}
    ${prepared ? `<p>${saved ? saved + ' de ' + count + ' pedidos con número registrado.' : 'Registra el número de cada pedido después de comprar.'}</p>` : ''}
  </div>`
}

function deliveryPanel(s) {
  return `<div class="logistics" data-delivery="${s.version}">
    <details class="route-box">
      <summary>${icon('truck')}<span>Verificar stock y despacho<small>${esc(s.settings.district)} · Fecha objetivo ${day(s.settings.deadline)}</small></span>${icon('chevron')}</summary>
    </details>
  </div>`
}

export function ordersPanel(s) {
  const { prepared, configured, quote } = s
  const actions = prepared
    ? (orders(s).some(group => group.reference) ? '' : btn('reopen', 'Volver a editar', 'edit')) +
      btn('print', 'Guardar PDF', 'save', 'primary')
    : btn('prepare','<span>Preparar pedidos</span><small>Sin compra ni reserva</small>'+icon('arrow'),'', 'primary wide', '', !configured || !quote.lines.length || !quote.feasible)
  const heading=prepared?'Pedidos preparados':'Cotización'
  const unit=s.unit?.label || 'Olivo 604'
  return `<div class="row order-top">
      <h2 id="quote-title">${heading}</h2>
      <span title="${esc(ref(s))}">${esc(unit)}</span>
      ${btn('home', '', 'close', 'round', 'Cerrar y volver a la unidad')}
    </div>
    <div class="order-scroll" tabindex="0" role="region" aria-labelledby="quote-title" data-phase="${prepared?'prepared':'draft'}">
    <div class="printed">HABITA · ${esc(ref(s))} · ${esc(unit)} · Precios en CLP</div>
    ${s.unit?`<details class="order-plan"><summary>Piso ${esc(s.unit.floor)} · ${s.unit.geometry?'Plano adjunto':'Planta de referencia'}</summary>
      ${s.unit.geometry?(s.unit.geometry.scale==='area'?'Escala estimada por superficie. ':'Escala según ancho ingresado. '):'Se usa Olivo 604 como referencia. '}
      Confirma medidas, accesos y conexiones antes de comprar.</details>`:''}
    ${summary(s)}
    ${s.omitted?.length?'<p class="order-plan">Queda fuera de la propuesta · '+esc(s.omitted.join(', '))+'.</p>':''}
    ${s.configured && !prepared?btn('catalog','Buscar alternativas en 12 tiendas'+icon('arrow'),'tune','open-catalog'):''}
    ${s.configured && orders(s).length && !orders(s).some(o=>o.reference)?deliveryPanel(s):''}
    ${prepared?.orders.some(o=>!o.reference) ? '<section class="store-carts" data-carts></section>' : ''}
    ${breakdown(s, false)}
    </div>
    <div class="order-actions${prepared ? ' ready' : ''}">${actions}</div>`

}

export function ordersSidebar(s, paired) {
  const selector=s.configured?`<div class="vendor-tools">
    <label>Vendedor<select name="seller">
      <option value="">Todos (${orders(s).length})</option>
      ${orders(s).map(g=>`<option value="${esc(seller(g))}">${esc(seller(g))}</option>`).join('')}
    </select></label>
    ${s.prepared?'':'<small>Si una pieza no llega, pulsa «Excluir». El comprador podrá elegir un reemplazo.</small>'}
  </div>`:''
  return `<section class="vendor order-sidebar">
    <header>
      <div class="role">${icon('truck')} Proveedores</div>
      ${paired ? btn('exitSupplier', '', 'close', 'round', 'Volver al comprador') : ''}
    </header>
    <div class="reference">${esc(s.unit?.label || 'Olivo 604')} <small>${esc(ref(s))}</small></div>
    ${s.configured
      ? `<h2>${s.prepared ? 'Pedidos preparados' : 'Revisar oferta'}</h2>${summary(s,true)}${selector}${breakdown(s, true)}`
      : `<div class="waiting">${icon('layers')}<h2>En espera de la propuesta</h2>
         <p>Cuando el comprador elija el equipamiento, verás los productos de cada vendedor.</p></div>`}
    ${paired ? '' : `<a href="/?s=${encodeURIComponent(s.id)}" target="_blank" rel="noopener">Abrir vista del comprador ${icon('open')}</a>`}
  </section>`
}

// No incluimos el identificador de sesión, datos personales ni el presupuesto.
export function copyRequest(s, index) {
  const g = orders(s)[index]
  const lines = g.skus.map(code => {
    const item = product(s, code)
    const { qty, subtotal } = lineFor(s, code)
    return `${qty} × ${item.name} · ${item.finish} · SKU ${code}
${money(item.price)} c/u · ${money(subtotal)} CLP
${item.url}`
  })
  return [
    'Solicitud de cotización para ' + seller(g) + (marketplace(g) ? ' en ' + g.supplier : ''),
    `Hola, quisiera confirmar precio y disponibilidad de estos productos para ${s.settings.district}.`,
    ...lines,
    `El subtotal de referencia de los productos es ${money(g.subtotal)} CLP.`,
    `La fecha objetivo es el ${day(s.settings.deadline, true)}. ¿Podrían confirmar la fecha de entrega y cotizar por separado despacho y montaje?`,
    'Gracias.',
  ].join('\n\n')
}
