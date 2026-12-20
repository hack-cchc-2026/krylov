import test from 'node:test'
import assert from 'node:assert/strict'
import { rm } from 'node:fs/promises'
import { showcase } from '../features/host/showcase.js'
import { createPortfolio } from '../property/index.js'
import { createSales } from '../property/sales.js'
import { createMarketStore } from '../market/store.js'
import { interpret } from '../agent/index.js'
import { visitCommands } from '../public/host/commands.js'
import { estimateCatalog } from '../public/host/estimate.js'

test('Arrayán 604 ajusta el presupuesto sin perder camas, escritorio ni unidades', async t => {
  // Reproducir la visita con el plano y los precios de referencia del repositorio.
  t.mock.timers.enable({apis:['Date'], now:Date.parse('2026-12-20T12:00:00Z')})
  const network = t.mock.method(globalThis, 'fetch', () => assert.fail('Consulta externa'))
  const {dataDir, cover:{tour}} = await showcase()
  t.after(() => rm(dataDir, {recursive:true, force:true}))
  const portfolio = createPortfolio(dataDir)
  const store = createMarketStore(dataDir, undefined, undefined, portfolio.get, createSales(dataDir, portfolio))
  const preview = patch => store.preview(tour, patch)
  const initial = store.get(tour)
  const brief = 'Trabajo desde casa, estilo Natural, hasta 2,5 millones. Conserva la cama.'
  const {patch} = await interpret(brief, initial, 'local', preview)
  const before = await store.act(tour, {type:'configure', version:initial.version, patch})
  assert.equal(before.unit.label, 'Arrayán 604')
  assert.equal(before.unit.area, 65)
  assert.equal(before.settings.style, 'natural')
  assert.equal(before.settings.budget, 2_500_000)
  assert.ok(before.settings.locks.includes('bed'))
  assert.equal(before.quote.lines.filter(line => line.kind === 'bed').length, 2)
  assert.ok(before.quote.lines.some(line => line.kind === 'desk'))
  assert.equal(before.quote.total, 2_394_830)

  const [command] = visitCommands('Ajusta el presupuesto a 2000000')
  const {draft} = await estimateCatalog({budget:command.args.budgetClp}, preview)
  assert.equal(draft.settings.budget, 2_000_000)
  assert.ok(draft.quote.feasible)
  assert.equal(draft.quote.total, 1_990_830)
  assert.equal(store.get(tour).quote.total, before.quote.total, 'El borrador no modifica la propuesta guardada')
  const unchanged = quote => quote.lines.filter(line => !['sofa', 'chair'].includes(line.kind))
  assert.deepEqual(unchanged(draft.quote), unchanged(before.quote))
  for (const [quote, sofa, chairs] of [[before.quote, 499_990, 119_980], [draft.quote, 189_990, 25_980]]) {
    assert.equal(quote.units, 17)
    assert.equal(quote.lines.find(line => line.kind === 'sofa').subtotal, sofa)
    const pair = quote.lines.find(line => line.kind === 'chair')
    assert.equal(pair.qty, 2)
    assert.equal(pair.subtotal, chairs)
  }
  assert.equal(network.mock.callCount(), 0)
  const clp = n => '$' + n.toLocaleString('es-CL')
  t.diagnostic(`${draft.quote.units} unidades · ${clp(before.quote.total)} → ${clp(draft.quote.total)} · ${clp(before.quote.total - draft.quote.total)} menos en productos`)
})
