// Una tarifa por pieza no se reparte ni se suma dentro de una misma tienda.
// En línea blanca se pueden coordinar dos carritos separados de una sola pieza.
import { directStore } from '../market/shops.js'
import { createReader } from '../market/feeds.js'
import { evaluate, rank } from '../market/quote.js'
import { today, validDate } from '../engine/calendar.js'
import { launchBrowser } from './browser.js'
import { rosen } from './stores.js'
import { sodimac } from './sodimac.js'
import { partnerConfigured, partnerQuote } from './partner.js'

const listed = (p,qty) => p.status==='listed' && !(p.maxUnits<qty)
const useful = r=>r?.unavailable || r?.conflict || r?.date || r?.options?.length
const within = (d,s)=>d>=s.keys && d<=s.deadline && d>=today()
const fresh = r=>!r?.expiresAt || Date.parse(r.expiresAt)>Date.now()
const pesos = n=>Number.isSafeInteger(n) && n>=0 && n<1e10
const ttl = 15*60000

function slot(data,settings,cheapest=false) {
  if(!data || !fresh(data)) return null
  const dates=(data.options || [data]).filter(o=>validDate(o?.date) && o.date>=today() && pesos(o.cost))
    .sort((a,b)=>a.date.localeCompare(b.date) || a.cost-b.cost)
  const valid=dates.filter(o=>within(o.date,settings))
  if(cheapest) valid.sort((a,b)=>a.cost-b.cost)
  const chosen=valid[0] || dates.find(o=>o.date>=settings.keys) || dates.at(-1)
  return chosen ? {date:chosen.date,cost:chosen.cost} : null
}

// Al cambiar la comuna, las llaves o el plazo se recalcula la prioridad.
// Una negativa para la ubicación exacta prevalece sobre la oferta comunal.
export function classify(item,qty,settings,{address,zone}={}) {
  const subtotal=item.price*qty
  const info={sku:item.sku,supplier:item.supplier,qty,subtotal,scope:'web',status:'unknown',stock:'unknown'}
  if(address?.cleanupPending)return {...info,cleanupPending:true}
  if(item.status==='sold' || item.maxUnits<qty || (address?.source==='web' && address.unavailable && address.reason==='stock')) return {...info,status:'stock',stock:'missing'}
  if(!listed(item,qty)) return info
  info.stock='online'
  const ref=zone?.unavailable || zone?.conflict ? null : slot(zone,settings)
  const exact=useful(address) && fresh(address)
  const result=exact?address:fresh(zone)?zone:null
  if(!result) return info
  info.scope=exact?'address':'district'
  if(exact && ref) {
    info.districtReference=ref
    const other=slot(zone,settings,true)
    if(other && other.cost<ref.cost) info.districtEconomy=other
  }
  if(result.expiresAt) info.expiresAt=result.expiresAt
  if(!exact && result.checkedAt) info.calendarAt=result.checkedAt
  if(result.conflict) return {...info,status:'conflict'}
  if(result.unavailable) {
    if(result.reason==='delivery' || (!exact && !result.reason)) return {...info,status:'coverage'}
    return {...info,stock:'missing',status:'stock'}
  }
  const chosen=slot(result,settings)
  if(!chosen) return info
  const other=slot(result,settings,true)
  if(other && other.cost<chosen.cost) info.economy=other
  const stock=exact && (result.stockVerified===true || result.source==='partner') ? 'destination':'online'
  if(result.subtotal!=null && result.subtotal!==subtotal) return {...info,status:'price',updated:result.subtotal}
  if(exact && result.source==='partner' && result.subtotal===subtotal && result.checkedAt && result.expiresAt){
    info.addressMatched=true
    info.tariffBasis='address'
    info.calendarAt=result.checkedAt
    info.delivered=subtotal+chosen.cost
    info.calendar=[chosen]
  }
  if (exact && stock==='destination' && result.addressMatched && result.tariffBasis==='district' &&
      result.subtotal===subtotal && result.source==='store') {
    info.addressMatched=true
    info.tariffBasis='district'
    info.calendarAt=result.checkedAt
    info.delivered=subtotal+chosen.cost
    info.calendar=result.options.filter(o=>validDate(o.date) && o.date>=today() && pesos(o.cost))
      .map(({date,cost})=>({date,cost}))
    if (result.selected && info.calendar.some(o=>o.date===result.selected.date && o.cost===result.selected.cost))
      info.selected={date:result.selected.date,cost:result.selected.cost}
  }
  return {...info,stock,...chosen,status:within(chosen.date,settings)?'onTime':
    chosen.date<settings.keys?'early':'late'}
}
const failure = new Set(['stock','coverage','late','early','conflict','price'])
// Calcular el primer día compartido solo para la selección vigente y con
// importes de carritos completos. Un sustituto aún no aceptado no suma.
export function jointDelivery(rows,settings) {
  if(rows.length!==2 || !['washer','fridge'].every(kind=>rows.some(r=>r.kind===kind)) ||
     new Set(rows.map(r=>r.supplier)).size!==2 ||
     !rows.every(r=>r.addressMatched && r.stock==='destination' && r.scope==='address' &&
       r.qty===1 && r.status==='onTime' && fresh(r) && r.calendar?.length))return null
  const [a,b]=rows
  const dates=a.calendar.filter(o=>within(o.date,settings)).flatMap(o=>{
    const other=b.calendar.find(x=>o.date===x.date)
    if(!other)return []
    const shipping=o.cost+other.cost
    return [{date:o.date,shipping,total:a.subtotal+b.subtotal+shipping}]
  }).sort((a,b)=>a.date.localeCompare(b.date) || a.shipping-b.shipping)
  if(!dates.length)return null
  const [first]=dates
  const best=dates.reduce((a,b)=>a.shipping<=b.shipping?a:b)
  return {...first,...(first!==best?{economy:best}:{})}
}

export function priority(info) {
  if(info.status==='onTime') return info.stock==='destination'?0:info.scope==='address'?1:2
  if(info.status==='late' || info.status==='early') return 3
  return info.status==='unknown'?4:5
}

// Se comparte únicamente la lectura comunal durante cinco minutos. Nunca se
// usa la cotización de un punto geográfico para una persona o punto distintos.
export function createDistrictCache() {
  const zones=new Map(), pending=new Map()
  return async(line,district,read)=>{
    const key=JSON.stringify([line.supplier,line.sku,line.qty,line.subtotal,district])
    const last=zones.get(key)
    if(last && fresh(last)) return last
    if(pending.has(key)) return pending.get(key)
    zones.delete(key)
    const task=Promise.resolve().then(read).then(zone=>{
      if(!useful(zone)) return null
      // Una segunda propuesta reutiliza la lectura, nunca renueva su vigencia.
      const checkedAt=Date.now()
      const until=Math.min(checkedAt+300000,zone.expiresAt?Date.parse(zone.expiresAt):Infinity)
      if(!(until>checkedAt))return null
      const value={...zone,checkedAt:new Date(checkedAt).toISOString(),expiresAt:new Date(until).toISOString()}
      zones.set(key,value)
      return value
    }).finally(()=>pending.delete(key))
    pending.set(key,task)
    return task
  }
}

const districtCalendar=createDistrictCache()
function publicChecks() {
  let browser
  const load=()=>browser??=launchBrowser(true)
  const read=async(line,district)=>{
    const b=await load()
    const page=await b.newPage({locale:'es-CL',timezoneId:'America/Santiago',acceptDownloads:false,viewport:{width:1380,height:870}})
    page.setDefaultTimeout(7500)
    let zone=null
    const action=line.supplier==='Rosen Chile'?rosen:sodimac
    try{
      await action(page,[line],district,(sku,value)=>{if(sku===line.sku) zone=value.delivery},{inspectOnly:true})
      return zone
    }finally{await page.close().catch(()=>{})}
  }
  const lookup=(line,district)=>['Rosen Chile','Sodimac'].includes(line.supplier)
    ? districtCalendar(line,district,()=>read(line,district)) : null
  return {lookup,close:async()=>{if(browser)await browser.then(b=>b.close()).catch(()=>{})}}
}

async function pool(rows,fn,limit=3){
  const queue=[...rows]
  await Promise.all(Array.from({length:Math.min(limit,rows.length)},async()=>{
    while(queue.length) await fn(queue.shift())
  }))
}

// La solicitud de despacho no cambia la sesión. Una alternativa se vuelve
// a validar en la propuesta de origen y se prepara aparte si el cliente la elige.
export async function investigate(state,{place,kind,stores=[],receipts=[],signal,progress=()=>{}},
  {reader=createReader(),checks=publicChecks(),configured=partnerConfigured,partner=partnerQuote,
   direct,regional}={}) {
  const {settings,quote,catalog}=state
  // La revisión rápida de línea blanca compara también los modelos compatibles
  // de las tiendas autorizadas. No abre los calendarios de los demás portales.
  const quick=kind==='appliances'
  const availableAtDestination=new Set(catalog.filter(p=>stores.includes(p.supplier)).map(p=>p.kind))
  const chosen=quote.lines.filter(line=>quick ? ['fridge','washer'].includes(line.kind) &&
    availableAtDestination.has(line.kind) : !kind || line.kind===kind)
  if(!chosen.length) throw Object.assign(new Error('Elige una pieza de tu propuesta.'),{status:400})
  const index=new Map(catalog.map(i=>[i.sku,i]))
  const start=Date.now()
  const bySku=new Map()
  const consulted=new Set()
  let expiry=start+ttl
  const update=async rows=>{
    const items=rows.map(l=>index.get(l.sku))
    if(!items.length)return
    const statuses=await reader(items)
    for(const item of items) {
      const read=statuses.get(item.sku)
      const status={listed:'listed',sold:'sold'}[read?.availability] || 'unknown'
      bySku.set(item.sku,{...item,...read,status})
    }
  }
  const inspect=async ({sku,qty},candidate=false)=>{
    signal?.throwIfAborted()
    const original=index.get(sku)
    const item=bySku.get(sku)
    if(item.status==='listed' && item.price!==original.price)
      return {sku,qty,supplier:item.supplier,subtotal:qty*original.price,scope:'web',stock:'online',status:'price',updated:item.price*qty}
    const line={...item,qty,subtotal:qty*item.price}
    const supplier=item.supplier
    let address,zone
    if(listed(item,qty)){
      // Un recibo colectivo puede indicar un problema de disponibilidad
      // individual, pero jamás se reparte su tarifa entre productos.
      const receipt=candidate ? undefined : receipts.find(r=>r.supplier===supplier && r.lines.some(l=>l.sku===sku && l.qty===qty))
      if(receipt?.addressQuote && fresh(receipt.addressQuote)) {
        const q=receipt.addressQuote
        if(q.unavailable && q.skus?.includes(sku) || receipt.lines.length===1) address=q
        else if(q.date && (q.date>settings.deadline || q.date<settings.keys)) {
          if(q.expiresAt) expiry=Math.min(expiry,Date.parse(q.expiresAt))
          return {sku,qty,supplier,scope:'address',stock:'online',status:q.date<settings.keys?'early':'late',
            date:q.date,subtotal:line.subtotal,groupOnly:true,expiresAt:q.expiresAt}
        }
      }
      if(!address && place && stores.includes(supplier)) {
        try{
          consulted.add(supplier)
          if(configured(supplier)) address=await partner(supplier,[line],place,fetch,{detailed:true,signal})
          else if(directStore(supplier) && direct) address=await direct(supplier,[line],place,fetch,signal)
        }catch{ /* Un fallo al consultar no equivale a falta de stock. */ }
      }
      signal?.throwIfAborted()
      if(!quick && (!address || address.unavailable)) {
        try {
          const saved=receipt?.lines.find(l=>l.sku===sku)?.delivery
          if(saved && Date.parse(receipt.checkedAt)+300000>Date.now())
            zone={...saved,expiresAt:new Date(Date.parse(receipt.checkedAt)+300000).toISOString()}
          else if(directStore(supplier) && regional) zone=await regional(supplier,[line],settings.district)
          else zone=await checks.lookup(line,settings.district)
        }catch{ /* Queda pendiente la lectura del portal. */ }
      }
    }
    const result=classify(item,qty,settings,{address,zone})
    if(result.expiresAt) expiry=Math.min(expiry,Date.parse(result.expiresAt))
    return result
  }
  try{
    await update(chosen)
    const rows=[]
    progress('products',0,chosen.length)
    await pool(chosen,async line=>{
      const row=await inspect(line)
      rows.push({...row,kind:line.kind,locked:settings.locks.includes(line.kind)})
      progress('products',rows.length,chosen.length)
    })
    rows.sort((a,b)=>Number(failure.has(b.status))-Number(failure.has(a.status)) ||
      a.kind.localeCompare(b.kind))
    const candidates=[]
    const permitted=!state.prepared?.orders.some(o=>o.reference)
    for(const row of rows) {
      if(!permitted || row.locked) continue
      const missingPoint=place && availableAtDestination.has(row.kind) &&
        (row.scope!=='address' || row.stock!=='destination')
      const problem=failure.has(row.status) || (row.status==='unknown' && kind)
      if(!problem && !missingPoint && !quick) continue
      const list=state.alternatives[row.kind].filter(a=>{
        const item=index.get(a.sku)
        if((quick || !problem) && !stores.includes(item.supplier))return false
        return a.feasible && listed(item,row.qty)
      })
      for(const option of list) candidates.push({row,sku:option.sku,qty:row.qty,total:option.total})
    }
    if(candidates.length) {
      progress('options',0,candidates.length)
      await update(candidates)
      let n=0
      await pool(candidates,async candidate=>{
        const {row,sku,qty,total}=candidate
        const info=await inspect({sku,qty},true)
        if(info.stock!=='unknown' || info.status==='stock') {
          row.options??=[]
          row.options.push({...info,total})
        }
        progress('options',++n,candidates.length)
      })
    }
    for(const row of rows) {
      row.options?.sort((a,b)=>priority(a)-priority(b) ||
        (a.status==='late' && a.date.localeCompare(b.date)) ||
        rank(index.get(a.sku),index.get(b.sku),settings.priority))
      row.tried=candidates.filter(c=>c.row===row).length
      row.options=row.options || []
    }
    // Probar en conjunto los cambios individuales. Un par TV/rack puede
    // fallar al sustituir ambas piezas aunque cada cambio separado quepa.
    const changes={}
    for(const row of rows){
      if(row.status==='onTime' && row.stock==='destination') continue
      for(const option of row.options){
        if(option.status!=='onTime') continue
        if(place && row.status==='onTime' && priority(option)>=priority(row))continue
        if(place && availableAtDestination.has(row.kind) && option.stock!=='destination')continue
        const choices={...settings.choices,...changes,[row.kind]:option.sku}
        if(evaluate({...settings,choices},catalog,state.unit?.geometry).quote.feasible){
          changes[row.kind]=option.sku
          break
        }
      }
    }
    const result={version:state.version,checkedAt:new Date(start).toISOString(),expiresAt:new Date(expiry).toISOString(),
      district:settings.district,keys:settings.keys,deadline:settings.deadline,rows,changes,
      ...(place?{consulted:[...consulted],quick}:{}),...(quick?{joint:jointDelivery(rows,settings)}:{})}
    if(Date.now()>=expiry) throw Object.assign(new Error('La consulta venció. Vuelve a comprobar las fechas.'),{status:409})
    return result
  } finally {await checks.close()}
}
