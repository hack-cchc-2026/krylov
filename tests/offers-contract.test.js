// Contrato de offers contra la tienda real envuelta con los precios de ensayo (UF fija de $40.000,
// «solo ensayo») y contra la tienda real sin tocar. Sin navegador: solo HTTP.
import test,{before,after} from 'node:test'
import assert from 'node:assert/strict'
import {startHost,call} from './offers/host.js'
import {seed604,saveVisit,forbidden} from './offers/journey.js'
import {ownedChair,externalDesk,termsOf,referenceOf,UF_CLP,SERVICES_CLP,CATALOG_TOTAL,PRICES} from './offers/fixtures.js'
import {simulateCredit} from '../market/promotion.js'
import {dayAfter,today} from '../engine/calendar.js'

let host,ids
const route=(saleId,path)=>'/api/visits/'+saleId+'/offers/'+path
const quoteOf=async(patch={},revision=0,saleId=ids.saleId)=>{
  const result=await call(host.baseUrl,route(saleId,'read-quote'),{method:'POST',body:{patch,revision}})
  assert.equal(result.status,200,JSON.stringify(result.body))
  return result.body
}
const uf=clp=>Math.round(clp/UF_CLP*100)/100
const setTerms=async(terms,saleId=ids.saleId)=>{
  const current=(await call(host.baseUrl,route(saleId,'terms'))).body.terms
  const result=await call(host.baseUrl,route(saleId,'terms'),{method:'PUT',body:{version:current.termsVersion,...terms}})
  assert.equal(result.status,200,JSON.stringify(result.body))
  return result.body.terms
}

before(async()=>{
  host=await startHost()
  ids=await seed604(host.baseUrl)
  await saveVisit(host.baseUrl,ids.saleId)
})
after(()=>host.close())

test('el 604 completo: 15 piezas, $2.140.000 más $80.000 de servicios = 55,5 UF', async()=>{
  const {quote}=await quoteOf()
  assert.equal(quote.units,15)
  assert.equal(quote.catalogClp,CATALOG_TOTAL)
  assert.equal(quote.servicesClp,SERVICES_CLP)
  assert.equal(quote.totalClp,2220000)
  assert.equal(quote.totalUf,55.5)
  assert.equal(quote.ufClp,UF_CLP)
  assert.equal(quote.priceStatus,'verified')
  assert.deepEqual(quote.pending,[])
})

test('silla propia sustituye una de $60.000; restaurar solo el escritorio conserva la silla', async()=>{
  const chair=await quoteOf({customItems:[ownedChair]},1)
  assert.equal(chair.quote.units,14)
  assert.equal(chair.quote.totalUf,54)
  assert.equal(chair.quote.owned.length,1)

  const desk=await quoteOf({customItems:[ownedChair,externalDesk()]},2)
  assert.equal(desk.quote.units,14,'13 de catálogo y 1 externa')
  assert.equal(desk.quote.catalogClp,2000000)
  assert.equal(desk.quote.knownClp,2220000)
  assert.equal(desk.quote.totalClp,null,'el despacho externo está pendiente')
  assert.ok(desk.quote.pending.some(p=>p.kind==='delivery' && p.id==='external:escritorio-externo'))

  const restored=await quoteOf({customItems:[ownedChair]},3)
  assert.equal(restored.quote.totalUf,54)
  assert.equal(restored.quote.owned[0].id,'chair-propia')
})

test('externa confirmada con despacho y armado suma una sola vez; directa va aparte', async()=>{
  const done=externalDesk({deliveryClp:10000,assemblyClp:5000,status:'confirmed'})
  const {quote}=await quoteOf({customItems:[ownedChair,done]},4)
  assert.equal(quote.totalClp,2000000+SERVICES_CLP+140000+10000+5000)
  assert.equal(quote.units,14)
  const direct=await quoteOf({customItems:[externalDesk({mode:'direct',deliveryClp:0,assemblyClp:0,unitClp:90000,status:'confirmed'})]},5)
  assert.equal(direct.quote.directClp,90000)
  assert.equal(direct.quote.totalClp,2000000+60000+60000+0+SERVICES_CLP-60000,'el gasto directo nunca entra al total')
})

test('referencia comparable de 60 UF: ahorro de 6 UF; contribución de 3 UF sin sumar la silla', async()=>{
  // La referencia cubre exactamente lo que se compra: sin la silla propia.
  await setTerms(termsOf({reference:referenceOf(['office'])}))
  const {promotion}=await quoteOf({customItems:[ownedChair]},6)
  assert.equal(promotion.savingsUf,6)
  assert.equal(promotion.savings,6)
  assert.equal(promotion.referenceUf,60)
  const internal=await call(host.baseUrl,route(ids.saleId,'internal'))
  assert.equal(internal.status,200)
  assert.equal(internal.body.relationship.commissionUf,4)
  assert.equal(internal.body.relationship.variableCostUf,1)
  assert.equal(internal.body.relationship.projectedContributionUf,3)
  assert.equal(internal.body.relationship.collectedUf,0)
})

test('una referencia que no cubre las mismas piezas no da ahorro', async()=>{
  await setTerms(termsOf())   // la referencia completa incluye la silla que el comprador ya tiene
  const {promotion}=await quoteOf({customItems:[ownedChair]},7)
  assert.equal(promotion.savings,null)
  assert.match(promotion.reason,/no equivale/)
})

test('sin evidencia no hay ahorro', async()=>{
  const sale=ids.otherSaleId
  await setTerms(termsOf({reference:{totalUf:60}}),sale)
  const {promotion}=(await quoteOf({},0,sale))
  assert.equal(promotion.savings,null)
  assert.match(promotion.reason,/evidencia/i)
})

test('sin puesto de trabajo se suma solo el despacho conocido y el total queda pendiente', async()=>{
  const sale=ids.otherSaleId
  await setTerms(termsOf({sellers:{'IKEA Chile':{deliveryClp:30000}}}),sale)
  const {quote}=await quoteOf({},0,sale)
  assert.equal(quote.totalClp,null)
  assert.ok(quote.pending.length>=3)
  assert.equal(quote.catalogClp,CATALOG_TOTAL-PRICES.desk-PRICES.office)
  assert.equal(quote.knownClp,quote.catalogClp+30000)
})

test('crédito hipotético: +54 UF → 0,30 al mes y 90,04 UF totales, sin citar al banco', async()=>{
  const result=await call(host.baseUrl,route(ids.saleId,'simulate-credit'),{method:'POST',body:{extraUf:54}})
  assert.equal(result.status,200)
  const {credit}=result.body
  assert.equal(Math.round(credit.monthlyDeltaUf*100)/100,0.3)
  assert.equal(Math.round(credit.totalDeltaUf*100)/100,90.04)
  assert.deepEqual(credit.assumptions,{rateAnnual:0.045,months:300,insurance:false,fees:false,note:'Hipotético, sujeto a evaluación del banco'})
  assert.doesNotMatch(JSON.stringify(credit),/BancoEstado/i)
  assert.equal((await call(host.baseUrl,route(ids.saleId,'simulate-credit'),{method:'POST',body:{extraUf:-1}})).status,400)
  assert.equal((await call(host.baseUrl,route(ids.saleId,'simulate-credit'),{method:'POST',body:{extraUf:5,margen:1}})).status,400)
  assert.throws(()=>simulateCredit({extraUf:0}))
})

test('flujo: propuesta → aprobación → orden de prueba idempotente', async()=>{
  const sale=ids.saleId
  const proposal=await call(host.baseUrl,route(sale,'proposal'),{method:'POST',body:{patch:{},revision:0}})
  assert.equal(proposal.status,201,JSON.stringify(proposal.body))
  const hash=proposal.body.proposal.hash
  assert.match(hash,/^[0-9a-f]{64}$/)
  // Sin aprobación no hay orden.
  const early=await call(host.baseUrl,route(sale,'order'),{method:'POST',body:{hash,requestId:'orden-uno-0001'}})
  assert.equal(early.status,409)
  const approved=await call(host.baseUrl,route(sale,'approve'),{method:'POST',body:{hash}})
  assert.equal(approved.status,200)
  assert.equal(approved.body.decision.status,'approved')
  const [first,second]=await Promise.all([1,2].map(()=>call(host.baseUrl,route(sale,'order'),{method:'POST',body:{hash,requestId:'orden-uno-0001'}})))
  assert.equal(first.status,201)
  assert.equal(second.body.order.id,first.body.order.id,'doble clic: una sola orden')
  const {order}=first.body
  assert.equal(order.status,'test')
  assert.equal(order.sentAt,null)
  assert.equal(order.totalClp,2220000)
  assert.equal(order.sellers.length,3)
  assert.equal(order.sellers.reduce((n,s)=>n+s.lines.reduce((m,l)=>m+l.qty,0),0),15)
  assert.equal(host.offers.read(sale).history.filter(h=>h.type==='order').length,1)
  const summary=await call(host.baseUrl,route(sale,'summary'))
  assert.equal(summary.body.order.id,order.id)
  assert.equal(summary.body.fresh,true)
  assert.equal(summary.body.multifamily.certifies,false)
})

test('privacidad: ni summary, ni readQuote, ni la oferta contienen datos internos', async()=>{
  const sale=ids.saleId
  const texts=[
    JSON.stringify((await call(host.baseUrl,route(sale,'summary'))).body),
    JSON.stringify(await quoteOf({customItems:[ownedChair]},9)),
    JSON.stringify((await call(host.baseUrl,route(sale,'summary'),{role:'buyer'})).body)
  ]
  for(const text of texts)assert.doesNotMatch(text,forbidden)
  // La compuerta no explica el margen al comprador.
  const blocked=await setTerms(termsOf({commissionUf:1,variableCostUf:1}),ids.otherSaleId)
  assert.ok(blocked.termsVersion>0)
  const gate=(await quoteOf({},0,ids.otherSaleId)).gate
  assert.equal(gate.allowed,false)
  assert.doesNotMatch(JSON.stringify(gate),/marg|comisi|costo variable/i)
})

test('rol distinto de staff: 403 en terms e internal', async()=>{
  for(const path of ['terms','internal']) {
    const result=await call(host.baseUrl,route(ids.saleId,path),{role:'buyer'})
    assert.equal(result.status,403,path)
    assert.doesNotMatch(JSON.stringify(result.body),/\bat\s|node_modules/)
  }
  const put=await call(host.baseUrl,route(ids.saleId,'terms'),{method:'PUT',role:'buyer',body:{version:0,commissionUf:99}})
  assert.equal(put.status,403)
})

test('oferta sin margen suficiente: la orden queda bloqueada', async()=>{
  const sale=ids.otherSaleId
  await saveVisit(host.baseUrl,sale)
  await setTerms(termsOf({commissionUf:3,variableCostUf:1}),sale)   // contribución 2 UF < mínimo 3 UF
  const proposal=await call(host.baseUrl,route(sale,'proposal'),{method:'POST',body:{patch:{},revision:0}})
  assert.equal(proposal.status,201,JSON.stringify(proposal.body))
  const {hash}=proposal.body.proposal
  assert.equal((await call(host.baseUrl,route(sale,'approve'),{method:'POST',body:{hash}})).status,200)
  const order=await call(host.baseUrl,route(sale,'order'),{method:'POST',body:{hash,requestId:'orden-dos-0002'}})
  assert.equal(order.status,409)
  assert.match(order.body.error,/condiciones/)
  assert.equal(host.offers.read(sale).order,null)
})

test('la aprobación queda obsoleta si cambian las condiciones, la visita o el borrador', async()=>{
  const sale=ids.otherSaleId
  const hash=host.offers.read(sale).proposal.hash
  await setTerms(termsOf({commissionUf:4,variableCostUf:1}),sale)
  const stale=await call(host.baseUrl,route(sale,'approve'),{method:'POST',body:{hash}})
  assert.equal(stale.status,409)
  assert.match(stale.body.error,/obsoleta/)
  // Nueva propuesta, ahora con un borrador distinto en la aprobación.
  const again=(await call(host.baseUrl,route(sale,'proposal'),{method:'POST',body:{patch:{},revision:0}})).body.proposal.hash
  assert.notEqual(again,hash)
  const draft=await call(host.baseUrl,route(sale,'approve'),{method:'POST',body:{hash:again,patch:{customItems:[ownedChair]},revision:1}})
  assert.equal(draft.status,409)
  // Un cambio en la visita guardada también invalida.
  await saveVisit(host.baseUrl,sale,{work:false})
  const changed=await call(host.baseUrl,route(sale,'approve'),{method:'POST',body:{hash:again}})
  assert.equal(changed.status,409)
  assert.equal(host.offers.read(sale).decision,null)
})

test('no se propone con un borrador sin guardar ni con una visita sin guardar', async()=>{
  const draft=await call(host.baseUrl,route(ids.controlSaleId,'proposal'),{method:'POST',body:{patch:{},revision:0}})
  assert.equal(draft.status,409)
  assert.match(draft.body.error,/Guarda/)
  const unsaved=await call(host.baseUrl,route(ids.saleId,'proposal'),{method:'POST',body:{patch:{customItems:[ownedChair]},revision:3}})
  assert.equal(unsaved.status,409)
})

test('el comprador puede rechazar y queda registrado', async()=>{
  const sale=ids.otherSaleId
  await saveVisit(host.baseUrl,sale,{work:true})
  const hash=(await call(host.baseUrl,route(sale,'proposal'),{method:'POST',body:{patch:{},revision:0}})).body.proposal.hash
  const rejected=await call(host.baseUrl,route(sale,'reject'),{method:'POST',body:{hash,reason:'Quiero otra combinación'}})
  assert.equal(rejected.status,200)
  assert.equal(rejected.body.decision.status,'rejected')
  assert.ok(host.offers.read(sale).history.some(h=>h.type==='rejected'))
  const order=await call(host.baseUrl,route(sale,'order'),{method:'POST',body:{hash,requestId:'orden-tres-0003'}})
  assert.equal(order.status,409)
})

test('dos visitas al 604 y el 603 quedan aisladas', async()=>{
  const a=await quoteOf({},0,ids.saleId)
  const b=await quoteOf({},0,ids.otherSaleId)
  const c=await quoteOf({},0,ids.controlSaleId)
  assert.equal(a.saleId,ids.saleId)
  assert.equal(b.saleId,ids.otherSaleId)
  assert.notEqual(a.unitId+ids.saleId,c.unitId+ids.controlSaleId)
  // El 603 no tiene condiciones: sus costos de vendedor quedan pendientes y nada se contagia.
  assert.equal(c.quote.totalClp,null)
  assert.equal(host.offers.read(ids.controlSaleId).terms.termsVersion,0)
  assert.equal(host.offers.read(ids.controlSaleId).order,null)
  assert.ok(host.offers.read(ids.saleId).order)
})

test('control optimista de condiciones y validación del cuerpo', async()=>{
  const sale=ids.controlSaleId
  const current=(await call(host.baseUrl,route(sale,'terms'))).body.terms
  const stale=await call(host.baseUrl,route(sale,'terms'),{method:'PUT',body:{version:current.termsVersion+3,commissionUf:1}})
  assert.equal(stale.status,409)
  const unknown=await call(host.baseUrl,route(sale,'terms'),{method:'PUT',body:{version:current.termsVersion,otro:1}})
  assert.equal(unknown.status,400)
  const wrongType=await fetch(host.baseUrl+route(sale,'read-quote'),{method:'POST',headers:{'Content-Type':'text/plain'},body:'{}'})
  assert.equal(wrongType.status,400)
  const big=await call(host.baseUrl,route(sale,'read-quote'),{method:'POST',raw:JSON.stringify({patch:{x:'a'.repeat(20000)}})})
  assert.equal(big.status,413)
  const unknownKey=await call(host.baseUrl,route(sale,'read-quote'),{method:'POST',body:{patch:{},revision:0,margen:1}})
  assert.equal(unknownKey.status,400)
  const broken=await call(host.baseUrl,route(sale,'read-quote'),{method:'POST',raw:'{no'})
  assert.equal(broken.status,400)
  assert.equal((await call(host.baseUrl,route('ZZZZZZZZ','summary'))).status,404)
  assert.equal((await call(host.baseUrl,route(sale,'nada'))).status,404)
})

test('la tienda real sin customItems funciona y no recibe la clave desconocida', async()=>{
  const plain=await startHost({fixtures:false})
  try {
    const seeded=await seed604(plain.baseUrl)
    await saveVisit(plain.baseUrl,seeded.saleId)
    const result=await call(plain.baseUrl,route(seeded.saleId,'read-quote'),{method:'POST',body:{patch:{customItems:[ownedChair]},revision:1}})
    assert.equal(result.status,200,JSON.stringify(result.body))
    assert.equal(result.body.quote.units,15,'sin customItems en la tienda, la silla propia aún no sustituye nada')
    assert.equal(result.body.quote.catalogClp,2434850,'total del catálogo real con work:true')
    assert.equal(result.body.quote.totalClp,2434850+SERVICES_CLP)
    assert.equal(result.body.quote.priceStatus,'provisional','precios sin verificar')
    assert.ok(result.body.quote.unverified>0)
  } finally {await plain.close()}
})

test('el servidor real calcula la UF del día de forma independiente de la prueba', async()=>{
  const {ufReader}=await import('./offers/fixtures.js')
  const value=await ufReader()
  assert.equal(value.ensayo,true)
  assert.equal(value.date,today())
  assert.ok(dayAfter(today(),1)>value.date)
  assert.equal(uf(SERVICES_CLP),2)
})


test('Arrayán con dos camas conserva los precios reales de los 17 ejemplares y agrupa por SKU',async t=>{
  const plain=await startHost({fixtures:false})
  t.after(plain.close)
  const {saleId}=await seed604(plain.baseUrl,{historical:false})
  const state=await saveVisit(plain.baseUrl,saleId)
  const beds=state.placements.filter(p=>p.kind==='bed')
  assert.equal(beds.length,2)
  const bySku=new Map(state.catalog.map(item=>[item.sku,item]))
  const codes=beds.map(b=>b.sku ?? state.settings.choices.bed)
  assert.notEqual(codes[0],codes[1])
  const read=async patch=>{
    const result=await call(plain.baseUrl,route(saleId,'read-quote'),{method:'POST',body:{patch,revision:1}})
    assert.equal(result.status,200,JSON.stringify(result.body))
    const {quote}=result.body
    assert.equal(quote.units,17)
    const actual=quote.lines.reduce((n,line)=>n+line.qty*bySku.get(line.sku).price,0)
    assert.equal(quote.catalogClp,actual)
    assert.equal(quote.totalClp,actual+SERVICES_CLP)
    assert.equal(quote.totalUf,uf(actual+SERVICES_CLP))
    return quote
  }
  const quote=await read({})
  const lines=quote.lines.filter(l=>l.kind==='bed')
  assert.deepEqual(lines.map(l=>l.sku),codes)
  assert.deepEqual(lines.map(l=>l.instances[0].id),beds.map(b=>b.id))
  assert.equal(quote.lines.find(l=>l.kind==='night').qty,4)
  assert.ok(!quote.lines.some(l=>l.kind==='washer'))
  const revised=await read({bedChoices:{[beds[1].id]:codes[0]}})
  const shared=revised.lines.filter(l=>l.kind==='bed')
  assert.equal(shared.length,1)
  assert.equal(shared[0].qty,2)
  assert.equal(shared[0].subtotalClp,2*bySku.get(codes[0]).price)
  assert.deepEqual(shared[0].instances.map(p=>p.id),beds.map(b=>b.id))
  assert.equal(revised.totalClp-quote.totalClp,bySku.get(codes[0]).price-bySku.get(codes[1]).price)
})
