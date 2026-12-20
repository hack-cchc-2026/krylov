import assert from 'node:assert/strict'
import test from 'node:test'
import sharp from 'sharp'
import {guessKind, imageStats, parseClassification, selectImages} from '../features/listing/images.js'

const svg = (body, size = 600, background = '#ffffff') => sharp(Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="100%" height="100%" fill="${background}"/>${body}</svg>`)).jpeg().toBuffer()

// Sillón sombreado y centrado, con margen blanco.
const product = () => svg(`<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
  <stop offset="0" stop-color="#b5652f"/><stop offset="1" stop-color="#4a2410"/></linearGradient></defs>
  <rect x="120" y="170" width="360" height="220" rx="30" fill="url(#g)"/><rect x="90" y="250" width="70" height="160" rx="20" fill="#7a3b18"/>
  <rect x="440" y="250" width="70" height="160" rx="20" fill="#7a3b18"/><rect x="140" y="410" width="20" height="50" fill="#2b1a10"/>
  <rect x="440" y="410" width="20" height="50" fill="#2b1a10"/>`)
// Ambiente que llena el encuadre, con el detalle de una foto real (contornos
// ≥ 0,10 en las fotos medidas): alfombra a rayas, cuadros, repisa y planta.
const scene = () => svg(`<defs><pattern id="rug" width="20" height="20" patternUnits="userSpaceOnUse">
  <rect width="20" height="20" fill="#e8e0d0"/><rect width="10" height="20" fill="#2f2f36"/></pattern></defs>
  <rect width="600" height="380" fill="#d8cbb4"/><rect y="380" width="600" height="220" fill="#8a6a4a"/>
  <rect x="60" y="420" width="480" height="150" fill="url(#rug)"/>
  ${[0, 1, 2, 3].map(i => `<rect x="${40 + i * 70}" y="60" width="50" height="70" fill="#${['5b7f9a', 'c7a14a', '7a4b6b', '3f6e4a'][i]}" stroke="#222" stroke-width="4"/>`).join('')}
  <rect x="380" y="60" width="160" height="200" fill="#bcd4e6" stroke="#ffffff" stroke-width="8"/>
  ${[0, 1, 2].map(i => `<rect x="400" y="${290 + i * 28}" width="140" height="6" fill="#5a3a22"/>`).join('')}
  <circle cx="90" cy="300" r="60" fill="#3f7a3a"/><rect x="70" y="350" width="40" height="80" fill="#a0522d"/>
  <rect x="180" y="300" width="260" height="140" fill="#6d4c8a"/><rect x="200" y="440" width="220" height="40" fill="#30303a"/>`, 600, '#d8cbb4')
// Plano de líneas finas grises.
const diagram = () => svg(`<g stroke="#777" stroke-width="2" fill="none"><rect x="140" y="200" width="320" height="160"/>
  <line x1="160" y1="360" x2="160" y2="460"/><line x1="440" y1="360" x2="440" y2="460"/>
  <line x1="140" y1="500" x2="460" y2="500"/><line x1="500" y1="200" x2="500" y2="460"/></g>`)
// Mesa ancha casi tocando los lados, con unos píxeles de margen blanco (IKEA).
const tight = () => svg(`<rect x="4" y="150" width="592" height="40" rx="12" fill="#c9a77c"/>
  <rect x="20" y="190" width="40" height="260" fill="#b08d60"/><rect x="540" y="190" width="40" height="260" fill="#b08d60"/>
  <rect x="80" y="330" width="440" height="110" fill="#d8bf98"/>`)
// Recorte: el objeto sale del encuadre por un lado entero.
const cropped = () => svg(`<rect x="200" y="0" width="400" height="600" fill="#6b4a2e"/><rect x="260" y="80" width="280" height="300" fill="#a77b55"/>`)
// Foto rectangular de textura pegada sobre blanco.
const patch = () => svg(`<defs><pattern id="p" width="24" height="24" patternUnits="userSpaceOnUse"><rect width="24" height="24" fill="#5a3a22"/>
  <circle cx="12" cy="12" r="8" fill="#8a5a36"/></pattern></defs><rect x="20" y="20" width="560" height="560" fill="url(#p)"/>`)
// Mueble blanco sobre blanco (cama MALM de IKEA): poca tinta y poco contraste,
// pero superficies sombreadas, no líneas.
const whiteBed = () => svg(`<rect x="60" y="250" width="480" height="140" fill="#e2e2e2"/><rect x="60" y="390" width="480" height="60" fill="#d2d2d2"/>
  <rect x="120" y="140" width="360" height="110" fill="#dadada"/><rect x="300" y="400" width="160" height="40" fill="#c8c8c8"/>`)
const swatch = () => svg('', 600, '#b48a5a')
const small = () => svg('<rect x="40" y="40" width="120" height="120" fill="#335"/>', 200)

test('la heurística separa foto, ambiente, plano, muestra de color', async () => {
  assert.equal(guessKind(await imageStats(await product())).kind, 'product')
  assert.equal(guessKind(await imageStats(await scene())).kind, 'lifestyle')
  assert.equal(guessKind(await imageStats(await diagram())).kind, 'diagram')
  assert.equal(guessKind(await imageStats(await swatch())).kind, 'detail')
})

test('ni el encuadre ajustado ni un mueble blanco se confunden con recortes o planos', async () => {
  const kinds = []
  for (const image of [tight, cropped, patch, whiteBed, diagram]) kinds.push(guessKind(await imageStats(await image())).kind)
  assert.deepEqual(kinds, ['product', 'detail', 'detail', 'product', 'diagram'])
})

test('valida la respuesta del modelo de visión', () => {
  const good = {images: [{index: 1, kind: 'diagram', wholeProduct: false, reason: 'Plano <b>'},
    {index: 0, kind: 'product', wholeProduct: true, reason: 'Sillón'}], diagramDimensions: {width: 90, depth: 9000, height: null}}
  const parsed = parseClassification(good, 2)
  assert.deepEqual(parsed.kinds.map(k => k.kind), ['product', 'diagram'])
  assert.equal(parsed.kinds[1].reason, 'Plano b')
  assert.deepEqual(parsed.diagramDimensions, {width: 90, depth: null, height: null})
  assert.throws(() => parseClassification({...good, images: good.images.slice(1)}, 2))
  assert.throws(() => parseClassification({...good, images: [good.images[0], {...good.images[0]}]}, 2))
  assert.throws(() => parseClassification({...good, images: [good.images[0], {...good.images[1], kind: 'banner'}]}, 2))
})

const gallery = {
  'https://cdn.test/producto.jpg': product, 'https://cdn.test/ambiente.jpg': scene,
  'https://cdn.test/plano.jpg': diagram, 'https://cdn.test/color.jpg': swatch, 'https://cdn.test/chica.jpg': small,
}
const download = async url => {
  if (!gallery[url]) throw Object.assign(new Error('La imagen está en un servidor no permitido.'), {status: 400})
  return {body: await gallery[url]()}
}

test('sin clave usa la heurística y ordena primero el producto aislado', async () => {
  const urls = ['https://cdn.test/ambiente.jpg', ...Object.keys(gallery).filter(u => !u.includes('ambiente')), 'https://otro.test/x.jpg']
  const result = await selectImages(urls, {download, env: {}})
  assert.equal(result.method, 'heuristic')
  assert.deepEqual(result.useful.map(i => i.url), ['https://cdn.test/producto.jpg', 'https://cdn.test/ambiente.jpg'])
  assert.ok(result.useful.every(i => Buffer.isBuffer(i.preview)))
  const reasons = Object.fromEntries(result.discarded.map(i => [i.url, i.label]))
  assert.equal(reasons['https://cdn.test/plano.jpg'], 'Plano o dibujo con medidas')
  assert.equal(reasons['https://cdn.test/color.jpg'], 'Detalle, textura o color')
  assert.equal(reasons['https://cdn.test/chica.jpg'], 'Imagen pequeña')
  assert.match(result.discarded.find(i => i.url.startsWith('https://otro')).reason, /no permitido/)
})

test('con clave decide el modelo de visión y lee el plano', async () => {
  const urls = ['https://cdn.test/plano.jpg', 'https://cdn.test/producto.jpg', 'https://cdn.test/ambiente.jpg']
  let sent
  const fetch = async (url, options) => {
    sent = JSON.parse(options.body)
    return Response.json({output: [{type: 'message', content: [{type: 'output_text', text: JSON.stringify({
      images: [{index: 0, kind: 'diagram', wholeProduct: false, reason: 'Plano con cotas'},
        {index: 1, kind: 'product', wholeProduct: true, reason: 'Sillón completo'},
        {index: 2, kind: 'lifestyle', wholeProduct: false, reason: 'Se ve solo una esquina'}],
      diagramDimensions: {width: 120, depth: 60, height: 75}})}]}]})
  }
  const result = await selectImages(urls, {download, env: {OPENAI_API_KEY: 'x'}, fetch, title: 'Sillón'})
  assert.equal(result.method, 'vision')
  assert.equal(sent.input[0].content.filter(part => part.type === 'input_image').length, 3)
  assert.deepEqual(result.useful.map(i => i.url), ['https://cdn.test/producto.jpg'])
  assert.deepEqual(result.discarded.map(i => i.reason), ['Plano con cotas', 'Se ve solo una esquina'])
  assert.deepEqual(result.diagramDimensions, {width: 120, depth: 60, height: 75})
})

test('si el modelo falla vuelve a la heurística con una nota', async () => {
  const fetch = async () => new Response('{}', {status: 500})
  const result = await selectImages(['https://cdn.test/producto.jpg'], {download, env: {OPENAI_API_KEY: 'x'}, fetch})
  assert.equal(result.method, 'heuristic')
  assert.match(result.note, /clasificación aproximada/)
  assert.equal(result.useful.length, 1)
})
