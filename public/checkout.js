import { streetFields, destinationFields, bindDestination, readDestination } from './destination.js'
import { day, delta, esc, icon, money, product } from './ui.js'

const keyOf=s=>s.id+'-'+s.prepared.version
const time=new Intl.DateTimeFormat('es-CL',{timeZone:'America/Santiago',timeStyle:'short'})
const button=(op,text,index='',primary=false)=>`<button type="button" data-cart="${op}" data-store="${index}" class="${primary?'primary wide':'cart-link'}">${text}</button>`

export function cartPanel(s) {
  if(!s.prepared.orders.some(g=>!g.reference)) return ''
  const point=s.prepared.orders.some(o=>!o.reference && (s.catalog.some(p=>p.guestDelivery && p.supplier===o.supplier) ||
    ['Electrolux','Mademsa'].includes(o.supplier)))
  return `<section class="store-carts" data-carts="${esc(keyOf(s))}">
    <div class="cart-results" aria-live="polite"></div>
    <details class="cart-place" hidden>
      <summary>${icon('truck')}Despacho a tu dirección${icon('chevron')}</summary>
      ${point?destinationFields(s.settings.district):streetFields(s.settings.district,true)}
      <small class="cart-help">${icon('lock')}<span>Completa tus datos personales solo en la tienda. Con el resumen de entrega visible, vuelve a HABITA y pulsa «Leer despacho».</span></small>
      <div class="cart-progress" aria-live="polite"></div>
      <div class="cart-address-actions"></div>
    </details>
  </section>`
}
function details(s,entry) {
  return entry.lines.map(l=>{
    const item=product(s,l.sku)
    const title=esc(item.name)
    let label=l.status==='verified'?'En carrito × '+l.qty:l.status==='added'?'Agregado':l.status==='pending'?'Pendiente':l.status==='missing'?'Sin stock':'Revisar cantidad'
    if(entry.addressQuote?.skus?.includes(l.sku)) label+=entry.addressQuote.reason==='delivery'?' · Sin cobertura':' · Stock insuficiente en esta dirección'
    if(l.delivery?.unavailable) label+=' · Sin despacho en '+esc(s.settings.district)
    if(l.delivery?.conflict) label+=' · La ficha y el despacho se contradicen'
    if(l.gift) label+=' · Obsequio de la tienda · '+esc(l.gift)
    const dates=l.delivery?.options?.map(o=>`<small>${day(o.date)} · ${money(o.cost)}${o.date>s.settings.deadline?' · Fuera de plazo':o.date<s.settings.keys?' · Antes de las llaves':''}</small>`).join('')
    const actions=s.prepared.orders.some(o=>o.reference) ? '' :
      `<button type="button" class="cart-link" data-action="cartChange:${esc(item.kind)}">Ver alternativas</button>`
    return `<li><b>${title}</b><small>${label} · SKU ${esc(l.sku)}</small>${dates||''}${actions}</li>`
  }).join('')
}
function storeSummary(s,e,index) {
  const loading=e.phase==='loading'
  const done=e.lines.filter(l=>l.status!=='pending').length
  const count=e.lines.filter(l=>l.status==='verified').reduce((n,l)=>n+l.actual,0)
  const expected=e.lines.reduce((n,l)=>n+l.qty,0)
  const blocked=e.lines.filter(l=>l.delivery?.unavailable || l.delivery?.conflict)
  const date=e.lines.length===1 ? e.lines[0].delivery?.options?.[0] : null
  const quote=e.addressQuote
  const status=loading?'Consultando '+done+' de '+e.lines.length:e.phase==='closed'?'Ventana cerrada':
    e.phase==='unavailable'?'No se pudo iniciar Chrome':e.registered?'Hay una compra registrada':e.exact?'Carrito · '+count+' un.':'Revisar · '+count+' de '+expected+' un.'
  const destination=quote?.unavailable?(quote.reason==='delivery'?'Sin despacho a domicilio':'Stock insuficiente en el domicilio'):
    quote?.inCart?'Stock y despacho al domicilio · Tarifa por zona':quote?.source==='partner'?'Stock y despacho a domicilio':quote?.stockVerified?'Stock y despacho al domicilio':quote?'Despacho al domicilio · Stock pendiente':date?'Referencia en '+esc(s.settings.district):
    blocked.length?'Revisar despacho de '+blocked.length+(blocked.length>1?' productos':' producto'):e.grouped?
      (e.exact?'Revisa el despacho conjunto en la tienda':'Confirma los productos y las cantidades antes de comprar'):e.localized?'Comuna seleccionada · Cotizar despacho':'Despacho pendiente'
  const option=quote?.unavailable?null:quote || date
  const changed=quote?.changed || quote?.subtotal && quote.subtotal!==e.subtotal
  const note=option && (option.date<s.settings.keys?'Antes de las llaves':option.date>s.settings.deadline?'Fuera del plazo solicitado':'')
  return `<div class="basket">
    <div class="order-heading"><b>${esc(e.supplier)}</b><strong>${e.subtotal?money(e.subtotal):''}</strong></div>
    <small>${status}${e.checkedAt?' · '+time.format(new Date(e.checkedAt)):''}${e.phase==='changed'?' · '+delta(e.subtotal-e.expected)+' en tienda':''}</small>
    ${loading?'':`<small class="${blocked.length?'order-warning':''}">${destination}${option?' · '+day(option.date)+' · '+money(option.cost):''}</small>
      ${(quote?.addressMatched || quote?.source==='partner') && quote.date && !changed?`<b class="cart-delivered">Con despacho ${money(quote.subtotal+quote.cost)}</b>`:''}
      ${note?'<small class="order-warning">'+note+'</small>':''}
      ${changed?'<small class="order-warning">Productos al cotizar '+money(quote.subtotal)+' · Revisa el nuevo precio.</small>':''}
      ${quote?.source==='checkout' && !quote.subtotal?'<small>Subtotal por verificar en tienda</small>':''}
      ${quote?'<small>Consulta '+time.format(new Date(quote.checkedAt))+' · Actualizar a las '+time.format(new Date(quote.expiresAt))+'</small>':''}
      <div class="cart-tools"><details data-shop="${esc(e.supplier)}"><summary>Ver detalle</summary><ul>${details(s,e)}</ul></details>
      ${['closed','unavailable'].includes(e.phase)?'':button('focus','Ver tienda '+icon('open'),index)}</div>`}
  </div>`
}

const steps={
  cart:'Carrito revisado',
  guest:'Elige continuar como invitado.',
  entered:'Calle, número y comuna completados. Identifícate en la tienda.',
  different:'Hay otra dirección en la tienda. Revísala antes de cotizar.',
  identity:'Completa los datos que solicita la tienda para ver el despacho.',
  cookies:'Revisa las preferencias de cookies en IKEA y pulsa «Completar dirección».',
  destination:'Selecciona la dirección de despacho en la tienda.',
  review:'Muestra un único envío con dirección, día, tarifa y total en la tienda.',
}
function storeAction(e,i,visited) {
  if(!e.exact || e.registered || e.phase==='closed')return ''
  const name=esc(e.supplier)
  const quote=e.addressQuote
  const solution=quote?.date && !quote.changed && quote.subtotal===e.subtotal
  const proof=solution?'<small class="verified">'+icon('check')+day(quote.date)+' · Envío '+money(quote.cost)+' · '+money(quote.subtotal+quote.cost)+' en total</small>':''
  const heading='<div class="shop-heading"><b>'+name+'</b><span>'+money(e.subtotal)+'</span></div>'
  if(e.phase!=='ready')return '<div>'+heading+'<small>Revisa el precio en la tienda.</small></div>'
  if(e.grouped)return '<div>'+heading+'<small>Revisa el despacho conjunto en la tienda. HABITA no ha enviado tu dirección a este carrito.</small>'+
    button('focus','Ver tienda '+icon('open'),i)+'</div>'
  if(e.direct)return '<div>'+heading+proof+
    '<small>La tienda recibirá la dirección y las coordenadas y conservará el destino en el carrito.</small>'+
    button('attach','Cotizar y dejar dirección en '+name,i,true)+'</div>'
  if(e.canQuote && !visited && !quote)return '<div>'+heading+
    '<small>Enviar calle, número y comuna a '+name+' solo para cotizar.</small>'+
    button('quote','Cotizar sin cuenta',i,true)+'</div>'
  const step=visited?e.step:'cart'
  const entering=step==='cart' || step==='guest'
  const policy=entering && e.supplier==='IKEA Chile'
  const note=entering ? (e.supplier==='Sodimac'?'Ingresa tu correo en Sodimac y selecciona tu dirección.':
    'Se completarán calle, número y comuna en '+name+'.') : steps[step] || steps.review
  const link='<a href="https://www.ikea.com/cl/es/customer-service/privacy-policy/" target="_blank" rel="noopener noreferrer">política de privacidad de IKEA</a>'
  const checkbox=policy?'<label class="cart-privacy"><input type="checkbox" name="ikeaPrivacy"><span>Acepto la '+link+' para abrir «Ir a pagar» y consultar el despacho.</span></label>':''
  const go=entering?button('guide','Abrir despacho '+icon('open'),i):
    step==='cookies' || step==='destination' && e.supplier!=='Sodimac'?button('fill','Completar dirección',i):button('focus','Volver a la tienda '+icon('open'),i)
  return '<div data-guest="'+name+'">'+heading+proof+
    (solution?'<small>'+(quote.stockVerified || quote.source==='partner'?'Stock verificado':'Falta confirmar existencias para el domicilio')+'</small>':'<small>'+note+'</small>'+checkbox)+
    '<div class="cart-assist">'+(solution?button('focus','Ver tienda '+icon('open'),i):go)+button('read','Leer despacho',i)+
    (e.canQuote?button('quote','Cotizar dirección',i):'')+'</div></div>'
}

// La pestaña conserva solo un identificador aleatorio para reconectar sus
// carritos. La dirección no se persiste ni se transmite a la otra vista.
export function bindCarts(app,state,call,toast) {
  let key,owner,entries=[],pending=false,timer,expiry,active,revision=0,address={street:'',number:''}
  const visited=new Set()
  const receipts=new Map()
  const expanded=new Set()
  function remember(el) {
    const id=el.dataset.shop || 'address'
    if(el.open) expanded.add(id)
    else expanded.delete(id)
  }
  app.addEventListener('toggle',event=>{
    if(event.target.matches('details[data-shop],details.cart-place')) remember(event.target)
  },true)
  function update() {
    const s=state()
    const root=app.querySelector('[data-carts]')
    if(!root || root.dataset.carts!==key) return
    const results=root.querySelector('.cart-results')
    results.querySelectorAll('details[data-shop]').forEach(remember)
    clearTimeout(expiry)
    for(const e of entries) if(Date.parse(e.addressQuote?.expiresAt)<=Date.now()) e.addressQuote=null
    const next=Math.min(...entries.filter(e=>e.addressQuote).map(e=>Date.parse(e.addressQuote.expiresAt)))
    if(Number.isFinite(next)) expiry=setTimeout(update,Math.max(1,next-Date.now()))
    const count=new Set(s.prepared.orders.filter(g=>!g.reference).map(o=>o.supplier)).size
    if(!entries.length || entries.every(e=>['closed','unavailable'].includes(e.phase))) {
      results.innerHTML=button('start','Abrir '+(count===1?'carrito':count+' carritos')+' '+icon('open'),'',true)+
        '<small>Chrome abre tus carritos en una sesión aparte. Las tiendas compatibles reciben tu comuna. Tú decides cuándo comprar.</small>'
      root.querySelector('.cart-place').hidden=true
      return
    }
    for(const e of entries) {
      e.registered=s.prepared.orders.some(o=>o.reference && e.lines.some(l=>o.skus.includes(l.sku)))
      if(e.registered) e.addressQuote=null
    }
    const complete=entries.every(e=>e.subtotal && !e.registered && e.phase!=='closed') && s.prepared.orders.every(o=>!o.reference)
    const subtotal=entries.reduce((n,e)=>n+(e.subtotal||0),0)
    const price=entries.reduce((n,e)=>n+(e.expected||0),0)
    const quotes=entries.filter(e=>e.phase==='ready' && e.addressQuote?.date && !e.addressQuote.changed && e.addressQuote.subtotal===e.subtotal)
    const allInStock=quotes.every(e=>e.addressQuote.stockVerified || e.addressQuote.source==='partner')
    const total=quotes.length===entries.length
      ? subtotal+entries.reduce((n,e)=>n+e.addressQuote.cost,0):null
    results.innerHTML=entries.map((e,i)=>storeSummary(s,e,i)).join('')+
      (complete?`<div class="order-heading"><b>Productos en tiendas</b><b>${money(subtotal)}</b></div>
        ${price!==subtotal?'<small class="order-warning">Diferencia con la cotización '+delta(subtotal-price)+'</small>':''}
        <div class="cart-count"><span>Despachos cotizados</span><b>${quotes.length} de ${entries.length}</b></div>
        ${total?'<b>Con despacho '+money(total)+'</b><small>'+(allInStock?'Stock verificado':'Stock pendiente en alguna tienda')+' · Armado aparte</small>':''}`:'')
    const box=root.querySelector('.cart-place')
    box.open=expanded.has('address')
    for(const detail of results.querySelectorAll('details[data-shop]')) detail.open=expanded.has(detail.dataset.shop)
    box.hidden=!entries.some(e=>e.exact && !e.grouped && !e.registered && e.phase!=='closed')
    if(!box.querySelector('.delivery-point')) {
      for(const [name,value] of Object.entries(address)) box.querySelector('[name='+name+']').value=value
    }
    const controls=box.querySelector('.cart-address-actions')
    const consent=controls.querySelector('[name=ikeaPrivacy]')?.checked
    controls.innerHTML=entries.map((e,i)=>storeAction(e,i,visited.has(e.supplier))).join('')
    const privacy=controls.querySelector('[name=ikeaPrivacy]')
    if(privacy && consent)privacy.checked=true
  }
  async function send(op,index) {
    const s=state()
    const current=key
    if(pending || !s?.prepared || current!==keyOf(s)) return
    pending=true
    const supplier=entries[index]?.supplier
    const destination=['read','fill','guide','quote','attach'].includes(op)
    const progress=active.querySelector('.cart-progress')
    const privacy=active.querySelector('[name=ikeaPrivacy]')
    const ikeaPrivacy=!!privacy?.checked
    if(op==='guide' && supplier==='IKEA Chile' && !ikeaPrivacy) {
      progress.textContent='Revisa la política de privacidad antes de abrir el despacho de IKEA.'
      privacy?.focus()
      pending=false
      return
    }
    if(destination){
      const field=active.querySelector('.cart-place input[name=street]')
      const number=active.querySelector('.cart-place input[name=number]')
      if(!field.value.trim() || !number.value.trim()){
        progress.textContent='Escribe la calle y el número de entrega.'
        const missing=field.value.trim()?number:field
        missing.focus()
        pending=false
        return
      }
      active.querySelector('.cart-place').setAttribute('aria-busy','true')
      progress.textContent=op==='read'?'Revisando el resumen de '+supplier+'…':'Preparando '+supplier+'…'
    }
    clearTimeout(timer)
    const previous=revision
    if(destination) {
      receipts.delete(supplier)
      entries[index].addressQuote=null
      update()
    }
    if(destination)active.querySelectorAll('[data-cart]').forEach(b=>b.disabled=true)
    if(op==='start') toast('Abriendo los carritos en Chrome…')
    try {
      const box=active.querySelector('.cart-place')
      let payload={}
      if(op==='attach') {
        payload={address:readDestination(box),keepAddress:true}
        toast('Consultando el carrito de '+supplier+'…')
      } else if(destination) {
        const street=box.querySelector('[name=street]').value
        const number=box.querySelector('[name=number]').value
        payload={address:{street,number}}
        if(op==='guide' || op==='fill' || op==='quote')payload.shareAddress=true
        if(op==='guide' && supplier==='IKEA Chile')payload.ikeaPrivacy=ikeaPrivacy
      }
      const response=await call({type:'carts',version:s.version,owner,op,supplier,...payload})
      if(current!==key || !state()?.prepared) return
      if(op==='status' && entries.length && response.entries.length===entries.length &&
        entries.every((entry,i)=>entry.phase!=='loading' && entry.phase===response.entries[i].phase &&
          entry.addressQuote?.checkedAt===response.entries[i].addressQuote?.checkedAt)) return
      const wasLoading=op==='start' || entries.some(e=>e.phase==='loading')
      entries=response.entries
      if(destination && previous===revision && entries[index]?.addressQuote) receipts.set(supplier,entries[index].addressQuote.checkedAt)
      for(const entry of entries) if(receipts.get(entry.supplier)!==entry.addressQuote?.checkedAt) entry.addressQuote=null
      if(entries.some(e=>e.phase==='unavailable')) toast('No se pudo abrir Chrome. Revisa la instalación del navegador.')
      if(op==='status' && !entries.length) toast('La sesión de Chrome terminó. Abre los carritos de nuevo.')
      if(op==='attach') toast(entries[index]?.addressQuote?.inCart?'Domicilio y tarifa comprobados en '+supplier+'.':'Revisa la entrega en la tienda.')
      if(op==='quote') toast(entries[index]?.addressQuote?'Consulta recibida. Revisa el resultado.':'Revisa la dirección y vuelve a cotizar.')
      if(destination && previous===revision){
        if(['read','guide','fill'].includes(op))visited.add(supplier)
        const entry=entries[index]
        progress.textContent=entry.addressQuote?'':supplier+' · '+(steps[entry.step] || steps.review)
      }
      if(op==='read') toast(entries[index]?.addressQuote?'Fecha y tarifa leídas en la tienda.':'Falta una fecha y tarifa únicas para esa dirección. Revisa la tienda.')
      if(op==='start') {
        try{ sessionStorage.setItem('carts-'+key,owner) }catch{}
      }
      if(op!=='focus') update()
      const receipt=entries[index]?.addressQuote
      const inTime=receipt?.inCart && receipt.date>=s.settings.keys && receipt.date<=s.settings.deadline
      if(['read','quote','attach'].includes(op) && previous===revision && receipt && !inTime)
        app.dispatchEvent(new CustomEvent('shipment',{detail:{supplier,owner}}))
      else if(wasLoading && !entries.some(e=>e.phase==='loading') && !s.prepared.orders.some(o=>o.reference)){
        const problem=entries.some(e=>e.lines.some(l=>l.status==='missing' || l.delivery?.unavailable ||
          l.delivery?.conflict || l.delivery?.options?.length && !l.delivery.options.some(o=>
            o.date>=s.settings.keys && o.date<=s.settings.deadline)))
        if(problem) app.dispatchEvent(new CustomEvent('shipment',{detail:{automatic:true,owner}}))
      }
    }catch(error){
      if(destination && previous===revision){
        progress.textContent=error.message
        progress.scrollIntoView({block:'nearest'})
      }
      else toast(error.message)
    }
    finally{
      if(destination && current===key && active){
        active.querySelector('.cart-place').removeAttribute('aria-busy')
        active.querySelectorAll('[data-cart]').forEach(b=>b.disabled=false)
      }
      pending=false
      if(current===key && entries.some(e=>e.phase==='loading')) timer=setTimeout(()=>send('status'),1400)
    }
  }
  app.addEventListener('click',e=>{
    if(e.target.closest('.cart-place [data-destination=public]') && active?.querySelector('.shipping-address')){
      for(const [name,value] of [['street','Av. Irarrázaval'],['number','3550']]){
        const field=active.querySelector('.shipping-address [name='+name+']')
        field.value=value
        field.dispatchEvent(new Event('input',{bubbles:true}))
      }
    }
    const el=e.target.closest('button[data-cart]')
    if(el) send(el.dataset.cart,Number(el.dataset.store))
  })
  function resetQuote(){
    app.dispatchEvent(new CustomEvent('clear-shipment'))
    revision++
    receipts.clear()
    const progress=active?.querySelector('.cart-progress')
    if(progress)progress.textContent=''
    if(entries.some(e=>e.addressQuote) || visited.size){
      visited.clear()
      for(const entry of entries) entry.addressQuote=null
      update()
    }
  }
  app.addEventListener('input',e=>{
    if(!e.target.closest('.shipping-address'))return
    address[e.target.name]=e.target.value
    resetQuote()
  })
  new MutationObserver(()=>{
    const root=app.querySelector('[data-carts]')
    if(root===active) return
    active=root
    if(!root){
      clearTimeout(expiry)
      visited.clear()
      receipts.clear()
      revision++
      for(const entry of entries)entry.addressQuote=null
      address={street:'',number:''}
      return
    }
    bindDestination(root,resetQuote,address=>call({type:'dispatch',op:'locate',address,version:state().version}))
    const next=root.dataset.carts
    if(next!==key){
      clearTimeout(timer)
      key=next
      entries=[]
      address={street:'',number:''}
      receipts.clear()
      expanded.clear()
      owner=null
      try{owner=sessionStorage.getItem('carts-'+key)}catch{}
      if(!owner) owner=crypto.randomUUID()
      else send('status')
    } else if(entries.length) send('status')
    update()
  }).observe(app,{childList:true})
  window.addEventListener('focus',()=>{if(active && entries.length) send('status')})
}
