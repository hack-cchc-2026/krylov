// Solo se leen fichas públicas del catálogo curado. La red nunca recibe la
// dirección del cliente, el presupuesto, el texto de la solicitud ni la sesión.
import { directStore,stores,listing } from './shops.js'
import { today } from '../engine/calendar.js'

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
function check(test, message = 'Ficha sin verificar') {
  if (!test) throw new Error(message)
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
    maxUnits = variant.qtyLimits?.value
    if (price.validity) validUntil = price.validity.split('/').reverse().join('-')
  } else {
    const offer = offers[0]
    check(offers.every(o=>Number(o.price)===Number(offer.price) && o.availability===offer.availability))
    const seller = item.supplier === 'IKEA Chile' ? 'IKEA' : item.supplier
    check(offer.seller && same(offer.seller.name,seller), 'Revisar vendedor')
    amount = Number(offer.price)
    available = offer.availability
    validUntil = offer.priceValidUntil
  }
  if (/\/(OutOfStock|Discontinued|SoldOut)$/.test(available)) return { availability:'sold' }
  check(/\/InStock$/.test(available), 'Disponibilidad sin confirmar')
  check(Number.isSafeInteger(amount) && amount > 0 && amount < 100000000, 'Precio no verificable')
  check(!validUntil || (/^\d{4}-\d\d-\d\d$/.test(validUntil) && validUntil >= date), 'Precio vencido')
  return { price:amount, availability:'listed', validUntil, maxUnits }
}

export function createReader(request = fetch) {
  const pending = new Map()
  async function read(item) {
    check(validSource(item))
    if(directStore(item.supplier) && (item.expanded || !['Mademsa','Electrolux'].includes(item.supplier))){
      const offer=await listing(item,request)
      check(offer)
      return offer.sold?{availability:'sold'}:{...offer,availability:'listed',validUntil:undefined}
    }
    const response = await request(item.url, { redirect:'error', signal:AbortSignal.timeout(11000),
      headers: { Accept:'text/html', 'Accept-Language':'es-CL,es', 'Cache-Control':'no-cache' } })
    check(response.ok, 'La tienda no respondió')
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
        if (!pending.has(item.url)) {
          pending.set(item.url, read(item).finally(() => pending.delete(item.url)))
        }
        try {
          const changes = await pending.get(item.url)
          results.set(item.sku,{...changes,checkedAt:new Date().toISOString(), error:null})
        } catch (error) {
          const reason = ['Revisar vendedor','Precio vencido','La ficha presenta precios distintos','No hay precio general'].includes(error.message)
            ? error.message : 'No se pudo verificar la ficha'
          // Si ya estaba agotado, una falla de red no lo vuelve a habilitar.
          results.set(item.sku,{ availability:item.availability==='sold' ? 'sold':'unknown', error:reason })
        }
      }
    }
    await Promise.all(Array.from({length:4},worker))
    return results
  }
}
