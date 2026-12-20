import assert from 'node:assert/strict'
import test from 'node:test'
import sharp from 'sharp'
import {CFG, isolationScore, rankImages, selectBest} from '../features/listing/select.mjs'

const svg = (body, width = 600, height = 600, background = '#fff') => sharp(Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="${background}"/>${body}</svg>`)).jpeg().toBuffer()

// Producto completo sobre blanco, como una foto de estudio.
const isolated = (width, height) => svg(`<rect x="${width * .25}" y="${height * .25}" width="${width * .5}" height="${height * .5}" fill="#7a4524"/>`, width, height)
// El objeto atraviesa el encuadre de lado a lado.
const cropped = () => svg('<rect x="0" y="150" width="600" height="300" fill="#7a4524"/>')
// Dos objetos separados del mismo tamaño.
const pair = () => svg('<rect x="60" y="200" width="200" height="200" fill="#7a4524"/><rect x="340" y="200" width="200" height="200" fill="#2d4f7a"/>')
// Ambiente: franjas de colores que llenan la imagen.
const room = () => svg([...Array(12)].map((_, i) =>
  `<rect x="${i * 50}" y="0" width="50" height="600" fill="${['#a3836b', '#3e5c4a', '#d9c7a1', '#5a3e2b'][i % 4]}"/>`).join('') +
  '<rect x="0" y="420" width="600" height="180" fill="#6b4e3a"/>')

test('el producto aislado sobre blanco puntúa más que un recorte, dos objetos o un ambiente', async () => {
  const [solo, cut, two, scene] = await Promise.all([isolated(600, 600), cropped(), pair(), room()].map(async image => isolationScore(await image)))
  assert.ok(solo > .9, 'aislado ' + solo)
  assert.ok(solo > cut && solo > two && solo > scene, [solo, cut, two, scene].join(' '))
  assert.ok(scene < .5, 'ambiente ' + scene)
})

test('un fondo uniforme de color también cuenta como aislado, aunque no sea blanco', async () => {
  const gray = await isolationScore(await svg('<rect x="150" y="150" width="300" height="300" fill="#7a4524"/>', 600, 600, '#d8d8d8'))
  const scene = await isolationScore(await room())
  assert.ok(gray > scene + .2, [gray, scene].join(' '))
})

test('acepta imágenes en escala de grises, con transparencia y una imagen vacía', async () => {
  const grayscale = await sharp(await isolated(500, 500)).grayscale().jpeg().toBuffer()
  assert.ok(await isolationScore(grayscale) > .9)
  const transparent = await sharp({create: {width: 400, height: 400, channels: 4, background: {r: 0, g: 0, b: 0, alpha: 0}}})
    .composite([{input: await isolated(200, 200), left: 100, top: 100}]).png().toBuffer()
  assert.ok(await isolationScore(transparent) > .5)
  assert.equal(await isolationScore(await svg('')), 0)
})

test('ordena de mayor a menor y, en un empate, prefiere la de mayor resolución', async () => {
  const entries = [
    {url: 'https://cdn.test/ambiente.jpg', preview: await room(), width: 1600, height: 1600},
    {url: 'https://cdn.test/chica.jpg', preview: await isolated(600, 600), width: 600, height: 600},
    {url: 'https://cdn.test/grande.jpg', preview: await isolated(600, 600), width: 1200, height: 1200},
  ]
  const result = await rankImages(entries)
  assert.equal(result.url, 'https://cdn.test/grande.jpg')
  assert.deepEqual(result.ranking.map(entry => entry.url).at(-1), 'https://cdn.test/ambiente.jpg')
  assert.ok(result.ranking.every((entry, i) => !i || result.ranking[i - 1].score >= entry.score))

  // El gancho de desempate decide entre las empatadas y nada más.
  let seen
  const chosen = await rankImages(entries, {tieBreaker: async candidates => {
    seen = candidates.map(entry => entry.url)
    return 'https://cdn.test/chica.jpg'
  }})
  assert.equal(chosen.url, 'https://cdn.test/chica.jpg')
  assert.deepEqual(seen.sort(), ['https://cdn.test/chica.jpg', 'https://cdn.test/grande.jpg'])

  // Una diferencia mayor que tieGap no es empate: no se consulta el gancho.
  const clear = await rankImages([entries[0], entries[2]], {tieBreaker: () => assert.fail('no hay empate')})
  assert.equal(clear.url, 'https://cdn.test/grande.jpg')
  assert.ok(CFG.tieGap > 0)
})

test('selectBest descarga en paralelo e ignora fallas y archivos que no son imágenes', async () => {
  const files = {
    'https://cdn.test/a.jpg': await room(),
    'https://cdn.test/b.jpg': await isolated(800, 600),
    'https://cdn.test/texto.jpg': Buffer.from('<html>no</html>'),
  }
  const asked = []
  const download = async (url, options) => {
    asked.push({url, kind: options.kind, timeout: options.timeout})
    if (!files[url]) throw new Error('no permitido')
    return {body: files[url]}
  }
  const result = await selectBest([...Object.keys(files), 'https://otro.test/x.jpg'], {download})
  assert.equal(result.url, 'https://cdn.test/b.jpg')
  assert.deepEqual(result.ranking.map(entry => entry.url).sort(), ['https://cdn.test/a.jpg', 'https://cdn.test/b.jpg'])
  assert.deepEqual(result.ranking.find(entry => entry.url.endsWith('b.jpg')).width, 800)
  assert.ok(asked.every(call => call.kind === 'image' && call.timeout === 8000))
  assert.deepEqual(await selectBest([], {download}), {url: null, score: 0, ranking: []})
})

test('sin descarga inyectada usa la lista cerrada del lector y no sale a un host ajeno', async () => {
  const result = await selectBest(['https://127.0.0.1/x.jpg', 'http://cdn.test/a.jpg'])
  assert.deepEqual(result, {url: null, score: 0, ranking: []})
})
