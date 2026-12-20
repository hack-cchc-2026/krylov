import assert from 'node:assert/strict'
import {Readable} from 'node:stream'
import test from 'node:test'
import sharp from 'sharp'
import {handle as items} from '../features/items/http.js'
import {handle} from '../features/listing/http.js'

const page = 'https://www.ikea.com/cl/es/p/mesa-lisabo/'
const studio = 'https://www.ikea.com/cl/es/images/products/lisabo-estudio.jpg'
const scene = 'https://www.ikea.com/cl/es/images/products/lisabo-ambiente.jpg'
const html = `<html><head><script type="application/ld+json">${JSON.stringify({
  '@type': 'Product', name: 'LISABO Mesa', sku: '704.426.48', width: '140 cm', depth: '78 cm', height: '74 cm',
  image: [{contentUrl: scene}, {contentUrl: studio}],
})}</script></head><body></body></html>`
const picture = body => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800">${body}</svg>`)).jpeg().toBuffer()
const files = {
  [studio]: await picture('<rect width="100%" height="100%" fill="#fff"/><rect x="160" y="260" width="480" height="40" fill="#b07a4a"/>' +
    '<rect x="180" y="300" width="30" height="300" fill="#b07a4a"/><rect x="590" y="300" width="30" height="300" fill="#b07a4a"/>'),
  [scene]: await picture([...Array(8)].map((_, i) => `<rect x="${i * 100}" width="100" height="800" fill="${i % 2 ? '#56705f' : '#cdb894'}"/>`).join('') +
    '<rect x="100" y="380" width="600" height="60" fill="#7a4e2c"/>'),
}

function setup(actor = {role: 'staff', orgId: 'local'}) {
  const calls = []
  const fetch = async url => {
    calls.push(url)
    if (url === page) return new Response(html, {headers: {'content-type': 'text/html'}})
    if (files[url]) return new Response(files[url], {headers: {'content-type': 'image/jpeg'}})
    return new Response('no', {status: 404})
  }
  async function call(method, path, body) {
    const req = Readable.from(body === undefined ? [] : [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))])
    req.method = method
    req.headers = {'content-type': 'application/json'}
    const res = {headers: null, body: null, writeHead(status, headers) {
      this.status = status
      this.headers = headers
      return this
    }, end(data) { this.body = data }}
    await handle({req, res, path, saleId: 'VISIT604', actor, fetch,
      json: (target, data, status = 200) => Object.assign(target, {status, body: data})})
    return res
  }
  return {call, calls}
}

test('solo el equipo de la inmobiliaria con la visita abierta puede leer fichas', async () => {
  for (const actor of [null, {role: 'buyer', orgId: 'local'}, {role: 'staff'}]) {
    const {call, calls} = setup(actor)
    assert.equal((await call('POST', '/listing', {url: page})).status, 403)
    assert.equal(calls.length, 0)
  }
})

test('lee la ficha, elige la foto aislada y sirve las vistas previas desde HABITA', async t => {
  t.mock.method(console, 'info', () => {})
  const {call, calls} = setup()
  const {status, body} = await call('POST', '/listing', {url: page})
  assert.equal(status, 200)
  assert.equal(body.store, 'IKEA Chile')
  assert.deepEqual(Object.fromEntries(Object.entries(body.dimensions).map(([axis, d]) => [axis, d.value])),
    {width: 140, depth: 78, height: 74})
  assert.equal(body.images.best.url, studio)
  assert.equal(body.images.useful[0].url, studio)
  for (const image of body.images.useful) {
    assert.match(image.image, /^listing\/image\/[0-9a-f-]{36}$/)
    assert.equal(image.preview, undefined)
  }
  const served = await call('GET', '/' + body.images.useful[0].image)
  assert.equal(served.status, 200)
  assert.equal(served.headers['Content-Type'], 'image/jpeg')
  assert.equal((await sharp(served.body).metadata()).format, 'jpeg')

  // La misma ficha se responde desde la caché, sin volver a la tienda.
  const before = calls.length
  assert.equal((await call('POST', '/listing', {url: page})).status, 200)
  assert.equal(calls.length, before)
})

test('rechaza métodos, rutas, cuerpos y tiendas no válidos con mensajes para la persona', async () => {
  const {call, calls} = setup()
  assert.equal((await call('GET', '/listing')).status, 405)
  assert.equal((await call('GET', '/listing/image/00000000-0000-0000-0000-000000000000')).status, 404)
  assert.equal((await call('GET', '/listing/image/../../etc')).status, 404)
  assert.equal((await call('POST', '/listing', 'no es json')).status, 400)
  assert.equal((await call('POST', '/listing', {url: page, extra: 1})).status, 400)
  assert.equal((await call('POST', '/listing', {url: 'x'.repeat(5000)})).status, 413)
  const foreign = await call('POST', '/listing', {url: 'https://127.0.0.1/producto'})
  assert.equal(foreign.status, 400)
  assert.match(foreign.body.error, /solo se leen fichas/)
  assert.equal(calls.length, 0)
})

test('la ruta de muebles despacha las fichas al lector y el resto a la foto', async () => {
  const req = Readable.from([])
  req.method = 'GET'
  req.headers = {}
  const replies = []
  const json = (res, body, status) => replies.push({status, body})
  await items({req, res: {}, path: '/listing', saleId: 'VISIT604', actor: {role: 'staff', orgId: 'local'}, json})
  assert.deepEqual(replies.pop(), {status: 405, body: {error: 'Solicitud no válida.'}})
})
