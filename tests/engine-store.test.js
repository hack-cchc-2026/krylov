import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createStore } from '../engine/index.js'
import { inspectSpace, limits } from '../engine/space.js'
import { catalog, placements, bySku, defaults } from '../engine/catalog.js'
import { dayAfter } from '../engine/calendar.js'

const day = '2026-12-15'
function example(clock = () => day) {
  const dir = mkdtempSync(join(tmpdir(), 'habita-engine-'))
  const restart = () => createStore(dir, clock)
  const store = restart()
  const id = 'ensayo'
  const get = () => store.get(id)
  const preview = patch => store.preview(id, patch)
  const act = (type, data = {}) => store.act(id, { type, ...data })
  const change = patch => act('configure', { version: get().version, patch })
  const stock = (sku, stock = 0) => act('stock', { sku, stock })
  const approve = version => act('approve', { version })
  return { id, store, restart, get, preview, act, change, stock, approve }
}

test('eventos del proveedor y simulaciones no configuran ni autorizan una unidad vacía', () => {
  const { get, preview, change, stock, act, approve, restart, id } = example()
  assert.equal(get().configured, false)
  assert.throws(() => approve(get().version), { status: 409 })
  preview({ work: true })
  stock('SOFA-1')
  act('delay', { delay: 1 })
  const fresh = restart().get(id)
  assert.equal(fresh.configured, false)
  assert.equal(fresh.settings.work, false)
  assert.equal(fresh.canUndo, false)
  assert.throws(() => approve(fresh.version), { status: 409 })
  assert.equal(change({ choices: { sofa: 'SOFA-2' } }).configured, true)
  assert.equal(act('undo', { version: get().version }).configured, true)
  assert.equal(get().stock['SOFA-1'], 0)
})

test('la herramienta no puede cambiar una pieza protegida ni retirar el puesto bloqueado', () => {
  const { change, stock, get, preview } = example()
  change({ work: true, locks: ['desk', 'bed'] })
  const blocked = stock('BED-1')
  assert.throws(() => change({ work: false }), /Libera/)
  assert.throws(() => preview({ work: false, locks: [] }), /Libera/)
  assert.throws(() => preview({ choices: { bed: 'BED-2' }, locks: [] }), /protegida/)
  assert.deepEqual(get(), blocked)
  change({ locks: ['bed'] })
  const accepted = change({ work: false, choices: { bed: 'BED-2' } })
  assert.equal(accepted.quote.feasible, true)
  assert.deepEqual(accepted.settings.locks, ['bed'])
  assert.equal(accepted.quote.lines.some(line => line.kind === 'desk'), false)
})

test('una ubicación por instancia y dos unidades por cada par de sillas y veladores', () => {
  const { get, change, stock } = example()
  const initial = get()
  assert.equal(initial.quote.total, 2731000)
  assert.equal(initial.quote.feasible, true)
  assert.equal(initial.placements.length, 12)
  assert.equal(initial.quote.lines.find(p => p.kind === 'night').qty, 2)
  assert.equal(initial.quote.lines.find(p => p.kind === 'chair').subtotal, 148000)
  const work = change({ work: true, locks: ['bed'] })
  assert.equal(work.placements.length, 14)
  assert.equal(work.quote.total, 2955000)
  assert.equal(stock('OFFICE-1').quote.feasible, false)
  const base = change({ work: false })
  assert.deepEqual(base.quote, initial.quote)
  assert.equal(base.stock['OFFICE-1'], 0)
  assert.deepEqual(base.settings.locks, ['bed'])
  assert.equal(stock('CHAIR-1', 1).quote.feasible, false)
})

test('cada referencia se comprueba girada en su zona, incluido el apoyo y las zonas de paso', () => {
  const { preview } = example()
  for (const item of catalog) {
    const { quote } = preview({ budget: 4000000, work: true, deadline: '2027-01-31', choices: { [item.kind]: item.sku } })
    assert.equal(quote.feasible, item.sku !== 'SOFA-4', item.sku)
  }
  const sofa = { item: bySku['SOFA-1'], place: placements.find(p => p.kind === 'sofa') }
  const moved = overrides => ({ item: sofa.item, place: { ...sofa.place, ...overrides } })
  assert.deepEqual(inspectSpace([sofa]), [])
  assert.match(inspectSpace([moved({ angle: 0 })]).join(' '), /ambiente/)
  assert.match(inspectSpace([sofa, moved({ x: 3.1 })]).join(' '), /cruza/)
  assert.match(inspectSpace([moved({ x: 0, z: -1.7 })]).join(), /acceso|apertura/)
  assert.match(inspectSpace([moved({ x: 0, z: 0 })]).join(), /circulación/)
  const coffee = { item: bySku['COFFEE-1'], place: { x: 1.36, z: 1, angle: -90 } }
  const rug = { item: bySku['RUG-1'], place: placements.find(p => p.kind === 'rug') }
  assert.match(inspectSpace([coffee, rug]).join(), /alfombra/)
  assert.match(inspectSpace([rug, { ...coffee, place: { x: 0.6, z: 1, angle: 90 } }]).join(), /alfombra/)
  assert.deepEqual(inspectSpace([moved({ angle: 270 })]), [])
  assert.match(inspectSpace([moved({ angle: 45 })]).join(), /ortogonal/)
  const washer = { item: bySku['WASHER-1'], place: placements.find(p => p.kind === 'washer') }
  assert.match(inspectSpace([{ ...washer, place: { ...washer.place, angle: 180 } }]).join(), /nicho/)
  assert.match(inspectSpace([{ ...washer, item: { ...washer.item, height: 87 } }]).join(), /altura/)
})

test('cada par de variantes compatibles conserva el paso, las holguras y el apoyo de la mesa', () => {
  const usable = catalog.filter(p => p.sku !== 'SOFA-4')
  for (const [index, a] of usable.entries()) {
    for (const b of usable.slice(index + 1)) {
      if (a.kind === b.kind) continue
      const choices = { ...defaults, [a.kind]: a.sku, [b.kind]: b.sku }
      const instances = placements.map(place => ({ place, item: bySku[choices[place.kind]] }))
      assert.deepEqual(inspectSpace(instances), [], a.sku + ' × ' + b.sku)
    }
  }
})

test('el comedor más grande deja 72 cm desde el tirador del horno hasta la mesa y las sillas', () => {
  const dining = placements.filter(p => ['dining', 'chair'].includes(p.kind))
  const instances = dining.map(place => {
    const [width, depth] = limits[place.kind]
    return { place, item: { ...bySku[defaults[place.kind]], width, depth } }
  })
  assert.equal(instances.length, 3)
  for (const { place, item } of instances) {
    const front = place.z * 100 - (place.kind === 'chair' ? item.width : item.depth) / 2
    assert.ok(front - (-204) >= 72)
  }
  assert.deepEqual(inspectSpace(instances), [])
  const table = instances.find(p => p.item.kind === 'dining')
  table.place = { ...table.place, z: table.place.z - 0.01 }
  assert.match(inspectSpace(instances).join(), /acceso a la cocina/)
})

test('la comparación incluye los despachos que desaparecen al retirar la última referencia de un proveedor', () => {
  const { change } = example()
  const setup = change({
    choices: { night: 'NIGHT-2', dining: 'DINING-2', chair: 'CHAIR-3', coffee: 'COFFEE-3' },
    deadline: '2027-01-31'
  })
  assert.equal(setup.quote.delivery, 75000)
  const option = setup.alternatives.console.find(p => p.sku === 'CONSOLE-3')
  const next = change({ choices: { console: option.sku } })
  assert.equal(next.quote.schedule.length, 2)
  assert.equal(next.quote.total, option.total)
  assert.equal(next.quote.delivery, 50000)
  assert.equal(next.quote.total - setup.quote.total, -44000 - 25000)
})

test('cada quiebre se resuelve sin tocar la selección de las demás categorías', () => {
  const { stock, change, get, act } = example()
  const choices = {}
  for (const kind of ['dining', 'sofa', 'bed']) {
    const sku = get().settings.choices[kind]
    const problem = stock(sku)
    assert.equal(problem.quote.feasible, false)
    const best = problem.alternatives[kind][0]
    assert.equal(best.feasible, true)
    const fixed = change({ choices: { [kind]: best.sku } })
    assert.equal(fixed.quote.total, best.total)
    assert.equal(fixed.quote.date, best.date)
    assert.equal(fixed.quote.feasible, true)
    assert.deepEqual(fixed.settings.choices, { ...problem.settings.choices, [kind]: best.sku })
    choices[kind] = best.sku
  }
  const undone = act('undo', { version: get().version })
  assert.equal(undone.settings.choices.bed, 'BED-1')
  assert.equal(undone.settings.choices.sofa, choices.sofa)
  assert.equal(undone.stock['BED-1'], 0)
  assert.equal(undone.quote.feasible, false)
})

test('sin opciones compatibles no se puede autorizar, aunque el comprador conserve la pieza', () => {
  const { change, stock, approve } = example()
  change({ locks: ['sofa'] })
  const conflict = stock('SOFA-1')
  assert.match(conflict.quote.reasons.join(), /conservar/)
  stock('SOFA-2')
  const blocked = stock('SOFA-3')
  assert.equal(blocked.alternatives.sofa.some(p => p.feasible), false)
  assert.equal(blocked.repair, null)
  assert.throws(() => approve(blocked.version), { status: 409 })
  const restored = stock('SOFA-2', 1)
  assert.equal(restored.settings.choices.sofa, 'SOFA-1')
  assert.throws(() => approve(restored.version), { status: 409 })
  const fixed = change({ choices: { sofa: 'SOFA-2' } })
  assert.equal(fixed.quote.feasible, true)
  assert.equal(fixed.approved, null)
})

test('si ninguna sustitución aislada sirve, hay que aceptar el ajuste conjunto para respetar el tope', () => {
  const { change, stock, get, act, approve } = example()
  const draft = change({ budget: 2731000, locks: ['sofa', 'bed'] })
  const blocked = stock('SOFA-1')
  assert.ok(blocked.alternatives.sofa.every(item => !item.feasible))
  assert.deepEqual(blocked.repair, {
    choices: { sofa: 'SOFA-2', coffee: 'COFFEE-3' }, total: 2724000, date: draft.quote.date
  })
  assert.deepEqual(get().settings, draft.settings)
  assert.throws(() => approve(blocked.version), { status: 409 })
  const accepted = change({ choices: blocked.repair.choices })
  assert.equal(accepted.quote.feasible, true)
  assert.equal(accepted.quote.total, blocked.repair.total)
  assert.equal(accepted.approved, null)
  assert.deepEqual(accepted.settings.locks, draft.settings.locks)
  const back = act('undo', { version: accepted.version })
  assert.deepEqual(back.settings, draft.settings)
  assert.deepEqual(back.stock, blocked.stock)
  assert.deepEqual(back.repair, blocked.repair)
})

test('dos quiebres simultáneos se resuelven en cualquier orden, sin cambiar el resto', () => {
  for (const pair of [['SOFA-1', 'BED-1'], ['BED-1', 'SOFA-1']]) {
    const { change, stock, approve } = example()
    const draft = change({ locks: ['bed', 'dining'] })
    assert.equal(stock(pair[0]).repair, null)
    const conflict = stock(pair[1])
    assert.deepEqual(conflict.repair.choices, { sofa: 'SOFA-2', bed: 'BED-2' })
    assert.throws(() => approve(conflict.version), { status: 409 })
    const fixed = change({ choices: conflict.repair.choices })
    assert.equal(fixed.quote.feasible, true)
    assert.equal(fixed.quote.total, 2821000)
    assert.equal(fixed.quote.date, '2026-12-18')
    assert.deepEqual(fixed.settings.choices, { ...draft.settings.choices, ...conflict.repair.choices })
    assert.equal(approve(fixed.version).approved.version, fixed.version)
  }
})

test('el ajuste por plazo contempla el calendario y respeta el bloqueo de un modelo con stock', () => {
  const { preview } = example()
  const patch = { choices: { bed: 'BED-3' } }
  const late = preview(patch)
  assert.equal(late.quote.feasible, false)
  assert.equal(late.quote.date, '2026-12-21')
  assert.deepEqual(late.repair.choices, { bed: 'BED-1' })
  assert.equal(late.repair.date, '2026-12-17')
  assert.equal(preview({ ...patch, locks: ['bed'] }).repair, null)
})

test('la rebaja es una sugerencia con el mínimo de cambios y respeta bloqueos y plazo', () => {
  const { get, preview, change, approve } = example()
  const first = get()
  const patch = { budget: 2700000, locks: ['dining', 'coffee'] }
  const trial = preview(patch)
  assert.deepEqual(get(), first)
  assert.equal(trial.quote.feasible, false)
  assert.equal(Object.keys(trial.savings.choices).length, 1)
  assert.equal(trial.savings.choices.dining, undefined)
  assert.equal(trial.savings.choices.coffee, undefined)
  const over = change(patch)
  assert.throws(() => approve(over.version), { status: 409 })
  const fitted = change({ choices: over.savings.choices })
  assert.equal(fitted.quote.total, trial.savings.total)
  assert.equal(fitted.quote.feasible, true)
  assert.equal(preview({ budget: 1000000 }).savings, null)
  assert.equal(preview({ deadline: day, budget: 1000000 }).savings, null)
})

test('las llaves, el fin de semana y la capacidad gobiernan el primer turno de montaje', () => {
  const { get, act, change } = example()
  const initial = get()
  assert.equal(initial.quote.date, '2026-12-17')
  assert.equal(initial.settings.deadline, '2026-12-18')
  const delayed = act('delay', { delay: 2 })
  assert.deepEqual(delayed.stock, initial.stock)
  assert.equal(delayed.quote.total, initial.quote.total)
  assert.equal(delayed.quote.date, '2026-12-21')
  assert.match(delayed.quote.driver, /cuadrilla.*lunes/)
  assert.equal(delayed.quote.feasible, false)
  act('delay', { delay: 0 })
  const later = change({ keys: '2026-12-19', deadline: '2026-12-21' })
  assert.equal(later.quote.date, '2026-12-21')
  assert.match(later.quote.driver, /Voltio 8.*llaves/)
  for (const stop of later.quote.schedule) {
    assert.ok(stop.date >= later.settings.keys)
    assert.ok(stop.install >= stop.date)
    assert.ok(stop.time.slice(-5) < '14:00')
  }
  assert.equal(dayAfter('2026-09-05', 1), '2026-09-06')
  assert.equal(dayAfter('2026-12-31', 1), '2027-01-01')
})

test('una versión vencida nunca autoriza y el reintento conserva cargos, órdenes y stock', () => {
  const { id, store, restart, get, stock, change, approve, act } = example()
  const initial = get()
  const pending = stock('SOFA-1')
  assert.throws(() => approve(initial.version), { status: 409 })
  assert.throws(() => approve(pending.version), { status: 409 })
  assert.throws(() => act('configure', { patch: { work: true }, version: initial.version }), { status: 409 })
  assert.equal(get().approved, null)
  assert.deepEqual(store.get('otra').stock, initial.stock)
  const updated = change({ choices: { sofa: 'SOFA-2' } })
  const receipt = approve(updated.version)
  const retry = approve(updated.version)
  assert.deepEqual(retry, receipt)
  assert.deepEqual(restart().act(id, { type: 'approve', version: updated.version }), receipt)
  assert.deepEqual(restart().get(id), receipt)
  assert.equal(receipt.approved.version, updated.version)
  assert.equal(receipt.approved.orders.length, 3)
  assert.equal(receipt.canUndo, false)
  const purchased = receipt.approved.orders.flatMap(order => order.lines)
  assert.deepEqual(new Set(purchased), new Set(receipt.quote.lines))
  assert.equal(purchased.length, receipt.quote.lines.length)
  let amount = 0
  for (const order of receipt.approved.orders) {
    amount += order.fee
    for (const { sku, qty, kind, subtotal } of order.lines) {
      const item = bySku[sku]
      assert.equal(item.supplier, order.supplier)
      assert.equal(qty, receipt.placements.filter(p => p.kind === kind).length)
      assert.equal(subtotal, qty * item.price)
      assert.equal(receipt.stock[sku], updated.stock[sku] - qty)
      amount += subtotal + item.assembly * qty
    }
  }
  assert.equal(amount, receipt.quote.total)
  assert.throws(() => change({ work: true }), { status: 409 })
  assert.throws(() => stock('SOFA-2'), { status: 409 })
})

test('un nuevo día invalida la revisión pendiente sin modificar una aprobación histórica', () => {
  let now = day
  const { id, store, get, change, approve } = example(() => now)
  const current = change({})
  store.get('vacia')
  const ready = store.act('cerrada', { type: 'configure', version: 1, patch: {} })
  const receipt = store.act('cerrada', { type: 'approve', version: ready.version })
  now = dayAfter(now, 1)
  assert.throws(() => approve(current.version), { status: 409 })
  assert.equal(get().version, current.version + 1)
  assert.equal(get().today, now)
  assert.equal(store.get('vacia').settings.keys, now)
  assert.equal(store.get('vacia').configured, false)
  assert.equal(change({ keys: day }).settings.keys, day)
  assert.deepEqual(store.get('cerrada'), receipt)
  assert.equal(get().id, id)
})

test('una tarifa nueva invalida el borrador aunque se reinicie el servidor el mismo día', () => {
  const { id, change, restart, approve, get } = example()
  const draft = change({})
  const item = bySku['SOFA-1']
  const price = item.price
  try {
    item.price += 1234
    assert.throws(() => restart().act(id, { type: 'approve', version: draft.version }), { status: 409 })
    const fresh = get()
    assert.equal(fresh.version, draft.version + 1)
    assert.equal(fresh.quote.total, draft.quote.total + 1234)
    assert.deepEqual(fresh.stock, draft.stock)
    const receipt = approve(fresh.version)
    item.price = price
    assert.deepEqual(restart().get(id), receipt)
  } finally {
    item.price = price
  }
})

test('rechaza campos económicos, autorizaciones inyectadas y entradas inválidas', () => {
  const { preview, store, stock, act, get } = example()
  const initial = get()
  for (const patch of [
    { budget: 0 }, { budget: 1.2 }, { work: 'sí' }, { approved: true }, { price: 1 },
    { stock: { 'SOFA-1': 20 } }, { choices: { sofa: 'BED-1' } }, { locks: ['other'] },
    { keys: '2026-12-14' }, { deadline: '2027-02-29' }, { choices: { sofa: ['SOFA-2'] } }
  ]) assert.throws(() => preview(patch), { status: 400 })
  assert.throws(() => store.get('../ensayo'), { status: 400 })
  assert.throws(() => stock('constructor'), { status: 400 })
  assert.throws(() => stock('BED-1', -1), { status: 400 })
  assert.throws(() => act('delay', { delay: -3 }), { status: 400 })
  assert.deepEqual(get(), initial)
})

test('un atraso parte del primer montaje disponible aunque el último despacho caiga sábado', () => {
  const { change, act } = example(() => '2026-12-16')
  const base = change({ choices: { bed: 'BED-2' }, deadline: '2026-12-23' })
  assert.equal(base.quote.schedule.at(-1).date, '2026-12-19')
  assert.equal(base.quote.date, '2026-12-21')
  assert.equal(act('delay', { delay: 1 }).quote.date, '2026-12-22')
})
