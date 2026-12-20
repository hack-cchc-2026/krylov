// Lista cerrada de portales, vendedores y productos. El cliente no decide
// dominios, canales ni la identidad de los vendedores de marketplace.
import extended from './expanded.json' with {type:'json'}
import original from './direct.json' with {type:'json'}
import additions from './guest.json' with {type:'json'}

const shop=(host,seller,channel='1',id='1')=>({origin:'https://www.'+host,seller,channel,id})
export const stores={
  Mademsa:shop('tiendamademsa.cl','mademsacl','5'),
  Electrolux:shop('electrolux.cl','electroluxcl','6'),
  Midea:shop('mideastore.cl','Midea Carrier - CL'),
  Fensa:shop('tiendafensa.cl','fensacl'),
  Construplaza:shop('construplaza.cl','Construplaza'),
  Mimbral:shop('mimbral.cl','Mimbral Chile - CL'),
  Dimarsa:shop('dimarsa.cl','Dimarsa - CL'),
  'Casa Royal':shop('casaroyal.cl','Gasei CL','1','gaseicl'),
  MK:shop('mk.cl','MK'),
  'Punto Maestro':shop('puntomaestro.cl','Casa Matriz'),
  'Ferretería Jaramillo':shop('ferreteriajaramillo.cl','Ferretería Jaramillo'),
  Chilemat:shop('chilemat.com','Jaramillo','1','jaramillo'),
}
export const directStore=name=>Object.hasOwn(stores,name)
export const integrated=additions.filter(p=>p.kind!=='extra')
export const featured=[...original,...additions]
export const expanded=extended.map(p=>({...p,expanded:true,supplemental:true,secondary:true}))
export const products=[...featured,...expanded]
// En una propuesta manda la cantidad calculada por el servidor. Fuera de
// una unidad, las comprobaciones del catálogo conservan el par de referencia.
export const guestUnits=item=>item.qty ?? (['night','chair'].includes(item.kind)?2:1)
export const validUnits=(item,qty)=>Number.isSafeInteger(qty) && qty>0 &&
  (item.kind==='night'?qty<=100:item.kind==='bed'?qty<=50:
    item.kind==='chair'?qty<=6:qty===(item.kind==='extra'?item.qty??1:1))
export const usesDistrict=name=>['Electrolux','Mademsa','Fensa'].includes(name)
export const directNames=[...new Set(products.filter(p=>p.kind!=='extra').map(p=>p.supplier))]

export async function readPublic(request,origin,path,body,signal) {
  const timeout=AbortSignal.timeout(11000)
  const response=await request(origin+path,{
    method:body?'POST':'GET',redirect:'error',credentials:'omit',signal:signal?AbortSignal.any([signal,timeout]):timeout,
    headers:{Accept:'application/json','Content-Type':'application/json'},cache:'no-store',
    ...(body && {body:JSON.stringify(body)}),
  })
  if(!response.ok || response.redirected || !response.headers.get('content-type')?.startsWith('application/json'))
    throw new Error('Consulta sin confirmar')
  return response.json()
}

// Se coteja el enlace publicado para agregar el SKU, no se sigue ese enlace.
// El precio del catálogo es unitario en CLP. El carro entrega centésimos.
// Los carritos siguen recibiendo null ante una ficha dudosa. El lector de
// precios puede guardar la causa sin transmitir datos de la respuesta.
export async function listing(product,request,signal,reject=()=>null) {
  const {origin,channel,seller:sellerName,id}=stores[product.supplier]
  const url=new URL(product.url)
  if(url.origin!==origin || url.username || url.password || !/^\/[a-z0-9-]+\/p$/.test(url.pathname) ||
    url.search || url.hash)return null
  if(product.seller && product.seller!==product.supplier && product.seller!==sellerName)return reject('Revisar vendedor')
  const items=await readPublic(request,origin,'/api/catalog_system/pub/products/search'+url.pathname,undefined,signal)
  const [record]=items
  if(items.length!==1 || '/'+record.linkText+'/p'!==url.pathname)return null
  const matches=record.items.filter(i=>i.itemId===product.sku)
  if(matches.length!==1 || !matches[0].referenceId?.some(r=>r.Key==='RefId' && r.Value===product.reference))return null
  const sellers=matches[0].sellers.filter(s=>s.sellerName===sellerName && s.sellerId===id)
  if(sellers.length!==1)return reject('Revisar vendedor')
  const seller=sellers[0]
  const offer=seller.commertialOffer
  if(offer.AvailableQuantity===0)return {sold:true}
  if(!Number.isSafeInteger(offer.AvailableQuantity) || offer.AvailableQuantity<1)return reject('Disponibilidad sin confirmar')
  if(!Number.isSafeInteger(offer.Price) || offer.Price<=0 || offer.Price>=1e8)return reject('Precio no verificable')
  if(offer.PriceValidUntil && !(Date.parse(offer.PriceValidUntil)>Date.now()))return reject('Precio vencido')
  const add=new URL(seller.addToCartLink)
  const values={sku:product.sku,qty:'1',seller:id,sc:channel,price:String(offer.Price*100),cv:'_'}
  if(add.origin!==origin || add.pathname!=='/checkout/cart/add' || add.username || add.password || add.hash ||
    [...add.searchParams].some(([k,v])=>values[k]!==v) ||
    ['sku','qty','seller','sc'].some(k=>add.searchParams.get(k)!==values[k])) return null
  return {price:offer.Price,maxUnits:offer.AvailableQuantity}
}
