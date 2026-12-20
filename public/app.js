import { daylightButton, daylightControls } from './daylight.js'
import { startVisit } from './host/visit.js'
import { presentation } from './host/presentation.js'
import { hasWorkspace, includesServices, mergePatch, missingWorkspace, workspacePatch } from './host/commands.js'
import { frameObject, frameRoom, roomViews, roomAt, zoomLevels } from './host/rooms.js'
import { categories, optionsFor, propose } from './host/alternatives.js'
import { furnitureKey, legacyFurnitureKey } from './photo/furniture.js'
import { photoModels } from './photo/collection.js'
import { arrangeProduct } from './host/product-detail.js'
import { estimateCatalog, estimateText } from './host/estimate.js'
import { orderTools } from './order-tools.js'
import { ordersPanel, ordersSidebar, copyRequest, serviceAmount, updateServices } from './procurement.js'
import { marketDetail, marketIssue, sourceLine } from './shop.js'
import { showroom, dock, roomsFor, salesHref, viewerExit, viewerOrigin, returnLink } from './showroom.js'
import { btn, brand, confirmLeave, day, delta, money, product, ref, shortage, supplier, icon, linkedRepair, esc, salesEnabled, pilotId, tourId } from './ui.js'
import { marketStyles, styles } from './styles.js'
import { previewPrice, settingsPanel, review, deliveries, detail, issue } from './panels.js'

const app = document.querySelector('#app')
const stage = document.querySelector('#stage')
app.addEventListener('error', e => {
  if (e.target.matches?.('.product-thumb img,.option-photo img')) e.target.remove()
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
const pilot = id===pilotId
const origin = viewerOrigin(params)
const visitNavigation = !paired && !!(pilotId || origin)
function viewQuery(vista) {
  const query=new URLSearchParams({s:id,vista})
  if (origin) query.set('desde',origin)
  return query
}
let shippingPreview, previewTimer, quoteView
const delivery=vendor ? null : orderTools(app,()=>s,call,toast)
if (!vendor) {
  // La impresión manual también incluye los productos de los grupos cerrados.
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
// También debe funcionar al abrir una visita por HTTP en la red local.
const clientId=crypto.randomUUID?.() ?? crypto.getRandomValues(new Uint32Array(4)).join('-')
const events=new EventSource(url+'/events?client='+clientId)
let pendingSnapshot
async function currentSession() {
  const response=await fetch(url,{cache:'no-store'})
  if (!response.ok) throw new Error('Vuelve a abrir la visita.')
  return response.json()
}
// El primer evento ya contiene el plano. Si hay cambios mientras se carga
// el visor, al terminar se aplica la última instantánea completa recibida.
async function initialSession() {
  const first=await new Promise((resolve,reject)=>{
    // Si un intermediario retiene el flujo, la lectura normal permite entrar.
    const fallback=()=>{
      clearTimeout(timeout)
      events.onerror=null
      currentSession().then(resolve,reject)
    }
    const timeout=setTimeout(fallback,5000)
    events.onmessage=event=>{
      clearTimeout(timeout)
      events.onerror=null
      pendingSnapshot=JSON.parse(event.data)
      resolve(pendingSnapshot)
    }
    events.onerror=fallback
  })
  pendingSnapshot??=first
}
let scene = null, loadedPlan=null
if (!vendor) {
  let backDestination
  try {
    const layout=Promise.all([import('./scene-layout.js'),initialSession()]).then(([module])=>{
      if (pendingSnapshot?.unit) backDestination=viewerExit(pendingSnapshot,origin)
      loadedPlan=pendingSnapshot?.unit?.geometry || null
      return module.prepareLayout(loadedPlan)
    })
    const [renderer,prepared]=await Promise.all([import('./scene.js'),layout])
    scene = renderer.createScene(stage, (key,slot)=>pick(key,false,0,slot), loadedPlan, null, walked, prepared)
    // Dar paso a la interfaz entre la construcción del recinto y la del mobiliario.
    await globalThis.scheduler?.yield?.()
  } catch (error) {
    const disconnected=!pendingSnapshot && events.readyState===EventSource.CLOSED
    events.close()
    const exit = backDestination ?? viewerExit({},origin || 'inicio')
    const back = !paired && (visitNavigation || salesEnabled) ? returnLink(exit,'viewer-library') : ''
    const reason=disconnected ? 'No se pudo abrir la sesión. Vuelve a abrir la visita.' :
      'No se pudo abrir la vista 3D. Activa WebGL 2 y la aceleración gráfica en tu navegador y recarga.'
    app.innerHTML = `<div class="loading"><strong>HABITA</strong><span>${reason}</span>${back}</div>`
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
let visit, originView, detailDraft, lastTrial, transitions
const folded=()=>panel==='edit' && !!editor.folded
let messageTimer, speech, draftTimer, refreshing, backgroundPrices
let opening = false
const editable=()=>!vendor && !s.prepared && !s.approved && !s.readOnly && s.editable!==false
const autoSave=()=>!!visit && s.id===id && !!s.sale && editable()
let saving=false, queuedStyle, failedDecision
let reviewed = null
let lens = params.get('vista') === '3d' ? 'inside' : 'photo'
let previewRoom = 'inside'
// El living tiene dos encuadres de portada. El selector sigue mostrando un único ambiente.
let coverAngle = null
const previewAngle = () => coverAngle || previewRoom
let furnished = true, choosingStyle = false, offerPatch
let sample = 'natural', offer = null, fixed = null, sampling = 0
let initialPreview
const currentOffer = () => offer?.version === s.version ? { ...offer, stock: s.stock } : s
const stylePatch = name => s.market ? {style:name} : {choices:styles[name].choices}
const limitsForOffer = () => ({ ...stylePatch(sample), ...fixed })
const browsing = () => (!started || choosingStyle) && !panel
const exploringUnit = () => started && !choosingStyle && !playing && !panel && wipe === null
const cameraState=()=>panel==='edit' ? editor.preview || s : panel==='detail' && after && detailDraft ?
  detailDraft : browsing()?currentOffer():s
const cameraViews=state=>roomsFor(state,visit || state.unit?.geometry ? roomViews(state) : [])
const currentCamera=()=>browsing()?(lens==='inside'?previewRoom:'home'):room
let cameraZoom=1,objectFocus,selectedSlot,selectedSku
function walked(x,z,chosen) {
  if(!s || playing || wipe!==null || waiting || panel && !folded() ||
     browsing() && lens==='photo')return false
  const destination=roomAt(cameraState(),x,z) || (currentCamera()==='home'?'inside':currentCamera())
  if(!chosen && currentCamera()===destination && !objectFocus)return
  if(browsing()) {
    lens='inside'
    previewRoom=destination
  }
  room=destination
  coverAngle=objectFocus=null
  cameraZoom=1
  render()
}
function moveCamera(name,instant=false) {
  objectFocus=null
  cameraZoom=1
  const state=cameraState()
  if ((visit || loadedPlan) && name!=='home' && !(pilot && !loadedPlan && ['piloto','ventana'].includes(name))) {
    if (frameRoom(scene,state,name)) return true
    if (!roomsFor(state).some(([key])=>key===name)) {
      previewRoom=room='inside'
      name='inside'
    }
  }
  scene.move(name,undefined,instant?0:880)
  return true
}
// Un enlace de la unidad conserva la vista, sin incluir dirección, presupuesto ni conversación.
function syncViewLink() {
  if (paired || !s.market || playing || wipe!==null) return
  if (panel && panel!=='review' || lens==='photo' && !started) return
  const target=currentCamera()
  const vista=panel==='review'?'cotizacion':target==='home'?'planta':'3d'
  const query=viewQuery(vista)
  if (vista==='3d') query.set('ambiente',target==='inside' ? coverAngle || target : target)
  if (vista==='planta' && !started && previewAngle()!=='inside') query.set('ambiente',previewAngle())
  if (!started && !furnished) query.set('vacio','1')
  if (!started && sample!=='natural') query.set('estilo',sample)
  if (!started && (!s.unit || pilot)) {
    if (fixed?.choices?.sofa) query.set('sofa','alternativo')
  }
  const search='?'+query
  if (location.search!==search) history.replaceState(null,'',search)
}
// La entrada desde vacío y el barrido parten de lo que ve el comprador,
// incluso si el servidor resolvió todas las referencias sin patch.choices.
async function prepareDesign(before,draft,empty,animate) {
  const different=!before || before.settings.style!==draft.settings.style ||
    JSON.stringify(before.settings.choices)!==JSON.stringify(draft.settings.choices)
  const sweep=animate && !empty && different && before ? await transitions?.prepare() : null
  return ()=>{
    if (empty) {
      furnished=true
      scene.furnish(draft,true)
    } else if (!animate || different || JSON.stringify(before.settings)!==JSON.stringify(draft.settings)) {
      scene.display(draft,true)
      sweep?.()
    }
  }
}
function selectPalette(name) {
  sample=name
  if (s.market && lens==='photo' && !Object.hasOwn(styles,name)) {
    lens='inside'
    scene.move(lens,undefined,0)
  }
}
async function showPalette(patch,index,check) {
  const before=currentOffer(), empty=!furnished || lens==='photo'
  const draft=await previewProduct(patch,index,check)
  if (draft.settings.style!==patch.style) throw new Error('No se pudo aplicar ese estilo.')
  const draw=await prepareDesign(before,draft,empty,true)
  check?.()
  if (index!==requestIndex || !browsing() || draft.version!==s.version || !autoSave())
    throw new Error('Cambió la propuesta. Vuelve a elegir el estilo.')
  selectPalette(patch.style)
  offer=draft
  offerPatch=patch
  if (lens!=='photo') draw()
  render()
  return {patch,draft}
}
async function selectStyle(name, limits = fixed, show = false) {
  const decide=show && autoSave()
  const patch={...stylePatch(name),...limits}
  const index = ++requestIndex
  sampling = index
  try {
    if (decide) {
      const {draft}=await showPalette(patch,index)
      fixed=limits
      await saveDecision(patch,draft)
      return
    }
    const draft = await previewProduct(patch,index)
    if (!browsing()) return
    selectPalette(name)
    fixed = limits
    offer = draft
    visit?.invalidate()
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
    visit?.refresh()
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

async function saveQuote(button, state) {
  button.disabled = true
  button.setAttribute('aria-busy', 'true')
  try {
    const { downloadQuote } = await import('./quote/pdf.js')
    await downloadQuote(state)
    toast('Descarga de la cotización iniciada.')
  } catch (error) {
    console.error('No se pudo generar la cotización.', error)
    toast('No se pudo generar el PDF. Vuelve a intentarlo.')
  } finally {
    button.disabled = false
    button.removeAttribute('aria-busy')
  }
}
function panelWidth() {
  return !isMobile() && panel && !folded() ? app.querySelector('aside')?.offsetWidth || 0 : 0
}
function align() {
  if (vendor) return
  const width=panelWidth()
  scene.align(width*.5)
  if (visit) {
    document.body.style.setProperty('--visit-panel',width+'px')
    document.body.style.setProperty('--visit-bottom',Math.max(0,innerHeight-stage.getBoundingClientRect().bottom)+'px')
  }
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
  transitions?.cancel()
  align()
  if (objectFocus) reframeObject(objectFocus,cameraZoom)
  syncRole()
})
function nav() {
  const views = [['home', 'Planta', 'plan'], ...(loadedPlan ? cameraViews(cameraState()) : roomsFor(s))]
  // La barra deja los dos primeros dormitorios a un toque. Los demás recintos
  // siguen disponibles en pantallas angostas sin desplazar la barra.
  const direct = views.filter(([id])=>['home','inside','living','kitchen','bedroom','bedroom2','bathroom'].includes(id))
  const more = views.filter(view=>!direct.includes(view))
  const selected = more.find(([id])=>id===room)
  const compact = label => label.replace(/^Dormitorio (\d+)$/, '<span>Dorm<span class="room-suffix">itorio</span> $1</span>')
  return `<nav aria-label="Ambientes">
    ${direct.map(([key,label,symbol])=>btn('view:'+key,compact(label),symbol,room===key?'active':'',label)).join('')}
    ${more.length ? `<label class="other-rooms ${selected?'active':''}">
      ${selected ? compact(selected[1]) : 'Más'}${icon('chevron')}
      <select name="visit-room" aria-label="Otros ambientes">
        <option value="" disabled ${selected?'':'selected'}>Más ambientes</option>
        ${more.map(([id,label])=>`<option value="${id}" ${id===room?'selected':''}>${label}</option>`).join('')}
      </select></label>` : ''}
    </nav>${visit?'':'<div class="zoom">'+btn('plus', '', 'plus', 'round', 'Acercar')+btn('minus', '', 'minus', 'round', 'Alejar')+
    btn('home', '', 'home', 'round', 'Restablecer vista')+'</div>'}`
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
const visibleReturn = () => visitNavigation || browsing() || (!paired && (exploringUnit() || s.sale))
function canArrange() {
  return visit && !s.prepared && !s.approved && !playing && wipe===null &&
    (!panel || panel==='detail' || panel==='edit' && !editor.thinking && editor.preview) &&
    (!browsing() || furnished && lens!=='photo')
}
function arrangementMenu() {
  if(!canArrange())return ''
  const {placements}=cameraState()
  if(!placements.length)return ''
  return `<details class="arrange-items">
    <summary data-action="arrangeFurniture">${icon('sofa')}Mover muebles${icon('chevron')}</summary>
    ${placements.map(({kind},i)=>{
      const name=kind==='console'?'rack con TV':categories[kind][0]
      const n=placements.filter(p=>p.kind===kind).length>1?' '+(Number(legacyFurnitureKey(placements,i).split(':')[1])+1):''
      return `<button type="button" data-action="moveFurniture" data-index="${i}">${icon(kind)}${name[0].toUpperCase()+name.slice(1)+n}</button>`
    }).join('')}
  </details>`
}
function moveFurniture(index) {
  if(!canArrange() || index<0)return
  visit.stop()
  if(panel==='edit') {
    if(!app.querySelector('#request').reportValidity())return
    editor.patch=readForm()
    foldEditor(true)
  }
  return visit.moveFurniture(index)
}
// El índice de la escena solo vale en esta versión. La clave de la plaza
// es la que puede viajar en la propuesta, incluso si cambia el orden.
function instances(state,sku) {
  const {placements,settings}=state
  return placements.flatMap((place,index)=>{
    if (place.itemId || (place.sku ?? settings.choices[place.kind])!==sku) return []
    const key=furnitureKey(placements,index)
    const slot=place.slot ?? legacyFurnitureKey(placements,index)
    if (settings.removedFurniture?.includes(key) ||
        settings.customItems?.some(item=>item.slot===slot || item.slot===key)) return []
    return [{index,key,slot,kind:place.kind,number:Number(legacyFurnitureKey(placements,index).split(':')[1])+1}]
  })
}
function chooseRemoval(model,group,selected,changed) {
  const dialog=document.createElement('dialog')
  dialog.id='remove-furniture'
  dialog.setAttribute('aria-labelledby','remove-title')
  const label=group[0].kind==='chair'?'silla':categories[group[0].kind][0]
  const female=['cama','silla','mesa','alfombra','lavadora'].includes(label.split(' ')[0])
  const tv=model.kind==='tv'
  const one=tv?'Quitar rack y televisor':'Quitar '+(female?'esta ':'este ')+label
  const all='Quitar '+(female?'todas':'todos')+' ('+group.length+')'
  const description=tv?'El televisor forma parte del conjunto del rack. Se quitarán ambos de la escena y de la cotización.' :
    group.length===1?'Queda un ejemplar.':group.length+' ejemplares en esta propuesta.'
  dialog.innerHTML=`<form method="dialog">
    <h2 id="remove-title">${esc(model.name)}</h2>
    <p>${changed?'La propuesta cambió. Revisa tu selección. ':''}${description}</p>
    ${tv?'':`<label>Ejemplar<select name="instance">
      <option value="" disabled>Elige el ejemplar</option>
      ${group.map(({key,number})=>`<option value="${esc(key)}">${esc(label)} ${number}</option>`).join('')}
    </select></label>`}
    <button value="one" class="primary">${esc(one)}</button>
    ${group.length>1?`<button value="all">${all}</button>`:''}
    <button value="cancel" ${tv?'autofocus':''}>Cancelar</button>
  </form>`
  const field=dialog.querySelector('select')
  if (field) {
    field.value=selected?.key ?? ''
    field.onchange=()=>{dialog.querySelector('[value=one]').disabled=!field.value}
    field.onchange()
  }
  document.body.append(dialog)
  dialog.showModal()
  return new Promise(resolve=>{
    dialog.onclose=()=>{
      dialog.remove()
      resolve({action:dialog.returnValue,key:field?.value ?? group[0].key})
    }
  })
}
async function removeFurniture(index,sku) {
  if (!autoSave() || waiting) return false
  let state=cameraState()
  const place=state.placements[index]
  if (index!=null && !place) throw new Error('Vuelve a seleccionar la pieza.')
  if (place) sku=place.sku ?? state.settings.choices[place.kind]
  let changed=false
  while (autoSave()) {
    const model=product(state,sku)
    // El cotizador añade una TV por el rack seleccionado. Solo el rack
    // tiene una posición física que se pueda retirar y deshacer.
    const tv=model?.kind==='tv'
    const {choices,locks}=state.settings
    const group=instances(state,tv?choices.console:sku)
    if (tv && (sku!==choices.tv || group.length!==1 || group[0].kind!=='console'))
      throw new Error('Revisa el conjunto del rack y el televisor en la propuesta actual.')
    if (!model || !group.length) throw new Error('La pieza ya no está disponible en esta propuesta.')
    if ((tv || model.kind==='console') && (locks.includes('console') || locks.includes('tv')))
      throw new Error('Primero libera el rack y el televisor para retirar el conjunto.')
    if (locks.includes(model.kind)) throw new Error('Primero libera la pieza que pediste conservar.')
    const selected=tv?group[0]:changed?null:group.find(item=>index!=null ? item.index===index :
      item.slot===selectedSlot || item.key===selectedSlot)
    if (!changed && !selected && (index!=null || selectedSlot))
      throw new Error('Vuelve a seleccionar el ejemplar en Mover muebles.')
    let keys=[group[0].key]
    if (tv || group.length>1 || changed) {
      const {action,key}=await chooseRemoval(model,group,selected,changed)
      if (!['all','one','changed'].includes(action)) return false
      if (action!=='changed') {
        const latest=await currentSession()
        if (latest.id!==id || !latest.sale || latest.unit?.id!==s.unit.id) throw new Error('Cambió la propuesta.')
        if (latest.version>s.version) receive(latest)
      }
      if (state.version!==s.version || action==='changed') {
        state=s
        changed=true
        continue
      }
      if (action==='one' && !group.some(item=>item.key===key)) return false
      keys=action==='all'?group.map(item=>item.key):[key]
    }
    const removedFurniture=[...new Set([...(state.settings.removedFurniture ?? []),...keys])]
    const patch=panel==='edit'?editor.patch:initialPatch()
    await saveDecision({...patch,removedFurniture})
    return true
  }
  return false
}
function bedRemovalActions() {
  if (!autoSave() || editor.chat || !editor.preview || editor.preview.settings.locks.includes('bed')) return
  const {placements}=editor.preview
  for (const field of app.querySelectorAll('[data-bed-id]')) {
    const room=field.dataset.bedId.split(':')[0]
    placements.forEach(place=>{
      if (place.kind!=='bed' || !place.sku || !place.id?.startsWith(room+':')) return
      const label='Quitar cama '+(Number(place.id.split(':').at(-1))+1)
      field.closest('.bed-row').insertAdjacentHTML('beforeend',
        `<button type="button" data-action="removeBed" data-key="${esc(place.id)}" title="${label}" aria-label="${label}">${icon('minus')}</button>`)
    })
  }
}
function movementAction() {
  if(!canArrange())return
  const {placements}=cameraState()
  const detail=panel==='detail'
  const selected=detail ? kind : editor.options?.kind
  if(!selected)return
  const type=selected==='tv'?'console':selected
  const single=placements.filter(place=>place.kind===type).length===1
  const index=placements.findIndex((place,i)=>place.kind===type &&
    (single || (place.slot ?? legacyFurnitureKey(placements,i))===selectedSlot))
  if(index<0)return
  const label=selected==='tv'?'Mover con el rack':'Mover y girar'
  const target=app.querySelector(detail?'.product-amount':'.chat-options')
  target?.insertAdjacentHTML(detail?'afterend':'beforebegin',
    `<button type="button" class="move-furniture" data-action="moveFurniture" data-index="${index}">${icon('orbit')}${label}</button>`)
}
const photoAction=()=>autoSave() ?
  '<button type="button" data-action="photo" aria-haspopup="dialog" title="Agregar un mueble" hidden>'+icon('photo')+'Agregar un mueble</button>':''
function unitMenu() {
  const exit=s.market && viewerExit(s,origin)
  const doc = paired ? parent.document : document
  const view = `<details class="view-options">
    <summary>${icon('orbit')}Opciones de vista${icon('chevron')}</summary>
    <p class="tour-help">Arrastra para mirar y toca el suelo para caminar. Acerca con dos dedos o con la rueda. En el teclado usa W, A, S y D.</p>
    ${doc.fullscreenEnabled ? btn('full', doc.fullscreenElement ? 'Salir de pantalla completa' : 'Pantalla completa','full') : ''}
    <button type="button" role="switch" data-action="motion" aria-checked="${scene.reduced}">
      Reducir movimiento<span aria-hidden="true"></span>
    </button>
    ${exploringUnit() ? btn('replay','Repetir animación','play') : ''}
    ${browsing() && s.market && !loadedPlan && lens!=='photo' && Object.hasOwn(styles,sample)
      ? btn('lens:photo','Imagen de referencia','photo') : ''}
    ${s.unit && !browsing() && (!pilot || loadedPlan) ? btn('unitPlan','Ver mi plano','plan') : ''}
  </details>`
  const undo = started && s.canUndo && !s.prepared && !s.approved && !problem() && (!visit || !panel)
    ? btn('undo',s.sale?'Revertir propuesta guardada':'Deshacer último cambio','undo') : ''
  const identity = s.market ? `<div class="menu-unit">
    <div><b>${esc(s.unit?.label || 'Olivo 604')}</b><small>${s.sale?'Propuesta '+esc(id):esc(s.settings.district)+' · '+(s.unit?.area ?? 42.6).toLocaleString('es-CL')+' m²'}</small></div>
    ${btn('copy','','link','round',s.sale?'Copiar enlace de la propuesta':'Copiar enlace de la unidad')}
  </div>
  <div class="menu-links">
    ${photoAction()}
    ${arrangementMenu()}
    ${s.sale?'<button type="button" data-action="offers" aria-haspopup="dialog" aria-controls="offer-dialog" hidden>'+icon('layers')+'Cotización</button>':''}
    ${visibleReturn() ? '' : returnLink(exit)}
    ${salesEnabled && s.unit ? `<a class="sales-list" target="_top" href="${esc(s.sale && exit.href.startsWith('/ventas.html') ? exit.href : salesHref(s))}">${icon('layers')}Propuestas</a>`:''}
    ${salesEnabled?`<a target="_top" href="/unidades.html">${icon('home')}Mis proyectos</a>`:`<a target="_top" href="/inicio.html">${icon('home')}Inicio</a>`}
  </div>` : `<small>${ref(s)} · Simulación</small>
    ${!paired ? `<a class="provider-link" target="_blank" href="/?s=${id}&proveedor" rel="noopener">${icon('open')} Abrir proveedor</a>` : ''}
    ${btn('copy','Copiar enlace','link')}`
  const next = !s.market ? btn('reset','Nuevo ensayo','plus') :
    s.sale || origin==='ficha' ? '' : s.unit ? `<a target="_top" href="/unidades.html?unidad=${s.unit.id}">${icon('edit')}Editar unidad</a>` :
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
    visit?.syncMenu(app.querySelector('#unit-menu'))
    if (focus) app.querySelector('.menu :is(a,button,summary)')?.focus({preventScroll:true})
  } else {
    visit?.syncMenu(null)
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
      piece:panel==='detail'?kind:null,
      sku:selectedSku
    }
  }
  const content =
    panel === 'edit'
      ? settingsPanel(s, { ...editor, started, guided:!!visit })
      : panel === 'review'
        ? s.market ? ordersPanel(s) : review(s)
        : panel === 'delivery'
          ? deliveries(s)
          : panel === 'detail'
            ? s.market ? marketDetail(s,kind,option,after,shippingPreview?.rates,!!quoteView?.piece,selectedSku) : detail(s, kind, option, after, planIndex)
            : panel === 'issue'
              ? s.market ? marketIssue(s) : issue(s, planIndex)
              : ''
  reviewed = panel === 'review' ? s.version : null
  document.body.className = [cover ? 'showroom ' + lens : '', exploringUnit() ? 'exploring' : '',
    wipe !== null ? (s.market ? 'wiping market-wipe' : 'wiping') : '', !started ? 'empty' : '', panel && !folded() ? 'with-panel' : '', closeUp ? 'near' : '', playing ? 'playing' : '', visit?'commercial':'', folded()?'visit-folded':''].join(
    ' ',
  )
  const label = esc(s.unit?.label || 'Olivo 604')
  const exploring = exploringUnit()
  const actions = [
    !playing && wipe===null ? photoAction() : '',
    s.market && ((cover && lens!=='photo') || exploring || visit && ['detail','edit'].includes(panel)) ? daylightButton : '',
    (s.market ? exploring : started && !playing && wipe === null)
      ? btn('wipe', 'Antes y después', 'compare', 'compare-trigger', 'Antes y después') : '',
    !s.market && started && !playing && wipe === null
      ? btn('deliveries','Entregas','layers',panel === 'delivery' ? 'active' : '') : '',
    s.market && exploring && !s.prepared ? btn('catalog','Catálogo','tune','catalog-nav') : '',
    s.market && exploring && !s.quote.feasible ? btn('review','Pedidos','layers') : '',
    paired ? btn('switch', 'Proveedor', 'split', 'switch-role', 'Mostrar u ocultar proveedor') : ''
  ].join('')
  const exit=s.market && viewerExit(s,origin)
  const identity=s.market && !paired
    ? `<a class="identity" href="${salesEnabled?'/inicio.html':'/ventas.html'}" aria-label="HABITA, ${salesEnabled?'inicio':'sala de ventas'}" title="${salesEnabled?'Volver al inicio':'Volver a ventas'}">${brand}</a>
      ${visibleReturn() && (!cover || visitNavigation) ? returnLink(exit,s.sale?'viewer-library sale-return':'viewer-library') : ''}`
    : `<button class="identity" aria-label="Volver a ${label}" data-action="home">${brand}</button>`
  app.innerHTML = `<header>${identity}
    ${s.market ? '' : '<span class="badge">Demo</span>'}
    <div class="actions">${actions}
      <button type="button" class="round" data-action="menu" aria-label="Más opciones" aria-expanded="${menu}">${icon('dots')}</button>
    </div></header>
    ${menu ? unitMenu() : ''}
    ${playing ? `<div class="intro progress"><small>${label}</small><h1 class="total">Equipamiento</h1><div></div></div>` : ''}
    ${wipe !== null ? wipeControls() : panel ? `<aside class="glass ${panel}">${content}</aside>` : cover ? showroom(currentOffer(), sample, lens, fixed, furnished,previewRoom,visitNavigation && exit,cameraViews(currentOffer())) : playing ? '' : dock(s)}
    ${
      wipe !== null || cover ? '' : comparing && !visit
        ? `<div class="comparison glass"><div><small>${after ? bundle ? Object.keys(bundle.choices).length + (Object.keys(bundle.choices).length === 1 ? ' cambio' : ' cambios') : 'Alternativa' : 'Original'} · ${selected.width.toLocaleString('es-CL')} cm de ancho</small><b>${selected.name.split(' ·')[0]}</b></div>
       <div><small>${withShipping ? (after?'Cambio con envío':'Con envío') : after ? s.market ? 'Diferencia sin envío' : (proposal.date === s.quote.date ? 'Misma fecha' : 'Nueva fecha') + ' · ' + day(proposal.date) : 'Total anterior'}</small>
       <b>${withShipping ? (after?delta(alternativePrice.delivered-homePrice.delivered):money(homePrice.delivered)) : after ? delta(proposal.total - s.quote.total) : money(s.quote.total)}</b></div></div>`
        : panel
          ? ''
          : playing
            ? btn('skip', 'Saltar animación', 'arrow', 'skip active')
            : nav()
    }
    ${!cover && !panel && !playing && wipe === null && room === 'home' ? `<div class="hint">${icon('orbit')} Toca el suelo para entrar al departamento</div>` : ''}`
  // Mantener el ancho de la planta durante el fundido y las paletas a mano.
  // Ya se guardó la elección. Pedidos debe leer esa versión sin reenviarla.
  if (cover && choosingStyle) {
    const action=app.querySelector('.opening [data-action=start]')
    if (action) {
      action.dataset.action='review'
      action.innerHTML='Pedidos'+icon('arrow')
    }
  }
  delivery.render(panel==='review' && s.market)
  if (visit && panel==='detail') arrangeProduct(app.querySelector('aside'),s,kind,after && option,detailDraft,selectedSku)
  if(visit && (panel==='detail' || panel==='edit'))movementAction()
  if (panel==='edit') bedRemovalActions()
  // Preparar solo los modelos que se ofrecen en la ficha o la conversación.
  const alternatives=panel==='edit' && editor.chat ? optionsFor(editor.preview,editor.options).map(item=>item.sku)
    : panel==='detail' ? [...app.querySelectorAll('aside [data-action^="compare:"]:enabled')].map(row=>row.dataset.action.slice('compare:'.length))
    : []
  scene.prepareAlternatives(panel==='edit' ? editor.preview : s,alternatives)
  if (visit && panel==='edit') {
    app.insertAdjacentHTML('beforeend','<div class="visit-return">'+
      btn('unfold','Editar propuesta','edit')+nav()+'</div>')
  }
  visit?.syncCamera()
  if (s.market) daylight.update(s)
  visit?.refresh()
  visit?.syncMenu(app.querySelector('#unit-menu'))
  if (panel==='review') visit?.syncFurniture(app.querySelector('.order-scroll'))
  syncTrial()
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
      if(quoteView.piece) {
        const buttons=list.querySelectorAll('[data-action="pick:'+quoteView.piece+'"]')
        Array.from(buttons).find(button=>!quoteView.sku || button.closest('[data-sku]')?.dataset.sku===quoteView.sku)
          ?.focus({preventScroll:true})
      }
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
  scene.display(s, started, preview, panel === 'detail' && option ? kind : null, objectFocus?.slot)
  if (visit && panel==='detail' && option) {
    const label=stage.querySelector('.measurement')
    const model=product(s,after?option:s.settings.choices[kind])
    if (label && model) label.textContent=model.width.toLocaleString('es-CL')+' cm de ancho'
  }
}
// navigate conserva la pose real (incluidos arrastre, rueda y teclado) al
// salir de una vista. La toma del objeto sustituye el destino en el mismo
// cuadro. Los recintos adicionales usan internamente la cámara «inside».
function rememberView() {
  if (!visit || originView || !started) return
  const view=objectFocus && loadedPlan || roomViews(s).some(item=>item.id===room) ? 'inside' : room
  originView={room,view,zoom:cameraZoom,focus:objectFocus}
  scene.skip()
  scene.navigate(view==='inside'?'home':'inside')
}
function restoreView() {
  const {view,zoom,focus,room:previous}=originView
  originView=null
  room=previous
  objectFocus=focus
  cameraZoom=zoom
  // Si la toma y el ambiente comparten nombre, navigate restablecería
  // el valor de fábrica. Cambiar la clave sin dibujar un paso intermedio.
  scene.move(view==='inside'?'home':'inside',undefined,0)
  scene.navigate(view)
}
function home(stay = false) {
  choosingStyle=false
  const returning=originView && (panel==='detail' || panel==='edit')
  const keepCamera=visit && started && panel==='edit' && !returning
  lastTrial=detailDraft=null
  requestIndex++
  if (!keepCamera) {
    objectFocus=null
    cameraZoom=1
  }
  if (!s.market) lens = 'photo'
  if (!started && !offer && (sample !== 'natural' || fixed)) selectStyle(sample)
  compareAt(null)
  menu = false
  planIndex = 0
  dismissNotice()
  panel = ''
  visit?.invalidate()
  option = ''
  after = false
  if (browsing() && s.market) {
    room = lens === 'inside' ? previewRoom : 'home'
    moveCamera(lens==='inside' ? previewAngle() : room)
  } else if (returning) restoreView()
  else if (stay) room = scene.resume(kind)
  else if (!keepCamera) {
    room = 'home'
    scene.skip()
    scene.split(false)
  }
  display()
  render()
}
function present(name,keepScene=false) {
  if (choosingStyle) room=currentCamera()
  choosingStyle=false
  requestIndex++
  const keepView=visit && name==='edit'
  if (!keepView) {
    objectFocus=null
    originView=detailDraft=lastTrial=null
  }
  compareAt(null)
  dismissNotice()
  if (playing) scene.skip()
  if (panel === 'delivery' && name !== 'delivery') scene.split(false)
  panel = name
  option = ''
  after = false
  if (!keepView && name !== 'detail' && name !== 'delivery') {
    room = 'home'
    cameraZoom=1
    scene.move('home')
  }
  if (!keepScene) display()
  render()
}
function editBed(id) {
  if(panel!=='edit')openEditor()
  else {
    editor.patch=readForm()
    editor.chat=false
    editor.folded=false
    render()
  }
  const field=Array.from(app.querySelectorAll('[data-bed-id]')).find(f=>f.dataset.bedId===id)
  if(!field)return
  field.closest('details').open=true
  field.focus()
  field.scrollIntoView({block:'center'})
}
function pick(key, auto = false, index = 0, slot, sku) {
  if (waiting) return
  if(key==='bed' && !auto && !s.prepared && !s.approved && visit) {
    const beds=cameraState().placements.filter(p=>p.kind==='bed')
    const bed=beds[Number(slot?.split(':')[1]??0)]
    if(bed?.sku && bed.id)return editBed(bed.id)
  }
  selectedSlot=slot
  const instance=typeof slot==='string' && slot.startsWith(key+':') ? Number(slot.split(':')[1])+1 : undefined
  if (visit && !auto && browsing() && lens!=='photo' && furnished) openEditor(true)
  if (visit && !auto && (panel==='edit' || panel==='detail' && detailDraft && after && key!==kind)) {
    if (panel==='detail') openEditor(true)
    if (!editor.preview || !app.querySelector('#request').reportValidity()) return
    if (editor.thinking) {
      requestIndex++
      editor.thinking=false
      render()
    }
    if(instance && propose(editor.preview,key).reason) {
      const {placements}=editor.preview
      return moveFurniture(placements.findIndex((_,i)=>legacyFurnitureKey(placements,i)===slot))
    }
    const calls=[{name:'findProducts',args:{kind:key}}]
    if (instance) calls.push({name:'focusObject',args:{kind:key,instance}})
    return visit.shortcut(null,calls)
  }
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
  // Pedidos identifica el modelo, la escena identifica además el ejemplar.
  // Una nueva selección sin esos datos vuelve a la referencia de la familia.
  if (slot && !sku) {
    const {placements}=s
    sku=placements.find((p,i)=>p.kind===key && (p.slot ?? legacyFurnitureKey(placements,i))===slot)?.sku
  }
  if (visit && panel==='detail' && key===kind && sku===selectedSku) return focusObject(key,undefined,instance)
  selectedSku=sku
  rememberView()
  objectFocus=null
  detailDraft=lastTrial=null
  requestIndex++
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
  room = visit ? categories[key]?.[1] || 'home' : 'focus'
  display()
  render()
  if (visit) focusObject(key,undefined,instance)
  else scene.focus(key)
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
  visit?.invalidate()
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
function receive(next,own=false) {
  if (next.id!==id || visit && (!!next.sale!==!!s.sale || next.unit?.id!==s.unit.id)) {
    visit?.destroy()
    return
  }
  if(!vendor && JSON.stringify(loadedPlan)!==JSON.stringify(next.unit?.geometry || null)) {
    location.replace('/?'+viewQuery('planta'))
    return
  }
  if (s && (s.version > next.version || s.approved || (s.version === next.version && !next.approved))) return
  const prev = s
  document.querySelector('#remove-furniture[open]')?.close('changed')
  s = next
  if (own) {
    // La escena ya muestra la decisión. Confirmarla no debe interrumpir un
    // fundido, invalidar el turno de voz ni volver a encuadrar la cámara.
    if (browsing()) room=lens==='inside'?previewRoom:'home'
    choosingStyle=browsing() && own==='design'
    started=true
    offer=offerPatch=fixed=lastTrial=detailDraft=null
    sample=s.settings.style
    furnished=true
    failedDecision=null
    if (panel==='detail') {
      panel=quoteView?.piece?'review':''
      option=''
      after=false
      originView=null
    }
    if (objectFocus) {
      const index=prev.placements.findIndex((place,i)=>(place.slot ?? legacyFurnitureKey(prev.placements,i))===objectFocus.slot)
      const target=index<0?null:furnitureKey(prev.placements,index)
      const current=s.placements.findIndex((p,i)=>target?furnitureKey(s.placements,i)===target:p.kind===objectFocus.kind)
      if (current<0) objectFocus=selectedSlot=null
      else if (target) objectFocus.slot=selectedSlot=s.placements[current].slot ?? legacyFurnitureKey(s.placements,current)
    }
    if (panel==='edit') {
      editor.preview=s
      editor.patch={}
    }
    render()
    if (panel==='edit') editor.initial=JSON.stringify(readForm())
    return
  }
  choosingStyle=false
  if (prev && visit) {
    objectFocus=null
    lastTrial=detailDraft=null
    option=''
    after=false
    editor.preview=null
    visit.invalidate()
    visit.refresh()
  }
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
    if (visit && panel==='edit') {
      editor.thinking=false
      showDraft(readForm(),++requestIndex).then(render).catch(error=>toast(error.message))
    }
    daylight.update(s)
    if (panel==='review') render()
    return
  }
  if (!prev) {
    // La guía acompaña tanto el diseño de la unidad como las propuestas de
    // compradores. Cada uno conserva su sesión, permisos y borrador.
    if (!paired && (s.sale || salesEnabled && s.market && s.unit?.id===id)) visit=mountVisit()
    if (protectDraft()) window.addEventListener('beforeunload',guardSaleDraft)
    const incoming=!paired && params.get('encargo')==='1' && ['3d','planta'].includes(params.get('vista'))
    const brief=incoming ? takeBrief() : ''
    if (!s.market && !paired) history.replaceState(null,'','?s='+id)
    if (s.market) lens = ['planta','cotizacion','logistica','domicilio','catalogo'].includes(params.get('vista')) ? 'home' : 'inside'
    const fromCover = !started && s.market && (!s.unit || pilot)
    const view = s.market ? params.get('ambiente') : null
    if ((!s.unit || pilot && !loadedPlan) && ['piloto','ventana'].includes(view)) coverAngle=view
    if (cameraViews(s).some(([key])=>key===view))previewRoom=view
    if (s.market && !started && params.get('vacio')==='1') furnished=false
    if (started && s.market && params.get('vista')==='3d' && !s.prepared && !problem()) {
      room=previewRoom
      moveCamera(previewAngle(),true)
    }
    if(loadedPlan && (lens==='photo' || params.get('vista')==='planta')) lens='home'
    const initialStyle=params.get('estilo')
    if (!started && s.market) {
      if (Object.hasOwn(marketStyles,initialStyle)) sample=initialStyle
      if (fromCover && params.get('sofa')==='alternativo' && Object.hasOwn(styles,sample)) {
        fixed={...fixed,choices:{sofa:sample==='clay'?'194.828.19':'132851667'}}
      }
      // Las preferencias que la portada aportó al piloto son el punto de partida.
      initialPreview=JSON.stringify(limitsForOffer())
    }
    if (brief && !s.prepared && !s.approved && !problem() && !(started && featured())) {
      // Interpretar y previsualizar son operaciones de lectura. El refresco
      // de precios guarda una nueva versión, por lo que aquí queda a petición.
      syncViewLink()
      openEditor(true)
      if (pilot && !params.has('sol')) daylight.setLighting('studio')
      app.querySelector('textarea[name=brief]').value=brief
      interpret(true)
      return
    }
    display()
    render()
    if ((id===tourId || pilot) && !params.has('sol')) daylight.setLighting(pilot?'studio':'day')
    if (!started && s.market && (fixed || sample!=='natural')) selectStyle(sample)
    if (!started) {
      if (lens === 'inside') {
        moveCamera(previewAngle(),true)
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
    // Una actualización en segundo plano invalidaría el turno de voz en curso.
    if (s.market && !visit && !s.prepared && s.catalog.some(item =>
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
          if(params.get('vista')==='tiendas')delivery.showStores()
          else delivery.open(tool=>{
            if(params.get('vista')==='catalogo')tool.openGuests({})
            else if(params.get('vista')==='domicilio')tool.openGuests()
            else if(params.get('vista')==='logistica')tool.openStores()
            else tool.openAppliances()
          })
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
  let response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Habita-Client':clientId },
      body: JSON.stringify(data),
    })
    if (response.ok) return await response.json()
  } catch (error) {
    // El servidor pudo guardar el cambio antes de perder la respuesta.
    // Leer de nuevo es seguro incluso cuando no se debe repetir la acción.
    await currentSession().then(receive).catch(()=>{})
    throw new Error('No se pudo confirmar la respuesta. Revisa la conexión e inténtalo de nuevo.',{cause:error})
  }
  if (response.status === 409) receive(await currentSession())
  const result = await response.json().catch(() => ({}))
  throw new Error(result.error || 'Revisa tu conexión con el servidor de HABITA.')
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
  const download = app.querySelector('[data-action=print]:enabled')
  if (download) download.disabled = true
  try {
    receive(await call({ type, version, ...values }))
    return true
  } catch (e) {
    toast(e.message)
    return false
  } finally {
    waiting = false
    if (download) download.disabled = false
    visit?.refresh()
  }
}
// Cada visor pertenece a una sola propuesta. Mientras configure está en curso
// la última paleta solicitada espera la versión confirmada de la anterior.
async function saveDecision(patch,draft) {
  if (!autoSave() || waiting || draft && (draft.id!==id || draft.version!==s.version))
    throw new Error('Cambió la propuesta. Revisa la selección.')
  if (draft && s.configured && JSON.stringify(draft.settings)===JSON.stringify(s.settings)) {
    offer=offerPatch=failedDecision=null
    if (panel==='edit') {
      editor.patch={}
      editor.preview=s
      render()
      editor.initial=JSON.stringify(readForm())
    }
    return
  }
  const version=s.version
  waiting=saving=true
  // La respuesta sustituirá los campos del formulario. Las demás paletas
  // siguen disponibles para encadenar una elección sin perder datos escritos.
  const controls=app.querySelectorAll('#request :enabled:not([data-action^="style:"])')
  for (const control of controls) control.disabled=true
  try {
    const next=await call({type:'configure',version,patch})
    if (!autoSave() || next.id!==s.id || !next.sale || next.unit?.id!==s.unit.id ||
        ['photoModel','photoModels','furnitureMoves'].some(key=>key in patch &&
          JSON.stringify(next.settings[key])!==JSON.stringify(patch[key])) ||
        s.version!==version || next.version!==version+1 || !next.configured ||
        draft && JSON.stringify(next.settings)!==JSON.stringify(draft.settings))
      throw new Error('No se pudo confirmar el diseño. Revisa la versión de la propuesta.')
    if (draft && patch.work && hasWorkspace(draft) && !hasWorkspace(next))
      throw new Error('No se confirmó el escritorio con su silla.')
    if (patch.removedFurniture) {
      const confirmed=new Set(next.settings.removedFurniture ?? [])
      if (confirmed.size!==patch.removedFurniture.length || patch.removedFurniture.some(key=>!confirmed.has(key)) ||
          next.placements.some((_,i)=>confirmed.has(furnitureKey(next.placements,i))))
        throw new Error('El servidor no confirmó la retirada. Se conserva la pieza.')
    }
    receive(next,draft?'design':'furniture')
    if (!draft) display()
    if (draft) toast('Diseño guardado en la propuesta',2400)
  } catch (error) {
    queuedStyle=null
    if (autoSave() && (draft || s.version!==version)) {
      // No se reenvía automáticamente una configuración sobre cambios ajenos.
      failedDecision=patch
      if (s.version!==version || panel!=='edit' && started) {
        if (panel!=='edit') openEditor()
        editor.patch=patch
        editor.preview=null
        const index=++requestIndex
        render()
        await showDraft(patch,index).catch(()=>{})
        if (panel==='edit' && index===requestIndex) render()
      }
      error=new Error('Cambio sin confirmar. Revisa la propuesta antes de guardar. '+error.message)
      toast(error.message,6500)
    }
    throw error
  } finally {
    waiting=saving=false
    for (const control of controls) if (control.isConnected) control.disabled=false
    visit?.refresh()
    const next=queuedStyle
    queuedStyle=null
    if (next && autoSave()) {
      if (next.action==='sample' && !panel) selectStyle(next.value,null,true)
      else if (next.action==='style' && panel==='edit') tryStyle(next.value)
    }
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
  failedDecision=null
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
// Una visita guardada puede volver a abrirse después de su fecha objetivo.
// Usamos la fecha local del servidor para simular, sin alterar la visita.
const initialPatch=()=>!started ? limitsForOffer() :
  visit && s.settings.deadline<s.today ? {deadline:s.today} : {}
function openEditor(chat=false,compact=false,keepScene=false) {
  const fromCard=visit && panel==='detail' && after && detailDraft
  editor = { mode: s.market ? editor.preference || 'device' : editor.mode, preference:editor.preference,
    text: '', patch:initialPatch(), message: '',chat,folded:compact,
    history: s.market?loadChat():[], preview: fromCard || (started ? s : currentOffer()) }
  present('edit',keepScene)
  if (s.market) editor.initial=JSON.stringify(readForm())
  if (fromCard) {
    editor.patch=mergePatch(editor.patch,{choices:{[kind]:fromCard.settings.choices[kind]}})
    detailDraft=null
    render()
  }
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
    work: editor.patch.work ?? editor.preview?.settings.work ?? s.settings.work ?? false,
    ...(s.market ? {district:destination(f.district) || f.district.value,priority:f.priority.value} : {}),
  }
}
function stopDictation() {
  if (!speech) return
  const current=speech
  speech=null
  current.onend=current.onresult=current.onerror=null
  current.abort()
}
function reframeObject({kind,slot},factor,camera=scene) {
  const aspect=(stage.clientWidth-panelWidth())/stage.clientHeight
  return frameObject(camera,cameraState(),kind,factor,aspect,slot,{size:isMobile() ? .56 : .63})
}
function focusObject(kind,zoom,instance,camera=scene) {
  if (!Object.hasOwn(categories,kind)) return false
  const slot=instance ? kind+':'+(instance-1) : objectFocus?.kind===kind ? objectFocus.slot : undefined
  // La selección física se conserva aunque la cámara tenga que mostrar
  // el recinto completo por falta de espacio para una toma individual.
  selectedSlot=slot
  const same=objectFocus?.kind===kind && objectFocus.slot===slot
  if (same && !zoom) return true
  if (panel==='edit') rememberView()
  const index=zoomLevels.indexOf(same?cameraZoom:1)
  const step=zoom==='in'?1:zoom==='out'?-1:0
  const factor=step?zoomLevels[index+step] ?? zoomLevels[index]:1
  const target={kind,slot}
  if (same && step && !cameraState().unit?.geometry) scene.zoom(cameraZoom/factor)
  else if (!reframeObject(target,factor,camera)) {
    const fallback=categories[kind][1]
    if (!navigateView(fallback,undefined,camera)) navigateView('home',undefined,camera)
    return false
  }
  if (browsing()) {
    lens='inside'
    furnished=true
    previewRoom=categories[kind][1]
    display()
  }
  // La etiqueta de ambiente solo se utiliza en los controles de navegación.
  // La cámara se calculó con la geometría de la pieza.
  room=categories[kind][1]
  coverAngle=null
  objectFocus=target
  cameraZoom=factor
  transitions?.moving()
  render()
  return true
}
function navigateView(name,zoom,camera=scene) {
  if (name==='current' && objectFocus) {
    const {kind,slot}=objectFocus
    const instance=slot?Number(slot.split(':')[1])+1:undefined
    if (focusObject(kind,zoom,instance,camera)) return categories[kind][0]
    return
  }
  const state=cameraState()
  const current=currentCamera()
  if (name==='current') name=current
  const label=name==='home'?'planta':cameraViews(state).find(([id])=>id===name)?.[1]
  if (!label) return
  if (panel==='edit') rememberView()
  const index=zoomLevels.indexOf(current===name?cameraZoom:1)
  const step=zoom==='in'?1:zoom==='out'?-1:0
  const factor=step ? zoomLevels[index+step] ?? cameraZoom : 1
  const extra=roomViews(state).some(view=>view.id===name)
  const planned=state.unit?.geometry && name!=='home'
  if (planned && !frameRoom(camera,state,name,factor)) {
    if (extra) return
    if (step && current===name) scene.zoom(cameraZoom/factor)
    else camera.move(name)
  }
  if (browsing()) {
    lens=name==='home'?'home':'inside'
    if (name!=='home') previewRoom=name
    display()
  }
  if (!planned) {
    if (step && name===current) scene.zoom(cameraZoom/factor)
    else if (extra) frameRoom(camera,state,name)
    else if (visit) camera.move(name)
    else scene.navigate(name)
  }
  cameraZoom=planned || name===current ? factor : 1
  if (panel==='edit' && objectFocus && !folded()) editor.options=undefined
  objectFocus=null
  coverAngle=null
  room=name
  transitions?.moving()
  render()
  return label
}
function mountVisit() {
  transitions=presentation(scene,stage,align)
  const available=()=>editable() && !waiting && !sampling && !playing && wipe===null &&
    (!panel || panel==='detail' || panel==='edit' && !editor.thinking && !!editor.preview && app.querySelector('#request')?.checkValidity())
  return startVisit({
    scene, notify:toast, editable, available, stopDictation, rememberTrial, undoTrial,
    autoSave,commit:saveDecision,remove:removeFurniture,
    restore({patch,state}) {
      if (panel!=='edit' || state.id!==s.id || state.version!==s.version) return
      editor.patch=patch
      editor.preview=state
      display()
      render()
    },
    arrive:transitions.arrive,cancelMotion:transitions.cancel,
    reply(answer,shortcut) {
      // Guardamos la respuesta verificada, nunca el audio ni una transcripción
      // inventada a partir de los argumentos del modelo.
      if (panel==='edit' && editor.thinking) return
      const history=panel==='edit'?editor.history:loadChat()
      editor.history=[...history,{q:shortcut || 'Voz',a:answer,mode:shortcut?'local':'voice'}].slice(-10)
      saveChat()
      if (panel==='edit' && editor.chat) {
        editor.delay=editor.search=undefined
        render()
        return true
      }
    },
    snapshot() {
      if (panel==='edit' && !opening) return {patch:editor.patch,state:editor.preview || s}
      if (panel==='detail' && after && detailDraft)
        return {patch:mergePatch(initialPatch(),{choices:{[kind]:option}}),state:detailDraft}
      if (browsing() && offerPatch && offer?.version===s.version) return {patch:offerPatch,state:offer}
      return {patch:initialPatch(),state:browsing()?currentOffer():s}
    },
    async verify({version,unitId}) {
      const current=await currentSession()
      if (current.id!==id || !!current.sale!==!!s.sale || current.unit?.id!==unitId || current.version!==version ||
          current.prepared || current.approved) throw new Error('Cambió la propuesta. Revisa la última versión.')
    },
    async show(patch,check,estimate,compact,palette) {
      if (!available()) throw new Error('Cambió la selección.')
      if (palette && autoSave() && browsing()) return showPalette(patch,++requestIndex,check)
      const empty=browsing() && !furnished
      if (panel!=='edit') openEditor(true,compact,true)
      clearTimeout(draftTimer)
      const index=++requestIndex
      const result=await showDraft(patch,index,check,estimate,empty)
      if (index!==requestIndex || panel!=='edit') throw new Error('El borrador cambió.')
      if (estimate) editor.chat=true
      editor.message=''
      editor.delay=editor.search=undefined
      render()
      return result
    },
    camera:()=>({rooms:[['home','Planta'],...cameraViews(cameraState())],current:currentCamera(),zoom:cameraZoom,focus:objectFocus?.kind}),
    selection() {
      if (panel==='detail') {
        const list=propose(s,kind)
        return list.reason ? null : list
      }
      return panel==='edit' && editor.chat ? editor.options : null
    },
    showOptions(list,compact=false) {
      if (panel!=='edit') openEditor(true,compact)
      else if (!editor.chat) editor.patch=readForm()
      editor.folded=compact
      editor.chat=true
      editor.estimate=false
      editor.search=undefined
      editor.options=list
      render()
    },
    focusObject,
    setView:navigateView,
    voiceCamera:{
      quickTrial:()=>started && (!panel || folded()),
    },
    setLighting:daylight.setLighting,
    dictated(text) {
      const field=app.querySelector('.chat-field textarea')
      if (!field || folded()) return
      field.value=[field.value.trim(),text].filter(Boolean).join(' ').slice(0,field.maxLength)
      field.dispatchEvent(new Event('input',{bubbles:true}))
      field.focus()
    },
    fallback() {
      if (panel!=='edit' && editable()) openEditor(true)
      else if (panel==='edit' && (!editor.chat || folded())) {
        editor.patch=readForm()
        editor.folded=false
        editor.chat=true
        render()
      }
      app.querySelector('.chat-field textarea')?.focus()
    },
  })
}
async function interpret(fromBrief=false) {
  const patch = readForm()
  if (!editor.text.trim()) {
    toast('Escribe o dicta el ajuste que quieres hacer.')
    return
  }
  const question=editor.text.trim()
  if (editor.pendingText===question) return
  const key = ++requestIndex
  const provider=editor.mode
  if (visit) {
    editor.patch=patch
    const form=editor
    form.pendingText=question
    const answer=await visit.text(question).finally(()=>{
      if (form.pendingText===question) form.pendingText=undefined
    })
    if (answer!==null) {
      if (answer && panel==='edit') {
        editor.history=[...editor.history,{q:question,a:answer,mode:'local'}].slice(-10)
        editor.message=answer
        editor.text=''
        saveChat()
        render()
        focusChat()
      }
      return
    }
  }
  editor.delay=undefined
  editor.search=undefined
  editor.thinking = true
  editor.patch = patch
  render()
  try {
    if(refreshing!==undefined)await backgroundPrices
    if(key!==requestIndex || panel!=='edit')return
    // El intérprete devuelve también los campos pendientes. Si work ya está
    // guardado, omitirlo distingue un pedido nuevo de un simple cambio de estilo.
    const pending={...patch}
    if (visit && pending.work===s.settings.work) delete pending.work
    const plan = await call({
      type: 'interpret',
      version: s.version,
      text:question,
      mode:provider,
      history:editor.history?.slice(-4).map(turn=>({
        q:turn.q.slice(0,160),a:turn.a.slice(0,175),focus:turn.focus,work:turn.work,mode:turn.mode,search:turn.search,
      })),
      pending,
    })
    if (key !== requestIndex || panel !== 'edit' || plan.version !== s.version) return
    if (visit && plan.search && plan.message?.startsWith('No pude confirmar precio y stock'))
      plan.message='Hay modelos con esos filtros. La tienda no confirmó el precio y las unidades disponibles. Puedes revisar las fichas en el catálogo.'
    const previous=editor.preview?.settings
    const wantsWorkspace=visit && !plan.sensitive && !plan.needsReview && !pending.work && plan.patch.work===true
    const changes=wantsWorkspace?workspacePatch(previous ?? s.settings,plan.patch):plan.patch
    const proposed={...patch,...changes}
    const requested=visit && !plan.sensitive && !plan.needsReview && proposed.budget!==patch.budget
    const totalClp=requested && includesServices(question) ? proposed.budget : null
    // Las combinaciones del intérprete se calcularon para productos. Si el
    // límite incluía servicios, conservar las elecciones y comparar en offers.
    if (totalClp) {
      proposed.budget=patch.budget
      proposed.choices=patch.choices || {}
    }
    const estimate=requested && !totalClp
    const result=await showDraft(proposed,key,undefined,estimate)
    if (key!==requestIndex || panel!=='edit' || plan.version!==s.version) return
    if (estimate) plan.message=estimateText(editor.preview,result.lowest)+' Sin servicios.'
    if (totalClp) {
      editor.thinking=false
      const answer=await visit.compareTotal(totalClp)
      if (!answer || key!==requestIndex || panel!=='edit' || plan.version!==s.version) return
      plan.message=answer
    }
    if (wantsWorkspace && !hasWorkspace(editor.preview)) {
      plan.message=missingWorkspace
      plan.needsReview=true
    } else if (wantsWorkspace && changes.removedFurniture && !estimate && !totalClp) {
      plan.message='Puesto de trabajo en el borrador. '+estimateText(editor.preview)
    }
    editor = { ...editor,needsReview:false,...plan,patch:editor.patch }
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
      if (visit && !plan.sensitive && hasWorkspace(editor.preview) && (wantsWorkspace || !previous?.work || plan.focus==='desk' || plan.focus==='office')) {
        navigateView('workspace')
      } else if (!plan.sensitive && fromBrief && next.work) {
        room=loadedPlan?'home':'inside'
        scene.move(loadedPlan?'home':'ventana')
      } else if (!plan.sensitive && (previous?.style!==next.style || changed || plan.delay)) {
        room=(changed || plan.delay) && ({bed:'bedroom',night:'bedroom',dining:'living',chair:'living',washer:'kitchen',fridge:'kitchen'})[plan.focus] || 'inside'
        moveCamera(room)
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
// Solo hay un paso local. No se captura una copia de la propuesta que
// pudiera sobrescribir piezas propias, enlaces o preferencias posteriores.
function rememberTrial(key,before,next) {
  const previous=before.settings.choices[key],sku=next.settings.choices[key]
  if (previous && previous!==sku) lastTrial={id,version:s.version,key,previous,sku}
  syncTrial()
}
function syncTrial() {
  if (!visit) return
  const state=panel==='detail'?detailDraft:editor.preview
  const trial=lastTrial
  if (trial && state && (trial.id!==state.id || trial.version!==state.version ||
      state.settings.choices[trial.key]!==trial.sku || state.settings.locks.includes(trial.key) ||
      state.settings.customItems?.some(item=>item.slot?.startsWith(trial.key+':')))) lastTrial=null
  visit.trial(lastTrial && state ? product(state,lastTrial.sku)?.name+' en prueba' : '')
}
// El índice protege el formulario y la revisión también cubre clics en el
// lienzo, interrupciones y cambios locales sin una nueva versión del servidor.
async function previewProduct(patch,index,check) {
  const version=s.version
  const trial=await call({type:'preview',version,patch})
  if (index!==requestIndex || version!==s.version || trial.version!==version ||
    s.market && (trial.id!==id || trial.unit?.id!==s.unit?.id || !!trial.sale!==!!s.sale)) throw new Error('Cambió la visita o el borrador.')
  check?.(trial)
  return trial
}
async function compareProduct(sku,restoring=false) {
  const index=++requestIndex,revision=visit.revision()
  const previous=cameraState()
  const patch=mergePatch(initialPatch(),{choices:{[kind]:sku}})
  try {
    const draft=await previewProduct(patch,index)
    if (panel!=='detail' || revision!==visit.revision() || draft.settings.choices[kind]!==sku) return
    const reveal=previous.settings.choices[kind]!==sku && await transitions?.prepare()
    if (index!==requestIndex || panel!=='detail' || revision!==visit.revision()) return
    detailDraft=draft
    option=sku===s.settings.choices[kind]?'':sku
    after=!!option
    if (restoring) lastTrial=null
    else rememberTrial(kind,previous,draft)
    display()
    render()
    visit.change()
    if (reveal) reveal()
    if (restoring) visit.result('Prueba deshecha · Productos '+money(draft.quote.total))
  } catch (error) {
    if (index===requestIndex && revision===visit.revision()) toast(error.message)
  }
}
async function undoTrial() {
  const step=lastTrial
  if (waiting || !step || step.id!==id || step.version!==s.version) return
  visit.invalidate()
  if (panel==='detail') return compareProduct(step.previous,true)
  if (panel!=='edit' || !editor.preview || !app.querySelector('#request').reportValidity()) return
  const list=editor.options,index=++requestIndex,revision=visit.revision()
  const patch=mergePatch(readForm(),{choices:{[step.key]:step.previous}})
  try {
    await showDraft(patch,index,draft=>{
      if (revision!==visit.revision() || lastTrial!==step || draft.settings.choices[step.key]!==step.previous)
        throw new Error('El modelo anterior ya no está disponible.')
    })
    lastTrial=null
    if (optionsFor(editor.preview,list).length) editor.options=list
    visit.change()
    render()
    visit.reply('Prueba deshecha · Productos '+money(editor.preview.quote.total),'Deshacer prueba')
    document.querySelector('#voice-start').focus({preventScroll:true})
  } catch (error) {
    if (index===requestIndex && revision===visit.revision()) toast(error.message)
  }
}
// Se prueba cada conjunto con el mismo cálculo que rige la autorización.
async function showDraft(patch,index,check,estimate=false,empty=false) {
  const calculate=delta=>previewProduct(delta,index,check)
  const result=estimate?await estimateCatalog(patch,calculate):{draft:await calculate(patch),patch}
  const {draft}=result
  if (!check) visit?.invalidate()
  const draw=await prepareDesign(editor.preview,draft,empty,!!check || !!patch.style && autoSave())
  check?.(draft)
  if (index !== requestIndex || panel !== 'edit' || draft.version !== s.version) {
    if (check) throw new Error('El borrador cambió.')
    return
  }
  editor.estimate=estimate
  editor.preview = draft
  if ((!check && !autoSave()) || !draft.placements.some(p=>p.kind===objectFocus?.kind)) objectFocus=null
  editor.patch = result.patch
  editor.options=undefined
  draw()
  // Al editar el formulario, los módulos deben leer el borrador recién calculado.
  if (!check) visit?.change()
  visit?.syncCamera()
  visit?.refresh()
  syncTrial()
  return result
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
  if (name!=='exact' && autoSave()) sampling=index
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
    if (name !== 'exact' && !autoSave()) {
      room = 'inside'
      scene.move(room)
    }
    if (editor.message && !editor.needsReview) {
      editor.text = ''
      editor.message = ''
    }
    editor.thinking = false
    render()
    if (name!=='exact' && autoSave() && editor.preview.settings.style===name && !editor.needsReview)
      await saveDecision(patch,editor.preview)
  } catch (error) {
    if (index === requestIndex) toast(error.message)
  } finally {
    if (sampling===index) sampling=0
    visit?.refresh()
  }
}
function dictate() {
  visit?.stop()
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
  if(waiting || sampling && autoSave() || document.body.hasAttribute('data-photo-editing'))return
  visit?.invalidate()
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
  if (!patch.work && (patch.locks || s.settings.locks).some(k=>['desk','office'].includes(k))) {
    toast('Libera las piezas de teletrabajo que pediste conservar.')
    return
  }
  if (editor.thinking) return
  if ((!s.market || editor.chat) && !editor.message && editor.text.trim()) return interpret()
  if (editor.message && editor.needsReview && !e.target.acknowledged?.checked) {
    toast('Revisa el aviso y confirma si quieres seguir con estos valores.')
    return
  }
  if (autoSave() && started && !pendingChanges(true)) return home()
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
  visit?.invalidate()
  if (visit || loadedPlan) {
    if (!navigateView(name)) {
      render()
      toast('No hay espacio para ver este ambiente desde dentro.')
    }
    return
  }
  coverAngle=null
  previewRoom=name
  syncViewLink()
  scene.navigate(name)
  const selector=app.querySelector('.visit-room')
  selector.querySelector('select').value=name
  selector.querySelector('b').textContent=selector.querySelector('option:checked').textContent
}
app.oninput = (e) => {
  if (e.target.closest('#visit-settings')) return
  if(panel==='edit' && e.target.dataset.bedId) {
    const beds={...(editor.patch.bedChoices ?? s.settings.bedChoices)}
    const id=e.target.dataset.bedId,roomId=id.split(':')[0]
    const twins=new Set(editor.patch.twins ?? s.settings.twins)
    if(e.target.value==='twins')twins.add(roomId)
    else twins.delete(roomId)
    editor.patch.twins=[...twins]
    if(e.target.value && e.target.value!=='twins')beds[id]=e.target.value
    else delete beds[id]
    editor.patch.bedChoices=beds
  }
  if(panel==='edit' && e.target.name==='kitchenShape')editor.patch.kitchenShape=e.target.value
  if(panel==='edit' && e.target.name==='compact')editor.patch.compact=e.target.value==='true'
  if(panel==='edit' && e.target.name==='seats'){
    editor.patch.seats=Number(e.target.value)
    if(editor.patch.choices)delete editor.patch.choices.dining
  }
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
  if (visit) editor.patch=readForm()
  visit?.invalidate()
  if (editor.chat && e.target.name==='mode') {
    editor.patch=readForm()
    render()
    return
  }
  if (!editor.thinking) requestIndex++
  if (e.target.name !== 'brief' && e.target.name !== 'mode') {
    if (e.target.name==='deadline') {
      const notice=app.querySelector('.draft-deadline')
      if (notice) notice.hidden=e.target.value!==s.today
    }
    editor.options=undefined
    editor.preview = null
    visit?.refresh()
    app.querySelector('.preview-price')?.remove()
    const result = app.querySelector('.response')
    if (result && !editor.needsReview) {
      result.remove()
      editor.message = ''
      editor.text = ''
      app.querySelector('textarea').value = ''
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
function foldEditor(value) {
  if (!visit || panel!=='edit') return
  editor.folded=value
  document.body.classList.toggle('visit-folded',value)
  document.body.classList.toggle('with-panel',!value)
  align()
  visit.refresh()
  app.querySelector(value?'[data-action=unfold]':'[data-action=fold]').focus({preventScroll:true})
}
function closePanel() {
  if (folded()) return foldEditor(false)
  if (protectDraft() && panel==='edit' && pendingChanges(true)) return confirmLeave(()=>{failedDecision=null; home()})
  home()
}
function protectDraft() {
  return !paired && (visit || s.market && visitNavigation)
}
// Atrás, recargar o cerrar pestaña no pasan por los enlaces del visor.
function guardSaleDraft(event) {
  if (waiting || sampling && autoSave() || pendingChanges()) {
    event.preventDefault()
    event.returnValue=true
  }
}
function pendingChanges(keepPreview=false) {
  if (failedDecision) return true
  if (protectDraft() && !started && !keepPreview && initialPreview!==JSON.stringify(limitsForOffer())) return true
  if (panel==='edit' && editor.initial) {
    const patch=readForm()
    if (visit && started && patch.choices && Object.entries(patch.choices).every(([key,sku])=>s.settings.choices[key]===sku))
      delete patch.choices
    return editor.thinking || JSON.stringify(patch)!==editor.initial || !!editor.text.trim()
  }
  if (panel==='detail') return !!option
  if (panel==='review') return [...app.querySelectorAll('[data-order] input,[data-costs] input')]
    .some(field=>field.value!==field.defaultValue)
  return false
}
app.onclick = async (e) => {
  const exit=e.target.closest('a[href^="/inicio.html"],a[href^="/unidades.html"],a[href^="/ventas.html"]')
  if (exit && !paired && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
    if (waiting || sampling && autoSave()) {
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
  if (!button) return
  const [action, value] = button.dataset.action.split(':')
  if (waiting) {
    if (saving && ['sample','style'].includes(action) && value!=='exact') queuedStyle={action,value}
    else if (saving) toast('Espera a que se guarden los cambios.')
    return
  }
  if (sampling && ['edit','chat','start','extendOffer','photo','moveFurniture','review','offers','catalog','refresh'].includes(action)) return
  if (visit && ['home','style','sample','start','edit','view','lens','sun','plus','minus','wipe','reopen','undo',
    'accept','save','prepare','refresh','later','clearChat','review','chatCatalog','catalog','pick','replay',
    'write','lighting','compare','before','after','reject','preferences','chat','lock','exclude','restore'].includes(action))
    visit.invalidate()
  if (action === 'menu') {
    daylight?.close()
    return setMenu(!menu, !e.detail)
  }
  if (action === 'sun') {
    if (menu) setMenu(false,false)
    return daylight.toggle()
  }
  if (action === 'motion') {
    transitions?.cancel()
    scene.motion(!scene.reduced)
    visit?.refresh()
    button.setAttribute('aria-checked',String(scene.reduced))
    return
  }
  if (action==='arrangeFurniture')return
  if (menu) setMenu(false)
  if (action==='moveFurniture')return moveFurniture(Number(button.dataset.index))
  if (action==='focusPhoto') {
    const photoIndex=Number(button.dataset.photoIndex)
    if (!visit || s.prepared || s.approved || !photoModels(cameraState().settings)[photoIndex]) return
    visit.stop()
    if (panel==='review') home()
    if (panel==='edit') {
      editor.patch=readForm()
      foldEditor(true)
    }
    return visit.focusPhoto(photoIndex)
  }
  if (action==='photo') {
    visit?.stop()
    if (panel==='edit') editor.patch=readForm()
    return visit?.openPhoto()
  }
  if (action==='offers') {
    visit?.stop()
    return visit?.openOffers()
  }
  if (panel === 'edit') editor.patch = readForm()
  if (action==='fold' || action==='unfold') return foldEditor(action==='fold')
  if (action==='write') return visit?.fallback()
  if (action==='lighting') return visit?.shortcut(null,[{name:'setLighting',args:{
    lighting:document.querySelector('#daylight')?.dataset.lighting==='night'?'day':'night',
  }}])
  if (action==='tryOption' && panel==='edit' && editor.chat && editor.options)
    return visit?.shortcut('Prueba la opción '+value,[{name:'replaceObject',args:{kind:editor.options.kind,position:Number(value)}}])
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
      delivery.open(tool=>tool.openGuests(query))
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
    if (action==='removeBed' || action==='exclude' && !vendor && s.sale && button.closest('.exclude-piece')) {
      if (!autoSave()) return
      try {
        const index=action==='removeBed' ?
          editor.preview?.placements.findIndex(p=>p.kind==='bed' && p.id===button.dataset.key) ?? -1 : null
        const removed=await removeFurniture(index,value)
        if (removed) {
          visit.change()
          toast('Retirada guardada en la propuesta.')
        }
      } catch (error) { toast(error.message) }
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
      await selectStyle(value,fixed?.choices ? null : fixed,true)
      break
    case 'visit': {
      const rooms=cameraViews(cameraState())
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
        if (visit || loadedPlan) moveCamera(lens==='inside'?previewAngle():lens)
        else scene.navigate(lens==='inside'?previewAngle():lens)
        render()
        break
      }
      if (s.market && lens==='photo') furnished=true
      lens = value
      display()
      render()
      if (lens === 'inside') moveCamera(previewAngle(),true)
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
      if (s.market && (!panel || folded())) {
        if (!navigateView(value)) toast('No hay espacio para ver este ambiente desde dentro.')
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
      if (visit && s.unit.geometry && currentCamera()!=='home') navigateView('current',action==='plus'?'in':'out')
      else scene.zoom(action === 'plus' ? 0.87 : 1.15)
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
      editor.options=undefined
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
      if (visit) visit.dictate()
      else dictate()
      break
    case 'skip':
      scene.skip()
      break
    case 'replay':
      home()
      reveal()
      break
    case 'pickBed': {
      const bed=s.placements.find(p=>p.kind==='bed' && p.sku===value)
      if(bed)editBed(bed.id)
      break
    }
    case 'pick':
      pick(value,false,0,undefined,button.closest('.order-item[data-sku]')?.dataset.sku)
      break
    case 'compare':
      if (visit) return compareProduct(value)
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
      await configure({ ...(visit?initialPatch():{}),choices: { [kind]: option } })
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
      if (visit && (panel || pendingChanges())) break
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
      if (s.market) return saveQuote(button, s)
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
    if (visit && panel==='edit') e.preventDefault()
    if (daylight.visible) return daylight.close(true)
    if (menu) setMenu(false)
    else if(panel==='detail' && quoteView?.piece)present('review')
    else if(!waiting && s)closePanel()
  }
}
stage.addEventListener('photoeditend',align)
stage.addEventListener('wheel',()=>{
  if(!document.body.hasAttribute('data-photo-editing'))visit?.invalidate()
},{passive:true})
document.addEventListener('pointerdown', (event) => {
  if (document.body.hasAttribute('data-photo-editing'))return
  if (event.target.closest('canvas, #daylight')) visit?.invalidate()
  if (event.target.closest('canvas')) app.querySelector('.tag')?.remove()
  if (menu && !event.target.closest('.menu, [data-action=menu]')) setMenu(false, false)
})
document.addEventListener('input',event=>{
  if (event.target.closest('#daylight')) visit?.invalidate()
})
document.addEventListener('focusin', (event) => {
  if (menu && !event.target.closest('.menu, [data-action=menu]')) setMenu(false, false)
})
app.addEventListener('keydown', event => {
  if (vendor || !menu || !event.key.startsWith('Arrow')) return
  if (event.target.matches('select')) return
  // El teclado controla las opciones mientras están abiertas y no mueve la cámara.
  event.stopPropagation()
  event.preventDefault()
  const group = event.target.closest('.view-options, .arrange-items')
  if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
    if (group) {
      group.open = event.key === 'ArrowRight'
      group.querySelector('summary').focus()
    }
    return
  }
  const controls = [...app.querySelectorAll('.menu :is(button,a,summary,select)')].filter(el => !el.disabled && el.getClientRects().length)
  const step = event.key === 'ArrowDown' ? 1 : -1
  const current = controls.indexOf(event.target)
  const start = current < 0 && step < 0 ? 0 : current
  controls[(start + step + controls.length) % controls.length]?.focus()
})
events.onmessage = (e) => receive(JSON.parse(e.data))
events.onerror = () => toast('Reconectando con la sesión local…')
if (pendingSnapshot) {
  receive(pendingSnapshot)
  pendingSnapshot=undefined
}
window.addEventListener('pagehide',()=>{
  stopDictation()
  visit?.destroy()
  events.close()
})
window.addEventListener('pageshow',event=>{
  if (event.persisted) location.reload()
})
