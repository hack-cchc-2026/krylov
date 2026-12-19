import {discover} from '../market/discovery.js'
import {guestOptions,guestRequest,quoteGuests} from './guest-quotes.js'
import {directNames} from '../market/shops.js'
import { randomUUID } from 'node:crypto'
import { partnerConfigured } from './partner.js'
import { checkStores, storeOptions, storeRequest } from './store-check.js'
import { resolveStreet,streetMap } from './streets.js'
import { geocode,inDistrict } from './geocode.js'
import { investigate } from './logistics.js'
import { directQuote, districtQuote } from './direct.js'

function check(test,message,status=400) {
  if(!test) throw Object.assign(new Error(message),{status})
}
export const addressStores=()=>[...directNames,...['IKEA Chile','Sodimac','Rosen Chile'].filter(partnerConfigured)]

// Se devuelve al comprador un identificador efímero, independiente del ID
// compartido de la propuesta. El servidor no guarda la dirección ni la envía
// al modelo. La única copia durante la consulta vive en el trabajo en curso.
export function createDeliveryService(store,checkout,run=investigate,dependencies={}) {
  const jobs=new Map()
  return async function delivery(id,action){
    const {version,token,op}=action
    if(op==='status'){
      const job=jobs.get(token)
      check(job && !job.hidden && job.id===id && job.version===version,'Consulta vencida. Vuelve a comprobar.',410)
      if(store.get(id).version!==version) {
        job.controller.abort()
        jobs.delete(token)
        check(false,'La propuesta cambió. Vuelve a consultar.',409)
      }
      if(job.result || job.error) {
        jobs.delete(token)
        check(!(Date.parse(job.result?.expiresAt)<=Date.now()),'Consulta vencida. Vuelve a comprobar.',410)
        if(job.error) throw job.error
        return {result:job.result}
      }
      if(job.progress.stores?.some(r=>Date.parse(r.expiresAt)<=Date.now()))
        return {progress:{...job.progress,stores:job.progress.stores.filter(r=>Date.parse(r.expiresAt)>Date.now())}}
      return {progress:job.progress}
    }
    if(op==='stop') {
      const job=jobs.get(token)
      if(job?.id===id && job.version===version) {
        job.hidden=true
        job.controller.abort()
        if(job.result || job.error) jobs.delete(token)
      }
      return {closed:true}
    }
    const state=store.get(id)
    check(state.market && state.version===version && state.configured,'Primero crea la propuesta con tu comuna y fechas.',409)
    if(op==='locate') {
      const point=resolveStreet(action.address,state.settings.district,inDistrict)
      return point?{point,streets:streetMap(point.lat,point.lon)}:{point:null}
    }
    if(op==='channels') return {channels:addressStores()}
    if(op==='storeOptions')return {stores:storeOptions(state,dependencies.configured)}
    if(op==='discover')return discover(state,action.search)
    if(op==='guestOptions')return {items:guestOptions(state)}
    check(['start','checkStores','guestQuote'].includes(op) && !state.prepared?.orders.some(o=>o.reference),'Revisa la propuesta antes de cotizar.')
    check(![...jobs.values()].some(j=>j.id===id && !j.hidden && !j.result && !j.error),'Hay una consulta de entrega en curso.',429)
    check([...jobs.values()].filter(j=>!j.result && !j.error).length<3,'Espera a que terminen las consultas.',429)
    let task
    if(op==='guestQuote'){
      const request=guestRequest(state,action)
      task=job=>quoteGuests(state,request,{...dependencies,signal:job.controller.signal,
        progress:value=>{job.progress=value}})
    } else if(op==='checkStores'){
      const request=storeRequest(state,action,dependencies.configured)
      task=job=>checkStores(state,request,{...dependencies,signal:job.controller.signal,
        progress:value=>{job.progress=value}})
    } else {
      const {kind,stores=[]}=action
      check(!kind || kind==='appliances' || state.quote.lines.some(l=>l.kind===kind),'Pieza desconocida.')
      check(Array.isArray(stores) && new Set(stores).size===stores.length && stores.every(s=>addressStores().includes(s)),'Tienda de despacho inválida.')
      if (stores.length)
        check(action.shareAddress===true,'Autoriza enviar calle, número, comuna y ubicación a las tiendas elegidas.')
      if (kind==='appliances') check(action.address,'Indica el domicilio de entrega para la línea blanca.')
      const place=action.address?geocode(action.address,state.settings.district):null
      if(place) check(stores.length>0,'Elige al menos una tienda.')
      else check(!stores.length,'Revisa el destino.')
      const receipts=checkout.receipts(state,action.owner,place?null:action.source)
      task=job=>run(state,{place,kind,stores,receipts,signal:job.controller.signal,
        progress:(step,done,total)=>{job.progress={step,done,total}}},{direct:directQuote,regional:districtQuote})
    }
    const key=randomUUID()
    const job={id,version,controller:new AbortController(),progress:{step:'prices'}}
    jobs.set(key,job)
    const cleanup=setTimeout(()=>{job.controller.abort();jobs.delete(key)},300000)
    cleanup.unref()
    task(job)
      .then(result=>{job.result=result})
      .catch(()=>{job.error=Object.assign(new Error('No se pudo revisar la entrega. Intenta nuevamente.'),{status:422})})
      .finally(()=>{if(job.hidden) jobs.delete(key)})
    return {token:key,progress:job.progress}
  }
}
