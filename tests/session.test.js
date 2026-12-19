import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'

let server, root
const http = globalThis.fetch
before(async () => {
  process.env.HABITA_ENSAYO = '1'
  process.env.HABITA_DATA = mkdtempSync(join(tmpdir(), 'habita-http-'))
  process.env.PORT = '0'
  process.env.OPENAI_API_KEY = 'simulacion'
  const app = await import('../server.js')
  server = app.server
  if (!server.listening) await once(server, 'listening')
  root = 'http://127.0.0.1:' + server.address().port
})
after(() => {
  globalThis.fetch = http
  server.closeAllConnections()
  server.close()
})
const read = (id) => http(root + '/api/' + id).then((res) => res.json())
const send = (id, data) =>
  http(root + '/api/' + id, {
    method: 'POST',
    headers: { Origin: root, 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })

test('un evento descarta la respuesta del agente mientras consulta una herramienta', async () => {
  const gate = Promise.withResolvers()
  const pending = Promise.withResolvers()
  globalThis.fetch = async () => {
    pending.resolve()
    await gate.promise
    return new Response(null, { status: 503 })
  }
  const id = 'LATECALL'
  const initial = await read(id)
  const answer = send(id, { version: initial.version, type: 'interpret', mode: 'ai', text: 'Quiero ahorrar' })
  await pending.promise
  const changed = await send(id, { type: 'stock', sku: 'BED-1', stock: 0 })
  assert.equal(changed.status, 200)
  gate.resolve()
  assert.equal((await answer).status, 409)
  const fresh = await read(id)
  assert.deepEqual(fresh.settings, initial.settings)
  assert.equal(fresh.stock['BED-1'], 0)
  assert.equal(fresh.approved, null)
})

test('confirmaciones HTTP concurrentes consumen una sola vez y no hay pedidos parciales', async () => {
  const id = 'CHECKOUT'
  const empty = await read(id)
  assert.equal((await send(id, { type: 'approve', version: empty.version })).status, 409)
  const initial = await send(id, { type: 'configure', version: empty.version, patch: {} }).then(r => r.json())
  const confirm = () => send(id, { type: 'approve', version: initial.version }).then((res) => res.json())
  const receipts = await Promise.all([confirm(), confirm(), confirm()])
  const final = await read(id)
  assert.deepEqual(receipts, [final, final, final])
  assert.equal(final.approved.orders.length, final.quote.schedule.length)
  for (const { sku, qty } of initial.quote.lines) assert.equal(initial.stock[sku] - final.stock[sku], qty)
  assert.equal((await send(id, { type: 'stock', sku: 'BED-1', stock: 0 })).status, 409)
})

test('dos correcciones sobre la misma vista previa conservan requisitos antes de aplicar', async () => {
  const id = 'PENDING'
  const initial = await read(id)
  const plan = await send(id, {
    type: 'interpret',
    text: 'Puedo gastar 30 mil más',
    mode: 'local',
    pending: { work: true, budget: 3100000, locks: ['bed'] },
    version: initial.version,
  }).then((res) => res.json())
  assert.deepEqual(plan.patch, { work: true, budget: 3130000, locks: ['bed'], choices: {} })
  assert.deepEqual(await read(id), initial)
})

test('probar una combinación calcula precio y escena sin reservar ni modificar el borrador', async () => {
  const id = 'MUESTRAS'
  const base = await read(id)
  const patch = { choices: { sofa: 'SOFA-2' }, work: true }
  const request = { type: 'preview', patch, version: base.version }
  const preview = await send(id, request).then(res => res.json())
  assert.equal(preview.quote.total, 2985000)
  assert.equal(preview.placements.length, 14)
  assert.equal(preview.settings.choices.sofa, 'SOFA-2')
  assert.deepEqual(await read(id), base)
  await send(id, { type: 'stock', sku: 'SOFA-2', stock: 0 })
  assert.equal((await send(id, request)).status, 409)
  const next = await read(id)
  const updated = await send(id, { ...request, version: next.version }).then(res => res.json())
  assert.equal(updated.quote.feasible, false)
  assert.deepEqual(await read(id), next)
})
