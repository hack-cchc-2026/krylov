// Rutas de offers montadas por el servidor en /api/visits/<saleId>/offers/<path>.
// El módulo lee el cuerpo, limita su tamaño, valida y responde. Todo lo que sale hacia
// el comprador pasa por public.js; la vista interna exige actor.role === 'staff'.
import {createUFReader} from '../../market/uf.js'
import {simulateCredit,multifamilySheet} from '../../market/promotion.js'
import {createOffersStore,check} from './store.js'
import {toPublic} from './public.js'

const LIMIT=16*1024
const stores=new WeakMap()

// Una instancia por proceso y por tienda de visitas. `ctx.offers` permite inyectar otra
// (las pruebas fijan la UF y marcan «solo ensayo»; el servidor real usa el lector del SII).
export function storeFor(ctx) {
  if(ctx.offers)return ctx.offers
  let offers=stores.get(ctx.sales)
  if(!offers) {
    offers=createOffersStore({dir:ctx.dataDir,sales:ctx.sales,market:ctx.store,ufReader:ctx.ufReader ?? createUFReader()})
    stores.set(ctx.sales,offers)
  }
  return offers
}

// Una oferta guardada necesita su hoja imprimible incluso antes de abrir el diálogo.
export function deferMount(ctx) {
  return !storeFor(ctx).read(ctx.saleId).proposal
}

async function readBody(req) {
  const type=String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase()
  check(type==='application/json','Envía el cuerpo como application/json.')
  const declared=Number(req.headers['content-length'])
  check(!(declared>LIMIT),'El cuerpo es demasiado grande.',413)
  const chunks=[]
  let size=0
  for await (const chunk of req) {
    size+=chunk.length
    check(size<=LIMIT,'El cuerpo es demasiado grande.',413)
    chunks.push(chunk)
  }
  let body
  try {body=JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')} catch {check(false,'El cuerpo no es JSON válido.')}
  check(body!==null && typeof body==='object' && !Array.isArray(body),'El cuerpo debe ser un objeto.')
  return body
}

function only(body,keys) {
  check(Object.keys(body).every(k=>keys.includes(k)),'Dato desconocido en la solicitud.')
  return body
}
const intOr0=(v,name)=>{
  check(v===undefined || Number.isSafeInteger(v) && v>=0,'Revisa '+name+'.')
  return v ?? 0
}
const draft=body=>{
  check(body.patch===undefined || (body.patch!==null && typeof body.patch==='object' && !Array.isArray(body.patch)),'El borrador no es válido.')
  return {patch:body.patch ?? {},revision:intOr0(body.revision,'la revisión')}
}

export async function handle(ctx) {
  const {req,res,saleId,json}=ctx
  try {
    const offers=storeFor(ctx)
    const route=String(ctx.path ?? '').replace(/^\/+|\/+$/g,'')
    const method=req.method
    const staff=ctx.actor?.role==='staff'
    const send=(data,status=200)=>json(res,data,status)
    const need=m=>check(method===m,'No encontramos esa ruta.',404)
    const base={saleId,unitId:ctx.unitId ?? ctx.sales.unitId(saleId)}

    // ---- Solo personal interno ---------------------------------------------------------
    if(route==='terms') {
      check(staff,'Esta información es interna.',403)
      if(method==='GET')return send({terms:offers.getTerms(saleId)})
      need('PUT')
      return send({terms:offers.putTerms(saleId,await readBody(req))})
    }
    if(route==='internal') {
      need('GET')
      check(staff,'Esta información es interna.',403)
      const data=offers.read(saleId)
      const c=await offers.compute(saleId,data.proposal?.patch ?? {},data.proposal?.revision ?? 0)
      const {rel,decision}=offers.analyze(c)
      return send({...base,terms:c.terms,relationship:rel,
        gate:decision,history:c.data.history,
        proposal:data.proposal?{hash:data.proposal.hash,at:data.proposal.at}:null,
        decision:data.decision,order:data.order})
    }

    // ---- Comprador ---------------------------------------------------------------------
    if(route==='read-quote') {
      need('POST')
      const {patch,revision}=draft(only(await readBody(req),['patch','revision']))
      const c=await offers.compute(saleId,patch,revision)
      const a=offers.analyze(c)
      return send(toPublic({...base,version:c.version,revision,quote:c.quote,promotion:a.promotion,
        gate:{allowed:a.decision.allowed,missing:a.decision.missing}}))
    }
    if(route==='simulate-credit') {
      need('POST')
      const body=only(await readBody(req),['extraUf','rateAnnual','months'])
      return send(toPublic({...base,credit:simulateCredit(body)}))
    }
    if(route==='summary') {
      need('GET')
      const data=offers.read(saleId)
      const out={...base,proposal:data.proposal,decision:data.decision,order:data.order}
      if(data.proposal) {
        const c=await offers.compute(saleId,data.proposal.patch,data.proposal.revision)
        out.multifamily=multifamilySheet(data.proposal.quote,c.state.catalog)
        out.fresh=offers.hashFor(c)===data.proposal.hash && !offers.dirty(c)
      }
      return send(toPublic(out))
    }
    if(route==='proposal') {
      need('POST')
      const {patch,revision}=draft(only(await readBody(req),['patch','revision']))
      const {proposal}=await offers.saveProposal(saleId,{patch,revision})
      return send(toPublic({...base,proposal}),201)
    }
    if(route==='approve') {
      need('POST')
      const body=only(await readBody(req),['hash','patch','revision'])
      const {patch,revision}=draft(body)
      check(typeof body.hash==='string' && /^[0-9a-f]{64}$/.test(body.hash),'Falta el identificador de la propuesta.')
      return send(toPublic({...base,decision:await offers.approve(saleId,{hash:body.hash,patch,revision})}))
    }
    if(route==='reject') {
      need('POST')
      const body=only(await readBody(req),['hash','reason'])
      check(typeof body.hash==='string' && /^[0-9a-f]{64}$/.test(body.hash),'Falta el identificador de la propuesta.')
      return send(toPublic({...base,decision:await offers.reject(saleId,{hash:body.hash,reason:body.reason})}))
    }
    if(route==='order') {
      need('POST')
      const body=only(await readBody(req),['hash','requestId','patch','revision'])
      const {patch,revision}=draft(body)
      check(typeof body.hash==='string' && /^[0-9a-f]{64}$/.test(body.hash),'Falta el identificador de la propuesta.')
      return send(toPublic({...base,order:await offers.createTestOrder(saleId,{hash:body.hash,requestId:body.requestId,patch,revision})}),201)
    }
    check(false,'No encontramos esa ruta.',404)
  } catch(error) {
    // Nunca un stack: solo el mensaje de los errores previstos.
    const status=[400,403,404,409,413].includes(error?.status)?error.status:error?.status===undefined?500:400
    json(res,{error:status===500?'No pudimos completar la solicitud.':error.message},status)
  }
}
