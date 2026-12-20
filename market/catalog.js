import sizes from './sizes.json' with { type:'json' }
import living from './living.json' with { type:'json' }
import furniture from './furniture.json' with { type:'json' }
import electronics from './electronics.json' with { type:'json' }
import extra from './extra.json' with { type:'json' }
import direct from './direct.json' with { type:'json' }
import { expanded,integrated,directStore } from './shops.js'
import { validSource } from './feeds.js'

const items = [...living,...furniture,...electronics,...extra,...direct,...integrated]
const codes = new Set()
for (const item of [...items,...sizes,...expanded]) {
  if (!validSource(item) || codes.has(item.sku) || !/^[\w.-]+$/.test(item.sku)
    || !Number.isSafeInteger(item.price) || item.price <= 0 || !Date.parse(item.checkedAt))
    throw new Error('Revisar ficha ' + item.sku)
  codes.add(item.sku)
}
const prepare = records => records.map(({priceValidUntil,...item}) => ({
  availability:'listed', ...(directStore(item.supplier)?{guestDelivery:true}:{}), ...item, seller:item.seller || item.supplier, validUntil:priceValidUntil,
}))

export const listings = prepare(items)
// Las tallas específicas se activan en planos propios. La visita de Olivo
// conserva su selección y sus reservas originales.
export const planSizes = prepare(sizes).map(item=>({...item,planSize:true}))
export const planListings = [...listings,...planSizes]
const models = [...planListings,...expanded.filter(item=>item.kind!=='extra')]
export const modelsByKind = Object.groupBy(models,item=>item.kind)
for(const group of Object.values(modelsByKind))group.sort((a,b)=>a.width-b.width || a.depth-b.depth)
