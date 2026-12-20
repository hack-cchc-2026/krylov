import { activePlaces } from '../engine/quote.js'
import { validDate } from '../engine/calendar.js'
import { inspectSpace, limits } from '../engine/space.js'
import { nearby, districts } from './locality.js'
import { layout, capacities } from './layout.js'
import { fitsPlacement } from './layout-space.js'
import { activeFurniture, positionFurniture } from '../public/photo/furniture.js'

const localDay = new Intl.DateTimeFormat('en-CA',{ timeZone:'America/Santiago' })
const pesos = new Intl.NumberFormat('es-CL')
// La cantidad de un plano propio sólo se conoce después de distribuirlo.
const blocked = (item,qty) => item.availability === 'sold' || item.maxUnits < qty

export function expiredListing({checkedAt,validUntil},date) {
  const stamp=Date.parse(checkedAt)
  return !Number.isFinite(stamp) || localDay.format(stamp)<date ||
    (validUntil!=null && (!validDate(validUntil) || validUntil<date))
}

// Preferencias de diseño sobre modelos reales. Para cada paleta se agrupan
// los acabados principales, los sustitutos y la familia de respaldo.
// No se fijan precios, disponibilidad, cantidades ni proveedores por estilo.
const combinations = {
  japandi: {
    base: 'natural',
    // Anita, HOLMERUD café, LOHALS de yute, NORDKISA y LISABO.
    first: ['133461994','005.414.18','502.773.93','604.476.77','405.637.76','004.572.35','204.989.37','16023401'],
    second: ['194.828.19','905.407.06','202.035.63','206.314.13','806.104.22','005.904.80','702.945.13'],
  },
  nordic: {
    base: 'natural',
    // KIVIK gris, roble, PINNTORP blanco y escritorio MICKE.
    first: ['094.405.99','905.407.06','202.035.63','206.314.13','306.378.34','004.572.35','702.945.13','802.130.74'],
    second: ['194.828.19','502.773.93','604.476.77','405.637.76','005.904.80','146557308'],
  },
  midcentury: {
    base: 'clay',
    // Galicia compacto, HOLMERUD café y mesa de pedestal GRÖTÅN.
    first: ['132817846','005.414.18','202.035.63','606.314.11','806.104.22','005.904.80','146557308','16012317'],
    second: ['132851667','905.407.06','502.773.93','146410479','405.637.76','004.572.35','204.989.37'],
  },
  coastal: {
    base: 'natural',
    // EKTORP menta, yute, bambú y maderas claras.
    first: ['395.090.16','905.407.06','502.773.93','604.476.77','306.378.34','004.572.35','702.945.13','16023401','802.130.74'],
    second: ['194.828.19','202.035.63','206.314.13','405.637.76','005.904.80','146557308'],
  },
  burgundy: {
    base: 'olive',
    // EKHOLMA borgoña, café oscuro, LACK negro y SANDSBERG.
    first: ['595.355.90','005.414.18','206.231.25','606.314.11','806.104.22','306.054.23','204.989.37','16012317','145583390'],
    second: ['132851667','401.042.94','202.035.63','146410479','405.637.76','005.904.80','146557308'],
  },
}

function match(item, style) {
  const profile = combinations[style]
  if (item.styles.includes(style)) return 0
  if (!profile) return 1
  if (profile.first.includes(item.sku)) return 0
  if (profile.second.includes(item.sku)) return 1
  return item.styles.includes(profile.base) ? 2 : 3
}

export function assess(listings, settings, date, excluded = [], quantities) {
  if(!quantities && settings.removedFurniture?.length) {
    quantities={}
    for(const {kind} of activeFurniture(activePlaces(settings),settings.removedFurniture))
      quantities[kind]=(quantities[kind]??0)+1
  }
  return listings.map(item => {
    const expired = expiredListing(item,date)
    const local = nearby(item,settings.district)
    const styleRank = match(item,settings.style)
    const matches = styleRank <= (combinations[settings.style] ? 2 : 0)
    const styles = [...new Set([...item.styles,...Object.keys(combinations).filter(key=>match(item,key)<3)])]
    const status = excluded.includes(item.sku) ? 'excluded' : blocked(item,quantities ? quantities[item.kind] ?? 1 : ['night','chair'].includes(item.kind)?2:1) ? 'sold' :
      expired || item.availability !== 'listed' ? 'unknown' : 'listed'
    const error=status==='unknown' && !item.error && expired ? 'Precio vencido' : item.error
    return { ...item, styles, local, matches, styleRank, status, ...(error?{error}:{}) }
  })
}

// El equilibrio conserva la paleta elegida. Entre dos tonos compatibles se
// prefiere venta directa en la comuna, luego retiro, cobertura pendiente y terceros.
export function rank(a,b, priority) {
  const status = { listed:0, unknown:1, sold:2, excluded:3 }
  const style = Number(!!a.supplemental)-Number(!!b.supplemental) || a.styleRank - b.styleRank ||
    (a.kind === 'sofa' && Number(!!a.secondary) - Number(!!b.secondary))
  const local = a.local.level - b.local.level || (a.local.approxKm ?? 51) - (b.local.approxKm ?? 51)
  const price = a.price - b.price
  const fit = Math.abs(190 - a.width) - Math.abs(190 - b.width)
  return status[a.status] - status[b.status] ||
    (priority === 'price' ? price || style || local :
      priority === 'near' ? local || style : style || local) ||
    (a.kind === 'sofa' && fit) || price || a.sku.localeCompare(b.sku)
}

export const compactKinds=['sofa','coffee','desk','chair','dining','night','console']
export function selection(catalog, settings) {
  const choices = {}
  for (const kind of new Set(catalog.map(i=>i.kind))) {
    const largeTable=kind==='dining' && settings.seats===6 && catalog.some(p=>p.kind===kind && p.seats===6)
    const family=catalog.filter(p=>p.kind===kind)
    const preferred=family.filter(p=>largeTable?p.seats===6:!p.planSize)
    const options=(preferred.length?preferred:family).sort((a,b)=>rank(a,b,settings.priority))
    if(settings.compact && compactKinds.includes(kind) && !settings.locks.includes(kind)){
      const available=options.filter(item=>!['sold','excluded'].includes(item.status))
      if(available.length){
        choices[kind]=available.sort((a,b)=>a.width*a.depth-b.width*b.depth)[0].sku
        continue
      }
    }
    // Al entrar, una sola ficha suplementaria de hoy puede desplazar las
    // ocho paletas de ayer. Conserva la referencia de la paleta hasta la
    // lectura inicial. La propuesta la identifica como pendiente de verificar.
    const reference = settings.priority==='style' && options[0].supplemental &&
      !options.some(p=>!p.supplemental && p.status==='listed') &&
      options.find(p=>!p.supplemental && p.status==='unknown' && p.availability==='listed' && p.matches)
    choices[kind] = settings.locks.includes(kind) ? settings.choices[kind] : reference?.sku ?? options[0].sku
  }
  return choices
}

// Los movimientos, la miniatura y el presupuesto parten de las mismas piezas.
// Cada cama puede tener una medida propia. Las demás comparten una selección
// por familia y se agrupan por código al calcular cantidades.
export function distribution(settings,catalog,geometry) {
  if(!geometry)return {placements:activePlaces(settings),missing:[]}
  const byCode=new Map(catalog.map(item=>[item.sku,item]))
  const items=Object.fromEntries(Object.entries(settings.choices).map(([kind,sku])=>[kind,byCode.get(sku)]))
  const compactBeds=catalog.filter(p=>p.kind==='bed' && p.planSize)
    .sort((a,b)=>b.width-a.width)
  const bedChoices=Object.fromEntries(Object.entries(settings.bedChoices ?? {}).map(([id,sku])=>[id,byCode.get(sku)]))
  return layout(geometry,settings.work,{items,compactBeds,bedChoices,seats:settings.seats,
    twins:settings.twins,kitchenShape:settings.kitchenShape})
}

export function evaluate(settings, catalog, geometry, onlyQuote=false, fixedLayout) {
  const design=fixedLayout ?? distribution(settings,catalog,geometry)
  const {placements:base,missing,kitchen,omitted}=design
  const moved=positionFurniture(base,settings.furnitureMoves,settings.removedFurniture)
  const {placements}=moved
  const byCode=new Map(catalog.map(item=>[item.sku,item]))
  const bySku=Object.fromEntries(byCode)
  function quote(choices) {
    const pick=kind=>byCode.get(choices[kind])
    const instances=placements.map(place=>({place,item:byCode.get(place.sku ?? choices[place.kind])}))
    const reasons=geometry ? [] : inspectSpace(instances)
    if(missing.length)reasons.push('Sin espacio confirmado para '+missing.join(', ')+'. Revisa el plano.')
    if(!instances.length && !missing.length)reasons.push(settings.removedFurniture?.length?
      'No quedan productos en la propuesta.':'Revisa los recintos para ubicar los muebles.')
    // Una comparación conserva el plano visible. No puede abaratarse una
    // alternativa retirando muebles para abrirle espacio.
    if(geometry && !fixedLayout?.archived) {
      const products={...bySku}
      for(const kind of Object.keys(choices))products[kind]=pick(kind)
      if(!fitsPlacement(geometry,placements,products,kitchen))
        reasons.push('La selección excede el espacio disponible o interrumpe el paso.')
    }
    const counts=new Map()
    const add=item=>counts.set(item,(counts.get(item)??0)+1)
    for(const {item} of instances)add(item)
    const tv=pick('tv'),rack=pick('console')
    if(counts.has(rack)) {
      add(tv)
      if(rack.width<tv.width || rack.depth<tv.depth || rack.maxWeight && !(tv.weight<=rack.maxWeight))
        reasons.push('La TV supera las medidas o la carga del rack.')
    }
    if(settings.keys>settings.deadline)reasons.push('La fecha objetivo es anterior a la entrega de llaves.')
    const lines = [], schedule = []
    let total = 0
    for (const [item,qty] of counts) {
      const { supplier, seller, sku, kind, price } = item
      const status=item.maxUnits<qty?'sold':item.status
      const subtotal = qty * price
      if (status === 'sold') reasons.push(item.name + ' sin disponibilidad web suficiente.')
      if (status === 'excluded') reasons.push(item.name + ' se excluyó para ' + settings.district + '.')
      const line = { sku, kind, qty, subtotal, status }
      if(status==='unknown')line.error=item.error || 'Ficha sin verificar'
      if(status==='sold')line.error=item.maxUnits<qty?'Stock insuficiente para '+qty+(qty===1?' unidad':' unidades'):'Agotado en línea'
      lines.push(line)
      total += subtotal
      let group = schedule.find(g=>g.supplier===supplier && g.seller===seller)
      if (!group) {
        group = { supplier, seller, skus:[], subtotal:0, local:item.local }
        schedule.push(group)
      }
      group.skus.push(sku)
      group.subtotal += subtotal
    }
    if (total > settings.budget) reasons.push('Excede el tope en $' + pesos.format(total-settings.budget) + '.')
    const unverified = lines.filter(l=>l.status==='unknown').length
    return { lines, schedule, total, products:total, unverified, reasons, feasible:!reasons.length,
      units:lines.reduce((n,l)=>n+l.qty,0), delivery:null, assembly:null, date:null }
  }
  const current = quote(settings.choices)
  if (onlyQuote) return current
  const alternatives = {}
  const variable=new Map()
  for(const {kind,sku} of placements)if(!sku)variable.set(kind,(variable.get(kind)??0)+1)
  if(variable.has('console'))variable.set('tv',1)
  for(const line of current.lines) {
    if(!variable.has(line.kind) || line.sku!==settings.choices[line.kind]) {
      alternatives[line.kind] ??= []
      continue
    }
    alternatives[line.kind] = catalog.filter(p=>p.kind===line.kind && p.sku!==line.sku)
      .sort((a,b)=>rank(a,b,settings.priority))
      .map(({sku})=>{
        const {total,reasons,feasible} = quote({...settings.choices,[line.kind]:sku})
        return {sku,total,reasons,feasible,date:null}
      }).sort((a,b)=>Number(b.feasible)-Number(a.feasible))
  }
  // Para varios faltantes o un presupuesto ajustado, buscar el mínimo número
  // de cambios. El costo solo desempata después del estilo y la cercanía.
  let savings = null
  if (!current.feasible && !missing.length && variable.size && settings.keys<=settings.deadline) {
    const groups = [...variable].map(([kind,qty])=>({kind,qty,sku:settings.choices[kind]}))
      .map(({kind,sku,qty})=>catalog.filter(p=>p.kind===kind && p.status==='listed' && !(p.maxUnits<qty)
      && (!settings.locks.includes(kind) || p.sku===sku)).sort((a,b)=>rank(a,b,settings.priority))
      .map((p,score)=>({kind,sku:p.sku,changed:Number(p.sku!==sku),cost:p.price*qty,score}))
      .sort((a,b)=>a.changed-b.changed))
    const floor = [0]
    for (const options of groups.toReversed()) floor.unshift(floor[0]+Math.min(...options.map(p=>p.cost)))
    let best = Infinity, score = Infinity
    const changes = {}
    // Los productos distintos por dormitorio ya están fijados. Acotar las
    // pruebas de ahorro cuando no hay ninguna sustitución razonable.
    let attempts=0
    function visit(i,spent,count,weight) {
      if(geometry && ++attempts>4000)return
      if (count>best || count===best && weight>=score || spent+floor[i]>settings.budget) return
      if (i===groups.length) {
        const q = quote({...settings.choices,...changes})
        if (q.feasible) {
          best=count
          score=weight
          savings={choices:{...changes},total:q.total}
        }
        return
      }
      for (const p of groups[i]) {
        if (p.changed) changes[p.kind]=p.sku
        visit(i+1,spent+p.cost,count+p.changed,weight+p.score)
        delete changes[p.kind]
      }
    }
    visit(0,0,0,0)
  }
  // En planos propios el stock necesario solo se conoce tras agrupar por
  // SKU. La ficha del modelo elegido debe mostrar el mismo límite que Pedidos.
  const shortages=new Map(current.lines.filter(l=>l.status==='sold').map(l=>[l.sku,l.error]))
  if(shortages.size)catalog=catalog.map(item=>shortages.has(item.sku)?
    {...item,status:'sold',error:shortages.get(item.sku)}:item)
  return {market:true, districts, settings, catalog, ...moved, ...(kitchen?{kitchen}:{}), ...(omitted?.length?{omitted}:{}),
    limits:geometry?capacities:limits, missing, quote:current, alternatives, savings}
}
