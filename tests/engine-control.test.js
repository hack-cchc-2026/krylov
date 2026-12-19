import test from 'node:test'
import assert from 'node:assert/strict'
import { calculate, compare } from '../engine/quote.js'
import { placements } from '../engine/catalog.js'

// Prueba del mismo cálculo con catálogo aislado. Una línea agrupa el resto de la vivienda.
function fixture({ rest = 2450000, price = 460000, width = 205, lead = 2 } = {}) {
  const catalog = [
    { sku: 'R', kind: 'bed', price: rest, width: 155, depth: 200, lead: 1, fee: 0 },
    { sku: 'A', kind: 'sofa', price: 420000, width: 195, lead: 2, fee: 30000 },
    { sku: 'B', kind: 'sofa', price: 380000, width: 190, lead: 4, fee: 30000 },
    { sku: 'C', kind: 'sofa', price, width, lead, fee: 20000 },
    { sku: 'D', kind: 'sofa', price: 350000, width: 222, lead: 2, fee: 25000 }
  ].map(p => ({ supplier: p.sku, name: p.sku, depth: 88, height: 95, assembly: 0, ...p }))
  const suppliers = Object.fromEntries(catalog.map(p => [
    p.sku, { days: [1, 2, 3, 4, 5], time: p.kind === 'bed' ? '08:00' : '09:30', fee: p.fee }
  ]))
  const source = {
    catalog, suppliers, bySku: Object.fromEntries(catalog.map(p => [p.sku, p])),
    placements: placements.filter(p => p.kind === 'bed' || p.kind === 'sofa')
  }
  const state = {
    settings: {
      choices: { sofa: 'A', bed: 'R' }, budget: 3000000, locks: [],
      keys: '2026-12-14', deadline: '2026-12-16'
    },
    delay: 0, today: '2026-12-14', stock: { R: 1, A: 1, B: 1, C: 1, D: 1 }
  }
  const quote = () => calculate(state, state.settings.choices, source)
  const options = () => compare(state, quote(), source).sofa
  return { state, quote, options }
}

test('control de sofá con despacho incremental y dos concesiones excluyentes', () => {
  const { state, quote, options } = fixture()
  assert.equal(quote().total, 2900000)
  assert.equal(quote().feasible, true)
  state.stock.A = 0
  assert.equal(quote().feasible, false)
  const [best] = options()
  assert.equal(best.sku, 'C')
  assert.equal(best.total, 2930000)
  assert.equal(best.date, state.settings.deadline)
  assert.equal(best.feasible, true)
  state.settings.budget = 2900000
  assert.equal(options().some(p => p.feasible), false)
  const find = sku => options().find(p => p.sku === sku)
  assert.match(find('C').reasons.join(), /30\.000/)
  assert.equal(find('B').total, 2860000)
  assert.equal(find('B').date, '2026-12-18')
  assert.match(find('D').reasons.join(), /222.*210/)
  state.settings.choices.sofa = 'B'
  assert.equal(quote().feasible, false)
  state.settings.deadline = '2026-12-18'
  assert.equal(quote().feasible, true)
})

test('control con precios, encaje y plazo variables', () => {
  const { state, options } = fixture({ rest: 2345000, price: 444444, width: 210, lead: 1 })
  state.stock.A = 0
  assert.equal(options()[0].total, 2809444)
  assert.equal(options()[0].date, '2026-12-15')
  state.settings.deadline = '2026-12-18'
  state.stock.C = 0
  assert.equal(options()[0].sku, 'B')
  assert.equal(options()[0].total, 2755000)
  assert.equal(fixture({ width: 211 }).options().some(p => p.feasible), false)
})
