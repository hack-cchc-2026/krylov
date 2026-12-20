import { canUseInDesign } from './products.js'

// Solo se proponen SKU de las líneas cobradas. El servidor confirma cada
// propuesta completa con preview, incluida la geometría y las piezas propias.
function candidates(state,{kind,sku,qty}) {
  const fixed=state.settings.locks.includes(kind) ||
    state.settings.customItems?.some(item=>item.slot?.startsWith(kind+':'))
  const ranked=state.alternatives?.[kind] ?? []
  const [width,depth,height]=state.limits?.[kind] ?? []
  const ceiling=height ?? (state.unit?.geometry ? state.unit.geometry.height*100 : 240)
  return state.catalog.filter(p=>p.kind===kind && (!fixed || p.sku===sku) &&
    canUseInDesign(p) && Number.isSafeInteger(p.price) && p.price>0 &&
    (p.maxUnits==null || p.maxUnits>=qty) &&
    (!width || p.width<=width && p.depth<=depth && p.height<=ceiling)
  ).map(item=>{
    const changed=item.sku!==sku
    const index=ranked.findIndex(p=>p.sku===item.sku)
    return {item,cost:item.price*qty,unknown:Number(item.status==='unknown'),changes:Number(changed),
      rank:changed?(index<0?ranked.length:index)+1:0,choices:changed?{[kind]:item.sku}:{}}
  })
}

function combine(a,b) {
  return {cost:a.cost+b.cost,unknown:a.unknown+b.unknown,changes:a.changes+b.changes,
    rank:a.rank+b.rank,choices:{...a.choices,...b.choices}}
}

const compatible=(tv,rack)=>!tv || !rack || (tv.width<=rack.width && tv.depth<=rack.depth &&
  (!rack.maxWeight || tv.weight<=rack.maxWeight))

function available(groups,choices,budget,verified) {
  if (!choices || Object.keys(choices).some(kind=>!groups.has(kind))) return false
  const selected=new Map()
  for (const [kind,options] of groups) {
    const option=options.find(p=>p.choices[kind]===choices[kind])
    if (!option || verified && option.unknown) return false
    selected.set(kind,option.item)
    budget-=option.cost
  }
  return budget>=0 && compatible(selected.get('tv'),selected.get('console'))
}

const prefer=(a,b)=>a.unknown-b.unknown || a.changes-b.changes || a.rank-b.rank
function shortlist(plans) {
  // En cada paso se descartan las combinaciones para las que ya se encontró
  // una igual o mejor en vigencia, cambios y prioridad por un costo menor.
  plans.sort((a,b)=>a.cost-b.cost || prefer(a,b))
  const result=[]
  for (const plan of plans)
    if (!result.length || prefer(plan,result.at(-1))<0) result.push(plan)
  return result
}

export function budgetPlans(state,budgetClp) {
  if (!Number.isSafeInteger(budgetClp) || budgetClp<1 || budgetClp>=1e10 ||
      state.missing?.length || !state.quote.lines.length) return []
  const groups=new Map()
  const fixed=(state.placements ?? []).filter(p=>p.sku)
  for(const line of state.quote.lines) {
    const assigned=fixed.filter(p=>p.sku===line.sku).length
    if(assigned) {
      const item=state.catalog.find(p=>p.sku===line.sku)
      if(!item || ['sold','excluded'].includes(line.status))return []
      budgetClp-=assigned*item.price
    }
    if(line.qty>assigned)groups.set(line.kind,candidates(state,{...line,qty:line.qty-assigned}))
  }
  if (state.quote.feasible && available(groups,{},budgetClp,false)) return [{}]
  // La recomendación de la tienda corresponde a la versión que se simuló.
  // Se vuelve a comprobar por si el tope o las piezas cambiaron.
  const savings=state.savings?.choices
  const recommended=available(groups,savings,budgetClp,true)
  // No descartar una TV o un rack por precio antes de comprobar el conjunto.
  if (groups.has('tv') && groups.has('console')) {
    const pairs=[]
    for (const tv of groups.get('tv')) for (const rack of groups.get('console')) {
      if (compatible(tv.item,rack.item)) pairs.push(combine(tv,rack))
    }
    groups.set('console',pairs)
    groups.delete('tv')
  }
  let plans=[{cost:0,unknown:0,changes:0,rank:0,choices:{}}]
  for (const options of groups.values()) {
    if (!options.length) return []
    const best=shortlist(options)
    plans=shortlist(plans.flatMap(plan=>best.map(option=>combine(plan,option))))
  }
  const affordable=plans.filter(plan=>plan.cost<=budgetClp).reverse()
  if (!affordable.length) return [plans[0].choices]
  const result=affordable.map(plan=>plan.choices)
  if (recommended && Object.keys(savings).length<=affordable[0].changes) {
    const duplicate=result.findIndex(choices=>Object.entries(savings).every(([k,v])=>choices[k]===v) &&
      Object.keys(choices).length===Object.keys(savings).length)
    if (duplicate>=0) result.splice(duplicate,1)
    result.unshift({...savings})
  }
  return result.slice(0,4)
}
