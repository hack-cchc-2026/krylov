// SOLO ENSAYO. Fixtures del caso compartido 604 (§4 del acuerdo): UF fija de $40.000,
// precios controlados y la emulación de `customItems` al estilo de Clemente.
//
// La tienda real no admite `customItems` todavía y su catálogo da otro total.
// El caso histórico de la tabla solo es reproducible
// envolviendo la tienda real con estos precios. Nada de esto vive en el producto.
import {fileURLToPath} from 'node:url'
import {dayAfter,today} from '../../engine/calendar.js'

export const UF_CLP=40000
export const ufReader=async()=>({date:today(),cents:UF_CLP*100,ensayo:true})

// Precio por pieza del 604 con work:true: 15 unidades = $2.140.000.
export const PRICES={sofa:400000,bed:350000,night:50000,dining:120000,chair:60000,console:50000,coffee:50000,
  rug:60000,fridge:300000,washer:270000,desk:80000,office:60000,tv:180000}
export const CATALOG_TOTAL=2140000

// Despacho y armado conocidos: $80.000 en total entre los tres vendedores.
export const SELLERS={
  'IKEA Chile':{deliveryClp:30000,assemblyClp:10000},
  'Rosen Chile':{deliveryClp:20000,assemblyClp:0},
  'Sodimac':{deliveryClp:20000,assemblyClp:0}
}
export const SERVICES_CLP=80000

// `omit` quita piezas que la oferta no compra (por ejemplo la silla propia): la referencia
// solo es comparable si cubre exactamente lo que se compra.
export const referenceOf=(omit=[])=>({
  totalUf:60,
  evidence:{source:'Cotización comparable de la tienda (ensayo)',date:today(),
    items:['sofa','bed','night','dining','chair','console','coffee','rug','fridge','washer','desk','office','tv'].filter(k=>!omit.includes(k)),
    services:['Despacho','Armado']}
})

// Condiciones comerciales completas: margen mínimo 3 UF, comisión 4 UF y costo variable 1 UF.
export const termsOf=(overrides={})=>({
  reference:referenceOf(),commissionUf:4,variableCostUf:1,minMarginUf:3,
  agreement:{id:'CONV-ENSAYO-1',fecha:today()},validUntil:dayAfter(today(),30),sellers:SELLERS,...overrides
})

// Estados al estilo de Clemente. `position` es `kind:índice`.
export const ownedChair={id:'chair-propia',position:'office:0',kind:'office',mode:'owned',qty:1}
export const externalDesk=(extra={})=>({id:'escritorio-externo',position:'desk:0',kind:'desk',mode:'external',qty:1,
  unitClp:140000,deliveryClp:null,assemblyClp:null,status:'pending',...extra})

const copy=x=>structuredClone(x)

// Reprecia el estado real y aplica `customItems`: cada pieza sustituida sale del catálogo
// (resta su precio y una unidad) y las `external`/`direct` pasan a `quote.externalLines`.
function adjust(state,customItems=[],listed=true) {
  const next=copy(state)
  const quote=next.quote
  const lines=[]
  for(const line of quote.lines) {
    const unit=PRICES[line.kind]
    if(unit===undefined){lines.push(line);continue}
    lines.push({...line,subtotal:unit*line.qty,status:listed?'listed':line.status})
  }
  const removed=[]
  for(const item of customItems) {
    const [kind,index]=item.position.split(':')
    const line=lines.find(l=>l.kind===kind)
    if(!line || Number(index)>=line.qty)continue
    removed.push(line.sku)
    line.qty-=1
    line.subtotal-=PRICES[kind]
  }
  quote.lines=lines.filter(l=>l.qty>0)
  const alive=new Set(quote.lines.map(l=>l.sku))
  const price=new Map(quote.lines.map(l=>[l.sku,l.subtotal]))
  quote.schedule=quote.schedule.map(g=>{
    const skus=g.skus.filter(s=>alive.has(s))
    return {...g,skus,subtotal:skus.reduce((n,s)=>n+price.get(s),0)}
  }).filter(g=>g.skus.length)
  quote.total=quote.products=quote.lines.reduce((n,l)=>n+l.subtotal,0)
  quote.units=quote.lines.reduce((n,l)=>n+l.qty,0)
  quote.unverified=quote.lines.filter(l=>l.status==='unknown').length
  quote.externalLines=customItems.map(({position,...line})=>line)
  next.customItems=copy(customItems)
  next.visible=quote.units+customItems.filter(i=>i.mode==='owned').length
  next.settings={...next.settings,customItems:copy(customItems)}
  return next
}

// `market` es la tienda real. Guarda `customItems` en memoria al configurar, como lo haría
// una tienda que los admita, y los aplica en `get` y `preview`.
export function withFixtures(market,{listed=true}={}) {
  const saved=new Map()
  const split=patch=>{const {customItems,...rest}=patch ?? {};return {customItems,rest}}
  return {
    get:id=>adjust(market.get(id),saved.get(id) ?? [],listed),
    preview(id,patch) {
      const {customItems,rest}=split(patch)
      return adjust(market.preview(id,rest),customItems ?? saved.get(id) ?? [],listed)
    },
    async act(id,action) {
      if(action.type!=='configure')return market.act(id,action)
      const {customItems,rest}=split(action.patch)
      const result=await market.act(id,{...action,patch:rest})
      if(customItems!==undefined)saved.set(id,copy(customItems))
      return adjust(result,saved.get(id) ?? [],listed)
    }
  }
}

// El ensayo histórico usaba el segundo dormitorio como oficina y una
// conexión junto al mesón. Se expresan en el trazado solo para ese caso.
export const historicalProgram={labels:[{x:-3.275,z:-1.625,id:'r3',type:'office'}],
  washer:{x:.14,z:-3.25,angle:0}}

// Geometría del 604: la del plano de ejemplo, trazada con el mismo código del producto.
export async function plan604({historical=true}={}) {
  const {default:sharp}=await import('sharp')
  const {tracePlan}=await import('../../public/plan-trace.js')
  const file=new URL('../../public/atelier/plano-ejemplo.png',import.meta.url)
  const {data,info:{width,height}}=await sharp(fileURLToPath(file)).ensureAlpha().raw().toBuffer({resolveWithObject:true})
  const traced=tracePlan({data:new Uint8ClampedArray(data),width,height},65)
  const geometry={width:traced.width,depth:traced.depth,height:2.4,walls:traced.walls,scale:'area'}
  if(historical)geometry.program=historicalProgram
  return geometry
}
