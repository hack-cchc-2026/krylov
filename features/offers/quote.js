import {kindNames} from '../../market/promotion.js'

// Cálculo puro de la cotización de una visita. No toca disco ni red.
//
// El total se arma sumando una sola vez cada concepto:
//   catálogo      state.quote.total (ya sin las posiciones sustituidas por otra pieza)
//   servicios     despacho y armado por vendedor, desde las condiciones comerciales
//   externas      piezas `external` con su precio, despacho y armado
// Quedan fuera del total: `direct` (gasto aparte del comprador) y `owned` (solo se dibuja).
// Si falta un costo o una confirmación, el total es null: nunca se estima.

const isClp=n=>Number.isSafeInteger(n) && n>=0
export const round2=n=>Math.round(n*100)/100
export const round4=n=>Math.round(n*10000)/10000

// La UF del SII viene en centavos de peso. Se lee una vez por día con createUFReader.
export async function readUf(reader) {
  const {date,cents}=await reader()
  return {ufClp:cents/100,ufDate:date}
}

// Conversión a UF: se divide sin redondear y se redondea a dos decimales solo para mostrar.
export const toUf=(clp,ufClp)=>Number.isFinite(clp) && ufClp>0?round2(clp/ufClp):null

function sellerCosts(state,terms) {
  const rows=new Map()
  const pending=[]
  let known=0
  for(const group of state.quote?.schedule ?? []) {
    // Un vendedor cobra su despacho y armado una sola vez, aunque tenga varios grupos.
    const row=rows.get(group.seller)
    if(row){row.skus.push(...group.skus);row.subtotalClp+=group.subtotal;continue}
    const costs=terms.sellers?.[group.seller]
    const delivery=isClp(costs?.deliveryClp)?costs.deliveryClp:null
    const assembly=isClp(costs?.assemblyClp)?costs.assemblyClp:null
    if(delivery===null)pending.push({kind:'delivery',id:'seller:'+group.seller,label:'Despacho de '+group.seller+' por confirmar'})
    if(assembly===null)pending.push({kind:'assembly',id:'seller:'+group.seller,label:'Armado de '+group.seller+' por confirmar'})
    known+=(delivery ?? 0)+(assembly ?? 0)
    rows.set(group.seller,{seller:group.seller,supplier:group.supplier,skus:[...group.skus],subtotalClp:group.subtotal,
      deliveryClp:delivery,assemblyClp:assembly})
  }
  return {known,pending,sellers:[...rows.values()]}
}

function externals(lines) {
  const external=[],direct=[],owned=[],pending=[]
  let known=0,qty=0,directKnown=0,directPending=false
  for(const line of lines) {
    const row={id:line.id,kind:line.kind,mode:line.mode,qty:line.qty,unitClp:line.unitClp,
      deliveryClp:line.deliveryClp,assemblyClp:line.assemblyClp,status:line.status}
    const parts=[line.unitClp===null || line.unitClp===undefined?null:line.unitClp*line.qty,line.deliveryClp,line.assemblyClp]
    if(line.mode==='owned'){owned.push(row);continue}
    if(line.mode==='direct') {
      direct.push(row)
      if(parts.every(n=>n===null || n===undefined || isClp(n)))directKnown+=parts.reduce((s,n)=>s+(n ?? 0),0)
      directPending ||= parts.some(n=>n===null || n===undefined)
      continue
    }
    if(line.mode!=='external')continue
    external.push(row)
    qty+=line.qty
    const name='la pieza externa ('+(kindNames[line.kind] ?? line.kind ?? 'sin tipo')+')'
    if(!isClp(line.unitClp))pending.push({kind:'external',id:line.id,label:'Precio de '+name+' por confirmar'})
    if(!isClp(line.deliveryClp))pending.push({kind:'delivery',id:'external:'+line.id,label:'Despacho de '+name+' por confirmar'})
    if(!isClp(line.assemblyClp))pending.push({kind:'assembly',id:'external:'+line.id,label:'Armado de '+name+' por confirmar'})
    if(line.status!=='confirmed')pending.push({kind:'external',id:'status:'+line.id,label:'Confirmar '+name})
    known+=(isClp(line.unitClp)?line.unitClp*line.qty:0)+(isClp(line.deliveryClp)?line.deliveryClp:0)+(isClp(line.assemblyClp)?line.assemblyClp:0)
  }
  return {external,direct,owned,pending,known,qty,directKnown,directPending}
}

// La línea comercial sigue agrupada por SKU. Sus ejemplares conservan la
// identidad del recinto y el número con el que se presentan en el visor.
function catalogLines(state) {
  const positions=new Map(),numbers=new Map()
  for(const {kind,id,sku} of state.placements ?? []) {
    if(!id)continue
    const code=sku ?? state.settings?.choices?.[kind]
    if(!code)continue
    const number=(numbers.get(kind)??0)+1
    numbers.set(kind,number)
    if(!positions.has(code))positions.set(code,[])
    positions.get(code).push({id,number})
  }
  return state.quote.lines.map(({sku,kind,qty,subtotal,status})=>{
    const instances=positions.get(sku)
    return {sku,kind,qty,subtotalClp:subtotal,status,
      ...(instances?.length===qty?{instances}:{})}
  })
}

// `state` es la vista de la tienda (store.preview). `terms` son las condiciones comerciales
// internas; de ellas solo salen los costos de servicio. `uf` es {ufClp, ufDate}.
export function buildQuote(state,terms={},uf={}) {
  const quote=state?.quote
  if(!quote || !isClp(quote.total))throw Object.assign(new Error('La visita no tiene una cotización válida.'),{status:409})
  const services=sellerCosts(state,terms)
  const extra=externals(quote.externalLines ?? [])
  const pending=[...services.pending,...extra.pending]
  if(state.missing?.length)pending.push({kind:'space',id:'plan',
    label:'Revisa el plano para confirmar '+state.missing.join(', ')+'.'})
  const knownClp=quote.total+services.known+extra.known
  const totalClp=pending.length?null:knownClp
  const unverified=quote.unverified ?? 0
  const {ufClp=null,ufDate=null}=uf
  return {
    units:quote.units+extra.qty,
    catalogClp:quote.total,
    servicesClp:services.known,
    externalClp:extra.known,
    knownClp,
    totalClp,
    pending,
    directClp:extra.directKnown,
    directPending:extra.directPending,
    unverified,
    priceStatus:!unverified && !pending.length?'verified':'provisional',
    lines:catalogLines(state),
    sellers:services.sellers,
    external:extra.external,
    direct:extra.direct,
    owned:extra.owned,
    ufClp,ufDate,
    knownUf:toUf(knownClp,ufClp),
    totalUf:totalClp===null?null:toUf(totalClp,ufClp),
    directUf:toUf(extra.directKnown,ufClp)
  }
}

// Condición del catálogo en el momento de comprar: precio sin verificar o sin stock.
export const soldOut=state=>(state.quote?.lines ?? []).some(l=>l.status==='sold' || l.status==='excluded')

// La tienda de la base rechaza claves que no están en `settings` («Ajuste desconocido»).
// Mientras `customItems` no exista allí, se quita del patch para no fallar. Cuando la
// tienda de Clemente lo admita, pasa sin cambios.
export function previewPatch(settings,patch={}) {
  const {customItems,...rest}=patch
  return customItems!==undefined && settings && Object.hasOwn(settings,'customItems')?{...rest,customItems}:rest
}
