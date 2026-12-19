import living from './living.json' with { type:'json' }
import furniture from './furniture.json' with { type:'json' }
import electronics from './electronics.json' with { type:'json' }
import extra from './extra.json' with { type:'json' }
import direct from './direct.json' with { type:'json' }
import { expanded,integrated,directStore } from './shops.js'
import { validSource } from './feeds.js'

const items = [...living,...furniture,...electronics,...extra,...direct,...integrated]
const codes = new Set()
for (const item of [...items,...expanded]) {
  if (!validSource(item) || codes.has(item.sku) || !/^[\w.-]+$/.test(item.sku)
    || !Number.isSafeInteger(item.price) || item.price <= 0 || !Date.parse(item.checkedAt))
    throw new Error('Revisar ficha ' + item.sku)
  codes.add(item.sku)
}
export const listings = items.map(({priceValidUntil,...item}) => ({
  availability:'listed', ...(directStore(item.supplier)?{guestDelivery:true}:{}), ...item, seller:item.seller || item.supplier, validUntil:priceValidUntil,
}))
