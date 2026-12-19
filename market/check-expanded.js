// Lectura optativa de precios y disponibilidad web. No abre carritos ni
// envía direcciones. Las tiendas se consultan de una en una por vendedor.
import {products,stores,listing,guestUnits} from './shops.js'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
const out=process.env.EVIDENCE || 'evidence/catalogo'
mkdirSync(out,{recursive:true})
const queue=Object.keys(stores)
const rows=[]
async function readStore(name){
  const items=products.filter(p=>p.supplier===name)
  for(const item of items){
    const {sku,price,url}=item
    const offer=await listing(item,fetch).catch(()=>null)
    const qty=guestUnits(item)
    const status=!offer?'unknown':offer.sold || offer.maxUnits<qty?'sold':offer.price!==price?'price':'listed'
    rows.push({supplier:name,sku,url,qty,price,observed:offer?.price,status,checkedAt:new Date().toISOString()})
    if(status!=='listed')console.log(name,sku,status,price,offer?.price)
  }
  console.log(name,items.length)
}
async function worker(){while(queue.length)await readStore(queue.shift())}
await Promise.all(Array.from({length:3},worker))
const listed=rows.filter(p=>p.status==='listed').length
writeFileSync(join(out,'ofertas.json'),JSON.stringify({listed,total:rows.length,rows},null,2))
console.log(listed,'de',rows.length,'fichas con precio coincidente y disponibilidad suficiente en la web')
if(listed!==rows.length)process.exitCode=1
