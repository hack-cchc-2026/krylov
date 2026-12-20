// Lee una ficha pública de producto a partir de su enlace. Solo se consultan
// tiendas de una lista cerrada, sin cookies ni datos del comprador. No se
// intenta sortear verificaciones antibots: si una tienda rechaza la lectura,
// se informa y las medidas se copian a mano.
import {stores} from '../../market/shops.js'
import {askModel, missingAxes, parseDimensions} from './dimensions.js'
import {checkUrl, downloader, fail, pageHosts} from './download.js'
import {selectImages} from './images.js'

export {allowedImage, allowedPage, checkUrl, downloader, fail, pageHosts} from './download.js'

const entities = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', aacute: 'á', eacute: 'é', iacute: 'í',
  oacute: 'ó', uacute: 'ú', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', ntilde: 'ñ', Ntilde: 'Ñ',
  uuml: 'ü', deg: '°', times: '×', laquo: '«', raquo: '»', ordm: 'º', ordf: 'ª', iexcl: '¡', iquest: '¿'}
export const decode = text => text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (all, code) =>
  code[0] === '#' ? String.fromCodePoint(code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1)))
    : entities[code] ?? all)

// Texto visible en líneas. Los bloques HTML pasan a saltos de línea.
export function lines(html) {
  if (!html) return []
  return decode(String(html)
    .replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/?(p|li|div|h\d|tr|td|th|dt|dd|ul|ol|table|section|article)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' '))
    .split('\n').map(line => line.replace(/\s+/g, ' ').replace(/^[•·\-–*]\s*/, '').trim()).filter(Boolean)
}

const many = value => value == null ? [] : Array.isArray(value) ? value : [value]

function jsonLd(html) {
  const found = []
  for (const script of html.matchAll(/<script\b[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let json
    try { json = JSON.parse(script[1].trim()) } catch { continue }
    for (const node of many(json).flatMap(entry => entry?.['@graph'] ? many(entry['@graph']) : [entry]))
      if (many(node?.['@type']).includes('Product')) found.push(node)
  }
  return found
}

function nextData(html) {
  const script = html.match(/<script\b[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i)
  if (!script) return null
  try { return JSON.parse(script[1]) } catch { return null }
}

const meta = (html, property) =>
  html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${property}["'][^>]+content=["']([^"']+)["']`, 'i'))?.[1] ??
  html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${property}["']`, 'i'))?.[1]

// Una URL por imagen, sin parámetros de tamaño, pidiendo la variante grande.
export function canonicalImage(value, base) {
  if (typeof value !== 'string' || !value) return null
  let url
  try { url = new URL(decode(value).replaceAll('\\/', '/'), base) } catch { return null }
  if (url.protocol === 'http:') url.protocol = 'https:'
  if (url.protocol !== 'https:' || /no-?image|placeholder|sin-?imagen/i.test(url.pathname)) return null
  const host = url.hostname
  if (host.endsWith('.vteximg.com.br') || host.endsWith('.vtexassets.com')) {
    url.pathname = url.pathname.replace(/\/arquivos\/ids\/(\d+)(?:-\d+-\d+)?\//, '/arquivos/ids/$1-1200-1200/')
    url.search = ''
  } else if (host === 'http2.mlstatic.com') {
    url.pathname = url.pathname.replace(/-[A-Z](\.\w+)$/, '-F$1')
  } else if (host.endsWith('rosen.cl') || host === 'www.ikea.com') {
    url.search = ''
  }
  return url.href
}

function unique(urls) {
  const seen = new Set()
  const out = []
  for (const url of urls) {
    if (!url) continue
    const key = url.split('?')[0].replace(/\/arquivos\/ids\/(\d+)-\d+-\d+\//, '/arquivos/ids/$1/')
    if (seen.has(key)) continue
    seen.add(key)
    out.push(url)
  }
  return out
}

const quantity = value => {
  if (value == null) return null
  if (typeof value !== 'object') return String(value)
  const unit = {CMT: 'cm', MMT: 'mm', MTR: 'm', INH: 'pulgadas'}[value.unitCode] || value.unitText || 'cm'
  return value.value == null ? null : value.value + ' ' + unit
}

// --- Adaptadores. Cada uno devuelve {title, reference, specs, text, page, images} o null.

async function vtex(url, download) {
  if (!/^\/[^/]+\/p\/?$/.test(url.pathname)) return null
  const path = url.pathname.replace(/\/$/, '')
  const {body} = await download(url.origin + '/api/catalog_system/pub/products/search' + path, {accept: 'application/json'})
  let list
  try { list = JSON.parse(body.toString()) } catch { return null }
  const [product] = Array.isArray(list) ? list : []
  if (!product?.items?.length) return null
  const sku = url.searchParams.get('skuId')
  const item = product.items.find(i => i.itemId === sku) || product.items[0]
  const specs = many(product.allSpecifications).map(name => ({name, value: many(product[name]).join(', ')}))
  for (const name of many(item.variations)) specs.push({name, value: many(item[name]).join(', ')})
  return {
    adapter: 'vtex', title: product.productName, reference: product.productReference || item.itemId,
    specs, text: lines(product.description), page: [],
    images: many(item.images).map(i => canonicalImage(i.imageUrl, url)),
  }
}

// Sodimac y Falabella comparten plataforma y publican la ficha en __NEXT_DATA__.
function falabella(url, html) {
  const product = nextData(html)?.props?.pageProps?.productData
  if (!product?.variants?.length) return null
  const id = url.pathname.split('/').filter(Boolean).at(-1)
  const variant = product.variants.find(v => v.id === id) || product.variants.find(v => v.id === product.primaryVariantId) || product.variants[0]
  const medias = [...many(variant.medias), ...many(product.medias)].filter(m => !m.mediaType || m.mediaType === 'image')
  const specs = [...many(product.attributes?.specifications), ...many(variant.attributes?.specifications)]
    .filter(s => s?.name && s.value != null).map(({name, value}) => ({name, value: String(value)}))
  return {
    adapter: 'next-data', title: product.name, reference: variant.id, specs,
    text: [...lines(product.description), ...lines(product.longDescription)], page: [],
    images: medias.map(m => canonicalImage(m.url, url)),
  }
}

async function mercadoLibre(url, download, env) {
  const id = url.pathname.match(/MLC-?(\d{6,})/i)?.[1]
  if (!id) fail('No se encontró el código MLC del producto en el enlace de Mercado Libre.')
  if (!env.MERCADOLIBRE_ACCESS_TOKEN)
    fail('Mercado Libre no permite leer sus fichas sin la API oficial. Configura MERCADOLIBRE_ACCESS_TOKEN en el servidor o copia las medidas a mano.', 503)
  const headers = {Authorization: 'Bearer ' + env.MERCADOLIBRE_ACCESS_TOKEN}
  const catalog = /\/p\/MLC/i.test(url.pathname)
  const read = async path => JSON.parse((await download('https://api.mercadolibre.com' + path, {accept: 'application/json', headers})).body.toString())
  const data = await read((catalog ? '/products/MLC' : '/items/MLC') + id)
  let description = data.short_description?.content ?? ''
  if (!catalog) description = await read('/items/MLC' + id + '/description').then(d => d.plain_text || '', () => '')
  return {
    adapter: 'mercadolibre-api', title: data.title || data.name, reference: 'MLC' + id,
    specs: many(data.attributes).filter(a => a?.name && a.value_name).map(a => ({name: a.name, value: a.value_name})),
    text: description.split('\n').map(s => s.trim()).filter(Boolean), page: [],
    images: many(data.pictures).map(p => canonicalImage(p.secure_url || p.url, url)),
  }
}

// Lider usa la plataforma de Walmart: la ficha completa está en __NEXT_DATA__ y
// el JSON-LD solo trae una foto. Las medidas suelen venir en inglés, por ejemplo
// "Assembled Product Dimensions (L x W x H)".
function walmart(url, html) {
  const data = nextData(html)?.props?.pageProps?.initialData?.data
  const product = data?.product
  if (!product?.imageInfo) return null
  const idml = data.idml ?? {}
  const specs = [...many(idml.specifications), ...many(idml.productHighlights)]
    .filter(s => s?.name && s.value != null).map(({name, value}) => ({name, value: String(value)}))
  return {
    adapter: 'walmart', title: product.name, reference: product.usItemId || product.id || null, specs,
    text: lines(idml.longDescription), page: [],
    images: many(product.imageInfo.allImages).map(image => canonicalImage(image?.url, url)),
  }
}

// JSON-LD de schema.org, galería de Magento y og:image. IKEA y Rosen usan esta vía.
function generic(url, html) {
  const [product] = jsonLd(html)
  const specs = []
  if (product) {
    for (const [key, name] of [['width', 'Ancho'], ['depth', 'Fondo'], ['height', 'Alto']]) {
      const value = quantity(product[key])
      if (value) specs.push({name, value})
    }
    for (const property of many(product.additionalProperty))
      if (property?.name && property.value != null) specs.push({name: property.name, value: quantity(property.value) ?? String(property.value)})
  }
  const gallery = [...html.matchAll(/"full":"(https:[^"]+)"/g)].map(m => m[1])
  const images = [
    ...many(product?.image).map(image => typeof image === 'string' ? image : image?.contentUrl || image?.url),
    ...gallery, meta(html, 'og:image'),
  ].map(image => canonicalImage(image, url))
  const title = product?.name || meta(html, 'og:title') || html.match(/<title>([^<]+)/i)?.[1]
  // Sin JSON-LD, solo una página que se declara de producto (og:type) cuenta.
  if (!product && !/product/i.test(meta(html, 'og:type') || '')) return null
  return {
    adapter: product ? 'json-ld' : 'open-graph', title: title && decode(title), reference: product?.sku || product?.mpn || null,
    specs, text: lines(product?.description), page: lines(html), images,
  }
}

export async function readPage(value, {fetch: request = fetch, env = process.env} = {}) {
  const download = downloader(request)
  const url = checkUrl(value)
  const store = pageHosts.get(url.hostname)
  let found = null
  if (store === 'Mercado Libre') found = await mercadoLibre(url, download, env)
  if (!found && (Object.hasOwn(stores, store) || /\/p\/?$/.test(url.pathname) && !['Sodimac', 'Falabella', 'IKEA Chile'].includes(store)))
    found = await vtex(url, download).catch(error => error.status === 502 && /rechazó/.test(error.message) ? Promise.reject(error) : null)
  if (!found) {
    const {body, url: final, type} = await download(url.href)
    if (!/html/i.test(type)) fail('El enlace no lleva a una página de producto.', 422)
    const html = body.toString()
    found = falabella(final, html) || walmart(final, html) || generic(final, html)
  }
  if (!found) fail('No se encontraron datos de producto en esa página.', 422)
  return {url: url.href, store, ...found, images: unique(found.images)}
}

/**
 * Ficha completa: medidas (reglas, luego modelo, luego planos) y fotos útiles.
 * Las imágenes se devuelven con su versión reducida en `preview`.
 */
export async function readListing(value, {fetch: request = fetch, env = process.env} = {}) {
  const page = await readPage(value, {fetch: request, env})
  const notes = []
  let dimensions = parseDimensions(page)
  if (missingAxes(dimensions).length && env.OPENAI_API_KEY) {
    try {
      dimensions = await askModel(page, dimensions, {env, fetch: request})
    } catch (error) {
      notes.push(error.message)
    }
  }
  const images = await selectImages(page.images, {download: downloader(request), title: page.title, env, fetch: request})
  if (images.note) notes.push(images.note)
  for (const axis of missingAxes(dimensions)) {
    const value = images.diagramDimensions?.[axis]
    if (value) dimensions[axis] = {value, source: 'diagram', confidence: 'low', evidence: 'Leído en un plano de la galería.'}
  }
  if (missingAxes(dimensions).length === 3) notes.push('La ficha no declara medidas reconocibles. Revísala y escríbelas a mano.')
  return {
    url: page.url, store: page.store, adapter: page.adapter, title: page.title, reference: page.reference,
    dimensions, images: {useful: images.useful, discarded: images.discarded, method: images.method, best: images.best}, notes,
  }
}
