// Solo se leen fichas públicas del catálogo curado. La red nunca recibe la
// dirección del cliente, el presupuesto, el texto de la solicitud ni la sesión.
import { directStore,stores,listing } from './shops.js'
import { today, validDate } from '../engine/calendar.js'

const sources = {
  'IKEA Chile': ['www.ikea.com', '/cl/es/p/'],
  'Rosen Chile': ['www.rosen.cl', '/'],
  Sodimac: ['www.sodimac.cl', '/sodimac-cl/articulo/'],

}

export function validSource(item) {
  const url = new URL(item.url)
  if (directStore(item.supplier)) return url.origin===stores[item.supplier].origin && !url.username && !url.password &&
    /^\/[a-z0-9-]+\/p$/.test(url.pathname) && !url.search && !url.hash
  const [host, path] = sources[item.supplier] || []
  return url.origin === 'https://' + host && !url.username && !url.password && url.pathname.startsWith(path)
}

const many = value => Array.isArray(value) ? value : [value]
const same = (a,b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase()
// Solo se muestran razones definidas aquí. Una excepción de red o de JSON
// puede incluir datos ajenos al comprador.
class ListingError extends Error {}
function rejectListing(message) {
  throw new ListingError(message)
}
function check(test, message = 'Ficha sin verificar') {
  if (!test) rejectListing(message)
}
function productData(html, sku) {
  const products = []
  for (const script of html.matchAll(/<script\b[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let json
    try { json = JSON.parse(script[1]) } catch { continue }
    products.push(...many(json?.['@graph'] || json).filter(p => p?.['@type'] === 'Product' && same(p.sku,sku)))
  }
  return products.flatMap(p => many(p.offers)).filter(o => o?.priceCurrency === 'CLP' && (!o.sku || same(o.sku,sku)))
}

export function parseListing(item, html, date = today()) {
  const direct = ['Mademsa','Electrolux'].includes(item.supplier)
  // VTEX publica el mismo SKU con doce dígitos en la ficha y sin ceros en el carro.
  const offers = productData(html,direct ? item.sku.padStart(12,'0') : item.sku)
  check(offers.length, 'Código o moneda sin verificar')
  let amount, available, validUntil, maxUnits
  if (direct) {
    const [aggregate] = offers
    const [offer] = aggregate.offers || []
    check(offers.length===1 && aggregate.offers?.length===1 && aggregate.offerCount===1 &&
      offer?.priceCurrency==='CLP' && offer.sku===item.sku.padStart(12,'0'), 'Código o moneda sin verificar')
    check(same(offer.seller?.name,item.supplier+'cl') && (!item.seller || item.seller===item.supplier), 'Revisar vendedor')
    amount=offer.price
    check(aggregate.lowPrice===amount && aggregate.highPrice===amount, 'La ficha presenta precios distintos')
    available=offer.availability
    if (offer.priceValidUntil) {
      const end=new Date(offer.priceValidUntil)
      check(Number.isFinite(end.getTime()), 'Precio vencido')
      validUntil=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Santiago'}).format(end)
      check(date!==today() || end.getTime()>Date.now(), 'Precio vencido')
    }
  } else if (item.supplier === 'Sodimac') {
    // El JSON-LD de marketplace puede atribuir la venta al portal y mezclar
    // precio general, tarjeta y tachado. Revisamos además la variante comprable.
    const script = html.match(/<script\b[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i)
    const variant = script && JSON.parse(script[1]).props.pageProps.productData.variants.find(v => same(v.id,item.sku))
    check(variant, 'No se encontró la variante')
    const sellers = variant.offerings.filter(o => o.isActive)
    check(sellers.length === 1 && same(sellers[0].sellerName, item.seller || item.supplier), 'Revisar vendedor')
    if (variant.isPurchaseable === false || variant.isOnlineSellable === false)
      return { availability:'sold' }
    check(variant.isPurchaseable === true && variant.isOnlineSellable === true)
    const price = ['internetPrice','normalPrice'].map(type =>
      variant.prices.find(p => p.type === type && !p.crossed)).find(Boolean)
    check(price?.price?.length === 1, 'No hay precio general')
    amount = Number(String(price.price[0]).replaceAll('.', ''))
    const offer = offers.find(o => Number(o.price) === amount)
    check(offer, 'La ficha presenta precios distintos')
    available = offer.availability
    const limit = variant.qtyLimits?.value
    if (limit != null) {
      maxUnits = typeof limit === 'string' && /^\d+$/.test(limit) ? Number(limit) : limit
      check(Number.isSafeInteger(maxUnits) && maxUnits >= 0, 'Disponibilidad sin confirmar')
    }
    if (price.validity) validUntil = price.validity.split('/').reverse().join('-')
  } else {
    const offer = offers[0]
    check(offers.every(o=>Number(o.price)===Number(offer.price)), 'La ficha presenta precios distintos')
    check(offers.every(o=>o.availability===offer.availability), 'Disponibilidad sin confirmar')
    const seller = item.supplier === 'IKEA Chile' ? 'IKEA' : item.supplier
    check(offers.every(o=>same(o.seller?.name,seller)) &&
      (!item.seller || same(item.seller,item.supplier) || same(item.seller,seller)), 'Revisar vendedor')
    amount = Number(offer.price)
    available = offer.availability
    validUntil = offer.priceValidUntil
  }
  if (/\/(OutOfStock|Discontinued|SoldOut)$/.test(available)) return { availability:'sold' }
  const inStore = /^(?:https?:\/\/schema\.org\/)?InStoreOnly$/.test(available)
  check(inStore || /\/InStock$/.test(available), 'Disponibilidad sin confirmar')
  check(Number.isSafeInteger(amount) && amount > 0 && amount < 100000000, 'Precio no verificable')
  check(!validUntil || (validDate(validUntil) && validUntil >= date), 'Precio vencido')
  if (inStore) return { price:amount, availability:'unknown', validUntil, maxUnits, error:'Solo en tienda física' }
  return { price:amount, availability:'listed', validUntil, maxUnits }
}

export function createReader(request = fetch) {
  const pending = new Map()
  async function fetchPublic(url, options) {
    let response
    try { response = await request(url, options) }
    catch { rejectListing('Sin conexión con la tienda') }
    check(response.ok, 'Sin conexión con la tienda')
    return response
  }
  async function read(item) {
    check(validSource(item))
    if(directStore(item.supplier) && (item.expanded || !['Mademsa','Electrolux'].includes(item.supplier))){
      const offer=await listing(item,fetchPublic,undefined,rejectListing)
      check(offer)
      return offer.sold?{availability:'sold'}:{...offer,availability:'listed',validUntil:undefined}
    }
    const response = await fetchPublic(item.url, { redirect:'error', signal:AbortSignal.timeout(11000),
      headers: { Accept:'text/html', 'Accept-Language':'es-CL,es', 'Cache-Control':'no-cache' } })
    let bytes = 0
    const chunks = []
    for await (const chunk of response.body) {
      bytes += chunk.length
      check(bytes < 6000000)
      chunks.push(chunk)
    }
    return parseListing(item, Buffer.concat(chunks).toString())
  }
  return async function refresh(items) {
    const queue = [...items]
    const results = new Map()
    async function worker() {
      while (queue.length) {
        const item = queue.shift()
        // Solo compartir la lectura si se verifican la misma variante y vendedor.
        const key = JSON.stringify([item.url,item.sku,item.supplier,item.seller,item.reference])
        if (!pending.has(key)) {
          pending.set(key, read(item).finally(() => pending.delete(key)))
        }
        try {
          const changes = await pending.get(key)
          results.set(item.sku,{error:null,...changes,checkedAt:new Date().toISOString()})
        } catch (error) {
          const reason = error instanceof ListingError ? error.message : 'No se pudo verificar la ficha'
          // Si ya estaba agotado, una falla de red no lo vuelve a habilitar.
          results.set(item.sku,{ availability:item.availability==='sold' ? 'sold':'unknown', error:reason })
        }
      }
    }
    await Promise.all(Array.from({length:4},worker))
    return results
  }
}
