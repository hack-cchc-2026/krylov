export const salesEnabled=globalThis.document?.documentElement?.hasAttribute('data-sales') ?? false
export const pilotId=globalThis.document?.documentElement?.dataset?.pilot
export const tourId=globalThis.document?.documentElement?.dataset?.tour

const paths = {
  refresh:'M21 4v6h-6M3 20v-6h6M4 9a8.5 8.5 0 0 1 14-3l3 4M20 15a8.5 8.5 0 0 1-14 3l-3-4',
  chat: 'M6 18 3 21V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v7a4 4 0 0 1-4 4H6ZM7 9h10m-10 4h6',
  chevron: 'M9 5l7 7-7 7',
  photo: 'M3 4h18v16H3ZM3 17l6-6 4 4 3-3 5 5M16 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
  calendar: 'M3 5h18v16H3zM7 3v4m10-4v4M3 10h18M8 14h2m3 0h2m-7 3h2',
  split: 'M3 4h18v16H3zM14 4v16',
  compare: 'M12 2v20M8 8l-4 4 4 4m8-8 4 4-4 4',
  sofa: 'M5 12V8q0-3 3-3h8q3 0 3 3v4M6 19v2m12-2v2M2 17v-5a2 2 0 0 1 4 0v2h12v-2a2 2 0 0 1 4 0v5q0 2-2 2H4q-2 0-2-2Z',
  bed: 'M2 18h20v-5H2zM4 13V6h16v7M7 13V10h4v3m2 0V10h4v3M3 18v2m18-2v2',
  night: 'M6 13h12v7H6zM12 13V9m-4 0 2-6h4l2 6H8zm3 7h2',
  dining: 'M2 9a10 4 0 1 0 20 0 10 4 0 1 0-20 0M10 13v7h4v-7',
  chair: 'M6 14 5 4h14l-1 10m-13 0h14v2H5zm2 2-1 5m11-5 1 5',
  console: 'M4 4h16v10H4zM2 17h20v3H2zM12 14v3',
  coffee: 'M3 10a9 3 0 1 0 18 0 9 3 0 1 0-18 0M6 13l-1 5m13-5 1 5',
  rug: 'M4 5h16v14H4zM7 8h10v8H7zM7 5V3m5 2V3m5 2V3M7 19v2m5-2v2m5-2v2',
  fridge: 'M5 2h14v20H5zM5 9h14M8 5v1m0 6v3',
  washer: 'M4 2h16v20H4zM4 7h16M7 4.5h2M7.5 14a4.5 4.5 0 1 0 9 0 4.5 4.5 0 1 0-9 0',
  desk: 'M2 10h20v3H2zM5 13v8m14-8v8M7 10V4h10v6',
  office: 'M7 4h10v7H7zm5 7v3m-6 0h12m-6 0v5m-5 2 5-2 5 2',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  open: 'M5 19 19 5M7 5h12v12',
  close: 'm6 6 12 12M6 18 18 6',
  home: 'm3 10 9-7 9 7v11H3zM9 21v-7h6v7',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  full: 'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6',
  dots: 'M5 12h.2m6.7 0h.2m6.7 0h.2',
  undo: 'm8 4-5 5 5 5M3 9h11a6 6 0 0 1 0 12h-4',
  mic: 'M9 6a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0ZM5 11a7 7 0 0 0 14 0M12 18v4',
  check: 'm4 12 5 5L20 6',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3',
  truck:
    'M2 17V5h12v12H8m-6 0h2m10-9h4l4 5v4h-2m-6 0h2M8 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0m12 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  orbit: 'M7 7c-8 1-7 10 5 10s13-9 3-10M9 14l3 3-3 3m2-17h2v8h-2z',
  link: 'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l2-2',
  layers: 'm2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  edit: 'm4 15 12-12 5 5L9 20l-6 1ZM13 6l5 5',
  clock: 'M12 6v6l4 2m5-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
  save: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  play: 'M7 4l13 8-13 8Z',
  plan: 'M3 3h18v18H3zM10 3v10m0 4v4M3 10h7m6-7v6h5',
  tune: 'M3 7h4m4 0h10M3 17h11m4 0h3M7 4h4v6H7zM14 14h4v6h-4z',
  eye: 'M2 12q10-16 20 0-10 16-20 0M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
}
export const icon = (name) =>
  `<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${name === 'dots' ? 3 : 1.65}" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`
export const btn = (action, label = '', symbol = '', style = '', title = '', disabled = false) =>
  `<button type="button" data-action="${action}" class="${style}" ${title ? 'title="' + title + '" aria-label="' + title + '"' : ''} ${disabled ? 'disabled' : ''}>${symbol ? icon(symbol) : ''}${label}</button>`
export const brand = `<div class="brand"><svg width="30" height="29" viewBox="0 0 31 30" fill="currentColor"><path d="M1 9 6 6v19l-5 3zm8-5L14 1v12l4-2V5l5 3v18l-5-3v-7l-4 2v8l-5 3zm17 6 4 2v17l-4-2z"/></svg>HABITA</div>`
export const money = (value) => '$' + value.toLocaleString('es-CL')
export const delta = (value) =>
  value === 0 ? 'Sin diferencia' : (value > 0 ? '+' : '−') + money(Math.abs(value))
export const day = (value, long = false) =>
  new Intl.DateTimeFormat('es-CL', {
    timeZone: 'UTC',
    weekday: long ? 'long' : 'short',
    day: 'numeric',
    month: long ? 'long' : 'short',
    year: long ? 'numeric' : undefined,
  })
    .format(new Date(value + 'T12:00:00Z'))
    .replaceAll('.', '')
export const ref = (s) => 'HAB-' + s.id + ' · v' + s.version
export const product = (s, sku) => s.catalog.find((i) => i.sku === sku)
export const linkedRepair = (s, kind, sku, index = 0) => {
  const plan = index < 0 ? null : s.repairs?.[index] ?? s.repair ?? s.later
  return sku && plan?.choices[kind] === sku ? plan : null
}
export const shortage = (s, line) => s.market ? ['sold','excluded'].includes(line.status) : !s.approved && s.stock[line.sku] < line.qty
export const esc = (val) =>
  String(val)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
export function schedule(s) {
  const q = s.quote
  return `<div class="timeline">
  <div><b>Entrega de llaves</b><span>${day(s.settings.keys)}</span></div>
  ${q.schedule
    .map(
      (row) => `<div><b>${row.supplier}</b><span>${day(row.date)} · ${row.time}</span>
    <small>${row.skus.map((sku) => product(s, sku).name.split(' ·')[0]).join(', ')}</small></div>`,
    )
    .join('')}
  <div><b>Montaje</b><span>${day(q.date)} · 14:00–18:00</span></div></div><p>${q.driver}</p>`
}
export function orders(s, dispatch = false) {
  const stamp = new Intl.DateTimeFormat('es-CL', { timeZone: 'America/Santiago', dateStyle: 'long', timeStyle: 'short' })
  return `${dispatch ? '' : '<h3>Pedidos recibidos · simulación</h3>'}
    <p>${dispatch ? '' : ref(s) + ' · '}Aprobación del ${stamp.format(new Date(s.approved.at))} (Santiago)</p>${s.approved.orders
    .map(
      (o) => `<article><b>${o.supplier}</b>
    <p>Despacho del ${day(o.date)} · ${o.time}</p>
    ${o.lines.map((l) => `<div class="row"><span>${l.qty} × ${product(s, l.sku).name}</span><small>${l.sku}${dispatch ? ' · ' + money(l.subtotal) : ''}</small></div>`).join('')}
    <div class="row sub"><span>Despacho</span><b>${money(o.fee)}</b></div>
    ${dispatch ? '<div class="row"><b>Productos y despacho</b><b>' + money(o.lines.reduce((sum,l) => sum+l.subtotal, o.fee)) + '</b></div>' : ''}</article>`,
    )
    .join('')}
    <p>Despachos y montaje pendientes. Ningún pago ni pedido real.</p>`
}
export function supplier(s, paired = false) {
  const q = s.quote
  const missing = q.lines.filter(line => shortage(s, line))
  const list = items => items.map(({ sku, qty }) => {
    const p = product(s, sku)
    const left = s.stock[sku]
    const name = p.name.split(' ·')[0]
    return `<article class="supply ${left ? '' : 'sold'}">
      ${icon(p.kind)}<div><b title="${sku} · ${p.name}">${name}</b>
        <small>${p.supplier} · ${left ? left + ' disponibles' : 'Agotado'}${qty > 1 ? ' · pide ' + qty : ''}</small></div>
      ${btn('stock:' + sku, left ? 'Agotar' : 'Reponer', '', left ? 'hot' : 'soft', (left ? 'Agotar ' : 'Reponer ') + name)}
    </article>`
  }).join('')
  const header = `<header>
      <div class="role">${icon('truck')} Proveedores</div>
      <small>Simulación</small>
      ${paired ? btn('exitSupplier', '', 'close', 'round', 'Volver al comprador') : ''}
    </header>`
  const stock = `<details><summary>${s.configured ? 'Otros productos' : 'Consultar inventario'}</summary>
    ${list(s.catalog.filter(p => !s.configured || !q.lines.some(l => l.sku === p.sku)))}</details>`
  const waiting = `<div class="waiting">
    <svg aria-hidden="true" viewBox="0 0 96 90" width="88" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round">
    <path d="M22 32 49 18 76 32 49 46Z" fill="currentColor" fill-opacity=".05"/>
    <path d="m22 32 27 14 27-14v32L49 78 22 64zM49 46v32M63 39 36 25M59 41v10l7-4V37L39 23M30 60l10 5"/>
    <path d="M8 48V25L49 4l40 21v23" stroke-dasharray="3 4" opacity=".65"/></svg>
    <h2>Sin propuesta</h2>
    <p>Crea la propuesta para probar cambios de stock.</p>
    </div>`
  const solutions = missing.length && (s.repairs?.length || s.alternatives[missing[0].kind].filter(a => a.feasible).length)
  const impact = !missing.length
    ? 'Pulsa <b>Agotar</b> para probar un reemplazo.'
    : solutions ? 'El comprador puede revisar ' + (solutions === 1 ? 'una alternativa.' : solutions + ' alternativas.')
      : s.later ? 'El comprador puede ampliar el plazo al ' + day(s.later.date) + ' sin subir el presupuesto.'
        : 'Sin reemplazo dentro del monto y plazo. Repón el producto o espera un ajuste del comprador.'
  const controls = `<div class="inventory">
    <h2>Disponibilidad</h2>
    <p>${impact}</p>
    <div class="signal ${missing.length ? 'conflict' : ''}" role="status">${missing.length
      ? 'Sin stock · ' + missing.map(l => product(s, l.sku).name.split(' ·')[0]).join(', ')
      : 'En revisión · ' + s.placements.length + ' piezas · ' + money(q.total)}</div>
    ${list(q.lines)}
    <h3>Instalación</h3>
    <article class="supply">${icon('clock')}<div><b>${day(q.date)}</b>
      <small>${s.delay ? 'Montaje aplazado' : '14:00–18:00'}</small></div>
        ${btn('delay', s.delay ? 'Restablecer' : 'Atrasar 2 días', '', 'soft')}</article></div>`
  const receipt = s.approved ? `<h2>${s.approved.orders.length} pedidos recibidos</h2>
    <p>Montaje programado para el <b>${day(q.date)}</b>.</p>
    ${orders(s, true)}
    <h3>Agenda del instalador</h3>${schedule(s)}
    <article><b>Montaje · ${s.placements.length} piezas · ${money(q.assembly)}</b>
      <p>Olivo 604 · ${ref(s)}<br>${day(q.date,true)} · 14:00–18:00</p>
      ${q.lines.map(l => `<div class="row"><span>${l.qty} × ${l.sku}</span>
        <small>${['bed','night'].includes(l.kind)?'Dormitorio':['washer','fridge'].includes(l.kind)?'Cocina':'Estar y comedor'}</small></div>`).join('')}</article>` : ''
  return `<section class="vendor">${header}<div class="reference">Olivo 604 <small>${ref(s)}</small></div>
    ${s.approved ? receipt : (s.configured ? controls : waiting) + stock}
    ${paired ? '' : '<a href="/?s=' + s.id + '" target="_blank" rel="noopener">Abrir vista del comprador ' + icon('open') + '</a>'}</section>`
}


// Cada intento crea un diálogo independiente. Escape conserva el borrador.
export function confirmLeave(destination) {
  const dialog=document.createElement('dialog')
  dialog.id='leave-viewer'
  dialog.setAttribute('aria-labelledby','leave-heading')
  dialog.setAttribute('aria-describedby','leave-note')
  dialog.innerHTML=`
  <form method="dialog">
    <h2 id="leave-heading">¿Salir sin guardar?</h2>
    <p id="leave-note">Los cambios pendientes se perderán al salir.</p>
    <div>
      <button value="stay" class="primary" autofocus>Seguir editando</button>
      <button value="leave">Descartar y salir</button>
    </div>
  </form>`
  dialog.onclose=()=>{
    dialog.remove()
    if(dialog.returnValue!=='leave')return
    if(typeof destination==='function')destination()
    else location.assign(destination)
  }
  document.body.append(dialog)
  dialog.showModal()
}
