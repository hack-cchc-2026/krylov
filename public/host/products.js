const limits={maxUnitClp:'price',maxWidthCm:'width',maxDepthCm:'depth',maxHeightCm:'height'}
const orders={
  cheapest:['price',1],expensive:['price',-1],narrowest:['width',1],widest:['width',-1],
  shortest:['height',1],tallest:['height',-1],recommended:[],
}
// Al separar letras y cifras, «248L» encuentra «248 L» sin que un «48»
// aislado coincida con el número 248. El texto nunca se interpreta como patrón.
const words=text=>text.toLowerCase().normalize('NFD').replace(/\p{Mark}/gu,'').match(/\p{Letter}+|\p{Number}+/gu) ?? []

function valid(criteria) {
  if (!criteria || typeof criteria!=='object' || Array.isArray(criteria)) return false
  return Object.entries(criteria).every(([key,value])=>{
    if (key==='sort') return typeof value==='string' && Object.hasOwn(orders,value)
    if (key==='cheaperOnly') return typeof value==='boolean'
    if (key==='query') return typeof value==='string' && words(value).length>0
    return Object.hasOwn(limits,key) && Number.isFinite(value) && value>0 &&
      (key!=='maxUnitClp' || Number.isSafeInteger(value))
  })
}

// La ficha y el chat pueden diseñar con precios de referencia. Preparar
// pedidos exige una nueva lectura de precio y stock en la tienda.
export const canUseInDesign=item=>item?.status==='listed' || item?.status==='unknown'

// El motor ya ha validado espacio, presupuesto y compatibilidad de cada
// sustitución. Se conserva su orden de recomendación para resolver empates.
function available(state,kind) {
  const {settings,quote,catalog,alternatives}=state
  if (settings.locks.includes(kind)) return {reason:'Libera la pieza protegida antes de comparar.'}
  if (settings.customItems?.some(item=>item.slot?.startsWith(kind+':')))
    return {reason:'Esa posición tiene una pieza propia o externa. Restáurala antes de comparar.'}
  const current=quote.lines.find(line=>line.kind===kind)?.sku
  if (!current) return {reason:['office','desk'].includes(kind)?'Primero di «Agrega escritorio».':'Esa pieza no está en el diseño.'}
  const models=new Map(catalog.filter(p=>p.kind===kind).map(p=>[p.sku,p]))
  const candidates=(alternatives[kind] || []).filter(p=>p.feasible && p.sku!==current).map(p=>p.sku)
  if (quote.feasible) candidates.push(current)
  const skus=new Set(candidates.filter(sku=>canUseInDesign(models.get(sku))))
  return {models,skus,current}
}

function matches(model,criteria,original) {
  if (criteria.query) {
    const title=words(model.name ?? '')
    if (!words(criteria.query).every(word=>title.includes(word))) return false
  }
  const [field]=orders[criteria.sort ?? 'recommended']
  if (field && !(Number.isFinite(model[field]) && model[field]>0)) return false
  if (criteria.cheaperOnly && !(model.price>0 && model.price<original?.price)) return false
  return Object.entries(limits).every(([key,property])=>criteria[key]===undefined ||
    Number.isFinite(model[property]) && model[property]>0 && model[property]<=criteria[key])
}

export function searchProducts(state,kind,criteria={}) {
  if (!valid(criteria)) return {reason:'Revisa los filtros de la búsqueda.'}
  const {models,skus,current,reason}=available(state,kind)
  if (reason) return {reason}
  const filtered=Object.keys(criteria).length>0
  if (!filtered && ![...skus].some(sku=>sku!==current))
    return {reason:'Sin otras opciones compatibles. Revisa el espacio y el tope de productos.'}
  const original=models.get(current)
  const choices=[...skus].filter(sku=>matches(models.get(sku),criteria,original))
  if (!choices.length) {
    if (criteria.cheaperOnly) return {reason:'No encontré otra opción más económica que cumpla esas condiciones.'}
    const matching=[...models.values()].filter(model=>matches(model,criteria,original))
    if (matching.length && matching.every(model=>model.status==='sold'))
      return {reason:'Los modelos que cumplen esos filtros figuran agotados en la tienda.'}
    return {reason:matching.length?'No encontré modelos compatibles con esta propuesta y esos filtros.':
      'No encontré modelos con esos filtros en el catálogo. Prueba otra medida o precio.'}
  }
  const [field,direction]=orders[criteria.sort ?? 'recommended']
  // Si la elección actual empata en el extremo solicitado no hace falta cambiarla.
  if (field) choices.sort((a,b)=>direction*(models.get(a)[field]-models.get(b)[field]) ||
    Number(b===current)-Number(a===current))
  const visible=choices.slice(0,3)
  if (skus.has(current) && !visible.includes(current)) visible.splice(2,1,current)
  return {kind,skus:visible,version:state.version,original:current,...(filtered?{criteria:{...criteria},count:choices.length}:{})}
}

// Una selección no reordena la lista. En particular «más barata» se compara
// siempre con la referencia inicial, aunque se haya probado otra entre turnos.
export function resolveProducts(state,list) {
  if (!list || !state || list.version!==state.version) return []
  const {kind,skus,original,criteria={}}=list
  if (!Array.isArray(skus) || !skus.length || skus.length>3 || new Set(skus).size!==skus.length || !valid(criteria)) return []
  const {models,skus:eligible,current}=available(state,kind)
  if (!eligible || current!==original && !skus.includes(current) || !skus.every(sku=>eligible.has(sku))) return []
  const result=[]
  for (const sku of skus) {
    const item=models.get(sku)
    const returnOnly=!matches(item,criteria,models.get(original))
    if (returnOnly && (sku!==original || !result.length)) return []
    result.push({...item,selected:sku===current,initial:sku===original,...(returnOnly?{returnOnly:true}:{})})
  }
  return result
}
