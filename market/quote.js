import { activePlaces } from '../engine/quote.js'
import { inspectSpace, limits } from '../engine/space.js'
import { nearby, districts } from './locality.js'
import { layout, capacities } from './layout.js'

const localDay = new Intl.DateTimeFormat('en-CA',{ timeZone:'America/Santiago' })
const pesos = new Intl.NumberFormat('es-CL')
const qtyOf = kind => ['night','chair'].includes(kind) ? 2 : 1
const blocked = item => item.availability === 'sold' || item.maxUnits < qtyOf(item.kind)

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

export function assess(listings, settings, date, excluded = []) {
  return listings.map(item => {
    const expired = item.validUntil && item.validUntil < date || date > localDay.format(new Date(item.checkedAt))
    const local = nearby(item,settings.district)
    const styleRank = match(item,settings.style)
    const matches = styleRank <= (combinations[settings.style] ? 2 : 0)
    const styles = [...new Set([...item.styles,...Object.keys(combinations).filter(key=>match(item,key)<3)])]
    const status = excluded.includes(item.sku) ? 'excluded' : blocked(item) ? 'sold' :
      expired || item.availability !== 'listed' ? 'unknown' : 'listed'
    return { ...item, styles, local, matches, styleRank, status }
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

export function selection(catalog, settings) {
  const choices = {}
  for (const kind of new Set(catalog.map(i=>i.kind))) {
    const options = catalog.filter(p=>p.kind===kind).sort((a,b)=>rank(a,b,settings.priority))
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

export function evaluate(settings, catalog, geometry, onlyQuote=false) {
  const requested = activePlaces(settings)
  const {placements,missing} = geometry ? layout(geometry,settings.work) : {placements:requested,missing:[]}
  function fits(item) {
    if(!geometry || item.kind==='tv')return true
    const [w,d,h=geometry.height*100]=capacities[item.kind]
    return item.width<=w && item.depth<=d && item.height<=h
  }
  const byCode = new Map(catalog.map(item=>[item.sku,item]))
  function quote(choices) {
    const pick = kind => byCode.get(choices[kind])
    const instances = placements.map(place=>({place,item:pick(place.kind)}))
    const reasons = geometry ? [] : inspectSpace(instances)
    if(missing.length) reasons.push('Sin espacio confirmado para '+missing.join(', ')+'. Revisa el plano.')
    if(geometry) for(const {item} of instances) if(!fits(item)) reasons.push(item.name+' excede el espacio reservado.')
    const tv = pick('tv'), rack = pick('console')
    if (rack.width < tv.width || rack.depth < tv.depth || rack.maxWeight && !(tv.weight <= rack.maxWeight))
      reasons.push('La TV supera las medidas o la carga del rack.')
    if (settings.keys > settings.deadline) reasons.push('La fecha objetivo es anterior a la entrega de llaves.')
    const kinds = new Set([...requested.map(p=>p.kind),'tv'])
    const lines = [], schedule = []
    let total = 0
    for (const kind of kinds) {
      const item = pick(kind)
      const { supplier, seller, sku, status, price } = item
      const qty = qtyOf(kind), subtotal = qty * price
      if (status === 'sold') reasons.push(item.name + ' sin disponibilidad web suficiente.')
      if (status === 'excluded') reasons.push(item.name + ' se excluyó para ' + settings.district + '.')
      const line = { sku, kind, qty, subtotal, status }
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
  for (const line of current.lines) {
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
  if (!current.feasible && !missing.length && settings.keys<=settings.deadline) {
    const groups = current.lines.map(({kind,sku,qty})=>catalog.filter(p=>p.kind===kind && p.status==='listed' && fits(p)
      && (!settings.locks.includes(kind) || p.sku===sku)).sort((a,b)=>rank(a,b,settings.priority))
      .map((p,score)=>({kind,sku:p.sku,changed:Number(p.sku!==sku),cost:p.price*qty,score}))
      .sort((a,b)=>a.changed-b.changed))
    const floor = [0]
    for (const options of groups.toReversed()) floor.unshift(floor[0]+Math.min(...options.map(p=>p.cost)))
    let best = Infinity, score = Infinity
    const changes = {}
    function visit(i,spent,count,weight) {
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
  return {market:true, districts, settings, catalog, placements, limits:geometry?capacities:limits, missing, quote:current, alternatives, savings}
}
