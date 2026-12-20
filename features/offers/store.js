// Persistencia y flujo de la oferta de una visita: condiciones internas, propuesta,
// decisión del comprador y orden de prueba. Un archivo por visita, escrito con
// renombrado atómico (wx + rename, modo 0600) igual que property/sales.js.
// Nunca llama a tiendas ni a `checkout`: la orden de prueba solo se registra.
import {createHash,randomUUID} from 'node:crypto'
import {mkdirSync,readFileSync,renameSync,writeFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {today,validDate} from '../../engine/calendar.js'
import {buildQuote,previewPatch,readUf} from './quote.js'
import {comparePromotion,gate,relationship} from '../../market/promotion.js'

export function check(ok,message,status=400) {
  if(!ok)throw Object.assign(new Error(message),{status})
}
const record=v=>v!==null && typeof v==='object' && !Array.isArray(v)
const clp=v=>Number.isSafeInteger(v) && v>=0
const uf=v=>typeof v==='number' && Number.isFinite(v) && v>=0 && v<=1e6
const text=(v,max=120)=>typeof v==='string' && v.trim().length>0 && v.length<=max

// JSON con claves ordenadas: el mismo contenido da siempre el mismo hash.
const canon=v=>Array.isArray(v)?'['+v.map(canon).join(',')+']'
  :record(v)?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canon(v[k])).join(',')+'}':JSON.stringify(v)
export const hashOf=({saleId,version,revision,patch,termsVersion})=>
  createHash('sha256').update(canon([saleId,version,revision,patch,termsVersion])).digest('hex')

const termKeys=['termsVersion','reference','commissionUf','commissionPercent','variableCostUf','minMarginUf','agreement','validUntil','sellers','collectedUf']

// Valida las condiciones comerciales internas. Rechaza claves desconocidas.
export function readTerms(body) {
  check(record(body),'Las condiciones deben ser un objeto.')
  const keys=termKeys.filter(k=>k!=='termsVersion')
  check(Object.keys(body).every(k=>keys.includes(k) || k==='version'),'Condición desconocida.')
  const out={}
  if(body.reference!==undefined && body.reference!==null) {
    const r=body.reference
    check(record(r) && Object.keys(r).every(k=>['totalUf','totalClp','evidence'].includes(k)),'La referencia no es válida.')
    check((r.totalUf===undefined || uf(r.totalUf)) && (r.totalClp===undefined || clp(r.totalClp)),'El total de la referencia no es válido.')
    if(r.evidence!==undefined) {
      const e=r.evidence
      check(record(e) && Object.keys(e).every(k=>['source','date','items','services'].includes(k)),'La evidencia no es válida.')
      check(text(e.source,200) && validDate(e.date),'La evidencia necesita fuente y fecha.')
      check(Array.isArray(e.items) && e.items.length<=60 && e.items.every(i=>text(i,40)),'Las piezas de la evidencia no son válidas.')
      check(Array.isArray(e.services) && e.services.length<=20 && e.services.every(i=>text(i,60)),'Los servicios de la evidencia no son válidos.')
    }
    out.reference=r
  }
  for(const k of ['commissionUf','variableCostUf','minMarginUf','collectedUf'])
    if(body[k]!==undefined){check(uf(body[k]),'Revisa '+k+'.');out[k]=body[k]}
  if(body.commissionPercent!==undefined){
    check(typeof body.commissionPercent==='number' && body.commissionPercent>=0 && body.commissionPercent<=100,'Revisa el porcentaje de comisión.')
    out.commissionPercent=body.commissionPercent
  }
  if(body.agreement!==undefined) {
    const a=body.agreement
    check(record(a) && Object.keys(a).every(k=>['id','fecha'].includes(k)) && text(a.id,60) && validDate(a.fecha),'El convenio necesita id y fecha.')
    out.agreement=a
  }
  if(body.validUntil!==undefined){check(validDate(body.validUntil),'La vigencia debe ser una fecha.');out.validUntil=body.validUntil}
  if(body.sellers!==undefined) {
    const s=body.sellers
    check(record(s) && Object.keys(s).length<=30,'Los vendedores no son válidos.')
    out.sellers={}
    for(const [name,costs] of Object.entries(s)) {
      check(text(name,60) && record(costs) && Object.keys(costs).every(k=>['deliveryClp','assemblyClp'].includes(k)),'Revisa los costos de '+name+'.')
      check((costs.deliveryClp===undefined || clp(costs.deliveryClp)) && (costs.assemblyClp===undefined || clp(costs.assemblyClp)),'Revisa los costos de '+name+'.')
      out.sellers[name]=costs
    }
  }
  return out
}

// `deps`: {dir, sales, market (tienda real: get/preview), ufReader, clock}
export function createOffersStore({dir,sales,market,ufReader,clock=today}) {
  const folder=join(dir,'offers')
  mkdirSync(folder,{recursive:true})
  const path=id=>{
    check(typeof id==='string' && /^[A-Z0-9]{8}$/.test(id),'Visita inválida.',404)
    return join(folder,id+'.json')
  }
  const fresh=()=>({terms:{termsVersion:0},proposal:null,decision:null,order:null,history:[]})
  const read=id=>existsSync(path(id))?JSON.parse(readFileSync(path(id),'utf8')):fresh()
  function write(id,data) {
    const target=path(id),temp=target+'.'+randomUUID()+'.tmp'
    writeFileSync(temp,JSON.stringify(data),{flag:'wx',flush:true,mode:0o600})
    renameSync(temp,target)
  }
  const known=id=>{
    check(sales.unitId(id),'No encontramos la visita.',404)
    return id
  }

  // ---- Condiciones internas con control optimista -----------------------------------
  function getTerms(saleId) {
    return structuredClone(read(known(saleId)).terms)
  }
  function putTerms(saleId,body) {
    known(saleId)
    const data=read(saleId)
    check(Number.isInteger(body?.version),'Falta la versión de las condiciones.')
    check(body.version===data.terms.termsVersion,'Las condiciones cambiaron. Vuelve a cargarlas.',409)
    const {version,...rest}=body
    data.terms={...readTerms(rest),termsVersion:data.terms.termsVersion+1}
    data.history.push({at:new Date().toISOString(),type:'terms',termsVersion:data.terms.termsVersion})
    write(saleId,data)
    return structuredClone(data.terms)
  }

  // ---- Cálculo -----------------------------------------------------------------------
  async function compute(saleId,patch={},revision=0) {
    known(saleId)
    check(record(patch),'El borrador no es válido.')
    // Sin respuesta del SII se conservan los importes en pesos. No usar la UF de otro día.
    const ufValue=await readUf(ufReader).catch(()=>({ufClp:null,ufDate:null}))
    const base=market.get(saleId)
    const changes=previewPatch(base.settings,patch)
    const state=Object.keys(changes).length?market.preview(saleId,changes):base
    const data=read(saleId)
    const quote=buildQuote(state,data.terms,ufValue)
    const savedAt=sales.list().sales.find(s=>s.id===saleId)?.saved?.version
    return {saleId,unitId:sales.unitId(saleId),state,base,quote,terms:data.terms,data,
      version:base.version,revision,patch,uf:ufValue,saved:savedAt===base.version,
      today:clock()}
  }
  // Un borrador está pendiente si cambia la cotización guardada.
  const dirty=c=>JSON.stringify(c.state.quote)!==JSON.stringify(c.base.quote)
  const hashFor=c=>hashOf({saleId:c.saleId,version:c.version,revision:c.revision,patch:c.patch,termsVersion:c.terms.termsVersion})

  function analyze(c) {
    const reference=c.terms.reference
    const promotion=comparePromotion({quote:c.quote,reference,terms:c.terms})
    const rel=relationship({quote:c.quote,terms:c.terms})
    const decision=gate({quote:c.quote,terms:c.terms,today:c.today})
    if(c.state.missing?.length) {
      decision.allowed=false
      decision.missing.push({code:'space',label:'Falta confirmar espacio o circulación en el plano.'})
    }
    if(c.quote.ufClp===null) {
      decision.allowed=false
      decision.missing.push({code:'uf',label:'Falta verificar la UF del día con el SII.'})
    }
    return {promotion,rel,decision}
  }

  // ---- Propuesta y decisión ------------------------------------------------------------
  async function saveProposal(saleId,{patch={},revision=0}={}) {
    const c=await compute(saleId,patch,revision)
    check(c.saved,'Guarda la visita en 3D antes de proponerla.',409)
    check(!dirty(c),'Hay cambios sin guardar en la visita. Guárdalos antes de proponerla.',409)
    const {promotion}=analyze(c)
    const hash=hashFor(c)
    const data=c.data
    data.proposal={hash,at:new Date().toISOString(),version:c.version,revision,patch,termsVersion:c.terms.termsVersion,quote:c.quote,promotion}
    data.decision=null
    data.history.push({at:data.proposal.at,type:'proposal',hash})
    write(saleId,data)
    return {proposal:data.proposal,hash}
  }

  // La aprobación solo vale mientras el recálculo actual dé el mismo hash.
  async function current(saleId,hash,{patch,revision}) {
    const data=read(known(saleId))
    check(data.proposal,'Aún no hay una propuesta guardada.',409)
    const c=await compute(saleId,patch ?? data.proposal.patch,revision ?? data.proposal.revision)
    check(typeof hash==='string' && hash===c.data.proposal?.hash && hash===hashFor(c) && !dirty(c),'La aprobación quedó obsoleta.',409)
    return c
  }
  async function approve(saleId,{hash,patch,revision}) {
    const c=await current(saleId,hash,{patch,revision})
    const data=c.data
    if(data.decision?.status==='approved' && data.decision.hash===hash)return data.decision
    check(c.quote.totalClp!==null,'Aún hay costos o confirmaciones pendientes: no se puede aprobar.',409)
    check(c.quote.ufClp!==null,'Falta verificar la UF del día con el SII.',409)
    check(!data.order,'La propuesta ya tiene una orden de prueba.',409)
    data.decision={status:'approved',hash,at:new Date().toISOString()}
    data.history.push({at:data.decision.at,type:'approved',hash})
    write(saleId,data)
    return data.decision
  }
  async function reject(saleId,{hash,reason,patch,revision}) {
    check(reason===undefined || text(reason,300),'Escribe un motivo de hasta 300 caracteres.')
    const data=read(known(saleId))
    check(data.proposal && hash===data.proposal.hash,'La propuesta cambió. Revisa la versión actual.',409)
    check(!data.order,'La propuesta ya tiene una orden de prueba.',409)
    data.decision={status:'rejected',hash,at:new Date().toISOString(),...(reason?{reason}:{})}
    data.history.push({at:data.decision.at,type:'rejected',hash})
    write(saleId,data)
    return data.decision
  }

  // ---- Orden de prueba -------------------------------------------------------------------
  function buildOrder(c,hash,requestId) {
    const q=c.quote
    const bySeller=new Map(q.sellers.map(s=>[s.seller,{seller:s.seller,supplier:s.supplier,subtotalClp:s.subtotalClp,
      deliveryClp:s.deliveryClp,assemblyClp:s.assemblyClp,lines:[],external:[]}]))
    const skuSeller=new Map(c.state.quote.schedule.flatMap(g=>g.skus.map(sku=>[sku,g.seller])))
    for(const line of q.lines)bySeller.get(skuSeller.get(line.sku))?.lines.push(line)
    const externals=q.external.filter(l=>l.status==='confirmed')
    if(externals.length) {
      bySeller.set('Externo',{seller:'Externo',supplier:'Externo',
        subtotalClp:externals.reduce((n,l)=>n+l.unitClp*l.qty,0),
        deliveryClp:externals.reduce((n,l)=>n+l.deliveryClp,0),assemblyClp:externals.reduce((n,l)=>n+l.assemblyClp,0),
        lines:[],external:externals})
    }
    return {id:'PRUEBA-'+hash.slice(0,8).toUpperCase(),status:'test',sentAt:null,hash,requestId,createdAt:new Date().toISOString(),
      units:q.units,totalClp:q.totalClp,totalUf:q.totalUf,directClp:q.directClp,direct:q.direct,
      sellers:[...bySeller.values()]}
  }
  async function createTestOrder(saleId,{hash,requestId,patch,revision}) {
    check(typeof requestId==='string' && /^[a-zA-Z0-9_-]{8,80}$/.test(requestId),'Reintenta crear la orden.')
    const c=await current(saleId,hash,{patch,revision})
    const data=c.data
    // Doble clic: la misma propuesta aprobada devuelve siempre la misma orden.
    if(data.order?.hash===hash)return data.order
    check(data.decision?.status==='approved' && data.decision.hash===hash,'La propuesta necesita una aprobación vigente.',409)
    const {decision}=analyze(c)
    check(decision.allowed,'La oferta no cumple las condiciones para emitir una orden de prueba.',409)
    data.order=buildOrder(c,hash,requestId)
    data.history.push({at:data.order.createdAt,type:'order',hash,id:data.order.id})
    write(saleId,data)
    return data.order
  }

  return {getTerms,putTerms,compute,analyze,saveProposal,approve,reject,createTestOrder,read:id=>structuredClone(read(known(id))),
    hashFor,dirty}
}
