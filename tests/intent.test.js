import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createStore } from '../engine/index.js'
import { interpret } from '../agent/index.js'
import { styles } from '../public/styles.js'

function apartment(t, patch = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'habita-intent-audit-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const store = createStore(dir, () => '2026-12-15')
  const id = 'INTENT01'
  if (Object.keys(patch).length) store.act(id, { type: 'configure', version: 1, patch })
  const preview = changes => store.preview(id, changes)
  async function ask(text, mode = 'local') {
    const initial = store.get(id)
    const response = await interpret(text, initial, mode, preview)
    assert.deepEqual(store.get(id), initial, 'Interpretar nunca debe guardar ni autorizar')
    return response
  }
  return { ask, preview, remove: sku => store.act(id, { type: 'stock', sku, stock: 0 }) }
}

test('negar el teletrabajo no añade $224.000 y permite retirar un puesto activo', async t => {
  const { ask, preview } = apartment(t)
  for (const text of [
    'No voy a teletrabajar', 'Nunca trabajo desde casa', 'No quiero incluir un escritorio',
    'Sin home office', 'No voy a hacer teletrabajo', 'No haré home office', 'No quiero que me agregues escritorio',
  ]) {
    const { patch, message } = await ask(text)
    assert.deepEqual(patch, { work: false })
    assert.doesNotMatch(message, /224\.000/)
    assert.equal(preview(patch).quote.total, 2_731_000)
  }
  const active = apartment(t, { work: true })
  assert.match((await active.ask('No trabajo en casa')).message, /Baja \$224\.000/)
  const protectedDesk = apartment(t, { work: true, locks: ['desk'] })
  const refused = await protectedDesk.ask('No voy a teletrabajar')
  assert.deepEqual(refused.patch, {})
  assert.equal(refused.needsReview, true)
  assert.match(refused.message, /protegido/)
  assert.deepEqual((await ask('No trabajo en casa, pero necesito un escritorio')).patch, { work: true })
})

test('metros y milímetros se contrastan con el catálogo sin modificar el presupuesto', async t => {
  const { ask } = apartment(t)
  for (const size of ['2 m', '2m', 'dos metros', '200 cm', '2.000 mm']) {
    const result = await ask('Quiero un sofá de ' + size)
    assert.deepEqual(result.patch, {})
    assert.equal(result.needsReview, true)
    assert.match(result.message, /200 cm.*195 cm/)
  }
  assert.deepEqual((await ask('Quiero un sofá de 2,05m, tengo 3M')).patch, {
    budget: 3_000_000, choices: { sofa: 'SOFA-2' },
  })
  assert.deepEqual((await ask('Hay dos metros para el sofá')).patch, {})
})

test('separa el máximo por sofá del presupuesto global y explica el conflicto de fecha', async t => {
  const { ask } = apartment(t)
  for (const text of [
    'Tengo tres millones, máximo 400 lucas para el sofá', 'Tengo 3M y 400 mil para el sofá',
    'Tengo 3 palos y el sillón debe costar hasta cuatrocientas lucas', 'Tope 3M, hasta 400k por el sofá',
  ]) {
    const result = await ask(text)
    assert.deepEqual(result.patch, { budget: 3_000_000 })
    assert.equal(result.needsReview, true)
    assert.match(result.message, /400\.000.*Prado.*378\.000.*21 dic.*plazo/)
  }
  assert.deepEqual((await ask('El sofá, con máximo de 400 lucas')).patch, {})
  assert.deepEqual((await ask('Quiero un escritorio con presupuesto de 3,2 millones')).patch, {
    work: true, budget: 3_200_000,
  })
  assert.deepEqual((await ask('Tengo tres millones. Quiero arrendarlo en $650.000 al mes.')).patch, {
    budget: 3_000_000,
  })
})

test('solo propone el producto dentro del tope cuando también caben los servicios y la entrega', async t => {
  const { ask, preview, remove } = apartment(t)
  const request = 'Sofá hasta $400.000 para el 23/12'
  const { patch, needsReview } = await ask(request)
  assert.deepEqual(patch, { deadline: '2026-12-23', choices: { sofa: 'SOFA-3' } })
  assert.equal(needsReview, false)
  assert.equal(preview(patch).quote.total, 2_684_000)
  assert.equal((await ask(request + ', tengo 2 millones')).needsReview, true)
  remove('SOFA-3')
  const sold = await ask(request)
  assert.equal(sold.needsReview, true)
  assert.equal(sold.patch.choices, undefined)
  const locked = apartment(t, { locks: ['sofa'] })
  assert.match((await locked.ask(request)).message, /protegida/)
})

test('una solicitud por dos puestos no agrega uno sin consultar', async t => {
  const { ask } = apartment(t)
  for (const text of ['Necesito dos escritorios', 'Quiero 2 puestos de trabajo', 'Agrega un segundo escritorio']) {
    const result = await ask(text)
    assert.deepEqual(result.patch, {})
    assert.equal(result.needsReview, true)
    assert.match(result.message, /un solo escritorio.*\?/)
  }
})

test('recomienda entre modelos, respeta el inventario y solo cambia al recibir una elección', async t => {
  const { ask, remove } = apartment(t)
  const question = '¿Me recomiendas Duna o Greda?'
  const result = await ask(question)
  assert.deepEqual(result.patch, {})
  assert.match(result.message, /Duna.*30\.000.*195 cm.*Greda.*205 cm/)
  assert.deepEqual((await ask('Estoy entre Duna y Greda. Quiero gastar menos')).patch, {})
  assert.deepEqual((await ask('Prefiero Greda')).patch, { choices: { sofa: 'SOFA-2' } })
  assert.deepEqual((await ask('Prefiero la alfombra Greda')).patch, { choices: { rug: 'RUG-2' } })
  remove('SOFA-1')
  const unavailable = await ask(question)
  assert.deepEqual(unavailable.patch, {})
  assert.match(unavailable.message, /recomiendo Sofá Greda.*Duna.*sin stock/)
})

test('cotiza la duda del teletrabajo sin dar por decidida la compra', async t => {
  const { ask, remove } = apartment(t)
  const request = 'Soy inversionista, tengo tres millones. Quiero algo elegante y fácil de mantener. Quizás lo arriende a alguien que trabaje desde casa.'
  const result = await ask(request)
  assert.deepEqual(result.patch, { budget: 3_000_000 })
  assert.match(result.message, /2\.731\.000.*17 dic.*2\.955\.000.*224\.000.*sin cambiar la fecha.*\?/)
  assert.match((await ask('¿Y si teletrabajo con un tope de $2.800.000?')).message, /155\.000/)
  remove('DESK-1')
  const missing = await ask('¿Cuánto cuesta agregar un escritorio?')
  assert.deepEqual(missing.patch, {})
  assert.match(missing.message, /sin stock/)
})

test('una consulta de medidas no autoriza al modelo a reinterpretar el presupuesto', async t => {
  const { ask } = apartment(t)
  const fetch = t.mock.method(globalThis, 'fetch', () => { throw new Error('No debe salir a internet') })
  const result = await ask('Quiero un sofá de 2m', 'ai')
  assert.equal(result.mode, 'local')
  assert.deepEqual(result.patch, {})
  assert.equal(fetch.mock.callCount(), 0)
})

test('el conjunto de muebles usa las mismas referencias que la interfaz y admite correcciones', async t => {
  const { ask, preview } = apartment(t)
  const first = await ask('Quiero el estilo Arcilla y un escritorio')
  assert.deepEqual(first.patch, { choices: styles.clay.choices, work: true })
  assert.match(first.message, /Conjunto de muebles Arcilla/)
  const current = preview(first.patch)
  const next = patch => preview({ ...first.patch, ...patch, choices: { ...first.patch.choices, ...patch.choices } })
  const correction = await interpret('Vuelve a Natural sin cambiar el sofá', current, 'local', next)
  const corrected = next(correction.patch)
  for (const [kind, sku] of Object.entries(styles.natural.choices))
    assert.equal(corrected.settings.choices[kind], kind === 'sofa' ? styles.clay.choices.sofa : sku)
  assert.deepEqual(corrected.settings.locks, ['sofa'])
  assert.equal(corrected.settings.work, true)
})

test('una sola terminación no aplica un conjunto y un conjunto no puede cambiar el plazo ni las protecciones', async t => {
  const { ask } = apartment(t)
  const piece = await ask('Quiero el sofá oliva para el 28/12')
  assert.deepEqual(piece.patch.choices, { sofa: 'SOFA-3' })
  const set = await ask('Quiero el estilo Oliva')
  assert.equal(set.needsReview, true)
  assert.match(set.message, /atrasa/)
  assert.equal(set.patch.deadline, undefined)
  const locked = apartment(t, { locks: ['sofa'] })
  const protectedSet = await locked.ask('Estilo Arcilla')
  assert.equal(protectedSet.patch.choices.sofa, undefined)
  assert.match(protectedSet.message, /protegidas/)
})
