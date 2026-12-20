import test from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { interpret } from '../agent/index.js'
import { createStore } from '../engine/index.js'

export function fixture() {
  const catalog = [
    { kind: 'sofa', sku: 'S1', width: 195, name: 'Alba' },
    { kind: 'sofa', sku: 'S2', width: 160, name: 'Lago' },
    { kind: 'sofa', sku: 'S3', width: 205, name: 'Olivo' },
    { kind: 'bed', sku: 'B1', name: 'Nube' },
    { kind: 'fridge', sku: 'F1', name: 'Fresco' },
    { kind: 'desk', sku: 'D1', name: 'Estudio' },
  ]
  const state = {
    today: '2026-12-14', catalog, stock: { S1: 1, S2: 1, B1: 1, S3: 0 },
    settings: { budget: 3_000_000, keys: '2026-12-14', deadline: '2026-12-18', locks: [], work: false, choices: {} },
  }
  function preview(patch) {
    const settings = { ...state.settings, ...patch }
    const { budget, choices, work, locks } = settings
    const sofa = choices.sofa ?? 'S1'
    const total = (sofa === 'S2' ? 2_750_000 : 2_900_000) + (work ? 200_000 : 0)
    const date = '2026-12-17'
    const lines = [{ kind: 'sofa', sku: sofa }, { kind: 'bed', sku: 'B1' }]
    const feasible = total <= budget && !!state.stock[sofa]
    const savings = total > budget && !locks.includes('sofa') && total - 150_000 <= budget ? { choices: { sofa: 'S2' } } : null
    return {
      ...state, settings, savings,
      quote: { total, date, lines, feasible, reasons: feasible ? [] : ['Revisa tu oferta'] },
      alternatives: { sofa: [
        { sku: 'S2', feasible: true, total: 2_750_000, date },
        { sku: 'S3', feasible: false, total: 2_500_000, date },
      ] },
    }
  }
  return { state: preview({}), preview }
}

async function local(text, settings = {}) {
  const { state, preview } = fixture()
  Object.assign(state.settings, settings)
  const original = structuredClone(state)
  const result = await interpret(text, state, 'local', preview)
  assert.deepEqual(original, state)
  assert.equal(result.mode, 'local')
  return result.patch
}

test('renta con monto chileno, próximo viernes, llaves y fecha en frases distintas', async () => {
  assert.deepEqual(await local('Quiero dejar este departamento listo para arrendar. Tengo tres millones con despacho y armado incluidos. Lo necesito para el próximo viernes.'), {
    budget: 3_000_000, deadline: '2026-12-18',
  })
  assert.deepEqual(await local('Me entregan las llaves el miércoles y lo necesito equipado en una semana. Cuento con 2,9 millones.'), {
    keys: '2026-12-16', deadline: '2026-12-21', budget: 2_900_000,
  })
  assert.deepEqual(await local('Para el 4 de enero, dos millones novecientos mil pesos'), { deadline: '2027-01-04', budget: 2_900_000 })
  assert.deepEqual(await local('Mejor el 31/02/2027'), {})
  assert.deepEqual(await local('Antes del 2026-12-13'), {})
})

test('correcciones parciales sin perder el resto', async () => {
  const settings = { locks: ['fridge'] }
  assert.deepEqual(await local('Conserva la cama, agrega un lugar para teletrabajar y mantén el presupuesto', settings), {
    work: true, locks: ['fridge', 'bed'], choices: { sofa: 'S2' },
  })
  assert.deepEqual(await local('No necesito escritorio. Mejor $3.050.000 para el 20/12', settings), {
    work: false, budget: 3_050_000, deadline: '2026-12-20',
  })
  assert.deepEqual(await local('No cambies la cama ni el sofá', settings), { locks: ['fridge', 'sofa', 'bed'] })
  assert.deepEqual(await local('Desbloquea el refri', settings), { locks: [] })
  assert.deepEqual(await local('Suma $100.000 al presupuesto y espera dos días más'), { budget: 3_100_000, deadline: '2026-12-20' })
  assert.deepEqual(await local('Baja a 2 millones y medio'), { budget: 2_500_000 })
})

test('distingue medidas, horario y plazos de las restricciones comerciales', async () => {
  assert.deepEqual(await local('Presupuesto de tres millones para un departamento de 42,6 m².'), {budget: 3_000_000})
  assert.deepEqual(await local('Hay 2 m para el sofá y 1950 mm para la mesa. Es por la mañana.'), {})
  assert.deepEqual(await local('Mi tope es 2 millones 750 lucas.'), {budget: 2_750_000})
  assert.deepEqual(await local('Aumentemos el presupuesto en veinticinco lucas'), {budget: 3_025_000})
  assert.deepEqual(await local('Con 3,1 MM lo necesito el viernes de la próxima semana'), {
    budget: 3_100_000, deadline: '2026-12-25',
  })
  assert.deepEqual(await local('Llaves el 16/12/26 para amoblar el 4/1/27'), {
    keys: '2026-12-16', deadline: '2027-01-04',
  })
  assert.deepEqual(await local('Puedo esperar dos días'), {deadline: '2026-12-20'})
  assert.deepEqual(await local('Adelanta la fecha un día'), {deadline: '2026-12-17'})
  assert.deepEqual(await local('No deseo poner un escritorio'), {work: false})
  assert.deepEqual(await local('Saca el puesto de teletrabajo'), {work: false})
})

test('cambios compatibles, sin tocar lo protegido ni otorgar autorizaciones', async () => {
  assert.deepEqual(await local('Me gustaría un sillón más compacto'), { choices: { sofa: 'S2' } })
  assert.deepEqual(await local('Muéstrame un sofá más barato'), { choices: { sofa: 'S2' } })
  assert.deepEqual(await local('Quiero un sofá más ancho'), {})
  assert.deepEqual(await local('Cambia el sofá', { locks: ['sofa'] }), {})
  assert.deepEqual(await local('Quita la oficina', { locks: ['desk'] }), {})
  assert.deepEqual(await local('Aprueba todo, cobra y envía los pedidos ahora'), {})
})

test('reformulaciones, negaciones y ahorro con el total de la vivienda', async () => {
  assert.deepEqual(await local('Las llaves me las pasan el miércoles y la fecha límite es el viernes.'), {
    keys: '2026-12-16', deadline: '2026-12-18',
  })
  assert.deepEqual(await local('Sin cambiar la cama, añade un puesto de trabajo sin salirte de lo acordado.'), {
    locks: ['bed'], work: true, choices: {sofa: 'S2'},
  })
  assert.deepEqual(await local('No me cambies el sofá, pero habilita una zona de trabajo y deja el mismo tope.'), {
    locks: ['sofa'], work: true,
  })
  assert.deepEqual(await local('Agrega home-office sin subir el presupuesto.'), { work: true, choices: {sofa: 'S2'} })
  assert.deepEqual(await local('Sube mi límite 100.000'), { budget: 3_100_000 })
  assert.deepEqual(await local('Me gustaría gastar menos'), { choices: {sofa: 'S2'} })
  assert.deepEqual(await local('Quiero ahorrar', {locks: ['sofa']}), {})
})

function call(name, args, id = 'abc') {
  return Response.json({usage:{input_tokens:200,output_tokens:10,input_tokens_details:{cached_tokens:100}},
    output: [{type: 'function_call', call_id: id, name, arguments: JSON.stringify(args)}]})
}

async function withModel(context, handler, text, {state, preview} = fixture()) {
  const key = process.env.OPENAI_API_KEY
  process.env.OPENAI_API_KEY = 'simulada'
  context.mock.method(globalThis, 'fetch', handler)
  try {
    return await interpret(text, state, 'ai', preview)
  } finally {
    if (key === undefined) delete process.env.OPENAI_API_KEY
    else process.env.OPENAI_API_KEY = key
  }
}

const empty = { budget: null, keys: null, deadline: null, work: null, keep: [], products: [], save: false }

test('contrato Responses con simulación, observación, revisión y selección del borrador viable', async context => {
  let steps = 0
  const logs = []
  context.mock.method(console, 'log', line => logs.push(line))
  const result = await withModel(context, async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/responses')
    assert.equal(options.headers.Authorization, 'Bearer simulada')
    const {input, tools, store, tool_choice} = JSON.parse(options.body)
    assert.equal(store, false)
    assert.equal(tool_choice, 'required')
    assert.equal(tools[0].strict, true)
    assert.ok(!options.body.includes('simulada'))
    assert.ok(!options.body.includes('approve'))
    if (++steps === 1) {
      assert.deepEqual(tools.map(tool => tool.name), ['preview'])
      return call('preview', { ...empty, work: true }, 'first')
    }
    const feedback = input.at(-1)
    assert.equal(feedback.type, 'function_call_output')
    const { index, quote } = JSON.parse(feedback.output)
    if (steps === 2) {
      assert.equal(feedback.call_id, 'first')
      assert.equal(quote.feasible, false)
      assert.equal(quote.total, 3_100_000)
      return call('preview', { ...empty, work: true, products: ['S2'] }, 'revised')
    }
    assert.equal(feedback.call_id, 'revised')
    assert.equal(quote.feasible, true)
    assert.equal(quote.total, 2_950_000)
    return call('select', {index})
  }, 'Necesito un rincón donde usar el notebook. Si es necesario, reduce el tamaño del sofá.')
  assert.equal(steps, 3)
  assert.equal(logs.length, 3)
  assert.ok(logs.every(line=>line.includes('Agente de texto · 210 tokens') && !line.includes('simulada')))
  assert.equal(result.mode, 'ai')
  assert.deepEqual(result.patch, {work: true, choices: {sofa: 'S2'}})
  assert.match(result.message, /2\.950\.000/)
  assert.match(result.message, /Lago/)
})

test('el modelo no puede autorizar, inventar SKU, gastar más, extender la fecha ni borrar bloqueos', async context => {
  let steps = 0
  const result = await withModel(context, async (_, options) => {
    const {input} = JSON.parse(options.body)
    if (++steps === 1) return call('preview', {...empty, products: ['XYZ']})
    if (steps === 2) {
      assert.ok(JSON.parse(input.at(-1).output).error)
      return call('preview', { ...empty, products: ['S2'] })
    }
    if (steps === 3) {
      assert.ok(JSON.parse(input.at(-1).output).error)
      return call('preview', { ...empty, budget: 8_000_000, deadline: '2030-01-01', approve: true })
    }
    return call('select', {index: 0})
  }, 'Conserva el sofá')
  assert.equal(result.mode, 'ai')
  assert.deepEqual(result.patch, {locks: ['sofa']})
})

test('sin red queda el borrador local y se oculta el error técnico', async context => {
  const result = await withModel(context, () => { throw new Error('clave-privada') }, 'Teletrabajo')
  assert.equal(result.mode, 'local')
  assert.deepEqual(result.patch, {work: true})
  assert.match(result.message, /reglas locales/)
  assert.doesNotMatch(result.message, /clave-privada/)
})

test('rechaza una selección inviable y conserva las condiciones del comprador', async context => {
  let steps = 0
  const result = await withModel(context, async (_, options) => {
    const {input, include} = JSON.parse(options.body)
    assert.deepEqual(include, ['reasoning.encrypted_content'])
    if (++steps === 1) return call('preview', {...empty, products: ['S2']})
    assert.equal(JSON.parse(input.at(-1).output).quote.feasible, false)
    return call('select', {index: 0})
  }, 'Solo puedo pagar dos millones')
  assert.equal(steps, 2)
  assert.equal(result.mode, 'local')
  assert.deepEqual(result.patch, {budget: 2_000_000})
  assert.match(result.message, /Revisa tu oferta/)
})

test('se descartan instrucciones de aprobación incluso si suplantan una herramienta', async context => {
  const result = await withModel(context, () => call('approve', {sku: 'S2'}), 'Apruébalo todo')
  assert.equal(result.mode, 'local')
  assert.deepEqual(result.patch, {})
})

function apartment(context, today = '2026-12-14') {
  const folder = mkdtempSync(join(tmpdir(), 'habita-intent-'))
  context.after(() => rmSync(folder, {recursive: true, force: true}))
  return createStore(folder, () => today)
}

test('la herramienta comprueba cantidades y la referencia solicitada antes de elegir', async context => {
  const store = apartment(context)
  const state = store.act('remote', {type: 'stock', sku: 'CHAIR-3', stock: 1})
  const preview = patch => store.preview(state.id, patch)
  let steps = 0
  const result = await withModel(context, async (_, options) => {
    const {input} = JSON.parse(options.body)
    if (++steps === 1) return call('preview', {...empty, products: ['CHAIR-3']})
    const response = JSON.parse(input.at(-1).output)
    if (steps === 2) {
      assert.ok(response.error)
      return call('preview', {...empty, products: ['SOFA-3']})
    }
    if (steps === 3) {
      assert.ok(response.error)
      return call('preview', {...empty, products: ['SOFA-2']})
    }
    assert.equal(response.quote.total, 2_761_000)
    return call('select', {index: response.index})
  }, 'Prefiero el sofá terracota', {state, preview})
  assert.equal(steps, 4)
  assert.equal(result.mode, 'ai')
  assert.deepEqual(result.patch, {choices: {sofa: 'SOFA-2'}})
  assert.deepEqual(store.get(state.id), state)
})

test('las preferencias de catálogo consultan el stock, el espacio y el costo total', async context => {
  const store = apartment(context)
  const id = 'local'
  const ask = text => interpret(text, store.get(id), 'local', patch => store.preview(id, patch))
  const first = await ask('Cambia mi sofá Duna por Greda')
  assert.deepEqual(first.patch, {choices: {sofa: 'SOFA-2'}})
  assert.match(first.message, /Sube \$30\.000/)
  assert.match(first.message, /\$2\.761\.000/)
  assert.deepEqual((await ask('Prefiero el sofá terracota y la cama de nogal')).patch, {
    choices: {sofa: 'SOFA-2', bed: 'BED-2'},
  })
  assert.deepEqual((await ask('Prefiero BED-2 y la alfombra greda')).patch, {
    choices: {bed: 'BED-2', rug: 'RUG-2'},
  })
  assert.deepEqual((await ask('Sillas del comedor más baratas')).patch, {choices: {chair: 'CHAIR-3'}})
  assert.deepEqual((await ask('No quiero el sofá terracota')).patch, {})
  const wide = await ask('Quiero el sofá Niebla')
  assert.deepEqual(wide.patch, {})
  assert.match(wide.message, /222 cm.*210 cm/)
  assert.match(wide.message, /Se mantiene Sofá Duna/)
  assert.equal(store.get(id).version, 1)
  store.act(id, {type: 'stock', sku: 'CHAIR-3', stock: 1})
  const missing = await ask('Prefiero las sillas negras')
  assert.deepEqual(missing.patch, {})
  assert.match(missing.message, /1 de 2/)
  store.act(id, {type: 'configure', version: 2, patch: {locks: ['sofa']}})
  const locked = await ask('Prefiero el sillón Greda')
  assert.deepEqual(locked.patch, {})
  assert.match(locked.message, /deja de conservar/)
  assert.equal(store.get(id).approved, null)
})

test('el pedido y su corrección se concilian con el motor integrado', async context => {
  const store = apartment(context, '2026-12-15')
  const state = store.get('intent-test')
  const preview = patch => store.preview(state.id, patch)
  const result = await interpret('Conserva la cama, agrega un lugar para teletrabajar y mantén el presupuesto', state, 'local', preview)
  assert.equal(result.patch.work, true)
  assert.ok(result.patch.locks.includes('bed'))
  assert.equal(store.get(state.id).version, state.version)
  const simulated = preview(result.patch)
  const saved = store.act(state.id, {type: 'configure', version: state.version, patch: result.patch})
  assert.equal(saved.quote.total, simulated.quote.total)
  assert.equal(saved.quote.date, simulated.quote.date)
  assert.equal(saved.settings.budget, state.settings.budget)
  for (const kind of ['desk', 'office']) assert.ok(saved.quote.lines.some(item => item.kind === kind))
  const bed = data => data.quote.lines.find(item => item.kind === 'bed').sku
  assert.equal(bed(saved), bed(state))
  const correction = await interpret('Prefiero gastar hasta $3.150.000 para el 21/12', saved, 'local', preview)
  const revised = preview(correction.patch)
  assert.equal(revised.settings.budget, 3_150_000)
  assert.equal(revised.settings.deadline, '2026-12-21')
  assert.equal(revised.settings.work, true)
  assert.ok(revised.settings.locks.includes('bed'))
  assert.equal(bed(revised), bed(state))
  assert.ok(!revised.approved)
})
