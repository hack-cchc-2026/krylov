// Consulta de la propuesta completa antes de preparar pedidos. El canal con
// permiso recibe las líneas de su portal juntas, incluidos terceros. La vía
// pública solo recibe la comuna y se detiene en el carrito de invitado.
import { validUnits } from '../market/shops.js'
import { validSource } from '../market/feeds.js'
import { today, validDate } from '../engine/calendar.js'
import { launchBrowser } from './browser.js'
import { contextOptions, reconcile } from './index.js'
import { ikea, rosen } from './stores.js'
import { ikeaReference } from './ikea-public.js'
import { sodimac } from './sodimac.js'
import { partnerConfigured, partnerQuote } from './partner.js'
import { locationOf } from './address.js'

const portals=new Map([['IKEA Chile',ikea],['Rosen Chile',rosen],['Sodimac',sodimac]])
const sum=(lines,key)=>lines.reduce((n,l)=>n+l[key],0)
const future=iso=>Date.parse(iso)>Date.now()
const pesos=n=>Number.isSafeInteger(n) && n>=0 && n<1e10
const check=(ok,message)=>{if(!ok)throw Object.assign(new Error(message),{status:400})}
function groupsOf(state){
  const groups=new Map()
  for(const {sku,qty,subtotal} of state.quote.lines){
    const item=state.catalog.find(p=>p.sku===sku)
    if(!portals.has(item?.supplier))continue
    check(item.status!=='excluded' && validSource(item) && validUnits(item,qty) && pesos(subtotal) && subtotal>0 &&
      subtotal===item.price*qty,'Actualiza los productos de la propuesta.')
    if(!groups.has(item.supplier))groups.set(item.supplier,[])
    const lines=groups.get(item.supplier)
    check(!lines.some(l=>l.sku===sku),'Hay productos duplicados.')
    lines.push({...item,qty,subtotal})
  }
  return groups
}

export function storeOptions(state,configured=partnerConfigured){
  return [...groupsOf(state)].map(([supplier,lines])=>({supplier,units:sum(lines,'qty'),exact:configured(supplier)}))
}

export function storeRequest(state,action,configured=partnerConfigured){
  const groups=groupsOf(state)
  const {stores=[],address,temporaryCarts,shareAddress}=action
  check(groups.size && !state.prepared?.orders.some(o=>o.reference),'Revisa la selección antes de consultar.')
  check(Array.isArray(stores) && new Set(stores).size===stores.length &&
    stores.every(name=>groups.has(name) && configured(name)),'Elige tiendas con acceso a cotización por domicilio.')
  check(temporaryCarts===true || stores.length===groups.size,'Autoriza los carritos temporales para comprobar cantidades.')
  check(stores.length?shareAddress===true && address?.district===state.settings.district:!address,
    'Autoriza el domicilio solo para las tiendas elegidas y comprueba la comuna.')
  const place=stores.length?locationOf(address,state.settings.district):null
  return {groups,stores,place,temporaryCarts:temporaryCarts===true}
}

function cartResult(base,lines,raw,observations){
  const receipt=reconcile(lines,raw)
  const matched=lines.filter(l=>raw.quantities[l.sku]===l.qty)
  const row={...base,scope:receipt.exact?'cart':'unknown',matched:sum(matched,'qty'),subtotal:receipt.subtotal,
    status:receipt.phase==='changed'?'price':receipt.phase==='ready'?'pending':'error'}
  // Ni una tarifa individual ni una estimación se extrapolan a un grupo.
  const conflicts=lines.filter(l=>observations.get(l.sku)?.delivery?.conflict).length
  if(conflicts)row.conflicts=conflicts
  if(receipt.phase==='ready' && receipt.localized && base.units===1 && !conflicts){
    const offers=observations.get(lines[0].sku)?.delivery?.options || []
    const first=offers.filter(o=>validDate(o.date) && o.date>=today() && pesos(o.cost))
      .sort((a,b)=>a.date.localeCompare(b.date) || a.cost-b.cost)[0]
    if(first)row.district={date:first.date,cost:first.cost}
  }
  return row
}

function exactResult(base,lines,quote,settings){
  if(quote?.source!=='partner' || !future(quote.expiresAt))return null
  const row={...base,scope:'address',expiresAt:quote.expiresAt,checkedAt:quote.checkedAt}
  if(quote.unavailable){
    const affected=lines.filter(l=>quote.skus.includes(l.sku))
    if(!affected.length || !Number.isSafeInteger(quote.shortfall) || quote.shortfall<affected.length ||
      quote.shortfall>sum(affected,'qty'))return null
    return {...row,status:'stock',missing:affected.map(l=>l.sku),matched:base.units-quote.shortfall}
  }
  const {subtotal,date,cost}=quote
  if(!pesos(subtotal) || !subtotal || !pesos(cost) || !validDate(date) || date<today())return null
  const status=subtotal!==base.expected || quote.changed?'price':
    date<settings.keys?'early':date>settings.deadline?'late':'onTime'
  return {...row,matched:base.units,subtotal,date,cost,status}
}

async function cart(browser,supplier,lines,district,observations,signal){
  const context=await browser.newContext(contextOptions)
  const close=()=>context.close().catch(()=>{})
  signal.addEventListener('abort',close,{once:true})
  try{
    signal.throwIfAborted()
    const page=await context.newPage()
    page.setDefaultTimeout(10000)
    page.setDefaultNavigationTimeout(26000)
    return await portals.get(supplier)(page,lines,district,(sku,info)=>{
      observations.set(sku,{...observations.get(sku),...info})
    })
  } finally {
    signal.removeEventListener('abort',close)
    await close()
  }
}

// Un resultado de domicilio expira también mientras otra tienda sigue cargando.
function current(row){
  if(future(row.expiresAt))return row
  const {supplier,units,expected,attempted,checkedAt}=row
  return {supplier,units,expected,attempted,checkedAt,matched:0,scope:'unknown',status:'error',subtotal:null,
    expiresAt:new Date(Date.now()+60000).toISOString()}
}
export async function checkStores(state,request,{signal,progress=()=>{},launch=launchBrowser,
  quote=partnerQuote,visit=cart,regional=ikeaReference}={}){
  const {groups,stores,place,temporaryCarts}=request
  const {settings}=state
  const deadline=AbortSignal.timeout(150000)
  const stop=signal?AbortSignal.any([deadline,signal]):deadline
  const start=Date.now(),checkedAt=new Date(start).toISOString()
  const expiresAt=new Date(start+5*60000).toISOString()
  let browser
  const completed=new Map()
  const results=()=>[...groups.keys()].filter(name=>completed.has(name)).map(name=>current(completed.get(name)))
  const publish=()=>progress({step:'stores',done:completed.size,total:groups.size,stores:results()})
  const inspect=async (supplier,lines)=>{
    const attempted=stores.includes(supplier)
    const base={supplier,units:sum(lines,'qty'),expected:sum(lines,'subtotal'),attempted,checkedAt,expiresAt,
      matched:0,subtotal:null,status:'error',scope:'unknown'}
    if(attempted){
      try{
        const answer=await quote(supplier,lines,place,fetch,{detailed:true,signal:stop})
        const verified=exactResult(base,lines,answer,settings)
        if(verified)return verified
      }catch{ /* Solo se puede continuar con la vía pública autorizada. */ }
    }
    if(!temporaryCarts || stop.aborted)return base
    const guide=supplier==='IKEA Chile'?regional(lines,settings.district).catch(()=>null):null
    let row=base
    // Solo se reintenta un tiempo de espera de navegación en una sesión
    // pública nueva. No se repite una cotización de domicilio ni una lectura
    // que haya devuelto un precio distinto o cantidades insuficientes.
    for(let attempt=0;attempt<2 && !stop.aborted;attempt++){
      try{
        const observations=new Map()
        browser??=launch(true)
        const raw=await visit(await browser,supplier,lines,settings.district,observations,stop)
        row=cartResult(base,lines,raw,observations)
        break
      }catch(error){
        if(error.name!=='TimeoutError')break
      }
    }
    const estimate=await guide
    if(estimate?.scope==='regional' && future(estimate.expiresAt)){
      row.regional=estimate
      row.expiresAt=new Date(Math.min(Date.parse(estimate.expiresAt),Date.parse(expiresAt))).toISOString()
    }
    return row
  }
  publish()
  try{
    await Promise.all([...groups].map(async ([supplier,lines])=>{
      const row=await inspect(supplier,lines)
      completed.set(supplier,row)
      if(!signal?.aborted)publish()
    }))
  } finally {
    if(browser)await browser.then(b=>b.close()).catch(()=>{})
  }
  signal?.throwIfAborted()
  const rows=results()
  const validUntil=Math.min(start+900000,...rows.map(r=>Date.parse(r.expiresAt)))
  let total=null
  if(state.quote.feasible && rows.length && rows.every(r=>r.scope==='address' && r.status==='onTime') &&
     sum(rows,'units')===sum(state.quote.lines,'qty') && sum(rows,'subtotal')===state.quote.total){
    const shipping=sum(rows,'cost')
    total={shipping,delivered:state.quote.total+shipping,lastDate:rows.map(r=>r.date).sort().at(-1)}
  }
  return {version:state.version,stores:rows,total,checkedAt,expiresAt:new Date(validUntil).toISOString()}
}
