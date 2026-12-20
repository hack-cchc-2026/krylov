import assert from 'node:assert/strict'
import test from 'node:test'
import sharp from 'sharp'
import {checkUrl, readListing, readPage} from '../features/listing/read.js'

// Fragmentos con la forma de las fichas reales consultadas el 19-12-2026.
const vtexProduct = [{
  productName: 'Mesa De Centro Almendra Mc2226 Tecnomobili', productReference: '2009302', linkText: 'mesa-de-centro-almendra',
  allSpecifications: ['Color'], Color: ['Natural'],
  description: '<ul><li>Tipo de producto: Mesa de centro.</li><li>Dimensiones:<ul><li>Ancho: 90 cm.</li><li>Alto: 43 cm.</li><li>Largo: 45 cm.</li></ul></li><li>Peso neto: 12,5 kg.</li></ul>',
  items: [{itemId: '2009302', images: [
    {imageUrl: 'https://mimbralb2c.vteximg.com.br/arquivos/ids/238822/002009302.webp?v=1'},
    {imageUrl: 'https://mimbralb2c.vteximg.com.br/arquivos/ids/238822-300-300/002009302.webp?v=2'},
    {imageUrl: 'https://mimbralb2c.vteximg.com.br/arquivos/ids/238823/002009302_2.webp?v=1'},
  ]}],
}]

const nextPage = JSON.stringify({props: {pageProps: {productData: {
  name: 'SOFA GALICIA 3CPOS TERRACOTA', primaryVariantId: '132851667', description: '<p>Sofá de tres cuerpos.</p>',
  attributes: {specifications: [{name: 'Ancho', value: '185 cm'}, {name: 'Alto', value: '90 cm'},
    {name: 'Profundidad total', value: '85 cm'}, {name: 'Tamaño del sillón', value: '3 cuerpos'}]},
  variants: [{id: '132851667', medias: [
    {url: 'https://media.falabella.com/falabellaCL/132851667_01/public', mediaType: 'image'},
    {url: 'https://media.falabella.com/falabellaCL/132851667_02/public', mediaType: 'image'},
    {url: 'https://media.falabella.com/falabellaCL/NoImage/public', mediaType: 'image'},
    {url: 'https://media.falabella.com/falabellaCL/132851667_video', mediaType: 'video'},
  ]}],
}}}})
const sodimacHtml = `<html><body><h1>Sofá</h1><script id="__NEXT_DATA__" type="application/json">${nextPage}</script></body></html>`

const ikeaHtml = `<html><head><script type="application/ld+json">${JSON.stringify({
  '@context': 'https://schema.org/', '@type': 'Product', name: 'KIVIK Sofá 2 cuerpos', sku: '194.828.19',
  width: '190 cm', depth: '95 cm', height: '83 cm', description: 'Sofá de asiento profundo.',
  image: [{'@type': 'ImageObject', contentUrl: 'https://www.ikea.com/cl/es/images/products/kivik__1_s5.jpg?f=xl'}],
})}</script></head><body>Ancho: 300 cm</body></html>`

const rosenHtml = `<html><head><meta property="og:image" content="https://www.rosen.cl/media/catalog/product/1/6/a.jpg">
<script type="application/ld+json">{"@type":"Product","name":"Cama Europea Classique+ 2 Plazas 150 x 200 cm","sku":"16015895",
"image":"https:\\/\\/www.rosen.cl\\/media\\/catalog\\/product\\/1\\/6\\/a.jpg"}</script>
<script type="text/x-magento-init">{"[data-gallery-role=gallery-placeholder]":{"mage/gallery/gallery":{"data":[
{"full":"https:\\/\\/www.rosen.cl\\/media\\/catalog\\/product\\/1\\/6\\/a.jpg?quality=100"},
{"full":"https:\\/\\/www.rosen.cl\\/media\\/catalog\\/product\\/1\\/6\\/b.jpg?quality=100"}]}}}</script></head>
<body><div class="spec"><span>Alto:</span></div><div>61 cm</div><div>Ancho:</div><div>150 cm</div><div>Largo:</div><div>200 cm</div>
<p>Altura Colch&oacute;n: 28 cm</p></body></html>`

const mlItem = {title: 'Velador Nórdico', pictures: [{secure_url: 'https://http2.mlstatic.com/D_NQ_NP_123-MLC456-O.webp'}],
  attributes: [{id: 'WIDTH', name: 'Ancho', value_name: '45 cm'}, {id: 'HEIGHT', name: 'Altura', value_name: '55 cm'},
    {id: 'DEPTH', name: 'Profundidad', value_name: '35 cm'}, {id: 'PACKAGE_WIDTH', name: 'Ancho del paquete', value_name: '60 cm'}]}

const photo = () => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect width="100%" height="100%" fill="#fff"/>
  <rect x="150" y="180" width="300" height="240" rx="20" fill="#8a4b22"/><rect x="180" y="210" width="240" height="90" fill="#c07a44"/></svg>`)).jpeg().toBuffer()

// Tienda falsa: cada ruta responde un cuerpo o una función.
function shop(routes, log = []) {
  return async (url, options) => {
    log.push({url, options})
    const route = routes[url]
    if (!route) return new Response('no', {status: 404})
    if (typeof route === 'function') return route(options)
    if (Buffer.isBuffer(route)) return new Response(route, {headers: {'content-type': 'image/jpeg'}})
    if (typeof route === 'string') return new Response(route, {headers: {'content-type': 'text/html; charset=utf-8'}})
    return Response.json(route)
  }
}

test('solo acepta enlaces https de tiendas de la lista', () => {
  assert.equal(checkUrl(' https://www.sodimac.cl/sodimac-cl/articulo/1/x/2#fotos ').href, 'https://www.sodimac.cl/sodimac-cl/articulo/1/x/2')
  for (const bad of ['http://www.sodimac.cl/x', 'https://user:clave@www.sodimac.cl/x', 'https://www.sodimac.cl:8443/x',
    'https://127.0.0.1/x', 'https://sodimac.cl.evil.test/x', 'file:///etc/passwd', 'no es un enlace', 42])
    assert.throws(() => checkUrl(bad), {status: 400}, String(bad))
})

test('VTEX: medidas de la descripción e imágenes grandes sin repetir', async () => {
  const url = 'https://www.mimbral.cl/mesa-de-centro-almendra/p'
  const log = []
  const page = await readPage(url, {env: {}, fetch: shop({
    'https://www.mimbral.cl/api/catalog_system/pub/products/search/mesa-de-centro-almendra/p': vtexProduct}, log)})
  assert.equal(page.adapter, 'vtex')
  assert.equal(page.store, 'Mimbral')
  assert.deepEqual(page.images, ['https://mimbralb2c.vteximg.com.br/arquivos/ids/238822-1200-1200/002009302.webp',
    'https://mimbralb2c.vteximg.com.br/arquivos/ids/238823-1200-1200/002009302_2.webp'])
  assert.equal(log[0].options.redirect, 'manual')
  assert.equal(log[0].options.credentials, 'omit')
  assert.ok(page.text.includes('Ancho: 90 cm.'))
})

test('Sodimac: especificaciones de __NEXT_DATA__ sin videos ni imagen de reemplazo', async () => {
  const url = 'https://www.sodimac.cl/sodimac-cl/articulo/132851666/SOFA-GALICIA/132851667'
  const page = await readPage(url, {env: {}, fetch: shop({[url]: sodimacHtml})})
  assert.equal(page.adapter, 'next-data')
  assert.equal(page.reference, '132851667')
  assert.deepEqual(page.images, ['https://media.falabella.com/falabellaCL/132851667_01/public',
    'https://media.falabella.com/falabellaCL/132851667_02/public'])
  assert.deepEqual(page.specs.slice(0, 3).map(s => s.name), ['Ancho', 'Alto', 'Profundidad total'])
})

test('IKEA y Rosen: JSON-LD, galería de Magento y etiquetas separadas', async () => {
  const ikea = 'https://www.ikea.com/cl/es/p/kivik-sofa-s19482819/'
  const kivik = await readPage(ikea, {env: {}, fetch: shop({[ikea]: ikeaHtml})})
  assert.equal(kivik.adapter, 'json-ld')
  assert.deepEqual(kivik.specs, [{name: 'Ancho', value: '190 cm'}, {name: 'Fondo', value: '95 cm'}, {name: 'Alto', value: '83 cm'}])
  assert.deepEqual(kivik.images, ['https://www.ikea.com/cl/es/images/products/kivik__1_s5.jpg'])
  const rosen = 'https://www.rosen.cl/cama-europea-classique.html'
  const cama = await readPage(rosen, {env: {}, fetch: shop({[rosen]: rosenHtml})})
  assert.deepEqual(cama.images, ['https://www.rosen.cl/media/catalog/product/1/6/a.jpg', 'https://www.rosen.cl/media/catalog/product/1/6/b.jpg'])
  assert.ok(cama.page.includes('Altura Colchón: 28 cm'))
})

test('Lider: __NEXT_DATA__ de Walmart con medidas en inglés y todas las fotos', async () => {
  const url = 'https://www.lider.cl/ip/living/sofa-cama-milan/00045022560690?utm_source=x'
  const data = {props: {pageProps: {initialData: {data: {
    product: {name: 'Sofa Cama Milán Un Cuerpo', usItemId: '00045022560690', imageInfo: {allImages: [
      {url: 'https://i5.walmartimages.cl/asr/a.jpeg'}, {url: 'https://i5.walmartimages.cl/asr/b.jpeg'}]}},
    idml: {longDescription: 'Sofá cama de un cuerpo.', specifications: [{name: 'Peso Del Producto Ensamblado', value: '25.00 kg'},
      {name: 'Assembled Product Dimensions (L x W x H)', value: '75.00 x 90.00 x 90.00 cm'}]},
  }}}}}
  const html = `<script type="application/ld+json">{"@type":"Product","name":"Sofa","image":"https://i5.walmartimages.cl/asr/a.jpeg"}</script>
    <script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script>`
  const page = await readPage(url, {env: {}, fetch: shop({[url]: html})})
  assert.equal(page.adapter, 'walmart')
  assert.deepEqual(page.images, ['https://i5.walmartimages.cl/asr/a.jpeg', 'https://i5.walmartimages.cl/asr/b.jpeg'])
  const result = await readListing(url, {env: {}, fetch: shop({[url]: html,
    'https://i5.walmartimages.cl/asr/a.jpeg': await photo(), 'https://i5.walmartimages.cl/asr/b.jpeg': await photo()})})
  assert.deepEqual(Object.fromEntries(Object.entries(result.dimensions).map(([k, v]) => [k, v.value])), {width: 90, depth: 75, height: 90})
  assert.equal(result.images.useful.length, 2)
})

test('sigue redirecciones solo dentro de la lista', async () => {
  const start = 'https://www.ikea.com/cl/es/p/kivik/'
  const moved = 'https://www.ikea.com/cl/es/p/kivik-sofa/'
  const page = await readPage(start, {env: {}, fetch: shop({
    [start]: () => new Response(null, {status: 301, headers: {location: '/cl/es/p/kivik-sofa/'}}), [moved]: ikeaHtml})})
  assert.equal(page.title, 'KIVIK Sofá 2 cuerpos')
  await assert.rejects(readPage(start, {env: {}, fetch: shop({
    [start]: () => new Response(null, {status: 302, headers: {location: 'https://169.254.169.254/latest/meta-data'}})})}),
  {status: 400, message: /solo se leen fichas/})
  await assert.rejects(readPage(start, {env: {}, fetch: shop({
    [start]: () => new Response(null, {status: 302, headers: {location: start}})})}), {status: 502, message: /redirigió/})
})

test('informa el rechazo de la tienda sin intentar sortearlo', async () => {
  const url = 'https://www.falabella.com/falabella-cl/product/1/sofa/2'
  await assert.rejects(readPage(url, {env: {}, fetch: shop({[url]: () => new Response('bloqueado', {status: 403})})}),
    {status: 502, message: /Falabella rechazó la lectura automática.*a mano/})
  await assert.rejects(readPage(url, {env: {}, fetch: async () => { throw new TypeError('fetch failed') }}),
    {status: 502, message: /No se pudo conectar/})
})

test('Mercado Libre usa la API oficial y exige token', async () => {
  const url = 'https://articulo.mercadolibre.cl/MLC-456789012-velador-nordico-_JM'
  await assert.rejects(readPage(url, {env: {}, fetch: shop({})}), {status: 503, message: /MERCADOLIBRE_ACCESS_TOKEN/})
  const log = []
  const page = await readPage(url, {env: {MERCADOLIBRE_ACCESS_TOKEN: 't0k3n'}, fetch: shop({
    'https://api.mercadolibre.com/items/MLC456789012': mlItem,
    'https://api.mercadolibre.com/items/MLC456789012/description': {plain_text: 'Velador de madera.\nIdeal para dormitorio.'},
  }, log)})
  assert.equal(page.adapter, 'mercadolibre-api')
  assert.equal(log[0].options.headers.Authorization, 'Bearer t0k3n')
  assert.deepEqual(page.images, ['https://http2.mlstatic.com/D_NQ_NP_123-MLC456-F.webp'])
  assert.deepEqual(page.text, ['Velador de madera.', 'Ideal para dormitorio.'])
})

test('ficha completa: medidas con evidencia y fotos útiles', async () => {
  const url = 'https://www.sodimac.cl/sodimac-cl/articulo/132851666/SOFA-GALICIA/132851667'
  const image = await photo()
  const result = await readListing(url, {env: {}, fetch: shop({
    [url]: sodimacHtml,
    'https://media.falabella.com/falabellaCL/132851667_01/public': image,
    'https://media.falabella.com/falabellaCL/132851667_02/public': () => new Response('x', {status: 500}),
  })})
  assert.deepEqual(Object.fromEntries(Object.entries(result.dimensions).map(([k, v]) => [k, v.value])), {width: 185, depth: 85, height: 90})
  assert.equal(result.dimensions.depth.evidence, 'Profundidad total: 85 cm')
  assert.equal(result.images.method, 'heuristic')
  assert.equal(result.images.useful.length, 1)
  assert.equal(result.images.discarded[0].label, 'No se pudo descargar')
  assert.deepEqual(result.notes, [])
})

test('sin medidas en la ficha lo dice y no inventa cotas', async () => {
  const url = 'https://www.ikea.com/cl/es/p/sin-medidas/'
  const html = '<script type="application/ld+json">{"@type":"Product","name":"Cojín","image":"https://www.ikea.com/x.jpg"}</script>'
  const result = await readListing(url, {env: {}, fetch: shop({[url]: html, 'https://www.ikea.com/x.jpg': await photo()})})
  assert.deepEqual(result.dimensions, {width: null, depth: null, height: null})
  assert.match(result.notes.at(-1), /no declara medidas/)
})
