// Visor de offers v1. `mount(host)` → {run(name,args), destroy()}.
//
// Muestra al comprador, dentro de `host.slot`, la cotización completa de su visita: unidades,
// total, lo conocido frente a lo pendiente, la UF con su fecha, el estado del precio, los
// gastos directos aparte, la promoción y el crédito hipotético. Guarda la propuesta, la
// aprueba o rechaza y crea la orden de prueba (nunca se envía nada a una tienda).
//
// El host entrega: {slot, scene, baseUrl, read(), preview(delta, revision), subscribe(fn), notify(text)}.
// Nada de lo interno (margen, comisión, costos variables, condiciones, cobro) llega a este
// archivo: el servidor solo responde con el serializador público. La vista interna vive en
// internal.js y se carga únicamente cuando el ejecutivo la pide.

const esc=v=>String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const money=n=>'$'+Math.round(n).toLocaleString('es-CL')
const uf=n=>n.toLocaleString('es-CL',{minimumFractionDigits:0,maximumFractionDigits:2})+' UF'
const ufExact=n=>n.toLocaleString('es-CL',{minimumFractionDigits:2,maximumFractionDigits:4})+' UF'
const date=v=>/^\d{4}-\d{2}-\d{2}/.test(v ?? '')?v.slice(0,10).split('-').reverse().join('-'):''
const kinds={sofa:'Sofá',bed:'Cama',night:'Veladores',rug:'Alfombra',chair:'Sillas',dining:'Mesa de comedor',coffee:'Mesa de centro',
  console:'Rack',washer:'Lavadora',fridge:'Refrigerador',tv:'Televisor',desk:'Escritorio',office:'Silla de escritorio'}
const kindName=k=>kinds[k] ?? String(k ?? 'Pieza')
const isRecord=v=>v!==null && typeof v==='object' && !Array.isArray(v)
const newRequestId=()=>'orden-'+(globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36)+Math.random().toString(36).slice(2,10))
const MAX_EXTRA_UF=1e5

const fail=reason=>({ok:false,reason})

// El visor entrega la ruta completa del módulo. El visor aislado solo entrega el origen.
export function offersBase(baseUrl,saleId) {
  const base=(baseUrl ?? '').replace(/\/+$/,'')
  const path='/api/visits/'+encodeURIComponent(saleId)+'/offers'
  return base.endsWith(path)?base:base+path
}

// La hoja de estilos se carga una vez por página y se retira con el último panel.
let sheets=0
function loadStyles() {
  sheets++
  const existing=document.getElementById('offers-styles')
  if(existing)return Promise.resolve(existing)
  const link=document.createElement('link')
  link.id='offers-styles'
  link.rel='stylesheet'
  link.href=new URL('./offers.css',import.meta.url).href
  return new Promise(done=>{
    link.onload=link.onerror=()=>done(link)
    document.head.append(link)
  })
}
function releaseStyles() {
  if(--sheets<=0){sheets=0;document.getElementById('offers-styles')?.remove()}
}

export async function mount(host) {
  await loadStyles()
  const saleId=host.read().saleId
  const base=offersBase(host.baseUrl,saleId)
  const dialog=host.slot.closest('dialog')
  let printPending=!!dialog && !host.deferred
  const root=document.createElement('section')
  root.className='offers'
  root.setAttribute('aria-label','Propuesta de equipamiento')
  host.slot.append(root)
  // La hoja imprimible vive fuera del panel: al imprimir solo se ve ella.
  const sheet=document.createElement('div')
  sheet.className='offers-print'
  document.body.append(sheet)

  const view={loaded:false,quote:null,promotion:null,gate:null,summary:null,credit:null,creditInput:'',creditTouched:false,
    busy:null,error:'',problem:'',notice:'',reason:'',requestIds:{},lastRevision:null,lastVersion:null}
  let destroyed=false,controller=null,sequence=0,creditTimer=0,refreshTimer=0,internal=null

  async function request(path,{method='GET',body,signal}={}) {
    const response=await fetch(base+'/'+path,{method,signal,
      headers:body===undefined?undefined:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)})
    const data=await response.json().catch(()=>null)
    if(!response.ok)throw Object.assign(new Error(data?.error || 'No pudimos completar la solicitud.'),{status:response.status})
    return data
  }
  const screen=()=>{
    const {patch,revision,version}=host.read()
    return {patch:patch ?? {},revision:revision ?? 0,version}
  }

  // ---- Cálculo ---------------------------------------------------------------------
  // Con el panel visible, cada cambio pide un cálculo y aborta el anterior.
  // Una respuesta cuya revisión ya no es la de la pantalla se descarta.
  async function refresh() {
    if(destroyed)return
    clearTimeout(refreshTimer)
    controller?.abort()
    controller=new AbortController()
    const {signal}=controller,mine=++sequence
    try {
      // Al recargar una venta guardada solo hace falta su hoja de impresión.
      // Un cierre durante el guardado también conserva el resumen actualizado.
      if(dialog && !dialog.open){
        const summary=await request('summary',{signal})
        if(!destroyed && mine===sequence)buildPrint(summary)
        return
      }
      const asked=screen()
      const [quote,summary]=await Promise.all([
        request('read-quote',{method:'POST',body:{patch:asked.patch,revision:asked.revision},signal}),
        request('summary',{signal})
      ])
      const now=screen()
      if(destroyed || mine!==sequence || now.revision!==asked.revision || now.version!==asked.version)return
      if(quote.version!==asked.version)throw new Error('La visita cambió. Vuelve a abrirla para revisar la cotización.')
      view.quote=quote.quote
      view.promotion=quote.promotion ?? null
      view.gate=quote.gate ?? null
      view.summary=summary
      buildPrint(summary)
      view.lastRevision=asked.revision
      view.lastVersion=asked.version
      view.loaded=true
      view.error=''
      if(!view.creditTouched)view.creditInput=defaultCredit()
      await simulate(signal,mine)
      if(destroyed || mine!==sequence)return
      render()
    } catch(error) {
      if(error?.name==='AbortError' || destroyed || mine!==sequence)return
      view.error=error.message
      render()
    }
  }
  const defaultCredit=()=>{
    const q=view.quote
    const value=q?.totalUf
    return Number.isFinite(value) && value>0?String(value):''
  }
  async function simulate(signal,mine) {
    const value=Number(String(view.creditInput).replace(',','.'))
    if(!view.creditInput || !Number.isFinite(value) || value<=0 || value>MAX_EXTRA_UF){view.credit=null;return}
    try {
      const data=await request('simulate-credit',{method:'POST',body:{extraUf:value},signal})
      if(!destroyed && mine===sequence)view.credit=data.credit
    } catch(error) {
      if(error?.name==='AbortError')throw error
      view.credit=null
    }
  }

  // ---- Estado de la propuesta ----------------------------------------------------------
  const proposal=()=>view.summary?.proposal ?? null
  const decision=()=>view.summary?.decision ?? null
  const order=()=>view.summary?.order ?? null
  // La propuesta guardada solo vale si es la que se ve en pantalla y nada cambió después.
  const current=()=>{
    const p=proposal(),now=screen()
    return Boolean(p && view.summary?.fresh && p.version===now.version && p.revision===now.revision)
  }
  const can=()=>{
    const p=proposal(),d=decision(),o=order(),quote=view.quote
    const idle=!view.busy && view.loaded && !view.error
    return {
      save:idle && Boolean(quote) && !o,
      approve:idle && current() && !d && !o && quote?.totalUf!=null,
      reject:idle && Boolean(p) && !o && d?.status!=='rejected',
      order:idle && current() && d?.status==='approved' && d.hash===p.hash && !o && Boolean(view.gate?.allowed)
    }
  }

  async function act(name) {
    if(view.busy || destroyed)return
    const {patch,revision}=screen()
    const p=proposal()
    view.busy=name
    view.notice=''
    view.problem=''
    render()
    try {
      if(name==='save') {
        await request('proposal',{method:'POST',body:{patch,revision}})
        view.notice='Propuesta guardada.'
      } else if(name==='approve') {
        await request('approve',{method:'POST',body:{hash:p.hash,patch,revision}})
        view.notice='Propuesta aprobada.'
      } else if(name==='reject') {
        const reason=view.reason.trim()
        await request('reject',{method:'POST',body:{hash:p.hash,...(reason?{reason}:{})}})
        view.notice='Propuesta rechazada.'
        view.reason=''
      } else if(name==='order') {
        // Un mismo identificador por propuesta: un segundo clic devuelve la misma orden.
        const requestId=view.requestIds[p.hash] ??= newRequestId()
        await request('order',{method:'POST',body:{hash:p.hash,requestId,patch,revision}})
        view.notice='Orden de prueba creada. No se envió a ninguna tienda.'
      }
      printPending=true
      host.notify?.(view.notice)
    } catch(error) {
      view.problem=error.message
      host.notify?.(error.message)
    } finally {
      view.busy=null
    }
    // El recálculo no debe esconder el motivo por el que la acción falló.
    await refresh()
    if(!destroyed)render()
  }

  // ---- Pantalla ----------------------------------------------------------------------------
  const row=(label,value,field,extra='')=>`<div class="offers-row"${field?` data-field="${field}"`:''}${extra}><dt>${label}</dt><dd>${value}</dd></div>`

  function totalBlock(q) {
    const known=q.totalClp===null
    const ufLine=q.ufClp
      ?`<small data-field="uf">${known?(q.knownUf!==undefined?'Conocido: '+uf(q.knownUf):''):uf(q.totalUf)} · UF a ${money(q.ufClp)} al ${date(q.ufDate)}</small>`:''
    return `<div class="offers-total" aria-live="polite">
      <div><span class="offers-label">Total de la propuesta</span>
        <strong data-field="total" data-clp="${q.totalClp ?? ''}">${known?'Por confirmar':money(q.totalClp)}</strong>
        ${ufLine}</div>
      <div><span class="offers-label">Piezas</span><strong data-field="units" data-value="${q.units}">${q.units}</strong></div>
    </div>`
  }
  function statusBlock(q) {
    const verified=q.priceStatus==='verified'
    const known=q.totalClp===null?`<p data-field="known">Conocido hasta ahora: <b>${money(q.knownClp)}</b></p>`:''
    const pending=q.pending.length
      ?`<ul class="offers-pending" data-field="pending">${q.pending.map(p=>`<li>${esc(p.label)}</li>`).join('')}</ul>`:''
    const unverified=q.unverified?`<p class="offers-hint">${q.unverified} ${q.unverified===1?'precio sin verificar':'precios sin verificar'}.</p>`:''
    return `<p class="offers-state ${verified?'is-verified':'is-provisional'}" data-field="price-status" data-status="${esc(q.priceStatus)}">${verified?'Total verificado':'Precio provisional'}</p>
      ${known}${pending}${unverified}`
  }
  function bedroomRows(q) {
    const beds=q.lines.filter(l=>l.kind==='bed').flatMap(line=>
      (line.instances ?? []).map(({id,number})=>({id,number,line})))
    if(beds.length<2)return ''
    const names=new Map((host.read().state?.catalog ?? []).map(item=>[item.sku,item.name]))
    return '<table data-field="beds"><thead><tr><th>Dormitorio</th><th>Cama</th><th>Precio</th></tr></thead><tbody>'+
      beds.sort((a,b)=>a.number-b.number).map(({id,number,line})=>
        `<tr data-position="${esc(id)}"><th scope="row">${number===1?'Principal':number}</th>
        <td>${esc(names.get(line.sku) ?? line.sku)}</td><td>${money(line.subtotalClp/line.qty)}</td></tr>`).join('')+
      '</tbody></table>'
  }
  function detailBlock(q) {
    const rows=q.sellers.map(s=>`<tr><th scope="row">${esc(s.supplier || s.seller)}</th><td>${money(s.subtotalClp)}</td>
      <td>${s.deliveryClp===null?'Por confirmar':money(s.deliveryClp)}</td><td>${s.assemblyClp===null?'Por confirmar':money(s.assemblyClp)}</td></tr>`).join('')
    const external=q.external.map(l=>`<tr><th scope="row">${esc(kindName(l.kind))} (externa)</th><td>${l.unitClp===null || l.unitClp===undefined?'Por confirmar':money(l.unitClp*l.qty)}</td>
      <td>${l.deliveryClp===null || l.deliveryClp===undefined?'Por confirmar':money(l.deliveryClp)}</td>
      <td>${l.assemblyClp===null || l.assemblyClp===undefined?'Por confirmar':money(l.assemblyClp)}</td></tr>`).join('')
    if(!rows && !external)return ''
    return `<details class="offers-detail" data-field="detail"><summary>Ver detalle por tienda</summary>
      <table><thead><tr><th scope="col">Tienda</th><th scope="col">Productos</th><th scope="col">Despacho</th><th scope="col">Armado</th></tr></thead>
      <tbody>${rows}${external}</tbody></table>${bedroomRows(q)}</details>`
  }
  function sideBlocks(q) {
    const direct=q.direct.length
      ?`<div class="offers-box" data-field="direct"><span class="offers-label">Gastos directos</span>
         <strong>${q.directPending && !q.directClp?'Por confirmar':money(q.directClp)}${q.directPending && q.directClp?' y más por confirmar':''}</strong>
         <small>Los paga el comprador, aparte del total.</small></div>`:''
    const owned=q.owned.length
      ?`<div class="offers-box" data-field="owned"><span class="offers-label">Piezas propias</span>
         <strong>${q.owned.reduce((n,l)=>n+l.qty,0)}</strong><small>Solo se dibujan en la escena: no se cobran.</small></div>`:''
    return direct+owned
  }
  function promotionBlock() {
    const p=view.promotion
    if(!p)return ''
    const body=p.savings!==null && p.savings!==undefined
      ?p.savings>0
        ?`<strong>Ahorro de ${uf(p.savings)} al contado</strong><small>Frente a una referencia de ${uf(p.referenceUf)}${p.evidence?' · '+esc(p.evidence.source)+' · '+date(p.evidence.date):''}.</small>`
        :`<strong>Sin ahorro</strong><small>${esc(p.reason)}</small>`
      :`<strong>Sin evidencia</strong><small>${esc(p.reason ?? 'No hay una referencia comparable.')}</small>`
    return `<div class="offers-box" data-field="promotion"><span class="offers-label">Promoción</span>${body}</div>`
  }
  function creditBlock() {
    const c=view.credit
    const result=c
      ?`<p data-field="credit-result">Cuota adicional: <b>${ufExact(c.monthlyDeltaUf)}</b> al mes · pagos totales: <b>${ufExact(c.totalDeltaUf)}</b></p>
        <small data-field="credit-note">${esc(c.assumptions.note)}. ${(Math.round(c.assumptions.rateAnnual*1000)/10).toLocaleString('es-CL')} % nominal anual, ${c.assumptions.months} cuotas, sin seguros ni gastos.</small>`
      :'<small>Indica un monto adicional en UF para simular.</small>'
    return `<div class="offers-box offers-credit" data-field="credit"><label class="offers-label" for="offers-credit-input">Si lo financias con crédito hipotecario</label>
      <div class="offers-inline"><input id="offers-credit-input" data-field="credit-input" inputmode="decimal" autocomplete="off" value="${esc(view.creditInput)}" aria-label="Monto adicional en UF"><span>UF</span>
      <button type="button" data-action="credit">Simular</button></div>${result}</div>`
  }
  function relationBlock() {
    return `<p class="offers-hint" data-field="billing">El proveedor factura al comprador. Esta propuesta ordena la compra; no la cobra HABITA.</p>`
  }
  function gateBlock() {
    const g=view.gate
    if(!g || g.allowed || order())return ''
    return `<div class="offers-gate" data-field="gate"><b>Aún no se puede emitir la orden de prueba</b>
      <ul>${g.missing.map(m=>`<li>${esc(m.label)}</li>`).join('')}</ul></div>`
  }
  function proposalBlock(allowed) {
    const p=proposal(),d=decision(),o=order()
    let status
    if(o)status=`<p data-field="order" data-id="${esc(o.id)}"><b>Orden de prueba ${esc(o.id)}</b> · ${money(o.totalClp)} · ${o.units} piezas<br>
      <small>Registrada, no enviada a ninguna tienda.</small></p>`
    else if(d?.status==='rejected')status=`<p data-field="decision" data-status="rejected">Propuesta rechazada${d.reason?': '+esc(d.reason):''}.</p>`
    else if(d?.status==='approved')status=`<p data-field="decision" data-status="approved">Propuesta aprobada. Falta crear la orden de prueba.</p>`
    else if(p && current())status=`<p data-field="proposal" data-status="saved">Propuesta guardada el ${date(p.at)}. Revísala y apruébala.</p>`
    else if(p)status='<p data-field="proposal" data-status="stale">La propuesta guardada ya no coincide con lo que ves. Guárdala de nuevo.</p>'
    else status='<p data-field="proposal" data-status="none">Aún no hay una propuesta guardada.</p>'
    const reject=p && !o?`<label class="offers-reason"><span>Motivo (opcional)</span>
      <input data-field="reason" maxlength="300" autocomplete="off" value="${esc(view.reason)}"></label>`:''
    const button=(name,label,primary=false)=>`<button type="button" data-action="${name}"${allowed[name]?'':' disabled'}${primary?' class="is-primary"':''}>${label}</button>`
    return `<div class="offers-flow">${status}${reject}
      <div class="offers-actions">${button('save','Guardar propuesta')}${button('approve','Aprobar',true)}${button('reject','Rechazar')}${button('order','Orden de prueba')}</div></div>`
  }

  function buildPrint(s) {
    printPending=false
    const p=s?.proposal
    document.documentElement.classList.toggle('offers-printing',Boolean(p))
    if(!p){sheet.replaceChildren();return}
    const q=p.quote,state=host.read().state
    const names=new Map((state?.catalog ?? []).map(i=>[i.sku,i.name]))
    const lines=q.sellers.map(sel=>{
      const own=q.lines.filter(l=>sel.skus.includes(l.sku))
      return `<tr class="offers-print-seller"><th scope="row" colspan="2">${esc(sel.supplier || sel.seller)}</th><td>${money(sel.subtotalClp)}</td></tr>`+
        own.map(l=>`<tr><td>${esc(names.get(l.sku) ?? kindName(l.kind))}${l.qty>1?' × '+l.qty:''}</td><td></td><td>${money(l.subtotalClp)}</td></tr>`).join('')+
        `<tr><td>Despacho</td><td></td><td>${sel.deliveryClp===null?'Por confirmar':money(sel.deliveryClp)}</td></tr>
         <tr><td>Armado</td><td></td><td>${sel.assemblyClp===null?'Por confirmar':money(sel.assemblyClp)}</td></tr>`
    }).join('')
    const ext=q.external.map(l=>`<tr><td>${esc(kindName(l.kind))} (externa, ${l.status==='confirmed'?'confirmada':'por confirmar'})</td><td></td>
      <td>${l.unitClp===null || l.unitClp===undefined?'Por confirmar':money(l.unitClp*l.qty)}</td></tr>`).join('')
    const promo=p.promotion?.savings>0?`<p>Ahorro al contado: <b>${uf(p.promotion.savings)}</b> frente a ${uf(p.promotion.referenceUf)}
      (${esc(p.promotion.evidence?.source)}, ${date(p.promotion.evidence?.date)}).</p>`:`<p>Sin ahorro demostrable: ${esc(p.promotion?.reason ?? 'sin evidencia')}</p>`
    const multi=s.multifamily
    const sheetHtml=multi?`<h2>Equipamiento aportado</h2><p>${esc(multi.note)} Fuente: ${esc(multi.source)}.</p>
      ${multi.groups.map(g=>`<h3>${esc(g.title)}</h3><p>${esc(g.need)} · ${esc(g.evidence)}</p>
      ${g.items.length?`<ul>${g.items.map(i=>`<li>${esc(i.name ?? kindName(i.kind))}${i.qty>1?' × '+i.qty:''} · ${esc(i.provider ?? 'Sin proveedor')} · ${esc(i.state)} · ${esc(i.origin)}</li>`).join('')}</ul>`:''}`).join('')}`:''
    const o=s.order,d=s.decision
    sheet.innerHTML=`<h1>Propuesta de equipamiento</h1>
      <p>${esc(state?.unit?.label ?? '')} · Visita ${esc(saleId)} · guardada el ${date(p.at)}</p>
      <p class="offers-print-total"><b>${q.totalClp===null?'Total por confirmar':'Total '+money(q.totalClp)}</b>
        ${q.totalUf!==null && q.totalUf!==undefined?' · '+uf(q.totalUf):''} · ${q.units} piezas · ${q.priceStatus==='verified'?'Total verificado':'Precio provisional'}</p>
      ${q.ufClp?`<p>UF a ${money(q.ufClp)} al ${date(q.ufDate)}.</p>`:''}
      <table><thead><tr><th scope="col">Detalle</th><th scope="col"></th><th scope="col">Monto</th></tr></thead><tbody>${lines}${ext}</tbody></table>
      ${q.direct.length?`<p>Gastos directos, aparte del total (los paga el comprador): <b>${money(q.directClp)}</b></p>`:''}
      ${promo}${sheetHtml}
      <p>${o?'Orden de prueba '+esc(o.id)+': registrada, no enviada a ninguna tienda.':d?.status==='approved'?'Propuesta aprobada.':d?.status==='rejected'?'Propuesta rechazada.':'Propuesta pendiente de aprobación.'}</p>`
  }

  function render() {
    if(destroyed)return
    const active=document.activeElement
    const focus=root.contains(active)?{field:active.dataset?.field,action:active.dataset?.action,at:active.selectionStart}:null
    const q=view.quote
    const allowed=can()
    root.setAttribute('aria-busy',String(!view.loaded && !view.error))
    root.innerHTML=`<header class="offers-head"><h2>Tu propuesta</h2></header>
      ${view.error || view.problem?`<p class="offers-error" role="alert" data-field="error">${esc(view.error || view.problem)}</p>`:''}
      ${view.notice && !view.problem?`<p class="offers-notice" role="status" data-field="notice">${esc(view.notice)}</p>`:''}
      ${q?`${totalBlock(q)}${statusBlock(q)}${detailBlock(q)}<div class="offers-grid">${sideBlocks(q)}${promotionBlock()}${creditBlock()}</div>
        ${relationBlock()}${gateBlock()}${proposalBlock(allowed)}
        <footer class="offers-foot"><button type="button" data-action="print"${proposal()?'':' disabled'}>Imprimir resumen</button>
        <button type="button" data-action="internal">Vista interna</button></footer>`
        :view.error?'':'<p class="offers-wait" role="status">Calculando tu propuesta…</p>'}`
    if(focus) {
      const target=focus.action?root.querySelector(`[data-action="${focus.action}"]:not([disabled])`):focus.field?root.querySelector(`[data-field="${focus.field}"]`):null
      if(target && typeof target.focus==='function'){
        target.focus({preventScroll:true})
        if(focus.at!==undefined && focus.at!==null && target.setSelectionRange)try{target.setSelectionRange(focus.at,focus.at)}catch{}
      }
    }
  }

  // ---- Eventos ---------------------------------------------------------------------------
  root.addEventListener('click',event=>{
    const button=event.target.closest?.('[data-action]')
    if(!button || button.disabled || !root.contains(button))return
    const name=button.dataset.action
    if(name==='save' || name==='approve' || name==='reject' || name==='order')act(name)
    else if(name==='credit')simulateNow()
    else if(name==='print')window.print()
    else if(name==='internal')openInternal()
  })
  root.addEventListener('input',event=>{
    const field=event.target.dataset?.field
    if(field==='reason')view.reason=event.target.value
    if(field==='credit-input'){
      view.creditInput=event.target.value
      view.creditTouched=true
      clearTimeout(creditTimer)
      creditTimer=setTimeout(simulateNow,450)
    }
  })
  root.addEventListener('keydown',event=>{
    if(event.key==='Enter' && event.target.dataset?.field==='credit-input'){event.preventDefault();simulateNow()}
  })
  async function simulateNow() {
    clearTimeout(creditTimer)
    const mine=sequence
    controller?.abort()
    controller=new AbortController()
    try {
      await simulate(controller.signal,mine)
    } catch(error) {
      if(error?.name==='AbortError')return
    }
    render()
  }
  async function openInternal() {
    try {
      internal?.close()
      const {openInternal:open}=await import('./internal.js')
      if(destroyed)return
      internal=await open({request,onChange:()=>refresh()})
    } catch(error) {
      view.error=error.message
      render()
    }
  }

  let unsubscribe
  function cancelRefresh() {
    clearTimeout(refreshTimer)
    clearTimeout(creditTimer)
    controller?.abort()
    sequence++
  }
  function invalidate() {
    cancelRefresh()
    view.problem=''
    view.notice=''
    view.loaded=false
    view.error=''
    view.quote=view.summary=null
    render()
  }
  function open() {
    if(destroyed || unsubscribe || dialog && !dialog.open)return
    let lastSeen=screen()
    unsubscribe=host.subscribe(({revision,version})=>{
      if(revision===lastSeen.revision && version===lastSeen.version)return
      lastSeen={revision,version}
      // También se notifican los pasos del zoom. Agrupar las lecturas del panel.
      invalidate()
      refreshTimer=setTimeout(refresh,120)
    })
    invalidate()
    refresh()
  }
  function close() {
    if(dialog.open)return
    unsubscribe?.()
    unsubscribe=null
    cancelRefresh()
    if(printPending)refresh()
  }
  if(dialog) {
    dialog.addEventListener('close',close)
    // Recuperar la impresión al volver a una visita con propuesta guardada.
    if(printPending)refresh()
  } else open()

  // ---- Voz y herramientas del host ------------------------------------------------------------
  // Los argumentos de las pruebas son idénticos a los reales. Nunca se devuelve el margen,
  // ni se emite una orden.
  async function run(name,args={}) {
    try {
      if(destroyed)return fail('El panel de la propuesta ya no está activo.')
      if(!isRecord(args))return fail('Los argumentos deben ser un objeto.')
      if(name==='readQuote') {
        if(Object.keys(args).length)return fail('readQuote no recibe argumentos.')
        const asked=screen()
        const data=await request('read-quote',{method:'POST',body:{patch:asked.patch,revision:asked.revision}})
        const now=screen()
        if(destroyed)return fail('El panel de la propuesta ya no está activo.')
        if(now.revision!==asked.revision || now.version!==asked.version || data.version!==asked.version)return fail('La escena cambió mientras se calculaba. Vuelve a preguntar.')
        const q=data.quote
        return {ok:true,data:{units:q.units,knownClp:q.knownClp,totalClp:q.totalClp,pending:q.pending.map(p=>({kind:p.kind,id:p.id,label:p.label})),
          ufClp:q.ufClp ?? null,ufDate:q.ufDate ?? null}}
      }
      if(name==='simulateCredit') {
        const extra=Object.keys(args).filter(k=>k!=='extraUf')
        if(extra.length)return fail('simulateCredit solo recibe extraUf.')
        const value=args.extraUf
        if(typeof value!=='number' || !Number.isFinite(value) || value<=0 || value>MAX_EXTRA_UF)return fail('Indica un monto adicional positivo en UF.')
        const data=await request('simulate-credit',{method:'POST',body:{extraUf:value}})
        const c=data.credit
        return {ok:true,data:{monthlyDeltaUf:c.monthlyDeltaUf,totalDeltaUf:c.totalDeltaUf,assumptions:c.assumptions}}
      }
      return fail('No conozco la acción '+String(name).slice(0,40)+'.')
    } catch(error) {
      return fail(error?.message || 'No pudimos completar la solicitud.')
    }
  }

  function destroy() {
    if(destroyed)return
    destroyed=true
    cancelRefresh()
    dialog?.removeEventListener('close',close)
    unsubscribe?.()
    internal?.close()
    root.remove()
    sheet.remove()
    document.documentElement.classList.remove('offers-printing')
    releaseStyles()
  }
  return {run,destroy,open}
}
