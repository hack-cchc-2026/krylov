import { launchBrowser } from './browser.js'
import { ikea, rosen } from './stores.js'
import { sodimac } from './sodimac.js'
import { validUnits } from '../market/shops.js'
import { validSource } from '../market/feeds.js'
import { locationOf } from './address.js'
import { assisted, guestReceipt, guideGuest, guestStep } from './guest.js'
import { partnerQuote, partnerConfigured } from './partner.js'

import { geocode } from './geocode.js'
import {directNames,directStore} from '../market/shops.js'
import { cartFor, directCartQuote } from './direct.js'
const stores = new Map([['IKEA Chile',ikea],['Rosen Chile',rosen],['Sodimac',sodimac],...directNames.map(name=>[name,(...args)=>cartFor(name,...args)])])
export const contextOptions = {locale:'es-CL',timezoneId:'America/Santiago',
  viewport:{width:1380,height:870},acceptDownloads:false}
function check(test,message,status=409) {
  if(!test) throw Object.assign(new Error(message),{status})
}

// Un portal puede incluir varios vendedores. Consolidar el carrito por tienda
// manteniendo el vendedor y la cantidad de cada línea de la versión preparada.
export function baskets(state) {
  check(state.market && state.prepared,'Primero prepara los pedidos.')
  const purchased=new Set(state.prepared.orders.filter(g=>g.reference).flatMap(g=>g.skus))
  const groups=new Map()
  for(const {sku,qty,subtotal} of state.quote.lines) {
    if(purchased.has(sku)) continue
    const item=state.catalog.find(i=>i.sku===sku)
    check(item && validSource(item) && stores.has(item.supplier) && item.status==='listed' &&
      validUnits(item,qty) && subtotal===qty*item.price,'Revisa la ficha antes de continuar.')
    if(!groups.has(item.supplier)) groups.set(item.supplier,[])
    groups.get(item.supplier).push({...item,qty,subtotal})
  }
  return groups
}

export function reconcile(lines,result) {
  const expected=lines.reduce((a,l)=>a+l.subtotal,0)
  const exact=Object.keys(result.quantities).length===lines.length &&
    lines.every(l=>result.quantities[l.sku]===l.qty)
  const subtotal=exact && Number.isSafeInteger(result.subtotal) && result.subtotal>0 ? result.subtotal:null
  return {exact,expected,subtotal,localized:result.localized===true,
    phase:!subtotal ? 'review' : subtotal===expected ? 'ready' : 'changed'}
}

// Todos los datos de navegación permanecen en memoria en este Mac. La vista
// compartida no recibe dirección, páginas, cookies ni controles del navegador.
// Consultar un carrito que el comprador conservará requiere una autorización
// distinta de la cotización temporal de Pedidos.
export function createCheckout({launch=launchBrowser,cartQuote=directCartQuote,connectors=stores,quote=partnerQuote,configured=partnerConfigured}={}) {
  const jobs=new Map()
  const keyOf=s=>s.id+'-'+s.prepared.version
  function view(job) {
    return job.entries.map(({summary,page})=>{
      if(Date.parse(summary.addressQuote?.expiresAt)<=Date.now()) summary.addressQuote=null
      return page?.isClosed() ? {...summary,phase:'closed',addressQuote:null} : {...summary}
    })
  }
  async function build(job,entry,supplier,lines) {
    const {summary}=entry
    try {
      const page=await job.context.newPage()
      entry.page=page
      page.on('close',()=>{
        if(job.entries.every(e=>e.page?.isClosed()) && jobs.get(job.key)===job) {
          jobs.delete(job.key)
          if(!job.context.pages().length) job.browser.close().catch(()=>{})
        }
      })
      page.setDefaultTimeout(12000)
      page.setDefaultNavigationTimeout(26000)
      const result=await connectors.get(supplier)(page,lines,job.district,(sku,info)=>{
        const line=summary.lines.find(l=>l.sku===sku)
        if(line) Object.assign(line,info)
      })
      Object.assign(summary,reconcile(lines,result))
      if(assisted(supplier) && summary.exact && typeof page.url==='function')
        summary.step=await guestStep(page,supplier).catch(()=>null)
      for(const line of summary.lines) {
        line.actual=result.quantities[line.sku]??null
        if(line.actual===line.qty) line.status='verified'
        else if(line.status!=='missing') line.status='review'
      }
    }catch{
      summary.phase='review'
      for(const line of summary.lines) if(line.status!=='missing') line.status='review'
    }
    summary.checkedAt=new Date().toISOString()
  }
  async function start(job,groups) {
    try {
      job.browser=await launch()
      job.browser.on('disconnected',()=>{ if(jobs.get(job.key)===job) jobs.delete(job.key) })
      job.context=await job.browser.newContext(contextOptions)
      await Promise.all([...groups].map(([supplier,lines],i)=>build(job,job.entries[i],supplier,lines)))
    }catch{
      for(const entry of job.entries) entry.summary.phase='unavailable'
      if(job.browser) await job.browser.close().catch(()=>{})
      jobs.delete(job.key)
    }
  }
  function busy(id) {
    return [...jobs.values()].some(j=>j.id===id && j.entries.some(e=>e.summary.phase==='loading' || e.consulting))
  }
  async function request(state,action) {
    const {op,owner,supplier,version}=action
    check(state.prepared && version===state.version,'La propuesta cambió. Abre la última versión.')
    check(typeof owner==='string' && /^[a-f0-9-]{36}$/.test(owner),'Reabre la pestaña del comprador.',400)
    const key=keyOf(state)
    let job=jobs.get(key)
    if(job) check(owner===job.owner,'Los carritos están abiertos en otra pestaña. Continúa allí o cierra esa ventana de tiendas.')
    if(op==='start' && !job) {
      const groups=baskets(state)
      check(groups.size,'Todas las compras tienen número registrado.')
      check(jobs.size<4,'Cierra antes las ventanas de tiendas que ya no ocupas.')
      job={key,id:state.id,district:state.settings.district,owner,
        entries:[...groups].map(([supplier,lines])=>{
          const grouped=directStore(supplier) && lines.length>1
          return {summary:{supplier,phase:'loading',grouped,canQuote:!grouped && configured(supplier),
            direct:!grouped && directStore(supplier),lines:lines.map(({sku,qty})=>({sku,qty,status:'pending'}))}}
        })}
      jobs.set(key,job)
      job.work=start(job,groups)
      await Promise.race([job.work,new Promise(resolve=>setTimeout(resolve,300))])
    }
    if(!job && op==='status') return {entries:[]}
    check(job,'Vuelve a abrir los carritos.')
    if(op==='start' || op==='status') return {entries:view(job)}
    const entry=job.entries.find(e=>e.summary.supplier===supplier)
    check(entry?.page && !entry.page.isClosed(),'La ventana de la tienda está cerrada.')
    const {page,summary}=entry
    if(op==='focus') await page.bringToFront()
    else if(['read','fill','guide','quote','attach'].includes(op)) {
      check(!summary.grouped,'Revisa el despacho conjunto directamente en la tienda.')
      check(summary.exact,'Primero revisa las cantidades del carrito.')
      check(!entry.consulting,'Hay una consulta en curso.')
      const lines=baskets(state).get(supplier)
      check(lines?.length===summary.lines.length,'Hay una compra registrada. Revisa el carrito en la tienda.')
      if(op==='attach'){
        check(summary.direct && summary.phase==='ready','Revisa el carrito antes de cotizar.')
        check(action.keepAddress===true,'Confirma que quieres dejar la dirección en el carrito de esta tienda.',400)
      }
      if(op==='quote'){
        check(summary.canQuote && summary.phase==='ready','Revisa el carrito y el acceso de la tienda.')
        check(action.shareAddress===true,'Autoriza el envío del domicilio para cotizar en esta tienda.',400)
      }
      if(op==='guide' || op==='fill'){
        check(assisted(supplier) && summary.phase==='ready','Revisa productos y precios en la tienda.')
        check(action.shareAddress===true,'Confirma que quieres preparar el despacho en esta tienda.',400)
      }
      const place=op==='attach'?geocode(action.address,job.district):locationOf(action.address,job.district)
      summary.addressQuote=null
      entry.consulting=true
      try{
        if(op==='fill' || op==='guide'){
          await page.bringToFront()
          summary.step=await guideGuest(page,supplier,lines,place,{policy:action.ikeaPrivacy===true,advance:op==='guide'})
          return {step:summary.step,entries:view(job)}
        }
        if(op==='read')check(assisted(supplier),'Revisa el despacho en el carrito de esta tienda.')
        const receipt=op==='read'?await guestReceipt(page,supplier,lines,place):null
        if(receipt)summary.step=receipt.step
        const result=op==='attach' ? await cartQuote(page,supplier,lines,place)
          : op==='quote' ? await quote(supplier,lines,place,fetch,{detailed:true}) : receipt.quote
        if(op==='attach' && !result?.unavailable){
          check(result?.inCart && result.addressMatched && result.stockVerified && result.subtotal===summary.subtotal,
            'Revisa la dirección y la tarifa en la tienda. El carrito puede conservar el domicilio.',422)
        }
        const active=result?.inCart && result.selected
        if(result) summary.addressQuote={checkedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+900000).toISOString(),...result,...(active || {})}
      }catch(error){
        if(assisted(supplier))summary.step=await guestStep(page,supplier).catch(()=>null)
        if(error.status) throw error
        check(false,'No se pudo verificar el despacho. Revisa la tienda.',422)
      }finally{entry.consulting=false}
    } else check(false,'Acción desconocida.',400)
    return {entries:view(job)}
  }
  function receipts(state,owner,source) {
    if(!state.prepared || !owner) return []
    const job=jobs.get(keyOf(state))
    if(!job || job.owner!==owner) return []
    return view(job).filter(e=>e.exact && !['closed','loading'].includes(e.phase))
      .map(e=>({...e,addressQuote:e.supplier===source?e.addressQuote:null}))
  }
  return {request,busy,receipts,close:async()=>Promise.all([...jobs.values()].map(j=>j.browser?.close()))}
}
