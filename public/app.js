import { daylightButton, daylightControls } from './daylight.js'
import { ordersPanel, ordersSidebar, copyRequest, serviceAmount, updateServices } from './procurement.js'
import { marketDetail, marketIssue, sourceLine } from './shop.js'
import { showroom, dock, roomsFor, salesHref, viewerExit } from './showroom.js'
import { btn, brand, confirmLeave, day, delta, money, product, ref, shortage, supplier, icon, linkedRepair, esc, salesEnabled } from './ui.js'
import { marketStyles, styles } from './styles.js'
import { previewPrice, settingsPanel, review, deliveries, detail, issue } from './panels.js'

const app = document.querySelector('#app')
const stage = document.querySelector('#stage')
app.addEventListener('error', e => {
  if (e.target.matches?.('.product-thumb img')) e.target.remove()
},true)
const notice = document.querySelector('#notice')
const params = new URLSearchParams(location.search)
const vendor = params.has('proveedor')
const paired = window.frameElement?.id && parent.location.pathname === '/duo.html'
const switchRole = () => parent.postMessage('switch-role', location.origin)
const id = /^[A-Z0-9]{8}$/.test(params.get('s'))
  ? params.get('s')
  : crypto.randomUUID().slice(0, 8).toUpperCase()
if (vendor || paired) history.replaceState(null, '', '?s=' + id + (vendor ? '&proveedor' : ''))
const url = '/api/' + id
let delivery, shippingPreview, previewTimer, quoteView
if (!vendor) {
  // El PDF siempre incluye los productos, aunque se esté viendo solo el resumen.
  let folded=[]
  window.addEventListener('beforeprint',()=>{
    folded=[...app.querySelectorAll('.order-scroll .order-group:not([open])')]
    for(const section of folded)section.open=true
  })
  window.addEventListener('afterprint',()=>{
    for(const section of folded)section.open=false
    folded=[]
  })
  app.addEventListener('toggle',event=>{
    const row=event.target
    if(row.dataset?.restored){delete row.dataset.restored;return}
    if(!row.open || !row.matches('.order-scroll .order-group') || folded.length)return
    const box=row.closest('.order-scroll')
    const offset=row.getBoundingClientRect().top-box.getBoundingClientRect().top
    if(offset>box.clientHeight*.35 || offset<0)box.scrollTop+=offset
  },true)
}
let scene = null, loadedPlan=null
if (!vendor) {
  try {
    const [renderer,initial,{bindCarts},{bindDelivery}]=await Promise.all([
      import('./scene.js'),
      params.has('s') ? fetch(url,{cache:'no-store'}).then(res=>res.json()) : null,
      import('./checkout.js'), import('./logistics.js')
    ])
    bindCarts(app,()=>s,call,toast)
    delivery=bindDelivery(app,()=>s,call,toast)
    loadedPlan=initial?.unit?.geometry || null
    scene = renderer.createScene(stage, pick, loadedPlan)
  } catch (error) {
    app.innerHTML = '<div class="loading"><strong>HABITA</strong><span>No se pudo abrir la vista 3D. Activa WebGL 2 y la aceleración gráfica en tu navegador y recarga.</span></div>'
    throw error
  }
}
const daylight=vendor?null:daylightControls(scene,app,toast,params.get('sol')==='1')
let s,
  started = false,
  panel = '',
  room = 'home',
  kind = '',
  option = '',
  after = false,
  menu = false,
  playing = false,
  waiting = false
let editor = { mode: 'local', text: '', message: '', patch: {} }
let messageTimer, speech, draftTimer, refreshing, backgroundPrices
let opening = false
let reviewed = null
let lens = params.get('vista') === '3d' ? 'inside' : 'photo'
let previewRoom = 'inside'
// El living tiene dos encuadres de portada. El selector sigue mostrando un único ambiente.
let coverAngle = null
const previewAngle = () => coverAngle || previewRoom
let furnished = true
let sample = 'natural', offer = null, fixed = null, sampling = 0
const currentOffer = () => offer?.version === s.version ? { ...offer, stock: s.stock } : s
const stylePatch = name => s.market ? {style:name} : {choices:styles[name].choices}
const limitsForOffer = () => ({ ...stylePatch(sample), ...fixed })
const browsing = () => !started && !panel
const exploringUnit = () => started && !playing && !panel && wipe === null
// Un enlace de la unidad conserva la vista, sin incluir dirección, presupuesto ni conversación.
function syncViewLink() {
  if (paired || !s.market || playing || wipe!==null) return
  if (panel && panel!=='review' || lens==='photo' && !started) return
  const target=started ? room : lens==='home' ? 'home' : previewRoom
  const vista=panel==='review'?'cotizacion':target==='home'?'planta':'3d'
  const query=new URLSearchParams({s:id,vista})
  if (vista==='3d') query.set('ambiente',target==='inside' ? coverAngle || target : target)
  if (vista==='planta' && !started && previewAngle()!=='inside') query.set('ambiente',previewAngle())
  if (!started && !furnished) query.set('vacio','1')
  if (!started && sample!=='natural') query.set('estilo',sample)
  if (!started && !s.unit) {
    if (fixed?.choices?.sofa) query.set('sofa','alternativo')
    if (fixed?.work) query.set('escritorio','1')
  }
  const search='?'+query
  if (location.search!==search) history.replaceState(null,'',search)
}
async function selectStyle(name, limits = fixed, show = false) {
  const index = ++requestIndex
  sampling = index
  try {
    const draft = await call({ type: 'preview', version: s.version, patch: { ...stylePatch(name), ...limits } })
    if (index !== requestIndex || !browsing() || draft.version !== s.version) return
    sample = name
    fixed = limits
    offer = draft
    if (s.market && lens==='photo' && !Object.hasOwn(styles,name)) {
      lens='inside'
      scene.move(lens,undefined,0)
    }
    if (s.market && show && !furnished) {
      furnished = true
      scene.furnish(draft,true)
    } else display()
    render()
  } catch (error) {
    if (index === requestIndex) {
      render()
      toast(error.message)
    }
  } finally {
    if (index === sampling) sampling = 0
  }
}
let planIndex = 0
let wipe = null
function compareAt(value) {
  wipe = value
  scene.compare(wipe)
  if (wipe == null) return
  app.style.setProperty('--wipe', wipe * 100 + '%')
  if (s.market) {
    const slider = app.querySelector('[name=wipe]')
    if (slider) slider.value = Math.round(wipe * 100)
    for (const button of app.querySelectorAll('.wipe-legend button'))
      button.setAttribute('aria-pressed',button.dataset.action==='wipeTo:'+wipe)
  }
}
function bundleFor(key, sku) {
  return linkedRepair(s, key, sku, planIndex)
}
let requestIndex = 0
const problem = () => s.quote.lines.find((l) => shortage(s, l))
const featured = () => !s.approved && !s.quote.feasible
const isMobile = () => innerWidth < 760
function dismissNotice() {
  clearTimeout(messageTimer)
  notice.classList.remove('on')
}
function toast(text, ms = 4100) {
  clearTimeout(messageTimer)
  notice.textContent = text
  notice.classList.add('on')
  messageTimer = setTimeout(() => notice.classList.remove('on'), ms)
}
function align() {
  if (vendor) return
  scene.align(
    !isMobile() && panel ? (app.querySelector('aside')?.offsetWidth || 360) * .5 : 0,
  )
}
function syncRole() {
  if (vendor || !paired) return
  const control = app.querySelector('.switch-role')
  if (!control) return
  const wide = parent.innerWidth >= 800
  const shared = wide && !parent.document.body.classList.contains('single')
  const text = wide ? (shared ? 'Ocultar proveedores' : 'Ver proveedores') : 'Proveedor'
  control.innerHTML = icon('split') + text
  control.title = text
  control.setAttribute('aria-label', text)
}
window.addEventListener('resize', () => {
  align()
  syncRole()
})
function nav() {
  const views = [['home', 'Planta', 'plan'], ...roomsFor(s)]
  return `<nav aria-label="Ambientes">
    ${views.map(([key, label, symbol]) => btn('view:' + key, label, symbol, room === key ? 'active' : '')).join('')}
    </nav><div class="zoom">${btn('plus', '', 'plus', 'round', 'Acercar')}${btn('minus', '', 'minus', 'round', 'Alejar')}
    ${btn('home', '', 'home', 'round', 'Restablecer vista')}</div>`
}
function wipeControls() {
  const labels = s.market
    ? [[1,'Sin muebles'],[0,'Amoblado']].map(([stop,label]) =>
      `<button type="button" data-action="wipeTo:${stop}" aria-pressed="${wipe===stop}">${label}</button>`).join('')
    : '<span>Sin muebles</span><span>Amoblado</span>'
  return `<div class="wipe"><div class="handle">${icon('compare')}</div>
    <input name="wipe" aria-label="Porcentaje del departamento vacío" type="range" min="0" max="100" value="${Math.round(wipe * 100)}"></div>
    <div class="wipe-legend">${labels}</div>
    ${btn('wipe', 'Cerrar comparación', 'close', 'active end-wipe')}`
}
const visibleReturn = () => browsing() || (!paired && (exploringUnit() || s.sale))
function unitMenu() {
  const exit=s.market && viewerExit(s)
  const doc = paired ? parent.document : document
  const view = `<details class="view-options">
    <summary>${icon('orbit')}Opciones de vista${icon('chevron')}</summary>
    ${doc.fullscreenEnabled ? btn('full', doc.fullscreenElement ? 'Salir de pantalla completa' : 'Pantalla completa','full') : ''}
    <button type="button" role="switch" data-action="motion" aria-checked="${scene.reduced}">
      Reducir movimiento<span aria-hidden="true"></span>
    </button>
    ${started && !playing && !panel && wipe===null ? btn('replay','Repetir animación','play') : ''}
    ${browsing() && s.market && !loadedPlan && lens!=='photo' && Object.hasOwn(styles,sample)
      ? btn('lens:photo','Imagen de referencia','photo') : ''}
    ${s.unit && !browsing() ? btn('unitPlan','Ver mi plano','plan') : ''}
  </details>`
  const undo = started && s.canUndo && !s.prepared && !s.approved && !problem()
    ? btn('undo','Deshacer último cambio','undo') : ''
  const identity = s.market ? `<div class="menu-unit">
    <div><b>${esc(s.unit?.label || 'Olivo 604')}</b><small>${s.sale?'Propuesta '+esc(id):esc(s.settings.district)+' · '+(s.unit?.area ?? 42.6).toLocaleString('es-CL')+' m²'}</small></div>
    ${btn('copy','','link','round',s.sale?'Copiar enlace de la propuesta':'Copiar enlace de la unidad')}
  </div>
  <div class="menu-links">
    ${visibleReturn() ? '' : `<a target="_top" href="${exit.href}">${icon('layers')}${exit.label}</a>`}
    ${salesEnabled && s.unit && !s.sale ? `<a class="sales-list" target="_top" href="${salesHref(s)}">${icon('layers')}Propuestas de venta</a>`:''}
    <a target="_top" href="/inicio.html">${icon('home')}Inicio</a>
  </div>` : `<small>${ref(s)} · Simulación</small>
    ${!paired ? `<a class="provider-link" target="_blank" href="/?s=${id}&proveedor" rel="noopener">${icon('open')} Abrir proveedor</a>` : ''}
    ${btn('copy','Copiar enlace','link')}`
  const next = !s.market ? btn('reset','Nuevo ensayo','plus') :
    s.sale ? '' : s.unit ? `<a target="_top" href="/unidades.html?unidad=${s.unit.id}">${icon('edit')}Editar unidad</a>` :
    started ? btn('reset','Nueva propuesta','plus') : ''
  return `<section id="unit-menu" aria-label="Opciones de la unidad" class="menu glass">
    ${identity}${view}${undo}${next}
  </section>`
}

// Abrir el menú no reconstruye el visor ni los campos de pedidos en edición.
function setMenu(open, focus = true) {
  menu = open
  const trigger = app.querySelector('[data-action=menu]')
  trigger.setAttribute('aria-expanded',String(open))
  if (open) {
    app.querySelector('header').insertAdjacentHTML('afterend',unitMenu())
    if (focus) app.querySelector('.menu :is(a,button,summary)')?.focus({preventScroll:true})
  } else {
    app.querySelector('.menu')?.remove()
    if (focus) trigger.focus({preventScroll:true})
  }
}
function render() {
  if (vendor) {
    if (s.market) {
      document.body.className = 'provider'
      const previousSeller=app.querySelector('[name=seller]')?.value
      app.innerHTML = ordersSidebar(s, paired)
      const filter=app.querySelector('[name=seller]')
      if(filter){
        filter.onchange=()=>{
          for (const group of app.querySelectorAll('.order-group'))
            group.hidden=!!filter.value && group.dataset.seller!==filter.value
        }
        if(previousSeller && Array.from(filter.options).some(o=>o.value===previousSeller)){
          filter.value=previousSeller
          filter.onchange()
        }
      }
      return
    }
    const open = app.querySelector('details')?.open && (s.configured === !!app.querySelector('.inventory'))
    document.body.className = 'provider'
    app.innerHTML = supplier(s, paired)
    if (open && app.querySelector('details')) app.querySelector('details').open = true
    return
  }
  if(shippingPreview && (panel!=='detail' || shippingPreview.version!==s.version || shippingPreview.expires<=Date.now())) {
    clearTimeout(previewTimer)
    shippingPreview=null
  }
  const cover = browsing()
  syncViewLink()
  const closeUp = cover ? ['inside','photo'].includes(lens) : room !== 'home'
  const comparing = panel === 'detail' && option
  const selected = comparing && product(s, after ? option : s.settings.choices[kind])
  const homePrice = comparing && shippingPreview?.rates.get(s.settings.choices[kind])
  const alternativePrice = comparing && shippingPreview?.rates.get(option)
  const withShipping = homePrice && alternativePrice && homePrice.date===alternativePrice.date
  const bundle = comparing && bundleFor(kind, option)
  const proposal = bundle || (comparing && s.alternatives[kind].find((a) => a.sku === option))
  // Al volver de una ficha, mostrar el mismo producto y las mismas tiendas.
  if(panel!=='review' && panel!=='detail')quoteView=null
  else if(s.market){
    const list=app.querySelector('.order-scroll')
    if(list)quoteView={
      phase:list.dataset.phase,
      position:list.scrollTop,
      expanded:new Set(Array.from(list.querySelectorAll('.order-group[open]'),el=>el.dataset.seller)),
      piece:panel==='detail'?kind:null
    }
  }
  const content =
    panel === 'edit'
      ? settingsPanel(s, { ...editor, started })
      : panel === 'review'
        ? s.market ? ordersPanel(s) : review(s)
        : panel === 'delivery'
          ? deliveries(s)
          : panel === 'detail'
            ? s.market ? marketDetail(s,kind,option,after,shippingPreview?.rates,!!quoteView?.piece) : detail(s, kind, option, after, planIndex)
            : panel === 'issue'
              ? s.market ? marketIssue(s) : issue(s, planIndex)
              : ''
  reviewed = panel === 'review' ? s.version : null
  document.body.className = [cover ? 'showroom ' + lens : '', started && !panel && !playing && wipe === null ? 'exploring' : '',
    wipe !== null ? (s.market ? 'wiping market-wipe' : 'wiping') : '', !started ? 'empty' : '', panel ? 'with-panel' : '', closeUp ? 'near' : '', playing ? 'playing' : ''].join(
    ' ',
  )
  const label = esc(s.unit?.label || 'Olivo 604')
  const exploring = exploringUnit()
  const actions = [
    s.market && ((cover && lens!=='photo') || exploring) ? daylightButton : '',
    (s.market ? exploring : started && !playing && wipe === null)
      ? btn('wipe', 'Antes y después', 'compare', 'compare-trigger', 'Antes y después') : '',
    !s.market && started && !playing && wipe === null
      ? btn('deliveries','Entregas','layers',panel === 'delivery' ? 'active' : '') : '',
    s.market && exploring && !s.prepared ? btn('catalog','Catálogo','tune','catalog-nav') : '',
    s.market && exploring && !s.quote.feasible ? btn('review','Pedidos','layers') : '',
    paired ? btn('switch', 'Proveedor', 'split', 'switch-role', 'Mostrar u ocultar proveedor') : ''
  ].join('')
  const exit=s.market && viewerExit(s,true)
  const identity=s.market && !paired
    ? `<a class="identity" href="/inicio.html" aria-label="HABITA, inicio" title="Volver al inicio">${brand}</a>
      ${visibleReturn() && !cover ? `<a class="viewer-library${s.sale?' sale-return':''}" aria-label="${exit.label}" href="${exit.href}">${icon('layers')}${exit.label}</a>` : ''}`
    : `<button class="identity" aria-label="Volver a ${label}" data-action="home">${brand}</button>`
  app.innerHTML = `<header>${identity}
    ${s.market ? '' : '<span class="badge">Demo</span>'}
    <div class="actions">${actions}
      <button type="button" class="round" data-action="menu" aria-label="Más opciones" aria-expanded="${menu}">${icon('dots')}</button>
    </div></header>
    ${menu ? unitMenu() : ''}
    ${playing ? `<div class="intro progress"><small>${label}</small><h1 class="total">Equipamiento</h1><div></div></div>` : ''}
    ${wipe !== null ? wipeControls() : panel ? `<aside class="glass ${panel}">${content}</aside>` : cover ? showroom(currentOffer(), sample, lens, fixed, furnished,previewRoom) : playing ? '' : dock(s)}
    ${
      wipe !== null || cover ? '' : comparing
        ? `<div class="comparison glass"><div><small>${after ? bundle ? Object.keys(bundle.choices).length + (Object.keys(bundle.choices).length === 1 ? ' cambio' : ' cambios') : 'Alternativa' : 'Original'} · ${selected.width.toLocaleString('es-CL')} cm de ancho</small><b>${selected.name.split(' ·')[0]}</b></div>
       <div><small>${withShipping ? (after?'Cambio con envío':'Con envío') : after ? s.market ? 'Diferencia sin envío' : (proposal.date === s.quote.date ? 'Misma fecha' : 'Nueva fecha') + ' · ' + day(proposal.date) : 'Total anterior'}</small>
       <b>${withShipping ? (after?delta(alternativePrice.delivered-homePrice.delivered):money(homePrice.delivered)) : after ? delta(proposal.total - s.quote.total) : money(s.quote.total)}</b></div></div>`
        : panel
          ? ''
          : playing
            ? btn('skip', 'Saltar animación', 'arrow', 'skip active')
            : nav()
    }
    ${!cover && !panel && !playing && wipe === null && room === 'home' ? `<div class="hint">${icon('orbit')} Toca un mueble para ${s.approved || s.prepared ? 'verlo' : 'cambiarlo'}</div>` : ''}`
  if (s.market) daylight.update(s)
  if (cover && refreshing===s.version) showPriceCheck(true)
  if(panel==='review' && quoteView){
    const list=app.querySelector('.order-scroll')
    if(list && quoteView.phase===list.dataset.phase){
      for(const group of list.querySelectorAll('.order-group')){
        if(!quoteView.expanded.has(group.dataset.seller))continue
        group.dataset.restored='true'
        group.open=true
      }
      list.scrollTop=quoteView.position
      if(quoteView.piece)list.querySelector('[data-action="pick:'+quoteView.piece+'"]')?.focus({preventScroll:true})
    }
    quoteView=null
  }
  align()
  syncRole()
}
function display() {
  if (browsing()) {
    scene.display(currentOffer(), s.market ? furnished && lens !== 'photo' : lens === 'inside')
    return
  }
  if (panel === 'edit' && editor.preview) {
    scene.display(editor.preview, true)
    return
  }
  const preview = panel === 'detail' && option && after
    ? bundleFor(kind, option)?.choices ?? { [kind]: option } : null
  scene.display(s, started, preview, panel === 'detail' && option ? kind : null)
}
function home(stay = false) {
  requestIndex++
  if (!s.market) lens = 'photo'
  if (!started && !offer && (sample !== 'natural' || fixed)) selectStyle(sample)
  compareAt(null)
  menu = false
  planIndex = 0
  dismissNotice()
  panel = ''
  option = ''
  after = false
  if (browsing() && s.market) {
    room = lens === 'inside' ? previewRoom : 'home'
    scene.move(lens==='inside' ? previewAngle() : room)
  } else if (stay) room = scene.resume(kind)
  else {
    room = 'home'
    scene.skip()
    scene.split(false)
  }
  display()
  render()
}
function present(name) {
  requestIndex++
  compareAt(null)
  dismissNotice()
  if (playing) scene.skip()
  if (panel === 'delivery' && name !== 'delivery') scene.split(false)
  panel = name
  option = ''
  after = false
  if (name !== 'detail' && name !== 'delivery') {
    room = 'home'
    scene.move('home')
  }
  display()
  render()
}
function pick(key, auto = false, index = 0) {
  if (panel === 'edit' && !auto) {
    toast('Aplica el borrador para editar sus muebles.')
    return
  }
  compareAt(null)
  planIndex = index
  dismissNotice()
  if (!started) {
    if (browsing() && (lens === 'inside' || lens === 'home') && furnished) {
      const draft = currentOffer()
      const item = product(draft, draft.settings.choices[key])
      const tag = document.createElement('div')
      tag.className = 'tag'
      const size = [item.width, item.depth, item.height].map(n=>n.toLocaleString('es-CL')).join(' × ')
      tag.innerHTML = `<div><b>${item.name}</b><small>${size} cm${draft.market ? '' : ' · ' + item.supplier}</small>${draft.market ? sourceLine(item) : ''}</div>
        <strong>${money(item.price)}</strong>${btn('dismiss', '', 'close', 'round', 'Cerrar ficha')}`
      app.querySelector('.tag')?.remove()
      app.querySelector('.gallery').append(tag)
    }
    return
  }
  if (panel === 'delivery') scene.split(false)
  scene.skip()
  kind = key
  option = ''
  if (auto && s.market) option = s.savings?.choices[key] || ''
  if (auto && !s.market) {
    const list = s.alternatives[key]
    option =
      list.find((a) => a.feasible)?.sku ||
      (s.repairs?.[index] || s.repair)?.choices[key] ||
      s.later?.choices[key] ||
      list.find((a) => s.stock[a.sku] >= s.quote.lines.find(l => l.kind === key).qty &&
        product(s, a.sku).width <= s.limits[key][0])?.sku ||
      ''
  }
  after = !!option
  panel = 'detail'
  room = 'focus'
  display()
  scene.focus(key)
  render()
}
function resolve() {
  planIndex = 0
  if (s.market && (!problem() || !s.savings || Object.keys(s.savings.choices).length !== 1)) return present('issue')
  if (problem()) pick(problem().kind, true)
  else present('issue')
}
function reveal() {
  coverAngle=null
  compareAt(null)
  dismissNotice()
  started = true
  panel = ''
  room = 'home'
  playing = true
  display()
  render()
  let lastCount = -1
  scene.reveal(
    (interior) => {
      playing = false
      room = interior ? 'inside' : 'home'
      render()
    },
    (count, subtotal) => {
      const progress = app.querySelector('.progress')
      if (!progress || count === lastCount) return
      lastCount = count
      const full = count === s.placements.length
      progress.querySelector('h1').textContent = money(full ? s.quote.total : subtotal)
      progress.querySelector('div').textContent = full
        ? s.market ? s.quote.units + ' productos · sin servicios' : count + ' piezas · despacho, armado e IVA'
        : count + ' de ' + s.placements.length + ' piezas · sin servicios'
      progress.classList.toggle('settled', full)
    },
  )
}
// El texto viaja solo en esta pestaña. Una recarga o un enlace copiado
// nunca deben enviar de nuevo la solicitud del comprador.
function takeBrief() {
  try {
    const raw=sessionStorage.getItem('habita.brief')
    sessionStorage.removeItem('habita.brief')
    const brief=JSON.parse(raw)
    if (!Number.isFinite(brief?.time) || typeof brief.text!=='string' || brief.text.length>1200) return ''
    const age=Date.now()-brief.time
    if (age<0 || age>=300000 || !s.market || s.id!==id) return ''
    if (params.has('s')) {
      if (params.getAll('s').length!==1 || params.get('s')!==id || !s.unit || (!s.sale && s.unit.id!==id) || brief.target!==id) return ''
    } else if (brief.target!=='demo' || s.unit || started) return ''
    return brief.text.trim()
  } catch { return '' }
}
function receive(next) {
  if(!vendor && JSON.stringify(loadedPlan)!==JSON.stringify(next.unit?.geometry || null)) {
    location.replace('/?s='+id+'&vista=planta')
    return
  }
  if (s && (s.version > next.version || s.approved || (s.version === next.version && !next.approved))) return
  const prev = s
  s = next
  if(s.market){
    document.title='HABITA · '+(s.unit?.label || 'Olivo 604')
    if(s.unit) stage.querySelector('canvas')?.setAttribute('aria-label',(loadedPlan?'Planta 3D · ':'Planta 3D de referencia · ')+s.unit.label)
  }
  if (vendor) {
    render()
    if (s.market) {
      if (prev && s.notice && !paired) toast(s.notice)
      return
    }
    if (!prev || prev.configured !== s.configured || s.approved) {
      dismissNotice()
      window.scrollTo(0, 0)
    } else if (prev.configured) {
      const swap = prev.quote.lines.find(l => shortage(prev, l) && s.settings.choices[l.kind] !== l.sku)
      if (swap && !problem()) {
        const label = sku => product(s, sku).name.split(' ·')[0]
        app.querySelector('.inventory p').textContent =
          label(swap.sku) + ' → ' + label(s.settings.choices[swap.kind]) + '. Falta autorizar la propuesta.'
        dismissNotice()
      }
    }
    return
  }
  started = s.configured
  if (prev && s.market && s.version===prev.version+1 && prev.unit && s.unit &&
      JSON.stringify(prev.unit.solar)!==JSON.stringify(s.unit.solar) &&
      JSON.stringify({...prev,unit:null,version:null})===JSON.stringify({...s,unit:null,version:null}) &&
      prev.unit.label===s.unit.label) {
    if (offer) offer={...offer,version:s.version,unit:s.unit}
    daylight.update(s)
    if (panel==='review') render()
    return
  }
  if (!prev) {
    if (s.sale && !paired) window.addEventListener('beforeunload',guardSaleDraft)
    const incoming=!paired && params.get('encargo')==='1' && ['3d','planta'].includes(params.get('vista'))
    const brief=incoming ? takeBrief() : ''
    if (!s.market && !paired) history.replaceState(null,'','?s='+id)
    if (s.market) lens = ['planta','cotizacion','logistica','domicilio','catalogo'].includes(params.get('vista')) ? 'home' : 'inside'
    const fromCover = !started && s.market && !s.unit
    const view = s.market ? params.get('ambiente') : null
    if (!s.unit && ['piloto','ventana'].includes(view)) coverAngle=view
    if (roomsFor(s).some(([key])=>key===view))previewRoom=view
    if (s.market && !started && params.get('vacio')==='1') furnished=false
    if (started && s.market && params.get('vista')==='3d' && !s.prepared && !problem()) {
      room=previewRoom
      scene.move(previewAngle(),undefined,0)
    }
    if(loadedPlan && (lens==='photo' || params.get('vista')==='planta')) lens='home'
    const initialStyle=params.get('estilo')
    if (!started && s.market) {
      if (Object.hasOwn(marketStyles,initialStyle)) sample=initialStyle
      if (fromCover && params.get('escritorio')==='1') fixed={work:true}
      if (fromCover && params.get('sofa')==='alternativo' && Object.hasOwn(styles,sample)) {
        fixed={...fixed,choices:{sofa:sample==='clay'?'194.828.19':'132851667'}}
      }
    }
    if (brief && !s.prepared && !s.approved && !problem() && !(started && featured())) {
      // Interpretar y previsualizar son operaciones de lectura. El refresco
      // de precios guarda una nueva versión, por lo que aquí queda a petición.
      syncViewLink()
      openEditor(true)
      app.querySelector('textarea[name=brief]').value=brief
      interpret(true)
      return
    }
    display()
    render()
    if (!started && s.market && (fixed || sample!=='natural')) selectStyle(sample)
    if (!started) {
      if (lens === 'inside') {
        scene.move(previewAngle(), undefined, 0)
      }
      else if (lens==='photo' || !s.market) {
        scene.open()
        scene.warm(s)
      }
    } else if (s.prepared) present('review')
    else if (problem()) resolve()
    else if(s.market && params.get('vista')==='cotizacion') present('review')
    if (incoming) {
      toast(!brief ? 'No se recuperó el encargo. Puedes escribirlo en Conversar.' :
        s.prepared ? 'Ya hay pedidos preparados. Se conservó la selección original.' :
        'Revisa la propuesta pendiente antes de iniciar otro encargo.')
      return
    }
    const dispatch=started && s.market && ['despacho','tiendas','logistica','domicilio','catalogo'].includes(params.get('vista')) && !problem()
    if (s.market && !s.sale && !s.prepared && s.catalog.some(item =>
      item.status==='unknown' || Date.now()-Date.parse(item.checkedAt)>3600000)) backgroundPrices=syncPrices('refresh',true)
    if(!started && s.market && !params.has('s') && params.get('vista')==='catalogo'){
      queueMicrotask(()=>{
        if(started || panel || !browsing())return
        openEditor(true)
        const field=app.querySelector('textarea[name=brief]')
        field.value='Busca un refrigerador de hasta 60 cm por menos de $350.000 con envío'
        editor.text=field.value
        field.focus({preventScroll:true})
      })
    }
    if(dispatch) {
      const initialVersion=s.version
      Promise.resolve(backgroundPrices).then(()=>{
        if(!s.configured || problem() || s.version>initialVersion+1 || panel && panel!=='review')return
        present('review')
        requestAnimationFrame(()=>{
          if(params.get('vista')==='tiendas')
            app.querySelector('[data-cart=start],[data-action=prepare]')?.scrollIntoView({block:'nearest'})
          else if(params.get('vista')==='catalogo')delivery.openGuests({})
          else if(params.get('vista')==='domicilio')delivery.openGuests()
          else if(params.get('vista')==='logistica')delivery.openStores()
          else delivery.openAppliances()
        })
      })
    }
    return
  }
  // El refresco de precios no debe reconstruir el formulario mientras se escribe.
  // En particular, las UF aún sin aplicar solo existen en el control abierto.
  if (panel==='edit' && refreshing===prev.version && (!started || !problem())) {
    offer=null
    if (editor.thinking) return // El turno pendiente usará la versión recién recibida.
    clearTimeout(draftTimer)
    const key = ++requestIndex
    editor.preview = null
    app.querySelector('.preview-price')?.remove()
    const form = app.querySelector('form#request')
    if (form?.checkValidity()) updatePreview(key)
    if (!s.quote.feasible) toast(s.notice || 'Disponibilidad actualizada.')
    return
  }
  requestIndex++
  editor.thinking = false
  if (!started) {
    offer = null
    if (panel === 'edit') {
      editor.preview = null
      editor.patch = readForm()
      editor.message = ''
      const index = ++requestIndex
      showDraft(editor.patch, index).then(() => {
        if (index === requestIndex && panel === 'edit') render()
      }).catch(e => { if (index === requestIndex) toast(e.message) })
    } else if (sample !== 'natural' || fixed) {
      selectStyle(sample)
    } else {
      display()
      render()
    }
    if(refreshing!==prev.version || !s.quote.feasible)toast(s.notice || 'Disponibilidad actualizada.')
    return
  }
  if (opening && !s.approved && !problem()) return
  if (s.market) {
    if (problem() && !s.prepared) resolve()
    else if (s.prepared || prev.prepared || panel === 'review') present('review')
    else if (s.notice && panel !== 'edit') {
      if (!s.quote.feasible) resolve()
      else { display(); render() }
    } else home(panel==='detail' && prev.settings.choices[kind]!==s.settings.choices[kind])
    if (s.notice && (refreshing!==prev.version || s.quote.total!==prev.quote.total || s.quote.unverified || !s.quote.feasible)) toast(s.notice)
    return
  }
  const inventory = s.catalog.some((p) => s.stock[p.sku] !== prev.stock[p.sku])
  const schedule = s.delay !== prev.delay
  if (s.approved) {
    home()
    toast('Propuesta autorizada · ' + s.approved.orders.length + ' pedidos simulados')
  } else if (problem()) resolve()
  else if (schedule) {
    scene.skip()
    room = 'deliveries'
    scene.split(true)
    present('delivery')
    toast('Montaje actualizado · del ' + day(prev.quote.date) + ' al ' + day(s.quote.date), 5500)
  } else {
    const replaced = panel === 'detail' && prev.settings.choices[kind] !== s.settings.choices[kind]
    home(replaced)
    if (inventory) toast('Disponibilidad actualizada. Revisa la nueva versión.')
  }
}
async function call(data) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
  if (!response.ok) {
    if (response.status === 409) receive(await (await fetch(url)).json())
    const result = await response.json().catch(() => ({}))
    throw new Error(result.error || 'Revisa tu conexión con el servidor de HABITA.')
  }
  return response.json()
}
// Una consulta de catálogo puede seguir activa mientras se prueban estilos.
// El botón se vuelve a crear en cada render del departamento.
function showPriceCheck(busy) {
  const button=app.querySelector('.opening .check-price')
  if (!button) return
  if (busy) {
    if (button.hasAttribute('aria-busy')) return
    button.dataset.previousLabel=button.textContent.trim()
    button.setAttribute('aria-busy','true')
    button.disabled=true
    button.innerHTML=icon('undo')+'Actualizando precios…'
  } else if (button.hasAttribute('aria-busy')) {
    button.innerHTML=icon('undo')+esc(button.dataset.previousLabel)
    delete button.dataset.previousLabel
    button.removeAttribute('aria-busy')
    button.disabled=false
  }
}
async function syncPrices(type,background=false) {
  if (waiting) return
  const version = s.version
  if (type==='refresh' && refreshing===version) {
    if (!background) toast('Consultando las tiendas…')
    return
  }
  if (!background) {
    const trigger=app.querySelector('[data-action=prepare] span')
    const initial=trigger?.textContent
    if(trigger)trigger.textContent=type==='prepare'?'Preparando…':'Revisando precios…'
    else toast('Consultando las tiendas…', 90000)
    app.querySelectorAll('[data-action=prepare],[data-action=refresh]').forEach(b=>b.disabled=true)
    await act(type)
    if(trigger?.isConnected)trigger.textContent=initial
    app.querySelectorAll('[data-action=prepare],[data-action=refresh]').forEach(b=>b.disabled=b.dataset.action==='prepare'&&!s.quote.feasible)
    if (s.prepared) toast('Pedidos preparados. Completa cada compra en la tienda.')
    return
  }
  refreshing=version
  showPriceCheck(true)
  try { receive(await call({type,version})) }
  catch { if (s.version===version) toast('No se pudieron actualizar los precios.') }
  finally { refreshing=undefined; showPriceCheck(false) }
}
async function act(type, values = {}, version = s.version) {
  if (waiting) return false
  waiting = true
  try {
    receive(await call({ type, version, ...values }))
    return true
  } catch (e) {
    toast(e.message)
    return false
  } finally {
    waiting = false
  }
}
async function configure(patch, version = s.version) {
  const first = !started
  opening = first
  const applied = await act('configure', { patch }, version)
  opening = false
  if (!applied) {
    if (s.version !== version && !problem()) home()
    return
  }
  if (s.approved) return home()
  if (problem()) {
    if (panel !== 'detail') resolve()
    return
  }
  if (first && !featured() && s.market && !panel && lens!=='photo' && scene.reduced) {
    room = lens==='inside' ? previewRoom : lens
    if (!furnished) scene.furnish(s,true)
    else display()
    render()
  } else if (first && !featured()) reveal()
  else if (featured()) present('issue')
  else if (first || panel) home()
  if (s.sale && !featured()) toast(first?'Propuesta guardada':'Cambios guardados en la propuesta',2800)
}
const chatKey='habita-chat-'+id
function saveChat() {
  try {
    if (editor.history.length) sessionStorage.setItem(chatKey,JSON.stringify(editor.history))
    else sessionStorage.removeItem(chatKey)
  } catch { /* La conversación también funciona en memoria. */ }
}
function loadChat() {
  try {
    const turns=JSON.parse(sessionStorage.getItem(chatKey) || '[]')
    if (Array.isArray(turns)) return turns.filter(t=>typeof t?.q==='string' && typeof t.a==='string').slice(-10)
  } catch { /* Algunas ventanas privadas deshabilitan el almacenamiento. */ }
  return editor.history ?? []
}
function focusChat() {
  if (!isMobile()) app.querySelector('.chat-field textarea')?.focus({preventScroll:true})
}
function openEditor(chat=false) {
  editor = { mode: s.market ? editor.preference || 'device' : editor.mode, preference:editor.preference,
    text: '', patch: started ? {} : limitsForOffer(), message: '',chat,
    history: s.market?loadChat():[], preview: started ? s : currentOffer() }
  present('edit')
  if (s.market) editor.initial=JSON.stringify(readForm())
  if (chat) focusChat()
}
const normalizeDistrict = str=>str.trim().toLowerCase().normalize('NFD').replace(/\p{Mark}/gu,'')
function destination(field) {
  const name=normalizeDistrict(field.value)
  return s.districts.find(d=>normalizeDistrict(d)===name)
}
app.addEventListener('focusin', e=>{
  if (e.target.name==='district') e.target.select()
})
function readForm() {
  const f = app.querySelector('form#request')
  if (f.brief && !f.brief.disabled) {
    editor.text = f.brief.value
    editor.mode = f.mode.value
    if (s.market) editor.preference=editor.mode
  }
  return {
    ...editor.patch,
    budget: Number(f.budget.value.replace(/[$.\s]/g, '')),
    keys: f.keys.value,
    deadline: f.deadline.value,
    work: f.work.checked,
    ...(s.market ? {district:destination(f.district) || f.district.value,priority:f.priority.value} : {}),
  }
}
async function interpret(fromBrief=false) {
  const patch = readForm()
  if (!editor.text.trim()) {
    toast('Escribe o dicta el ajuste que quieres hacer.')
    return
  }
  const key = ++requestIndex
  const question=editor.text.trim()
  const provider=editor.mode
  editor.delay=undefined
  editor.search=undefined
  editor.thinking = true
  editor.patch = patch
  render()
  try {
    if(refreshing!==undefined)await backgroundPrices
    if(key!==requestIndex || panel!=='edit')return
    const plan = await call({
      type: 'interpret',
      version: s.version,
      text:question,
      mode:provider,
      history:editor.history?.slice(-4).map(turn=>({
        q:turn.q.slice(0,160),a:turn.a.slice(0,175),focus:turn.focus,work:turn.work,mode:turn.mode,search:turn.search,
      })),
      pending: patch,
    })
    if (key !== requestIndex || panel !== 'edit' || plan.version !== s.version) return
    const previous=editor.preview?.settings
    const proposed={...patch,...plan.patch}
    await showDraft(proposed,key)
    if (key!==requestIndex || panel!=='edit' || plan.version!==s.version) return
    editor = { ...editor,needsReview:false,...plan,patch:proposed }
    if (s.market) {
      editor.mode=provider
      editor.text=''
      editor.history=[...editor.history,{
        q:plan.sensitive?'Consulta privada omitida':question,a:plan.message,focus:plan.focus,work:plan.work,
        mode:plan.mode,logistics:plan.logistics,search:plan.search,comparison:plan.comparison,warning:plan.needsReview,
      }].slice(-10)
      saveChat()
      const next=editor.preview.settings
      const changed=plan.focus && previous?.choices[plan.focus]!==next.choices[plan.focus]
      // La toma frontal del living deja el escritorio fuera de cuadro.
      // En un plano propio el puesto puede estar en otra habitación.
      if (!plan.sensitive && fromBrief && next.work) {
        room=loadedPlan?'home':'inside'
        scene.move(loadedPlan?'home':'ventana')
      } else if (!plan.sensitive && (previous?.style!==next.style || changed || plan.delay)) {
        room=(changed || plan.delay) && ({bed:'bedroom',night:'bedroom',dining:'living',chair:'living',washer:'kitchen',fridge:'kitchen'})[plan.focus] || 'inside'
        scene.move(room)
      }
    }
  } catch (e) {
    if (key === requestIndex && panel === 'edit') toast(e.message)
  } finally {
    if (key === requestIndex) {
      editor.thinking = false
      render()
      if (editor.chat) focusChat()
    }
  }
}
// Se prueba cada conjunto con el mismo cálculo que rige la autorización.
async function showDraft(patch, index) {
  const draft = await call({ type: 'preview', version: s.version, patch })
  if (index !== requestIndex || panel !== 'edit' || draft.version !== s.version) return
  editor.preview = draft
  scene.display(draft, true)
}
async function tryStyle(name) {
  const patch = readForm()
  if (s.market && name !== 'exact') {
    patch.style=name
    const keep=patch.locks ?? s.settings.locks
    patch.choices=Object.fromEntries(Object.entries(patch.choices || {}).filter(([kind])=>keep.includes(kind)))
  } else if (name !== 'exact') {
    const locks = patch.locks ?? s.settings.locks
    const choices = { ...patch.choices }
    for (const [key, value] of Object.entries(styles[name].choices)) {
      if (!locks.includes(key) && !s.settings.locks.includes(key)) choices[key] = value
    }
    patch.choices = choices
  }
  if (editor.thinking) return
  const index = ++requestIndex
  try {
    if (name === 'exact') {
      const draft = await call({ type: 'preview', version: s.version, patch })
      if (index !== requestIndex || panel !== 'edit') return
      patch.budget = draft.quote.total
      if (!s.market) patch.deadline = draft.quote.date
    }
    await showDraft(patch, index)
    if (index !== requestIndex || panel !== 'edit') return
    editor.patch = patch
    if (name !== 'exact') {
      room = 'inside'
      scene.move(room)
    }
    if (editor.message && !editor.needsReview) {
      editor.text = ''
      editor.message = ''
    }
    editor.thinking = false
    render()
  } catch (error) {
    if (index === requestIndex) toast(error.message)
  }
}
function dictate() {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition
  const fail = () => toast('Dictado no disponible. Puedes escribir y seguir con el mismo encargo.')
  if (!Recognition) return fail()
  if (speech) {
    speech.stop()
    return
  }
  try {
    const mic = (speech = new Recognition())
    mic.lang = 'es-CL'
    mic.onstart = () => toast('Escuchando… Vuelve a tocar el micrófono para terminar.')
    mic.onresult = (e) => {
      const field = app.querySelector('textarea')
      if (!field) return
      editor.message = ''
      field.value = e.results[0][0].transcript
      field.focus()
      field.dispatchEvent(new Event('input', { bubbles: true }))
      toast(s.market ? 'Revisa el dictado antes de enviarlo.' : 'Revisa el dictado y pulsa Interpretar.')
    }
    mic.onerror = fail
    mic.onend = () => (speech = null)
    mic.start()
  } catch {
    speech = null
    fail()
  }
}
app.onsubmit = async (e) => {
  e.preventDefault()
  if (e.target.hasAttribute('data-costs')) {
    const {delivery,assembly}=e.target.elements
    const shipping=serviceAmount(delivery.value), installation=serviceAmount(assembly.value)
    if (shipping===null || installation===null) return toast('Indica ambos costos en pesos.')
    if (await act('costs',{index:Number(e.target.dataset.costs),delivery:shipping,assembly:installation}))
      toast('Costos guardados')
    return
  }
  if (e.target.hasAttribute('data-order')) {
    await act('reference',{index:Number(e.target.dataset.order),reference:e.target.elements.reference.value.trim()})
    return
  }
  const patch = readForm()
  if (!patch.work && (patch.locks || s.settings.locks).some((k) => ['desk', 'office'].includes(k))) {
    toast('Libera las piezas de teletrabajo que pediste conservar.')
    return
  }
  if (editor.thinking) return
  if ((!s.market || editor.chat) && !editor.message && editor.text.trim()) return interpret()
  if (editor.message && editor.needsReview && !e.target.acknowledged?.checked) {
    toast('Revisa el aviso y confirma si quieres seguir con estos valores.')
    return
  }
  await configure(patch)
}
app.addEventListener('focusout',e=>{
  const field=e.target
  if(!field.matches('[data-costs] input'))return
  const amount=serviceAmount(field.value)
  if(amount!==null)field.value=amount.toLocaleString('es-CL')
})
app.addEventListener('focusin',e=>{
  const field=e.target
  if(!field.matches('[data-costs] input'))return
  const amount=serviceAmount(field.value)
  if(amount!==null)field.value=String(amount)
})
async function updatePreview(key) {
  try {
    await showDraft(readForm(), key)
    if (key !== requestIndex || panel !== 'edit' || !editor.preview) return
    app.querySelector('.submit-row').insertAdjacentHTML('afterbegin', previewPrice(editor.preview))
  } catch (error) {
    if (key === requestIndex && panel === 'edit') toast(error.message)
  }
}
function visitRoom(name) {
  coverAngle=null
  previewRoom=name
  syncViewLink()
  scene.navigate(name)
  const selector=app.querySelector('.visit-room')
  selector.querySelector('select').value=name
  selector.querySelector('b').textContent=selector.querySelector('option:checked').textContent
}
app.oninput = (e) => {
  if (e.target.name==='visit-room') return visitRoom(e.target.value)
  if (e.target.matches('[data-costs] input')) return updateServices(e.target.form,e.target)
  if (e.target.name==='district') e.target.setCustomValidity(destination(e.target)?'':'Elige una comuna de Chile.')
  if (e.target.name === 'keep') {
    if (sampling) {
      e.target.checked = !!fixed?.budget
      return
    }
    const q = currentOffer().quote
    if (e.target.checked) {
      fixed = { budget: q.total, deadline: q.date }
      render()
    } else {
      selectStyle(sample, null)
    }
    return
  }
  if (e.target.name === 'wipe') {
    compareAt(Number(e.target.value) / 100)
    return
  }
  if (panel !== 'edit') return
  if (e.target.name === 'acknowledged') return
  if (editor.chat && e.target.name==='mode') {
    editor.patch=readForm()
    render()
    return
  }
  if (!editor.thinking) requestIndex++
  if (e.target.name !== 'brief' && e.target.name !== 'mode') {
    editor.preview = null
    app.querySelector('.preview-price')?.remove()
    const result = app.querySelector('.response')
    if (result && !editor.needsReview) {
      result.remove()
      editor.message = ''
      editor.text = ''
      app.querySelector('textarea').value = ''
    }
    if (e.target.name === 'work') {
      room = 'home'
      document.body.classList.remove('near')
      scene.move(room)
    }
    const key = requestIndex
    clearTimeout(draftTimer)
    draftTimer = setTimeout(() => {
      if (panel === 'edit' && key === requestIndex && app.querySelector('form').checkValidity()) updatePreview(key)
    }, 220)
  }
  if (editor.thinking) {
    requestIndex++
    editor.thinking = false
    app.querySelector('[data-action=read]').disabled = false
    app.querySelector('[data-action=read]').textContent = 'Interpretar'
    app.querySelector('[type=submit]').disabled = false
    editor.message = ''
  }
  if (e.target.name === 'brief' || e.target.name === 'mode') {
    editor.message = ''
    editor.needsReview = false
    app.querySelector('.response')?.remove()
    app.querySelector('.acknowledge')?.remove()
  }
  if (e.target.name === 'budget') {
    const digits = e.target.value.replace(/\D/g, '')
    e.target.value = digits ? money(Number(digits)) : ''
  }
}
function closePanel() {
  if (s.sale && panel==='edit' && pendingChanges(true)) return confirmLeave(()=>home())
  home()
}
// Atrás, recargar o cerrar pestaña no pasan por los enlaces del visor.
function guardSaleDraft(event) {
  if (waiting || pendingChanges()) {
    event.preventDefault()
    event.returnValue=true
  }
}
function pendingChanges(keepPreview=false) {
  if (s.sale && !started && !keepPreview && (sample!=='natural' || fixed)) return true
  if (panel==='edit' && editor.initial)
    return editor.thinking || JSON.stringify(readForm())!==editor.initial || !!editor.text.trim()
  if (panel==='detail') return !!option
  if (panel==='review') return [...app.querySelectorAll('[data-order] input,[data-costs] input')]
    .some(field=>field.value!==field.defaultValue)
  return false
}
app.onclick = async (e) => {
  const exit=e.target.closest('a[href^="/inicio.html"],a[href^="/unidades.html"],a[href^="/ventas.html"]')
  if (exit && !paired && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
    if (waiting) {
      e.preventDefault()
      toast('Espera a que se guarden los cambios.')
    } else if (pendingChanges()) {
      e.preventDefault()
      confirmLeave(()=>{
        window.removeEventListener('beforeunload',guardSaleDraft)
        location.assign(exit.href)
      })
    }
    return
  }
  const button = e.target.closest('[data-action]')
  if (!button || waiting) return
  if (sampling && ['edit','chat','start','extendOffer'].includes(button.dataset.action)) return
  const [action, value] = button.dataset.action.split(':')
  if (action === 'menu') {
    daylight?.close()
    return setMenu(!menu, !e.detail)
  }
  if (action === 'sun') {
    if (menu) setMenu(false,false)
    return daylight.toggle()
  }
  if (action === 'motion') {
    scene.motion(!scene.reduced)
    button.setAttribute('aria-checked',String(scene.reduced))
    return
  }
  if (menu) setMenu(false)
  if (panel === 'edit') editor.patch = readForm()
  if (s.market) {
    if (action==='refresh' || action==='prepare') return syncPrices(action)
    if(action==='catalog' || action==='chatCatalog'){
      const query=action==='chatCatalog'?editor.search:value?{group:value}:{}
      if(action==='chatCatalog'){
        if(editor.thinking || !query || editor.needsReview)return
        const patch=readForm()
        if(!started || Object.keys(patch).some(key=>JSON.stringify(s.settings[key])!==JSON.stringify(patch[key]))){
          if(!app.querySelector('form#request').reportValidity())return
          const before=s.version
          if(!await act('configure',{patch}) || s.version!==before+1)return
        }
        if(problem())return resolve()
      }
      present('review')
      requestAnimationFrame(()=>delivery.openGuests(query))
      return
    }
    if (action==='deliveryCompare') {
      const comparison=delivery?.comparison(value)
      if(!comparison)return toast('Vuelve a comprobar la fecha de entrega.')
      if(comparison.kind && !product(s,value)){
        const key=comparison.kind
        const version=s.version
        try {
          const trial=await call({type:'preview',version,patch:{choices:{[key]:value}}})
          const model=product(trial,value)
          if(panel!=='review' || s.version!==version || !delivery?.comparison(value) || !trial.quote.feasible ||
             !model || model.kind!==key || model.status!=='listed' || comparison.expires<=Date.now())
            return toast('Cambió la propuesta. Vuelve a verificar la entrega.')
          if(!product(s,value)){
            s.catalog.push(model)
            s.alternatives[key].unshift({sku:value,total:trial.quote.total,feasible:true,reasons:[],date:null})
          }
        } catch(error){return toast(error.message)}
      }
      const item=product(s,value)
      if(!item || s.settings.locks.includes(item.kind))return
      if(s.prepared){
        if(!window.confirm('Volverás a editar la propuesta. Los carritos anteriores se mantienen aparte y tendrás que cotizar el nuevo pedido. ¿Continuar?'))return
        if(!await act('reopen'))return
      }
      pick(item.kind)
      if(comparison.rates.size && comparison.version===s.version && comparison.expires>Date.now()){
        shippingPreview=comparison
        clearTimeout(previewTimer)
        previewTimer=setTimeout(()=>{
          shippingPreview=null
          if(panel==='detail')render()
        },comparison.expires-Date.now())
      }
      option=value
      after=true
      display()
      render()
      return
    }
    if (action==='reopen' || action==='cartChange') {
      const hasCarts=app.querySelector('.basket')
      if (hasCarts && !window.confirm('Los carritos abiertos conservarán la selección anterior. Tendrás que preparar y cotizar el nuevo pedido. ¿Volver a editar?')) return
      if (!hasCarts && s.prepared.orders.some(o=>o.costs) && !window.confirm('Al editar tendrás que volver a cotizar el despacho y el montaje. ¿Continuar?')) return
      if (await act('reopen') && action==='cartChange') pick(value)
      return
    }
    if (action==='exclude' || action==='restore') return act(action,{sku:value})
    if (action==='copyRequest') {
      const text = copyRequest(s,Number(value))
      try {
        await navigator.clipboard.writeText(text)
        toast('Solicitud copiada')
      } catch { window.prompt('Copia la solicitud para la tienda',text) }
      return
    }
  }
  if (vendor) {
    if (action === 'exitSupplier') switchRole()
    if (action === 'stock') {
      const left = s.stock[value] ? 0 : 6
      if (await act('stock', { sku: value, stock: left })) {
        const item = product(s, value).name.split(' ·')[0]
        toast(item + (left ? ' · stock repuesto' : ' · sin stock'), 1800)
      }
    }
    if (action === 'delay') await act('delay', { delay: s.delay ? 0 : 2 })
    return
  }
  switch (action) {
    case 'dismiss':
      app.querySelector('.tag')?.remove()
      break
    case 'sample':
      // Una nueva paleta reemplaza el sofá de muestra y mantiene el escritorio.
      await selectStyle(value,fixed?.choices ? (fixed.work ? {work:true} : null) : fixed,true)
      break
    case 'visit': {
      const rooms=roomsFor(s)
      const next=(rooms.findIndex(([key])=>key===previewRoom)+Number(value)+rooms.length)%rooms.length
      visitRoom(rooms[next][0])
      break
    }
    case 'lens':
      if (s.market && (value==='vacant' || value==='furnished')) {
        const show=value==='furnished'
        if (show!==furnished) {
          furnished=show
          scene.furnish(currentOffer(),show)
          render()
        }
        break
      }
      if (s.market && lens!=='photo' && value!=='photo') {
        lens = value
        scene.navigate(lens==='inside'?previewAngle():lens)
        render()
        break
      }
      if (s.market && lens==='photo') furnished=true
      lens = value
      display()
      render()
      if (lens === 'inside') scene.move(previewAngle(), undefined, 0)
      else scene.move('home', undefined, 0)
      break
    case 'style':
      await tryStyle(value)
      break
    case 'extendOffer':
      await selectStyle(sample, { ...fixed, deadline: currentOffer().quote.date })
      break
    case 'start':
      requestIndex++
      await configure(limitsForOffer())
      break
    case 'switch':
      switchRole()
      break
    case 'wipeTo':
      compareAt(wipe === Number(value) ? .5 : Number(value))
      break
    case 'wipe':
      if (wipe !== null) {
        compareAt(null)
      } else {
        if (panel) home()
        compareAt(.5)
      }
      render()
      break
    case 'home':
      closePanel()
      break
    case 'view':
      coverAngle=null
      if (s.market && !panel) {
        room = value
        scene.navigate(room)
        render()
        break
      }
      home()
      room = value
      scene.move(value)
      render()
      break
    case 'full':
      try {
        const doc = paired ? parent.document : document
        if (doc.fullscreenElement) await doc.exitFullscreen()
        else await doc.documentElement.requestFullscreen()
      } catch { toast('Usa el modo de pantalla completa de tu navegador.') }
      break
    case 'plus':
    case 'minus':
      scene.zoom(action === 'plus' ? 0.87 : 1.15)
      break
    case 'copy':
      const link = location.href
      try {
        await navigator.clipboard.writeText(link)
        toast('Enlace copiado')
      } catch { window.prompt('Copia el enlace de la sesión', link) }
      break
    case 'unitPlan': {
      const {openPlan}=await import('./unit-plan.js')
      if(!await openPlan(s.unit.id,loadedPlan)) toast('Abre la ficha del departamento para adjuntar el plano.')
      break
    }
    case 'reset':
      if (confirm('¿Iniciar otra sesión? La propuesta actual se conserva en su enlace.'))
        location.assign(s.market ? (lens==='inside'?'/?vista=3d':'/?vista=planta') : '/')
      break
    case 'edit':
      openEditor()
      break
    case 'preferences':
    case 'chat':
      if (!s.market || s.prepared || editor.thinking && panel==='edit') break
      if (panel!=='edit') openEditor(true)
      else {
        if (action==='chat' && !app.querySelector('form#request').reportValidity()) break
        editor.chat=action==='chat'
        render()
        if (editor.chat) focusChat()
      }
      break
    case 'later': {
      const delay=editor.delay
      if(editor.thinking || !delay)break
      const draft=editor.preview
      const settings=draft?.settings
      if(!draft || !Number.isFinite(Date.parse(delay.expiresAt)) || Date.now()>=Date.parse(delay.expiresAt) ||
          delay.version!==s.version || settings.district!==delay.district || settings.deadline!==delay.deadline ||
          settings.choices[delay.kind]!==delay.original || settings.locks.includes(delay.kind)) {
        toast('Vuelve a consultar las fechas para esta selección.')
        break
      }
      const patch={...editor.patch,deadline:delay.to.date,choices:{...editor.patch.choices,[delay.kind]:delay.sku}}
      const key=++requestIndex
      try {
        await showDraft(patch,key)
        if(key!==requestIndex || panel!=='edit')break
        editor.delay=undefined
        editor.patch=patch
        editor.message='Borrador al '+day(patch.deadline)+' · '+delay.to.name+'. Confirma el despacho al domicilio en Pedidos.'
        const last=editor.history.at(-1)
        if(last?.logistics) last.a='Sin entrega para el '+day(delay.deadline)+'. Primera fecha en '+delay.district+' · '+day(delay.to.date)+'.'
        editor.history=[...editor.history,{q:button.textContent,a:editor.message,mode:'local',logistics:true,focus:delay.kind}].slice(-10)
        saveChat()
        render()
      } catch(e) {toast(e.message)}
      break
    }
    case 'suggest':
      if (editor.thinking) break
      app.querySelector('textarea').value=button.textContent
      await interpret()
      break
    case 'clearChat':
      editor.search=undefined
      editor.delay=undefined
      editor.history=[]
      editor.message=''
      editor.text=''
      editor.needsReview=false
      saveChat()
      render()
      focusChat()
      break
    case 'read':
      if (!editor.thinking) await interpret()
      break
    case 'mic':
      dictate()
      break
    case 'skip':
      scene.skip()
      break
    case 'replay':
      home()
      reveal()
      break
    case 'pick':
      pick(value)
      break
    case 'compare':
      planIndex = -1
      option = value
      after = true
      display()
      render()
      break
    case 'before':
    case 'after':
      after = action === 'after'
      display()
      render()
      break
    case 'reject':
      home()
      break
    case 'accept':
      await configure({ choices: { [kind]: option } })
      break
    case 'save':
      await configure({ choices: s.savings.choices })
      break
    case 'extend':
      if (s.later) await configure({ deadline: s.later.date })
      break
    case 'repair':
      if (s.repairs?.length) await act('repair', { index: planIndex })
      else if (s.repair) await configure({ choices: s.repair.choices })
      break
    case 'plan': {
      const index = Number(value)
      const plan = s.repairs[index]
      const focus = plan.choices[kind] ? kind : Object.keys(plan.choices)[0]
      pick(focus, true, index)
      break
    }
    case 'inspect':
      pick(value, true, planIndex)
      break
    case 'lock': {
      const locks = new Set(s.settings.locks)
      if (locks.has(kind)) locks.delete(kind)
      else locks.add(kind)
      await configure({ locks: [...locks] })
      break
    }
    case 'undo':
      await act('undo')
      break
    case 'resolve':
      resolve()
      break
    case 'review':
      present('review')
      break
    case 'deliveries':
      compareAt(null)
      if (panel === 'delivery') {
        home()
        break
      }
      scene.skip()
      room = 'deliveries'
      scene.split(true)
      present('delivery')
      break
    case 'supplier':
      scene.highlight(s.quote.schedule[Number(value)].supplier)
      app
        .querySelectorAll('aside .line')
        .forEach((row) =>
          row.classList.toggle('selected', row === button && !row.classList.contains('selected')),
        )
      app.querySelectorAll('.plan [data-batch]').forEach(shape => {
        shape.classList.toggle('dim', button.classList.contains('selected') && shape.dataset.batch !== value)
      })
      break
    case 'conditions':
      app
        .querySelector('#conditions')
        .scrollIntoView({ block: 'start', behavior: scene.reduced ? 'instant' : 'smooth' })
      break
    case 'approve':
      if (reviewed === s.version && s.quote.feasible) await act('approve', {}, reviewed)
      break
    case 'print':
      if (panel !== 'review') present('review')
      window.print()
      break
  }
}
document.onkeydown = (e) => {
  if (e.defaultPrevented || e.target.closest?.('dialog[open]')) return
  if (panel==='edit' && editor.chat && e.target.name==='brief' && e.key==='Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    if (!editor.thinking) interpret()
    return
  }
  if (!vendor && e.key === 'Escape') {
    // El mismo Escape que abre la confirmación no debe cerrarla.
    if (s?.sale && panel==='edit') e.preventDefault()
    if (daylight.visible) return daylight.close(true)
    if (menu) setMenu(false)
    else if(panel==='detail' && quoteView?.piece)present('review')
    else if(!waiting && s)closePanel()
  }
}
document.addEventListener('pointerdown', (event) => {
  if (event.target.closest('canvas')) app.querySelector('.tag')?.remove()
  if (menu && !event.target.closest('.menu, [data-action=menu]')) setMenu(false, false)
})
document.addEventListener('focusin', (event) => {
  if (menu && !event.target.closest('.menu, [data-action=menu]')) setMenu(false, false)
})
app.addEventListener('keydown', event => {
  if (vendor || !menu || !event.key.startsWith('Arrow')) return
  // El teclado controla las opciones mientras están abiertas y no mueve la cámara.
  event.stopPropagation()
  event.preventDefault()
  const group = app.querySelector('.view-options')
  if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
    if (group.contains(event.target)) {
      group.open = event.key === 'ArrowRight'
      group.querySelector('summary').focus()
    }
    return
  }
  const controls = [...app.querySelectorAll('.menu :is(button,a,summary)')].filter(el => el.getClientRects().length)
  const step = event.key === 'ArrowDown' ? 1 : -1
  const current = controls.indexOf(event.target)
  const start = current < 0 && step < 0 ? 0 : current
  controls[(start + step + controls.length) % controls.length]?.focus()
})
const events = new EventSource(url + '/events')
events.onmessage = (e) => receive(JSON.parse(e.data))
events.onerror = () => toast('Reconectando con la sesión local…')
