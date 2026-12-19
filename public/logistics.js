import {bindGuestShops} from './guest-shops.js'
import { bindStoreCheck } from './store-check.js'
import { day, delta, esc, icon, money, product } from './ui.js'
import { destinationFields, bindDestination, readDestination } from './destination.js'

const clock=new Intl.DateTimeFormat('es-CL',{timeZone:'America/Santiago',timeStyle:'short',hour12:false})
const calendarClock=new Intl.DateTimeFormat('es-CL',{timeZone:'America/Santiago',timeStyle:'medium',hour12:false})
const names={sofa:'Sofá',bed:'Cama',night:'Veladores',rug:'Alfombra',chair:'Sillas',dining:'Mesa de comedor',
  coffee:'Mesa de centro',console:'Rack',washer:'Lavadora',fridge:'Refrigerador',tv:'Televisor',desk:'Escritorio',office:'Silla de escritorio'}
const labels={late:'Fuera de plazo',early:'Antes de las llaves',coverage:'Sin despacho',conflict:'Información contradictoria',
  stock:'Stock insuficiente',price:'Cambió el precio',unknown:'Sin fecha confirmada',onTime:'Dentro del plazo'}
const blocked=row=>!['onTime','unknown'].includes(row.status)
const controls=(key,title,glyph)=>'<button type="button" data-route="'+key+'">'+icon(glyph)+'<span>'+title+'</span></button>'

function markup(s) {
  return '<details class="route-box">'+
    '<summary>'+icon('truck')+'<span>Verificar stock y despacho<small>'+esc(s.settings.district)+' · Fecha objetivo '+day(s.settings.deadline)+'</small></span>'+icon('chevron')+'</summary>'+
    '<div class="route-body"><div class="route-modes" role="group" aria-label="Tipo de consulta">'+
    '<button type="button" data-check-mode="stores" aria-pressed="true">Por tienda</button>'+
    '<button type="button" data-check-mode="items" aria-pressed="false">Por producto</button>'+
    '<button type="button" data-check-mode="guests" aria-pressed="false">Domicilio</button></div>'+
    '<div class="guest-shops" hidden></div>'+
    '<div class="store-check"></div><div class="route-products" hidden><div class="route-dates"><small>'+day(s.settings.keys)+' — '+day(s.settings.deadline)+'</small>'+
    (s.prepared?'':'<button type="button" data-action="edit">Cambiar fechas</button>')+'</div>'+
    '<button type="button" class="route-fast" data-route="appliances">'+icon('home')+
    '<span>Cotizar línea blanca a domicilio<small>Refrigerador y lavadora</small></span>'+icon('arrow')+'</button>'+
    '<div class="route-choice"><label>Revisar<select name="piece">'+
    '<option value="">Todo el departamento</option><option value="appliances">Línea blanca</option>'+s.quote.lines.map(l=>'<option value="'+l.kind+'">'+esc(names[l.kind])+'</option>').join('')+
    '</select></label><label>Destino<select name="scope"><option value="district">Comuna</option><option value="point">Domicilio</option></select></label></div>'+
    '<div class="route-point" hidden>'+destinationFields(s.settings.district)+'<div class="route-authorize"></div></div>'+
    '<div class="route-run">'+controls('search','Verificar y buscar alternativas','calendar')+'</div>'+
    '<div class="route-progress" role="status"></div><div class="route-output"></div></div></div></details>'
}
function jointQuote({date,shipping,total,economy}){
  return '<div class="route-joint"><small>Primera fecha común · '+day(date)+'</small>'+
    '<strong>'+money(total)+'</strong><span>Refrigerador y lavadora</span>'+
    '<small>Incluye '+money(shipping)+' de despacho en dos tiendas.</small>'+
    (economy?'<small>El '+day(economy.date)+' ahorras '+money(total-economy.total)+'.</small>':'')+
    '<small>Coordina cada horario al comprar.</small></div>'
}

function homeQuote(row){
  const total=cost=>money(row.subtotal+cost)
  const entry=(o,label)=>'<div class="slot-row"><div>'+label+'<strong>'+day(o.date)+'</strong></div><div>Despacho<strong>'+money(o.cost)+'</strong></div><div>Con envío<strong>'+total(o.cost)+'</strong></div></div>'
  const dates=row.calendar.filter(o=>o.date!==row.date && o.date!==row.economy?.date)
  return '<div class="home-quote"><div class="slot-title">'+icon('check')+'Stock para el domicilio · '+row.qty+' un.</div>'+
    (blocked(row)?'<small class="route-warning">'+labels[row.status]+'</small>':'')+
    entry(row,row.status==='onTime'?'En plazo':'Entrega')+
    (row.economy?entry(row.economy,'Menor tarifa'):'')+
    (row.selected && (row.selected.date!==row.date || row.selected.cost!==row.cost)
      ?'<small>La tienda preselecciona el '+day(row.selected.date)+' por '+money(row.selected.cost)+'. Revisa la fecha al comprar.</small>':'')+
    (dates.length?'<details><summary>Otras fechas · '+dates.length+'</summary><div class="slot-list">'+
      dates.map(o=>'<div><time datetime="'+esc(o.date)+'">'+day(o.date)+'</time><span>'+money(o.cost)+'</span><b>'+total(o.cost)+'</b></div>').join('')+'</div></details>':'')+
    '<small>'+esc(row.supplier)+' · '+(row.tariffBasis==='district'?'Tarifa por zona':'Cotización al domicilio')+' · '+calendarClock.format(new Date(row.calendarAt))+'</small></div>'
}
function eta(row){
  if(row.cleanupPending)return '<small class="route-warning">La tienda no confirmó que se retiró el domicilio del carrito temporal.</small>'
  if(row.addressMatched) return homeQuote(row)
  const source=row.scope==='address'?'Domicilio':row.scope==='district'?'Comuna':'Ficha web'
  const label=row.status==='onTime' && row.scope==='district'?'Fecha comunal':
    row.status==='coverage' && row.scope==='address'?'Sin despacho para este punto':labels[row.status]
  const date=row.date?' · '+day(row.date):''
  return '<small class="'+(blocked(row)?'route-warning':'')+'">'+label+date+
    (Number.isSafeInteger(row.cost)?' · '+money(row.cost):'')+'</small>'+
    (row.economy?'<small>Menor tarifa · '+day(row.economy.date)+' · '+money(row.economy.cost)+'</small>':'')+
    '<small>'+source+(row.groupOnly?' · Fecha del carrito':'')+(row.stock==='destination'?' · Stock para este destino':
      row.stock==='online'?' · Venta web disponible':'')+
      (row.calendarAt?' · '+calendarClock.format(new Date(row.calendarAt)):'')+'</small>'+
    (row.updated?'<small>Nuevo subtotal '+money(row.updated)+'</small>':'')+
    (row.districtReference?'<small>Solo comuna · '+day(row.districtReference.date)+' · '+money(row.districtReference.cost)+
      (row.districtEconomy?'<br>Solo comuna · '+day(row.districtEconomy.date)+' · '+money(row.districtEconomy.cost):'')+'</small>':'')
}

function impact(from,to) {
  const days=(Date.parse(from.date)-Date.parse(to.date))/86400000
  const cost=to.subtotal-from.subtotal
  return '<div class="delivery-gain">'+days+(days===1?' día':' días')+' antes <span>'+
    (cost?money(Math.abs(cost))+(cost>0?' más':' menos'):'Mismo precio')+'</span></div>'
}

export function delayReview(delay) {
  if(!delay)return ''
  const {days,deadline,from,to,delta,size,district,expiresAt}=delay
  const same=delay.original===delay.sku
  const expired=Date.now()>=Date.parse(expiresAt)
  return '<section class="delivery-result reply delay-review" aria-label="Plazo sin resolver">'+
    '<small>'+esc(district)+' · Plazo '+day(deadline)+' · '+clock.format(new Date(delay.checkedAt))+'</small>'+
    '<div class="delivery-dates"><div><span>Fuera de plazo</span><strong>'+days+(days===1?' día':' días')+
    ' tarde</strong><b>'+esc(from.name)+'</b>'+day(from.date)+' · '+money(from.subtotal)+'</div>'+
    '<div><span>Primera fecha disponible</span><strong>'+day(to.date)+'</strong><b>'+esc(to.name)+'</b>'+
    money(to.subtotal)+'</div></div>'+
    (same?'':'<p>'+esc(size)+(delta?' · '+money(Math.abs(delta))+(delta<0?' menos':' más'):'')+'</p>')+
    '<small>Envío por comuna '+money(to.cost)+'. Confirma el domicilio en Pedidos.</small>'+
    (expired?'<small>Lectura vencida. Vuelve a consultar.</small>':
    '<button type="button" data-action="later">Probar '+(same?'otro plazo':'alternativa')+' · '+day(to.date)+icon('arrow')+'</button>')+'</section>'
}

export function deliveryComparison(snapshot) {
  if(!snapshot)return ''
  const {from,to,deadline,district,checkedAt,expiresAt,note}=snapshot
  if(![from?.date,to?.date,deadline].every(v=>/^\d{4}-\d\d-\d\d$/.test(v) && Number.isFinite(Date.parse(v))) ||
     ![checkedAt,expiresAt].every(v=>typeof v==='string' && Number.isFinite(Date.parse(v))) ||
     ![from.cost,to.cost,from.subtotal,to.subtotal].every(Number.isSafeInteger))return ''
  const expired=Date.now()>=Date.parse(expiresAt)
  const part=(item,label)=>'<div><span>'+label+'</span><strong>'+day(item.date)+'</strong>'+
    '<b>'+esc(item.name)+'</b>'+money(item.subtotal)+
    (typeof item.calendarAt==='string' && Number.isFinite(Date.parse(item.calendarAt))?
      '<small>Lectura '+calendarClock.format(new Date(item.calendarAt))+'</small>':'')+
    (from.cost!==to.cost?'<small>Envío '+money(item.cost)+'</small>':'')+'</div>'
  return '<section class="delivery-result reply" aria-label="Comparación de despacho por comuna">'+
    '<small>'+esc(district)+' · Plazo '+day(deadline)+' · Consulta '+clock.format(new Date(checkedAt))+'</small>'+
    '<div class="delivery-dates">'+part(from,'Fuera de plazo')+part(to,'En plazo')+'</div>'+
    impact(from,to)+'<p>'+esc(note)+'</p>'+
    '<small>'+(from.cost===to.cost?'Envío '+money(to.cost)+' en ambos casos. ':'')+
    'Fecha por comuna. '+(expired?'Consulta vencida. Vuelve a verificar en Pedidos.':'Confirma el domicilio en Pedidos.')+'</small></section>'
}

function detail(state,row) {
  const current=product(state,row.sku)
  const title=esc(current.name)+(row.qty>1?' × '+row.qty:'')
  const options=row.options || []
  return '<section class="route-item">'+
    '<div><b>'+title+'</b> · '+money(row.subtotal)+'</div>'+eta(row)+
    (blocked(row)&&row.locked?'<small>Pieza protegida. Libérala para buscar otra.</small>':'')+
    (blocked(row)&&!row.locked&&!row.tried?'<small>Sin reemplazo compatible con el espacio y el tope.</small>':'')+
    (row.tried?'<details class="route-options" '+(blocked(row)||state.suggested?.[row.kind]||(!row.addressMatched && options.some(o=>o.addressMatched))?'open':'')+'><summary>'+row.tried+(row.tried===1?' alternativa revisada':' alternativas revisadas')+'</summary>'+
      (!options.some(r=>r.status==='onTime')?'<small>Ninguna tiene fecha dentro del plazo.</small>':'')+
      options.map(r=>{
        const item=product(state,r.sku)
        const dims=[item.width,item.depth,item.height].map(n=>n.toLocaleString('es-CL')).join(' × ')
        const length=row.kind==='bed'?item.depth-current.depth:0
        const compare=!['stock','coverage','price','conflict'].includes(r.status)
        const recommended=state.suggested?.[row.kind]===r.sku
        return '<div class="route-option">'+(recommended?'<small class="route-pick">'+icon('check')+
          (r.scope==='address'?'Alternativa a tiempo':'Mejor fecha comunal')+'</small>':'')+
          (recommended && row.status==='late' && r.status==='onTime' && row.scope===r.scope?impact(row,r):'')+
          '<b>'+esc(item.name)+'</b><small>'+esc(item.seller)+' · '+dims+' cm</small>'+
          (length?'<small class="route-warning">'+Math.abs(length)+' cm más '+(length<0?'corta':'larga')+' que la actual</small>':'')+
          '<div>'+money(r.subtotal)+' · '+delta(r.total-state.quote.total)+'</div>'+eta(r)+
          (compare?'<button type="button" data-action="deliveryCompare:'+esc(item.sku)+'">Comparar en 3D '+icon('arrow')+'</button>':'')+'</div>'
      }).join('')+'</details>':'')+'</section>'
}

export function renderReport(s,report) {
  const late=report.rows.filter(blocked)
  const pending=report.rows.filter(r=>r.status==='unknown')
  const ready=report.rows.filter(r=>r.status==='onTime')
  const changes=Object.keys(report.changes)
  const confirmed=report.rows.filter(r=>r.addressMatched).length
  const verified=report.rows.flatMap(r=>[r,...r.options||[]]).filter(r=>r.addressMatched)
  const lead=report.quick && verified.length ? verified.length+(verified.length===1?' modelo con despacho':' modelos con despacho') :
    report.quick?'Sin cotización a domicilio':changes.length ? 'Encontré '+changes.length+(changes.length===1?' reemplazo':' reemplazos') :
    late.length ? 'Hay entregas por resolver' : pending.length ? 'Faltan fechas de entrega':'Fechas dentro del plazo'
  const values=[late.length?late.length+(late.length===1?' alerta':' alertas'):'',pending.length?pending.length+' sin fecha':'',
    ready.length?ready.length+' en plazo':''].filter(Boolean).join(' · ')
  const state={...s,suggested:report.changes}
  const summary=report.quick ? (confirmed?'En tu selección · '+confirmed+' de '+report.rows.length:'Revisa las alternativas a tu selección') : values
  return '<div class="route-head"><b>'+lead+'</b><small>'+summary+'</small>'+
    (report.consulted?'<small class="route-address"></small>':'')+
    (verified.length?'<small>Precios y fechas sin reserva. Vuelve a consultar a las '+clock.format(new Date(report.expiresAt))+'.</small>':
      '<small>Consulta '+clock.format(new Date(report.checkedAt))+' · Tarifas por pieza, sin sumar.</small>')+
    (report.consulted && !verified.length?'<small>'+(report.consulted.length?'Domicilio consultado en '+esc(report.consulted.join(', '))+'.':'No se envió tu ubicación. Ningún producto revisado admite esa consulta.')+'</small>':'')+'</div>'+
    (report.joint?jointQuote(report.joint):'')+
    late.map(row=>detail(state,row)).join('')+
    ready.map(row=>detail(state,row)).join('')+
    (pending.length?'<details class="route-pending" '+(report.rows.length===1||report.quick||pending.some(row=>row.options.some(o=>o.addressMatched))?'open':'')+'><summary>Sin fecha confirmada · '+pending.length+'</summary>'+
      pending.map(row=>detail(state,row)).join('')+'</details>':'')+
    '<small>Confirma el costo del carrito completo en cada tienda. Las referencias comunales no confirman una entrega en tu domicilio.</small>'
}

export function bindDelivery(app,state,call,toast) {
  let pendingSearch,root,version,report,expiry,run=0,token,lastKind='',channels,cleanup,guestCleanup,guestReport
  const api=(op,settings={})=>call({type:'dispatch',op,version,...settings})
  function invalidate(){
    run++
    clearTimeout(expiry)
    if(token) api('stop',{token}).catch(()=>{})
    token=null
    report=null
    if(!root)return
    root.querySelector('.route-output').innerHTML=''
    root.querySelector('.route-progress').textContent=''
    root.querySelector('[data-route=search]').disabled=false
  }
  function show(){
    const el=root?.querySelector('.route-output')
    if(!el || !report)return
    el.innerHTML=renderReport(state(),report)
    const street=el.querySelector('.route-address')
    if(street){
      const box=root.querySelector('.delivery-point')
      street.textContent=box.querySelector('[name=street]').value.trim()+' '+
        box.querySelector('[name=number]').value.trim()+', '+report.district
    }
    clearTimeout(expiry)
    expiry=setTimeout(()=>{
      invalidate()
      if(root) root.querySelector('.route-progress').textContent='La lectura venció. Vuelve a consultar.'
    },Math.max(1,Date.parse(report.expiresAt)-Date.now()))
  }
  async function search(receipt) {
    const local=root
    const s=state()
    if(!local || s.version!==version)return
    invalidate()
    const request=run
    const box=root.querySelector('.route-box')
    const progress=local.querySelector('.route-progress')
    const start=local.querySelector('[data-route=search]')
    if(!receipt?.automatic) box.open=true
    if(receipt)local.querySelector('[data-check-mode=items]').click()
    try{
      const options={kind:receipt?'':local.querySelector('[name=piece]').value}
      lastKind=options.kind
      if(receipt) {
        local.querySelector('[data-route=appliances]').hidden=false
        lastKind=''
        options.owner=receipt.owner
        options.source=receipt.supplier
        local.querySelector('[name=piece]').value=''
        local.querySelector('[name=scope]').value='district'
        local.querySelector('.route-point').hidden=true
      } else if(local.querySelector('[name=scope]').value==='point'){
        options.address=readDestination(local)
        options.shareAddress=true
        options.stores=Array.from(local.querySelectorAll('[name=share]:checked'),input=>input.value)
        if(!options.stores.length) throw new Error('Elige una tienda para consultar el domicilio.')
      }
      const id='carts-'+s.id+'-'+s.prepared?.version
      if(s.prepared && !receipt){try{options.owner=sessionStorage.getItem(id)}catch{}}
      start.disabled=true
      progress.textContent='Consultando precios y stock en tiendas…'
      const begun=await api('start',options)
      if(request!==run){
        call({type:'dispatch',op:'stop',version:s.version,token:begun.token}).catch(()=>{})
        return
      }
      token=begun.token
      const current=()=>request===run && s.version===state().version
      while(current()){
        const response=await api('status',{token})
        if(!current())return
        if(response.result){
          token=null
          report=response.result
          progress.textContent=''
          show()
          if(receipt) {
            const label=Object.keys(report.changes).length?'Hay alternativas en plazo':'Revisa las entregas'
            if(!box.open) box.querySelector('summary small').textContent=label
            toast(label+' en Verificar stock y despacho.')
          } else if(box.open) local.querySelector('.route-head').scrollIntoView({block:'nearest'})
          return
        }
        const {step,done,total}=response.progress
        if(total) progress.textContent=(step==='options'?'Buscando reemplazos':'Revisando entregas')+' · '+done+' de '+total
        await new Promise(resolve=>setTimeout(resolve,options.kind==='appliances'?450:1050))
      }
    }catch(e){
      if(request===run)progress.textContent=e.message
    }finally{
      if(request===run)start.disabled=false
    }
  }
  new MutationObserver(()=>{
    const el=app.querySelector('[data-delivery]')
    if(el===root)return
    const s=state()
    const changed=s?.version!==version
    if(changed || token || root?.querySelector('[name=scope]')?.value==='point')invalidate()
    cleanup?.()
    cleanup=null
    guestCleanup?.()
    guestCleanup=null
    root=el
    if(!el)return
    version=s.version
    root.innerHTML=markup(s)
    const scope=root.querySelector('[name=scope]')
    const point=root.querySelector('.route-point')
    const area=root.querySelector('.route-authorize')
    const piece=root.querySelector('[name=piece]')
    const caption=root.querySelector('[data-route=search] span')
    const section=root.querySelector('.route-box')
    const host=root.querySelector('.store-check')
    const guests=section.querySelector('.guest-shops')
    function activate(items,guest=false){
      host.hidden=items || guest
      guests.hidden=!guest
      if(guest && !guestCleanup){
        guestCleanup=bindGuestShops(guests,s,api,value=>{guestReport=value},pendingSearch)
        pendingSearch=null
      }else if(!guest && guestCleanup){
        guestCleanup()
        guestCleanup=null
      }
      section.querySelector('.route-products').hidden=!items
      for(const button of section.querySelectorAll('[data-check-mode]'))
        button.setAttribute('aria-pressed',String(button.dataset.checkMode===(guest?'guests':items?'items':'stores')))
    }
    for(const button of section.querySelectorAll('[data-check-mode]'))
      button.onclick=()=>activate(button.dataset.checkMode==='items',button.dataset.checkMode==='guests')
    section.addEventListener('toggle',()=>{
      if(section.open && host.isConnected && !cleanup)
        cleanup=bindStoreCheck(host,s,api)
    })
    host.onclick=event=>{
      const button=event.target.closest('[data-check-alternative]')
      if(!button || token)return
      activate(true)
      const group=s.quote.lines.filter(l=>product(s,l.sku).supplier===button.dataset.checkAlternative)
      scope.value='district'
      scope.onchange()
      piece.value=group.length===1?group[0].kind:''
      search()
      root.querySelector('.route-choice').scrollIntoView({block:'start'})
    }
    if(!changed && report){
      activate(true)
      root.querySelector('.route-box').open=true
      piece.value=lastKind
      show()
    }
    bindDestination(root,invalidate,address=>api('locate',{address}))
    const quick=root.querySelector('[data-route=appliances]')
    quick.onclick=()=>{
      activate(true)
      piece.value='appliances'
      piece.onchange()
    }
    piece.onchange=()=>{
      invalidate()
      if(piece.value==='appliances'){
        scope.value='point'
        scope.onchange()
      } else if(scope.value==='point')authorize()
    }
    area.onchange=invalidate
    area.onclick=event=>{
      if(!event.target.closest('[data-route=stores]'))return
      const box=app.querySelector('.cart-place:not([hidden])')
      if(box)box.open=true
      const jump=box?.querySelector('summary') || app.querySelector('[data-cart=start], [data-action=prepare], [data-cart=focus]')
      const target=jump || app.querySelector('[data-carts]')
      target?.scrollIntoView({block:'center'})
      jump?.focus({preventScroll:true})
    }
    function authorize(){
      if(!channels)return
      const fast=piece.value==='appliances'
      quick.hidden=fast
      const relevant=p=>fast ? ['fridge','washer'].includes(p.kind) : !piece.value || p.kind===piece.value
      const selected=channels.filter(name=>s.catalog.some(p=>p.supplier===name && relevant(p)))
      caption.textContent=selected.length?(fast?'Consultar stock, costo y fecha':'Verificar y buscar alternativas'):'Verificar por comuna'
      root.querySelector('.delivery-point').hidden=!selected.length
      const stores=new Set(s.quote.lines.map(l=>product(s,l.sku)).filter(p=>relevant(p) &&
        ['IKEA Chile','Rosen Chile','Sodimac'].includes(p.supplier) && !channels.includes(p.supplier)).map(p=>p.supplier.replace(' Chile','')))
      const assisted=stores.size ? '<button type="button" class="route-fast route-checkout" data-route="stores">'+icon('truck')+
        '<span>'+[...stores].map(esc).join(' · ')+'<small>'+(s.prepared?'Ver despacho en los carritos':'Ir a Preparar pedidos')+
        '</small></span>'+icon('arrow')+'</button><small>Cada tienda te pedirá identificarte para cotizar el despacho.</small>':''
      if(!selected.length) {
        area.innerHTML=assisted || '<small>Esta pieza se cotiza en tienda. Aquí puedes revisar la comuna.</small>'
        return
      }
      area.innerHTML='<small>Compartir dirección, comuna y coordenadas para cotizar estos productos y sus alternativas</small>'+
        '<div class="route-stores">'+selected.map(name=>
        '<label><input type="checkbox" name="share" value="'+esc(name)+'"><span>'+esc(name)+
        (s.catalog.some(p=>p.guestDelivery && p.supplier===name)?'<small>'+esc(names[s.catalog.find(p=>p.supplier===name).kind])+'</small>':'')+'</span></label>').join('')+'</div>'+
        assisted
    }
    scope.onchange=async()=>{
      invalidate()
      point.hidden=scope.value!=='point'
      caption.textContent='Verificar y buscar alternativas'
      if(point.hidden){
        if(piece.value==='appliances')piece.value=''
        quick.hidden=false
        return
      }
      try{
        channels??=(await api('channels')).channels
        if(area.isConnected && !point.hidden) authorize()
      }catch(e){area.textContent=e.message}
    }
    root.querySelector('[data-route=search]').onclick=()=>{
      if(scope.value==='point' && root.querySelector('.delivery-point').hidden) {
        scope.value='district'
        point.hidden=true
      }
      search()
    }
  }).observe(app,{childList:true})
  app.addEventListener('shipment',event=>{
    if(!root || event.detail.automatic && (token || root.querySelector('.route-box').open))return
    search(event.detail)
  })
  app.addEventListener('clear-shipment',()=>invalidate())
  return {openGuests(search){
    pendingSearch=search
    if(!root)return
    root.querySelector('.route-box').open=true
    root.querySelector('[data-check-mode=guests]').click()
    root.querySelector('.route-box').scrollIntoView({block:'start'})
  },openStores(){
    if(!root)return
    const box=root.querySelector('.route-box')
    box.open=true
    root.closest('.order-scroll').scrollTop=0
  },openAppliances(){
    if(!root)return
    root.querySelector('.route-box').open=true
    root.querySelector('[data-route=appliances]').click()
    root.querySelector('.route-choice').scrollIntoView({block:'start'})
  },comparison(sku){
    // El panel de Pedidos se desmonta al pasar al 3D. Conservamos solo los
    // importes de esta pieza, sin dirección, coordenadas ni permisos.
    if(guestReport?.version===state().version && Date.now()<Date.parse(guestReport.expiresAt)){
      const {rows,version,expiresAt}=guestReport
      const guest=rows.find(r=>r.sku===sku && r.canCompare && r.addressMatched)
      if(guest){
        const rates=new Map()
        for(const r of rows.filter(r=>r.kind===guest.kind && r.addressMatched && r.stock==='destination')){
          const {date,cost,delivered,subtotal,status}=r
          if(date && delivered===subtotal+cost)rates.set(r.sku,{date,cost,subtotal,delivered,status})
        }
        return {rates,version,kind:guest.kind,expires:Date.parse(expiresAt)}
      }
    }
    if(report?.version!==state().version || !(Date.now()<Date.parse(report.expiresAt)))return null
    const row=report.rows.find(r=>r.options?.some(o=>o.sku===sku && !['coverage','price','conflict','stock'].includes(o.status)))
    if(!row)return null
    const rates=new Map()
    for(const model of [row,...row.options]){
      const {sku,date,cost,delivered,subtotal,status}=model
      if(model.addressMatched && model.stock==='destination' && date && delivered===subtotal+cost)
        rates.set(sku,{date,cost,delivered,subtotal,status})
    }
    return {rates,version:report.version,expires:Date.parse(report.expiresAt)}
  }}
}
