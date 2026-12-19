import {bindFinder} from './catalog-finder.js'
import { destinationFields, bindDestination, readDestination } from './destination.js'
import { esc, icon, money, day } from './ui.js'

const time=new Intl.DateTimeFormat('es-CL',{timeZone:'America/Santiago',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
const labels={proposal:'En tu propuesta',alternatives:'Otras opciones',extras:'Complementos'}
const failures={stock:'Stock insuficiente',price:'Cambió el precio',conflict:'Datos contradictorios',
  coverage:'Sin despacho a este domicilio',unknown:'Entrega por confirmar'}
const names={early:'Antes de las llaves',late:'Fuera de plazo',onTime:'En plazo'}
const groupOf=item=>item.kind==='extra'?'extras':item.inProposal?'proposal':'alternatives'
const merchant=item=>item.supplier+(item.seller && item.seller!==item.supplier?' · Vende '+item.seller:'')
const amount=n=>Number.isSafeInteger(n) && n>=0
const validDay=value=>/^20\d\d-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value))
const units=n=>n===1?'1 unidad':n+' unidades'

function choices(key,items){
  const stores=[...new Set(items.map(i=>i.supplier))].join(' · ')
  const expanded=key==='proposal' || items.length<=3
  return `<section class="guest-block">
    <div class="guest-line">
      <button type="button" data-guest-open="${key}" aria-expanded="${expanded}">${icon('chevron')}${labels[key]} <span>${items.length}</span></button>
      <button type="button" data-guest-group="${key}" aria-label="Marcar grupo · ${labels[key]}">Marcar grupo</button>
    </div>
    <small class="guest-stores" ${expanded?'hidden':''}>${esc(stores)}</small>
    <div class="guest-options" ${expanded?'':'hidden'}>
      ${items.map(i=>`<label class="guest-choice">
        <input type="checkbox" autocomplete="off" name="guestSku" value="${esc(i.sku)}">
        <span><b>${esc(i.supplier)}</b> <small>${esc(i.name)}</small></span>
        <span class="guest-sum">${money(i.price*i.qty)}<small>${units(i.qty)}</small></span>
      </label>`).join('')}
    </div>
  </section>`
}

function jointEstimate(joint){
  if(!validDay(joint?.date) || !amount(joint.shipping) || !amount(joint.total) || joint.total<=joint.shipping)return ''
  return `<div class="route-joint" data-guest="joint">
    <small>Línea blanca · Primera fecha común</small>
    <strong>${day(joint.date)}</strong><span>${money(joint.total)} con envío</span>
    <small>Solo el refrigerador y la lavadora de tu propuesta. Incluye ${money(joint.shipping)} de despacho.</small>
  </div>`
}

function compareSelection({selected,date,cost}){
  if(!validDay(selected?.date) || !amount(selected.cost) || selected.date===date && selected.cost===cost)return ''
  const days=(Date.parse(selected.date)-Date.parse(date))/86400000
  const savings=selected.cost-cost
  const benefit=days>0 && savings>0?
    `<small class="guest-benefit">Recibes ${days===1?'1 día':days+' días'} antes y ahorras ${money(savings)}.</small>`:''
  return `<small>La tienda preselecciona ${day(selected.date)} por ${money(selected.cost)}.</small>`+benefit
}

function renderRow(item,row,final,search){
  const {status,date,cost,subtotal,qty,stock,scope,delivered}=row
  const verified=scope==='address' && row.addressMatched && stock==='destination' && names[status] &&
    validDay(date) && qty===item.qty && amount(cost) && subtotal===item.price*qty && delivered===subtotal+cost
  const alert=status==='onTime'?'':' guest-alert'
  const note=row.cleanupPending?'La tienda no confirmó que se retiró el domicilio del carrito temporal.':status==='coverage' && scope!=='address'?'Cobertura por confirmar':failures[status] || 'Entrega por confirmar'
  const price=status==='price' && amount(row.updated)?' · '+money(row.updated):''
  const title=esc(item.name)
  const product=/^https:\/\//.test(item.url)?`<a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">${title} ${icon('open')}</a>`:title
  return `<article class="guest-row ${final && row.position===1?'choice-first':''}" data-guest-row="${esc(item.sku)}">
    ${final && row.position===1?`<div class="choice-title">${item.inProposal?'Mantén tu elección':'Mejor opción verificada'}<small>${search.sort==='price'?'Menor costo con envío':search.sort==='date'?'Primera entrega':item.compatible?'Combina con el estilo elegido':'Dentro de plazo'}</small></div>`:''}
    <div class="guest-line"><b>${esc(merchant(item))}</b><small>${labels[groupOf(item)]}</small></div>
    ${product}
    ${verified?`<small>Stock para tu domicilio · ${units(qty)} por ${money(subtotal)}</small>
      <div class="guest-rates">
        <div>Entrega estimada<b>${day(date)}</b></div>
        <div>${row.tariffBasis==='district'?'Envío por zona':'Despacho'}<b>${money(cost)}</b></div>
        <div>Con envío<b>${money(delivered)}</b></div>
      </div>
      <div class="guest-line">
        <b class="${alert}">${row.overCap?'Supera el tope con envío':names[status]}</b>
        ${final && item.canCompare && (!search || row.position)?`<button type="button" data-action="deliveryCompare:${esc(item.sku)}">Comparar en 3D ${icon('arrow')}</button>`:''}
      </div>
      ${search && item.total?'<small>Departamento · '+money(item.total)+' en productos</small>':''}
      ${compareSelection(row)}`:
      `<small class="guest-alert">${note}${price}</small>`}
  </article>`
}

// Las tarifas de despacho pertenecen a carritos independientes. Ninguna
// comparación incorpora una alternativa o un complemento a la propuesta.
export function bindGuestShops(host,state,api,onResult=()=>{},initialSearch){
  const {district}=state.settings
  let disposed=false,sequence=0,token,timer,expiry,release,query
  const get=key=>host.querySelector('[data-guest="'+key+'"]')
  const stop=id=>{if(id)api('stop',{token:id}).catch(()=>{})}
  function clear(){
    sequence++
    clearTimeout(timer)
    clearTimeout(expiry)
    stop(token)
    token=null
    onResult(null)
    if(!get('start'))return
    get('stop').hidden=true
    get('start').hidden=false
    get('progress').textContent=''
    get('result').setAttribute('aria-busy','false')
    get('result').replaceChildren()
  }
  function mount(items){
    if(!items.length){
      host.innerHTML='<small>Sin productos para consultar en esta propuesta.</small>'
      return
    }
    const quick=new Map(items.map(item=>[item.sku,item]))
    let index=quick
    const groups=Object.keys(labels).map(key=>{
      const rows=items.filter(i=>groupOf(i)===key)
      return rows.length?choices(key,rows):''
    }).join('')
    host.innerHTML=`<div class="guest-switch"><button type="button" data-guest="quick" aria-pressed="true">Cotizar selección</button>
      <button type="button" data-guest="finder" aria-pressed="false">Buscar alternativas</button></div>
      <div data-guest="catalog" hidden></div>
      <div data-guest="samples">${groups}</div>
      <div class="guest-pick"><b>Destino del despacho</b>
        <small data-guest="permission">Solo las tiendas marcadas recibirán tu dirección y ubicación.</small>
      </div>
      ${destinationFields(district)}
      <div class="route-run"><button type="button" data-guest="start"></button></div>
      <div class="guest-line"><small role="status" data-guest="progress"></small>
        <button type="button" data-guest="stop" hidden>Detener</button></div>
      <div data-guest="result"></div>`
    const start=get('start'),cancel=get('stop'),progress=get('progress'),result=get('result')
    const selected=()=>Array.from(host.querySelectorAll('[name=guestSku]:checked'),el=>el.value)
    bindDestination(host,clear,address=>api('locate',{address}))
    const blocks=host.querySelectorAll('.guest-block')
    function refresh(){
      const skus=selected()
      const stores=[...new Set(skus.map(id=>index.get(id)?.supplier).filter(Boolean))]
      const count=stores.length
      get('permission').textContent=stores.length?'Compartiré el domicilio y las coordenadas con '+stores.join(', ')+'.':'Solo las tiendas marcadas recibirán tu dirección y ubicación.'
      start.disabled=!count
      start.innerHTML=(query?(count?'Verificar '+skus.length+(skus.length===1?' producto':' productos'):'Marca productos para verificar'):count?'Cotizar en '+count+(count===1?' tienda':' tiendas'):'Elige tiendas para cotizar')+' '+icon('arrow')
      for(const block of blocks){
        const group=block.querySelector('[data-guest-group]')
        const checks=block.querySelectorAll('[name=guestSku]')
        const n=block.querySelectorAll('[name=guestSku]:checked').length
        const title=n===checks.length?'Desmarcar':'Marcar grupo'
        group.textContent=title
        group.setAttribute('aria-label',title+' · '+labels[group.dataset.guestGroup])
        block.querySelector('[data-guest-open] span').textContent=n?n+' de '+checks.length:checks.length
      }
    }
    for(const block of blocks){
      const open=block.querySelector('[data-guest-open]')
      const options=block.querySelector('.guest-options')
      const expand=yes=>{
        options.hidden=!yes
        block.querySelector('.guest-stores').hidden=yes
        open.setAttribute('aria-expanded',String(yes))
      }
      open.onclick=()=>expand(options.hidden)
      block.querySelector('[data-guest-group]').onclick=()=>{
        const checked=Boolean(options.querySelector('input:not(:checked)'))
        for(const input of options.querySelectorAll('input'))input.checked=checked
        clear()
        refresh()
      }
      options.onchange=()=>{clear();refresh()}
    }
    const catalog=get('catalog')
    function switchMode(next){
      clear()
      release?.()
      for(const input of host.querySelectorAll('[name=guestSku]'))input.checked=false
      query=next
      const aside=host.closest('aside.review')
      aside?.classList.toggle('catalog-active',!!next)
      const title=aside?.querySelector('#quote-title')
      if(title)title.textContent=next?'Catálogo':state.prepared?'Pedidos preparados':'Cotización'
      if(aside)aside.querySelector('.order-scroll').scrollTop=0
      index=quick
      catalog.replaceChildren()
      catalog.hidden=!next
      get('samples').hidden=!!next
      get('quick').setAttribute('aria-pressed',String(!next))
      get('finder').setAttribute('aria-pressed',String(!!next))
      if(next)release=bindFinder(catalog,state,api,(items,filters)=>{
        clear()
        index=new Map(items.map(i=>[i.sku,i]))
        query=filters
        refresh()
      },next)
      refresh()
    }
    get('quick').onclick=()=>switchMode(null)
    get('finder').onclick=()=>switchMode({})
    catalog.onchange=e=>{if(e.target.name==='guestSku'){clear();refresh()}}
    switchMode(initialSearch)
    const expire=()=>{clear();progress.textContent='La consulta venció. Vuelve a cotizar.'}
    cancel.onclick=()=>{clear();start.focus({preventScroll:true})}
    start.onclick=async()=>{
      if(disposed || start.hidden || start.disabled)return
      clear()
      let address
      try{address=readDestination(host)}
      catch(error){
        progress.textContent=error.message
        const missing=host.querySelector('.delivery-point input:invalid')
        missing?.focus()
        return
      }
      const current=sequence
      const skus=selected()
      const active=()=>!disposed && current===sequence
      start.hidden=true
      cancel.hidden=false
      cancel.focus({preventScroll:true})
      const render=(data,done=false)=>{
        result.setAttribute('aria-busy',String(!done))
        const rows=(data?.rows || []).filter(r=>skus.includes(r.sku) && (!r.expiresAt || Date.parse(r.expiresAt)>Date.now()))
        if(!done)progress.textContent='Consultando · '+(data?.done ?? rows.length)+' de '+skus.length
        const advisory=done && query && !data.recommended?'<small class="guest-alert">Sin coincidencias verificadas dentro de tus límites. Prueba otros modelos o revisa la fecha.</small>':''
        result.innerHTML=advisory+(done?jointEstimate(data.joint):'')+rows.map(r=>renderRow(index.get(r.sku),r,done,query)).join('')+
          (done && rows.length>1 && !data.joint?'<small>Importes por separado. La propuesta sigue igual.</small>':'')
      }
      const fail=error=>{
        if(!active())return
        clear()
        progress.textContent=error.message || 'No se pudo consultar. Inténtalo de nuevo.'
      }
      async function poll(){
        try{
          const update=await api('status',{token})
          if(!active())return
          if(!update.result){
            render(update.progress)
            timer=setTimeout(poll,750)
            return
          }
          token=null
          const report=update.result
          const since=Date.parse(report.checkedAt)
          const until=Math.min(Date.parse(report.expiresAt),...report.rows.filter(r=>r.expiresAt).map(r=>Date.parse(r.expiresAt)))
          if(!Number.isFinite(since) || !(until>Date.now()))return expire()
          start.hidden=false
          if(document.activeElement===cancel)start.focus({preventScroll:true})
          cancel.hidden=true
          progress.textContent='Consulta '+time.format(since)+' · Vence '+time.format(until)
          render(report,true)
          expiry=setTimeout(expire,until-Date.now())
          onResult({...report,search:query})
          if(document.activeElement===start)progress.scrollIntoView({block:'start'})
        }catch(error){fail(error)}
      }
      try{
        render()
        const begun=await api('guestQuote',{skus,address,shareAddress:true,...(query?{search:query}:{})})
        if(!active())return stop(begun.token)
        token=begun.token
        render(begun.progress)
        timer=setTimeout(poll,550)
      }catch(error){fail(error)}
    }
  }
  async function load(){
    host.innerHTML='<small role="status">Consultando tiendas…</small>'
    try{
      const {items}=await api('guestOptions')
      if(!disposed)mount(items)
    }catch{
      if(disposed)return
      host.innerHTML='<button type="button" data-guest="retry">Volver a consultar tiendas</button>'
      get('retry').onclick=load
    }
  }
  load()
  return ()=>{
    disposed=true
    release?.()
    clear()
    host.replaceChildren()
  }
}
