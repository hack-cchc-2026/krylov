import { day, esc, icon, money } from './ui.js'
import { streetFields } from './destination.js'

const clock=new Intl.DateTimeFormat('es-CL',{timeZone:'America/Santiago',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
const validPrice=n=>Number.isSafeInteger(n) && n>=0
const validDate=value=>/^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value))
const units=n=>n===1?'1 unidad':n+' unidades'
const name=supplier=>supplier.replace(/ Chile$/,'')
const label={early:'Antes de las llaves',late:'Fuera de plazo',onTime:'En plazo'}

function locationOptions(stores,district){
  const exact=stores.filter(s=>s.exact)
  if(!exact.length)return ''
  // Este formulario es independiente del mapa y del carrito de compra.
  const fields=streetFields(district)
    .replace('name="street"','name="storeStreet"')
    .replace('name="number"','name="storeNumber"')
    .replace('data-destination="public"','data-store-check="sample"')
  return `<fieldset><legend>Compartir domicilio para cotizar · Opcional</legend>
    <div class="check-consent">${exact.map(s=>
      `<label><input type="checkbox" autocomplete="off" name="storeConsent" value="${esc(s.supplier)}">${esc(name(s.supplier))}</label>`).join('')}</div>
    <div class="check-address" hidden>${fields}</div>
  </fieldset>`
}

function regionalReference(ref){
  if(ref?.scope!=='regional' || !(Date.parse(ref.expiresAt)>Date.now()))return ''
  const terms=[]
  if(ref.packages>0)terms.push(ref.packages+(ref.packages===1?' bulto':' bultos'))
  if(validPrice(ref.baseFrom))terms.push('desde '+money(ref.baseFrom))
  if(ref.minBusinessDays>0)terms.push('mín. '+ref.minBusinessDays+(ref.minBusinessDays===1?' día hábil':' días hábiles'))
  if(!terms.length)return ''
  const source=/^https:\/\/www\.ikea\.com\/cl\//.test(ref.source)?
    `<a href="${esc(ref.source)}" target="_blank" rel="noopener noreferrer">Región ${icon('open')}</a>`:'Región'
  return `<small>${source} · ${esc(terms.join(' · '))}</small>`
}

function storeRow(row,{settings,catalog},exact,finished){
  const {supplier,scope,matched,subtotal,status,date,cost,district,conflicts}=row
  const home=scope==='address'
  const timed=home && label[status] && validDate(date) && validPrice(cost)
  const available=matched===row.units && matched>0
  const quantity=available?units(matched):matched+' de '+units(row.units)
  const confirmed=scope==='cart' && available && status==='pending' && subtotal===row.expected
  const detail=home?'Domicilio':confirmed?'Carrito verificado':scope==='cart'?'Carrito':'Sin verificar'
  const lines=[]
  if(timed)lines.push(`<small class="${status==='onTime'?'check-ok':'check-alert'}">${label[status]} · ${day(date)} · Envío ${money(cost)}</small>`)
  else if(status==='stock'){
    const missing=row.missing.map(sku=>catalog.find(p=>p.sku===sku)?.name || sku)
    lines.push('<small class="check-alert">Stock insuficiente · '+esc(missing.join(', '))+'</small>')
  }
  else if(status==='price')lines.push(`<small class="check-alert">Cambió el precio${validPrice(row.expected)?' · Antes '+money(row.expected):''}</small>`)
  else if(status==='error')lines.push('<small class="check-alert">La tienda no pudo verificar el pedido.</small>')
  else if(row.attempted)lines.push('<small class="check-alert">Domicilio sin confirmar</small>')
  const issue=validDate(district?.date) && (district.date<settings.keys?label.early:district.date>settings.deadline?label.late:'')
  if(!home){
    if(conflicts)lines.push('<small class="check-alert">Datos de entrega contradictorios en '+conflicts+(conflicts===1?' producto':' productos')+'</small>')
    else if(validDate(district?.date) && validPrice(district?.cost))
      lines.push(`<small>Solo comuna · ${day(district.date)} · ${money(district.cost)}</small>`)
    if(issue)lines.push(`<small class="check-alert">${issue} según el calendario comunal</small>`)
    if(row.regional)lines.push(regionalReference(row.regional))
  }
  const alternatives=finished && (['stock','late','early'].includes(status) || conflicts || issue)
  return `<div class="check-row" data-merchant="${esc(supplier)}" data-scope="${esc(scope)}">
    <div class="check-amount"><b>${esc(supplier)}</b><strong>${validPrice(subtotal)?money(subtotal):'Pendiente'}</strong></div>
    <small>${detail} · ${esc(quantity)}${timed && available?' · Stock confirmado':''}</small>
    ${lines.join('')}
    ${alternatives?`<button type="button" data-check-alternative="${esc(supplier)}">${exact?'Alternativas por comuna':'Buscar alternativas'} ${icon('arrow')}</button>`:''}
  </div>`
}

function checkedTotal(total){
  if(!total || !validPrice(total.delivered) || !validPrice(total.shipping) || !validDate(total.lastDate))return ''
  return `<div class="check-total"><div class="check-amount">Con despacho<strong>${money(total.delivered)}</strong></div>
    <small>Envío ${money(total.shipping)} · Última entrega ${day(total.lastDate)}</small></div>`
}

export function bindStoreCheck(host,state,api){
  const {settings}=state
  let disposed=false,run=0,token,timer,expiry
  const get=key=>host.querySelector('[data-store-check="'+key+'"]')
  const stop=key=>{if(key)api('stop',{token:key}).catch(()=>{})}
  function clear(){
    run++
    clearTimeout(timer)
    clearTimeout(expiry)
    stop(token)
    token=null
    if(!get('start'))return
    get('start').hidden=false
    get('stop').hidden=true
    get('progress').textContent=''
    get('result').replaceChildren()
  }
  function setup(stores){
    if(!stores.length){host.replaceChildren();return}
    const exact=stores.some(s=>s.exact)
    const title=stores.map(s=>esc(name(s.supplier))).join(' · ')
    host.innerHTML=`<div class="check-amount"><b>${title}</b><span>${units(stores.reduce((n,s)=>n+s.units,0))}</span></div>
      <small class="check-note">Precios y cantidades en carritos temporales. ${exact?'Sin compra ni reserva.':'Despacho solo como referencia por zona.'}</small>
      ${locationOptions(stores,settings.district)}
      <button type="button" data-store-check="start">Verificar sin cuenta ${icon('arrow')}</button>
      <div class="check-live"><span data-store-check="progress" role="status"></span>
        <button type="button" data-store-check="stop" hidden>Detener</button></div>
      <div data-store-check="result"></div>`
    const progress=get('progress'),result=get('result'),start=get('start'),cancel=get('stop')
    const address=host.querySelector('.check-address')
    const street=host.querySelector('[name=storeStreet]'),number=host.querySelector('[name=storeNumber]')
    const allowed=()=>Array.from(host.querySelectorAll('[name=storeConsent]:checked'),el=>el.value)
    if(address){
      host.querySelector('fieldset').oninput=()=>{
        clear()
        address.hidden=!allowed().length
        if(address.hidden){street.value='';number.value=''}
      }
      if(get('sample'))get('sample').onclick=()=>{
        clear()
        street.value='Av. Irarrázaval'
        number.value='3550'
      }
    }
    const rows=(values,done)=>values.map(row=>storeRow(row,state,exact,done)).join('')
    function pending(update){
      const ready=(update?.stores || []).filter(row=>Date.parse(row.expiresAt)>Date.now())
      const count=update?.done ?? ready.length
      const message='Verificando · '+count+' de '+stores.length
      if(progress.textContent!==message)progress.textContent=message
      if(result.childElementCount!==ready.length)result.innerHTML=rows(ready,false)
    }
    function show(report){
      const since=Date.parse(report.checkedAt),until=Date.parse(report.expiresAt)
      const expire=()=>{
        clear()
        progress.textContent='La consulta venció. Vuelve a verificar.'
      }
      if(!Number.isFinite(since) || !(until>Date.now()))return expire()
      const complete=report.stores.length===stores.length &&
        report.stores.every(s=>s.scope==='address' && s.status==='onTime' && s.matched===s.units)
      const total=complete?checkedTotal(report.total):''
      progress.textContent='Consulta '+clock.format(since)+' · Vence '+clock.format(until)
      result.innerHTML=rows(report.stores,true)+total+
        (report.stores.some(s=>s.scope!=='address')?'<small class="check-note">El carrito no confirma stock ni despacho a domicilio.</small>':'')
      expiry=setTimeout(expire,Math.max(0,until-Date.now()))
    }
    cancel.onclick=()=>{clear();start.focus({preventScroll:true})}
    start.onclick=async()=>{
      if(disposed || start.hidden)return
      clear()
      const selections=allowed()
      const send=selections.length>0
      let place
      if(send){
        const validStreet=/^[\p{L}\d][\p{L}\p{M}\d .'’°-]{1,89}$/u.test(street.value.trim())
        if(!validStreet || !/^\d{1,7}[A-Za-z]?$/.test(number.value.trim())){
          progress.textContent='Ingresa la calle y el número, sin datos de contacto.'
          if(validStreet) number.focus()
          else street.focus()
          return
        }
        place={street:street.value.trim(),number:number.value.trim(),district:settings.district}
      }
      const request=run
      start.hidden=true
      cancel.hidden=false
      cancel.focus({preventScroll:true})
      pending()
      const fail=error=>{
        if(request!==run)return
        clear()
        progress.textContent=error.message || 'No se pudo verificar. Vuelve a intentarlo.'
      }
      async function poll(){
        try{
          const update=await api('status',{token})
          if(request!==run)return
          if(update.result){
            token=null
            start.hidden=false
            if(document.activeElement===cancel)start.focus({preventScroll:true})
            cancel.hidden=true
            show(update.result)
          } else {
            pending(update.progress)
            timer=setTimeout(poll,900)
          }
        }catch(error){fail(error)}
      }
      try{
        const begun=await api('checkStores',{temporaryCarts:true,stores:selections,shareAddress:send,address:place})
        if(request!==run)return stop(begun.token)
        token=begun.token
        pending(begun.progress)
        timer=setTimeout(poll,900)
      }catch(error){fail(error)}
    }
  }
  async function load(){
    host.innerHTML='<small role="status">Revisando tiendas…</small>'
    try{
      const response=await api('storeOptions')
      if(!disposed)setup(response.stores)
    }catch{
      if(disposed)return
      host.innerHTML='<button type="button" data-store-check="retry">Volver a consultar tiendas</button>'
      get('retry').onclick=load
    }
  }
  load()
  return ()=>{
    disposed=true
    clear()
    host.replaceChildren()
  }
}
