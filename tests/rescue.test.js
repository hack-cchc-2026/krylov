import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createStore } from '../engine/index.js'
import { calculate, compare } from '../engine/quote.js'
import { recommendations } from '../engine/savings.js'

const today = '2026-12-15'
const first = '2026-12-17'
const tight = 2731000

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'habita-rescue-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  return createStore(directory, () => today)
}

function start(store, id, patch = {}) {
  return store.act(id, { type: 'configure', version: 1, patch: { budget: tight, deadline: first, ...patch } })
}

const expected = [
  { choices: { sofa: 'SOFA-2', coffee: 'COFFEE-3' }, total: 2724000, date: first },
  { choices: { sofa: 'SOFA-2', dining: 'DINING-2' }, total: 2729000, date: first }
]

test('las dos alternativas del sofá se pueden elegir, revisar y autorizar por separado', t => {
  const store = fixture(t)
  for (const [index, plan] of expected.entries()) {
    const id = 'sofa' + index
    const initial = start(store, id, { deadline: '2026-12-18', locks: ['bed', 'sofa'] })
    const shortage = store.act(id, { type: 'stock', sku: 'SOFA-1', stock: 0 })
    const { version } = shortage
    assert.ok(shortage.alternatives.sofa.every(option => !option.feasible))
    // Las sillas Tinta costarían $2.725.000 pero aplazan el montaje al viernes.
    assert.deepEqual(shortage.repairs, expected)
    assert.deepEqual(shortage.repair, expected[0])
    assert.deepEqual(store.get(id).settings, initial.settings)
    assert.throws(() => store.act(id, { type: 'approve', version }), { status: 409 })
    const accepted = store.act(id, { type: 'repair', version, index })
    assert.equal(accepted.version, version + 1)
    assert.deepEqual(accepted.settings, {
      ...initial.settings, choices: { ...initial.settings.choices, ...plan.choices }
    })
    assert.equal(accepted.quote.feasible, true)
    assert.equal(accepted.quote.total, plan.total)
    assert.equal(accepted.quote.date, first)
    assert.deepEqual(accepted.stock, shortage.stock)
    assert.deepEqual(accepted.repairs, [])
    assert.equal(accepted.approved, null)
    const approve = { type: 'approve', version: accepted.version }
    const receipt = store.act(id, approve)
    assert.equal(receipt.approved.orders.length, 3)
    assert.deepEqual(store.act(id, approve), receipt)
    const ordered = receipt.approved.orders.flatMap(order => order.lines.map(line => line.sku))
    for (const sku of Object.values(plan.choices)) assert.ok(ordered.includes(sku))
    assert.ok(!ordered.includes('SOFA-1'))
    assert.throws(() => store.act(id, { type: 'repair', version: accepted.version, index }), { status: 409 })
  }
})

test('reposiciones, atrasos y cambios de stock invalidan el índice seleccionado sin aplicar otro plan', t => {
  const store = fixture(t)
  const id = 'stale'
  const stock = (sku, stock = 0) => store.act(id, { type: 'stock', sku, stock })
  const apply = (version, index = 0) => store.act(id, { type: 'repair', version, index })
  const empty = stock('SOFA-1')
  assert.throws(() => apply(empty.version), { status: 409 })
  const draft = store.act(id, { type: 'configure', version: empty.version,
    patch: { budget: tight, deadline: first } })
  assert.deepEqual(draft.repairs, expected)
  for (const value of [-1, 0.5, '0', 2, null]) {
    assert.throws(() => apply(draft.version, value), { status: 409 })
  }
  const changed = stock('COFFEE-3')
  assert.deepEqual(changed.repairs, [expected[1]])
  assert.throws(() => apply(draft.version), { status: 409 })
  assert.throws(() => apply(changed.version, 1), { status: 409 })
  assert.deepEqual(store.get(id), changed)
  const accepted = apply(changed.version)
  const undone = store.act(id, { type: 'undo', version: accepted.version })
  assert.deepEqual(undone.settings, draft.settings)
  assert.deepEqual(undone.repairs, changed.repairs)
  const delayed = store.act(id, { type: 'delay', delay: 2 })
  assert.deepEqual(delayed.repairs, [])
  assert.throws(() => apply(undone.version), { status: 409 })
  assert.throws(() => apply(delayed.version), { status: 409 })
  store.act(id, { type: 'delay', delay: 0 })
  const restored = stock('SOFA-1', 1)
  assert.deepEqual(restored.repairs, [])
  assert.equal(restored.quote.feasible, true)
  assert.throws(() => apply(restored.version), { status: 409 })
})

test('dos faltantes con una sola silla disponible requieren cuatro cambios y respetan los bloqueos', t => {
  const store = fixture(t)
  const id = 'double'
  start(store, id, { locks: ['sofa', 'coffee'] })
  store.act(id, { type: 'stock', sku: 'CHAIR-1', stock: 1 })
  const blocked = store.act(id, { type: 'stock', sku: 'SOFA-1', stock: 0 })
  assert.deepEqual(blocked.repairs, [])
  assert.throws(() => store.act(id, { type: 'approve', version: blocked.version }), { status: 409 })
  const open = store.act(id, { type: 'configure', version: blocked.version, patch: { locks: ['sofa'] } })
  assert.deepEqual(open.repairs, [{
    choices: { chair: 'CHAIR-2', sofa: 'SOFA-2', coffee: 'COFFEE-3', dining: 'DINING-2' },
    total: 2722000, date: first
  }])
  const fixed = store.act(id, { type: 'repair', version: open.version, index: 0 })
  assert.deepEqual(fixed.settings.locks, ['sofa'])
  assert.equal(fixed.quote.lines.find(l => l.sku === 'CHAIR-2').qty, 2)
  assert.equal(fixed.quote.feasible, true)
  assert.equal(fixed.approved, null)
})

test('cambiar las doce categorías se bloquea por un peso o un día y conserva las catorce unidades', t => {
  const store = fixture(t)
  const id = 'floor'
  const budget = 2551000
  const deadline = '2026-12-21'
  start(store, id, { work: true, budget: budget - 1, deadline })
  const short = store.act(id, { type: 'stock', sku: 'SOFA-1', stock: 0 })
  assert.deepEqual(short.repairs, [])
  assert.equal(short.later, null)
  assert.throws(() => store.act(id, { type: 'repair', version: short.version, index: 0 }), { status: 409 })
  const early = store.act(id, { type: 'configure', version: short.version,
    patch: { budget, deadline: '2026-12-20' } })
  assert.deepEqual(early.repairs, [])
  assert.equal(early.later.date, deadline)
  assert.equal(early.later.total, budget)
  const exact = store.act(id, { type: 'configure', version: early.version, patch: { deadline } })
  assert.equal(exact.repairs.length, 1)
  assert.equal(Object.keys(exact.repair.choices).length, 12)
  const accepted = store.act(id, { type: 'repair', version: exact.version, index: 0 })
  assert.equal(accepted.quote.date, deadline)
  assert.equal(accepted.quote.total, budget)
  const receipt = store.act(id, { type: 'approve', version: accepted.version })
  const { orders } = receipt.approved
  assert.equal(orders.flatMap(o => o.lines).reduce((sum, line) => sum + line.qty, 0), 14)
  let total = 0
  for (const order of orders) {
    total += order.fee
    for (const line of order.lines) {
      const product = receipt.catalog.find(p => p.sku === line.sku)
      total += (product.price + product.assembly) * line.qty
    }
  }
  assert.equal(total, budget)
})

test('cama, rack y lavadora recuperan la venta al día siguiente sin aplicar cambios por adelantado', t => {
  const store = fixture(t)
  const deadline = '2026-12-18'
  for (const [sku, budget, choices, total] of [
    ['BED-1', tight, { bed: 'BED-2', chair: 'CHAIR-3', coffee: 'COFFEE-3' }, 2718000],
    ['CONSOLE-1', tight, { console: 'CONSOLE-2', coffee: 'COFFEE-3' }, 2717000],
    ['WASHER-1', tight, { washer: 'WASHER-2' }, 2701000],
    ['BED-1', 3000000, { bed: 'BED-2' }, 2791000],
    ['CONSOLE-1', 3000000, { console: 'CONSOLE-2' }, 2754000],
    ['WASHER-1', 3000000, { washer: 'WASHER-2' }, 2701000]
  ]) {
    const id = sku + '-' + budget
    const base = start(store, id, { budget })
    const blocked = store.act(id, { type: 'stock', sku, stock: 0 })
    assert.deepEqual(blocked.later, { choices, total, date: deadline })
    assert.deepEqual(blocked.repairs, [])
    assert.deepEqual(store.get(id).settings, base.settings)
    assert.throws(() => store.act(id, { type: 'repair', version: blocked.version, index: 0 }), { status: 409 })
    const revised = store.act(id, { type: 'configure', version: blocked.version, patch: { deadline } })
    assert.deepEqual(revised.settings, { ...base.settings, deadline })
    assert.equal(revised.later, null)
    assert.equal(revised.quote.feasible, false)
    assert.throws(() => store.act(id, { type: 'approve', version: revised.version }), { status: 409 })
    if (revised.repair) assert.deepEqual(revised.repair, blocked.later)
    else {
      const [kind] = Object.keys(choices)
      assert.equal(revised.alternatives[kind].find(item => item.feasible).sku, choices[kind])
    }
    const apply = revised.repair ? { type: 'repair', index: 0 } : { type: 'configure', patch: { choices } }
    const fixed = store.act(id, { ...apply, version: revised.version })
    assert.equal(fixed.quote.feasible, true)
    assert.equal(fixed.quote.date, deadline)
    assert.equal(fixed.quote.total, total)
    assert.equal(fixed.approved, null)
    assert.equal(fixed.later, null)
    assert.deepEqual(fixed.stock, blocked.stock)
  }
})

test('el nuevo plazo requiere stock y espacio, respeta los bloqueos y salta turnos sin capacidad', t => {
  const store = fixture(t)
  const id = 'later'
  const stock = (sku, stock = 0) => store.act(id, { type: 'stock', sku, stock })
  const draft = start(store, id, { locks: ['coffee', 'dining', 'chair', 'night', 'rug', 'washer'] })
  assert.equal(draft.later, null)
  const shortage = stock('BED-1')
  // La cama Bosque del viernes supera el tope con las piezas de ahorro bloqueadas.
  assert.deepEqual(shortage.later, { choices: { bed: 'BED-3' }, total: 2672000, date: '2026-12-21' })
  assert.deepEqual(stock('BED-3').later, {
    choices: { bed: 'BED-2', fridge: 'FRIDGE-3' }, total: tight, date: '2026-12-21'
  })
  assert.equal(stock('BED-2').later, null)
  stock('BED-1', 1)
  stock('SOFA-2')
  stock('SOFA-3')
  assert.equal(stock('SOFA-1').later, null) // Solo queda Niebla, demasiado ancho.
  stock('SOFA-1', 1)
  const delayed = store.act(id, { type: 'delay', delay: 2 })
  assert.equal(delayed.later, null) // El retraso por sí solo no requiere buscar sustitutos.
  const weekend = stock('WASHER-1')
  assert.deepEqual(weekend.later, { choices: { washer: 'WASHER-2' }, total: 2701000, date: '2026-12-21' })
  const multiple = stock('RUG-1')
  assert.deepEqual(multiple.later, {
    choices: { washer: 'WASHER-2', rug: 'RUG-2' }, total: 2689000, date: '2026-12-21'
  })
  assert.equal(stock('RUG-2').later, null)
})

// Agotar referencias de la base una o dos a la vez. No se agotan los reemplazos.
function measure(base, skus) {
  const stock = { ...base.stock }
  for (const sku of skus) stock[sku] = 0
  const state = { ...base, stock }
  const quote = calculate(state)
  const alternatives = compare(state, quote)
  const { repairs } = recommendations(state, quote, alternatives)
  const direct = quote.lines.flatMap(({ kind }) =>
    alternatives[kind].filter(option => option.feasible).map(option => ({
      ...option, choices: { [kind]: option.sku }
    })))
  assert.ok(repairs.length <= 2)
  assert.ok(!direct.length || !repairs.length)
  const plans = [...direct, ...repairs]
  for (const plan of plans) {
    const check = calculate(state, { ...state.settings.choices, ...plan.choices })
    assert.ok(check.feasible, skus.join(' + '))
    assert.equal(check.total, plan.total)
    assert.equal(check.date, plan.date)
    assert.ok(check.total <= state.settings.budget && check.date <= state.settings.deadline)
  }
  return plans.length ? Object.keys(plans[0].choices).length : 0
}

test('cobertura de las diez categorías con dos topes y dos fechas de entrega', t => {
  const store = fixture(t)
  for (const budget of [tight, 3000000]) {
    for (const deadline of [first, '2026-12-18']) {
      const state = start(store, budget + '-' + deadline, { budget, deadline })
      assert.equal(state.quote.date, first)
      const counts = Object.fromEntries(state.quote.lines.map(({ sku, kind }) => [kind, measure(state, [sku])]))
      t.diagnostic(`${budget} CLP · ${deadline} · cambios mínimos (0 sin solución) ${JSON.stringify(counts)}`)
      const constrained = deadline === first
      const exact = budget === tight
      assert.deepEqual(counts, {
        sofa: exact ? 2 : 1, bed: constrained ? 0 : exact ? 3 : 1, night: 1, dining: 1,
        chair: constrained && exact ? 2 : 1, console: constrained ? 0 : exact ? 2 : 1,
        coffee: 1, rug: 1, fridge: exact ? 3 : 1, washer: constrained ? 0 : 1
      })
    }
  }
})

test('cobertura de los 45 pares de quiebres en la primera fecha, para cada tope', t => {
  const store = fixture(t)
  for (const budget of [tight, 3000000]) {
    const state = start(store, String(budget), { budget })
    const { lines } = state.quote
    const histogram = {}
    for (const [i, a] of lines.entries()) {
      for (const b of lines.slice(i + 1)) {
        const count = measure(state, [a.sku, b.sku])
        histogram[count] = (histogram[count] ?? 0) + 1
      }
    }
    t.diagnostic(`${budget} CLP · pares por número de cambios (0 sin solución) ${JSON.stringify(histogram)}`)
    assert.deepEqual(histogram, budget === tight ? { 0: 24, 2: 10, 3: 8, 4: 3 } : { 0: 24, 2: 21 })
  }
})

// Control independiente de la poda. Cotizar todas las combinaciones de la planta
// base una vez y filtrar ese universo con cada escenario de stock y restricciones.
test('la búsqueda coincide con la enumeración exhaustiva en 500 escenarios reproducibles', t => {
  const base = start(fixture(t), 'all', { budget: 5000000, deadline: '2026-12-30' })
  const kinds = base.quote.lines.map(line => line.kind)
  const original = base.settings.choices
  const plans = []
  let examined = 0
  function enumerate(choices, index) {
    if (index === kinds.length) {
      examined++
      const { feasible, lines, date, total } = calculate(base, choices)
      if (!feasible) return
      const changed = kinds.filter(kind => choices[kind] !== original[kind])
      plans.push({ lines, date, total, changed, postponed: date > base.quote.date })
      return
    }
    const kind = kinds[index]
    for (const item of base.catalog) {
      if (item.kind === kind) enumerate({ ...choices, [kind]: item.sku }, index + 1)
    }
  }
  enumerate({}, 0)
  plans.sort((a, b) => a.changed.length - b.changed.length ||
    Number(a.postponed) - Number(b.postponed) || a.total - b.total)
  let seed = 629815
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32)
  let joint = 0
  for (let i = 0; i < 500; i++) {
    const stock = { ...base.stock }
    stock[original[kinds[Math.floor(random() * kinds.length)]]] = 0
    for (const item of base.catalog) if (random() < .09) stock[item.sku] = 0
    const budget = 2450000 + Math.round(random() * 630) * 1000
    const deadline = '2026-12-' + (17 + Math.floor(random() * 7))
    const locks = kinds.filter(() => random() < .15)
    const state = { ...base, stock, settings: { ...base.settings, budget, deadline, locks } }
    const quote = calculate(state)
    const direct = compare(state, quote)
    const { repairs, later } = recommendations(state, quote, direct)
    const possible = plans.filter(p => p.total <= budget &&
      p.lines.every(line => stock[line.sku] >= line.qty) &&
      !p.changed.some(kind => locks.includes(kind) && stock[original[kind]] > 0))
    const valid = possible.filter(p => p.date <= deadline)
    if (valid.length || !possible.length) assert.equal(later, null)
    else {
      const firstDay = possible.reduce((day, p) => p.date < day ? p.date : day, possible[0].date)
      assert.equal(later.date, firstDay)
      const trial = { ...state, settings: { ...state.settings, deadline: firstDay } }
      const check = calculate(trial, { ...original, ...later.choices })
      assert.equal(check.feasible, true)
      assert.equal(check.date, firstDay)
      assert.equal(check.total, later.total)
    }
    const minimum = valid[0]?.changed.length
    assert.equal(Object.values(direct).flat().some(p => p.feasible), minimum === 1)
    const expected = minimum > 1 ? valid.filter(p => p.changed.length === minimum).slice(0, 2) : []
    if (expected.length) joint++
    assert.deepEqual(repairs.map(p => [Object.keys(p.choices).length, p.date > quote.date, p.total]),
      expected.map(p => [minimum, p.postponed, p.total]), 'Escenario ' + i)
    for (const plan of repairs) {
      const check = calculate(state, { ...original, ...plan.choices })
      assert.ok(check.feasible)
      assert.equal(check.total, plan.total)
      assert.equal(check.date, plan.date)
    }
  }
  t.diagnostic(`${examined} combinaciones examinadas. ${joint} escenarios con ajustes conjuntos.`)
})
