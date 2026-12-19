// Auditoría de solo lectura. La sesión del comprador se actualiza desde la interfaz.
import { createReader } from './feeds.js'
import { listings } from './catalog.js'

const latest=await createReader()(listings)
let count=0
for (const item of listings) {
  const status=latest.get(item.sku)
  if (status.availability==='listed') count++
  const change=status.price && item.price!==status.price ? ' (anterior ' + item.price + ')' : ''
  console.log([item.sku, item.seller, item.name, status.price || '—', status.error || status.availability,
    status.checkedAt || '—',item.url].join('\t')+change)
}
console.log(count + '/' + listings.length + ' con precio y venta web.')
if (count!==listings.length) process.exitCode=1
