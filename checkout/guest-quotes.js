// Cotizaciones independientes por modelo. La selección rápida se calcula
// con la propuesta vigente. El navegador solo puede pedir los códigos ofrecidos.
import {discover,rankDelivery,confirmDiscovery} from '../market/discovery.js'
import { products, guestUnits } from '../market/shops.js'
import { geocode } from './geocode.js'
import { classify, jointDelivery } from './logistics.js'
import { directQuote } from './direct.js'

const check=(ok,message)=>{if(!ok)throw Object.assign(new Error(message),{status:400})}
function candidates(state) {
  const result=new Map()
  const lines=new Set(state.quote.lines.map(l=>l.sku))
  for(const record of products){
    const {sku,supplier,kind}=record
    if(record.expanded && !lines.has(sku))continue
    const extra=kind==='extra'
    const item=extra?record:state.catalog.find(p=>p.supplier===supplier && p.sku===sku)
    if(!item || item.status==='excluded' || item.url!==record.url)continue
    const inProposal=lines.has(sku)
    const qty=state.quote.lines.find(line=>line.kind===kind)?.qty ?? guestUnits(record)
    if(!inProposal && !extra && (!state.alternatives?.[kind] || state.settings.locks.includes(kind)))continue
    const canCompare=!extra && !inProposal && state.alternatives[kind].some(p=>p.sku===sku && p.feasible)
    if(inProposal && result.get(supplier)?.inProposal){
      result.set(supplier+'|'+sku,{...item,qty,inProposal,canCompare})
      continue
    }
    if(result.has(supplier) && !inProposal && !(canCompare && !result.get(supplier).canCompare && !result.get(supplier).inProposal))continue
    result.set(supplier,{...item,seller:item.seller || supplier,qty,inProposal,canCompare})
  }
  const group=i=>i.inProposal?0:i.kind==='extra'?2:1
  return [...result.values()].sort((a,b)=>group(a)-group(b))
}

export function guestOptions(state){
  return candidates(state).map(({sku,kind,name,price,qty,supplier,seller,url,inProposal,canCompare})=>
    ({sku,kind,name,price,qty,supplier,seller,url,inProposal,canCompare}))
}
export function guestRequest(state,action){
  const {skus,address,shareAddress}=action
  check(shareAddress===true && address,'Confirma que deseas compartir el domicilio con las tiendas elegidas.')
  const found=action.search?discover(state,action.search):null
  const allowed=found?.items || candidates(state)
  const items=allowed.filter(i=>Array.isArray(skus) && skus.includes(i.sku))
  check(items.length && items.length===skus.length,'Elige productos de los resultados actuales.')
  return {items,query:found?.query,place:geocode(address,state.settings.district)}
}

export async function quoteGuests(state,{items,place,query},{signal,progress=()=>{},direct=directQuote,deadline=AbortSignal.timeout(120000)}={}){
  const checkedAt=new Date().toISOString()
  const stop=signal?AbortSignal.any([deadline,signal]):deadline
  const finished=new Map(),queue=[...items]
  const settings=query?{...state.settings,deadline:query.deadline}:state.settings
  const rows=()=>items.map(i=>finished.get(i.sku)).filter(Boolean)
  const notify=()=>progress({step:'guests',done:finished.size,total:items.length,rows:rows()})
  notify()
  async function worker(){
    while(queue.length){
      signal?.throwIfAborted()
      const item=queue.shift()
      // El SKU, vendedor y cantidad son del catálogo. El conector relee
      // la oferta antes de decidir si corresponde enviar el domicilio.
      let address
      try{if(!stop.aborted)address=await direct(item.supplier,[{...item,subtotal:item.price*item.qty}],place,fetch,stop)}
      catch{ /* Una tienda caída no invalida la respuesta de las demás. */ }
      signal?.throwIfAborted()
      const status=address?'listed':'unknown'
      // Una franja más barata puede ser la única que cumpla el tope.
      if(query && address?.options?.length){
        const windows=address.options.filter(o=>o.date>=settings.keys && o.date<=settings.deadline &&
          (!query.cap || o.cost+item.qty*item.price<=query.cap))
        if(windows.length && (query.sort==='price' || query.cap)){
          windows.sort((a,b)=>query.sort==='price'?a.cost-b.cost || a.date.localeCompare(b.date):a.date.localeCompare(b.date) || a.cost-b.cost)
          address={...address,options:[windows[0]]}
        }
      }
      const result=classify({...item,status,maxUnits:undefined},item.qty,settings,{address})
      if(query && result.addressMatched && result.stock==='destination')
        confirmDiscovery(item.sku,item.price,result.calendarAt)
      finished.set(item.sku,{...result,kind:item.kind,inProposal:item.inProposal,canCompare:item.canCompare})
      notify()
    }
  }
  await Promise.all(Array.from({length:Math.min(4,items.length)},worker))
  const verified=rows()
  const until=Math.min(Date.parse(checkedAt)+900000,...verified.filter(r=>r.expiresAt).map(r=>Date.parse(r.expiresAt)))
  const appliances=verified.filter(r=>r.inProposal && ['washer','fridge'].includes(r.kind))
  const recommended=query?rankDelivery(verified,items,query):null
  if(query)verified.sort((a,b)=>(a.position??99)-(b.position??99))
  return {rows:verified,recommended,version:state.version,checkedAt,expiresAt:new Date(until).toISOString(),
    joint:jointDelivery(appliances,state.settings) || null}
}
