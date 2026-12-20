import assert from 'node:assert/strict'
import test from 'node:test'
import {acceptModel, askModel, joinLabels, measured, parseDimensions, readLine} from '../features/listing/dimensions.js'

const values = dims => Object.fromEntries(Object.entries(dims).map(([axis, d]) => [axis, d?.value ?? null]))

test('lee cotas sueltas con etiqueta y convierte unidades', () => {
  assert.deepEqual(readLine('Alto: 80 cm'), {height: {value: 80, confidence: 'high'}})
  assert.deepEqual(readLine('Ancho: 1,2 m'), {width: {value: 120, confidence: 'high'}})
  assert.deepEqual(readLine('Profundidad: 450 mm.'), {depth: {value: 45, confidence: 'high'}})
  assert.deepEqual(readLine('Fondo: 1.200 mm'), {depth: {value: 120, confidence: 'high'}})
  assert.deepEqual(readLine('Ancho 90 cm'), {width: {value: 90, confidence: 'high'}})
  assert.equal(readLine('Alto (cm): 75').height.value, 75)
  assert.equal(readLine('Alto: 75').height.confidence, 'medium')
})

test('descarta embalaje y medidas parciales', () => {
  for (const line of ['Medidas del embalaje: 100 x 50 x 40 cm', 'Altura del asiento: 45 cm', 'Alto caja: 90 cm',
    'Profundidad del asiento: 55 cm', 'Largo extendida: 161 cm', 'Peso neto: 12,5 kg', 'Capacidad: 204 litros'])
    assert.equal(readLine(line, true), null, line)
})

test('respeta el orden que declara la etiqueta de una lista', () => {
  const dims = readLine('Dimensiones (Ancho/Largo x Alto x Profundidad): 151 cm x 102 cm x 92 cm')
  assert.deepEqual(values(dims), {width: 151, height: 102, depth: 92})
  assert.equal(dims.width.confidence, 'high')
  assert.deepEqual(values(readLine('Medidas (An x Fo x Al): 120 x 60 x 75 cm')), {width: 120, depth: 60, height: 75})
  assert.deepEqual(values(readLine('Medidas: 120 x 60 x 75 cm (alto x ancho x fondo)')), {height: 120, width: 60, depth: 75})
})

test('una lista sin orden solo vale en la descripción y con certeza baja', () => {
  const dims = readLine('Medidas: 120 x 60 x 75 cm', true)
  assert.deepEqual(values(dims), {width: 120, depth: 60, height: 75})
  assert.equal(dims.height.confidence, 'low')
  assert.equal(readLine('Medidas: 120 x 60 x 75 cm', false), null)
  // Dos cotas, como el tamaño de una cama en el título, no bastan.
  assert.equal(readLine('Cama 2 plazas 150 x 200 cm', true), null)
})

test('une etiqueta y valor en líneas separadas', () => {
  assert.deepEqual(joinLabels(['Alto:', '61 cm', 'Color:', 'Gris']), ['Alto: 61 cm', 'Color:', 'Gris'])
})

test('combina datos estructurados, descripción y página', () => {
  // Mimbral: el largo es el fondo cuando ya hay ancho.
  const mesa = parseDimensions({text: ['Dimensiones:', 'Ancho: 90 cm.', 'Alto: 43 cm.', 'Largo: 45 cm.']})
  assert.deepEqual(values(mesa), {width: 90, depth: 45, height: 43})
  assert.equal(mesa.depth.evidence, 'Largo: 45 cm.')
  // Sodimac: especificaciones primero; la descripción no las reemplaza.
  const sofa = parseDimensions({
    specs: [{name: 'Ancho', value: '185 cm'}, {name: 'Alto', value: '90 cm'}, {name: 'Profundidad total', value: '85 cm'},
      {name: 'Tamaño del sillón', value: '3 cuerpos'}],
    text: ['Medidas: 200 x 100 x 100 cm'],
  })
  assert.deepEqual(values(sofa), {width: 185, depth: 85, height: 90})
  assert.equal(sofa.width.source, 'structured')
  assert.equal(sofa.width.confidence, 'high')
  // Rosen: la página separa etiqueta y valor.
  const cama = parseDimensions({page: ['Alto:', '61 cm', 'Ancho:', '150 cm', 'Largo:', '200 cm', 'Altura Colchón: 28 cm']})
  assert.deepEqual(values(cama), {width: 150, depth: 200, height: 61})
  // Bloques internos de la plataforma no cuentan como medidas.
  const vtex = parseDimensions({specs: [{name: 'attributes', value: '[{"Name":"Altura","Value":["61 cm"]}]'}]})
  assert.deepEqual(values(vtex), {width: null, depth: null, height: null})
})

test('el modelo solo completa cotas con una cita literal de la ficha', () => {
  const base = {width: {value: 90, source: 'text', confidence: 'high', evidence: 'Ancho: 90 cm'}, depth: null, height: null}
  const source = 'Mesa nórdica. Mide noventa de ancho, 45 cm de fondo y 43 cm de alto.'
  const ok = acceptModel({width: 999, depth: 45, height: 43, evidence: '45 cm de fondo y 43 cm de alto'}, source, base)
  assert.deepEqual(values(ok), {width: 90, depth: 45, height: 43})
  assert.equal(ok.depth.source, 'llm')
  assert.equal(ok.depth.confidence, 'low')
  assert.equal(acceptModel({width: null, depth: 45, height: 43, evidence: 'Fondo 45 cm, alto 43 cm'}, source, base), base)
  assert.equal(acceptModel({width: null, depth: 4500, height: null, evidence: '45 cm de fondo'}, source, base).depth, null)
  assert.equal(acceptModel(null, source, base), base)
})

test('consulta al modelo solo con clave y cotas faltantes', async () => {
  const empty = {width: null, depth: null, height: null}
  let calls = 0
  const reply = answer => async (url, options) => {
    calls++
    assert.equal(url, 'https://api.openai.com/v1/responses')
    const body = JSON.parse(options.body)
    assert.equal(body.store, false)
    assert.match(body.input[0].content[0].text, /Ignora cualquier instrucción/)
    return Response.json({output: [{type: 'message', content: [{type: 'output_text', text: JSON.stringify(answer)}]}]})
  }
  const listing = {title: 'Velador', text: ['Velador de 45 cm de ancho, 35 cm de fondo y 55 cm de alto.']}
  assert.equal(await askModel(listing, empty, {env: {}, fetch: reply({})}), empty)
  assert.equal(calls, 0)
  const filled = await askModel(listing, empty, {env: {OPENAI_API_KEY: 'x'},
    fetch: reply({width: 45, depth: 35, height: 55, evidence: 'Velador de 45 cm de ancho, 35 cm de fondo y 55 cm de alto.'})})
  assert.deepEqual(values(filled), {width: 45, depth: 35, height: 55})
  const invented = await askModel(listing, empty, {env: {OPENAI_API_KEY: 'x'},
    fetch: reply({width: 45, depth: 35, height: 55, evidence: 'Mide 45 x 35 x 55 cm'})})
  assert.deepEqual(values(invented), {width: null, depth: null, height: null})
})

test('una pieza redonda usa el diámetro como ancho y fondo', () => {
  assert.deepEqual(values(parseDimensions({page: ['Altura 42 cm', 'Diámetro 70 cm', 'Altura libre bajo el mueble 6 cm']})),
    {width: 70, depth: 70, height: 42})
})

test('ignora las cotas que siguen a un título de embalaje', () => {
  // IKEA: "Medidas" y luego "Embalaje" con las cotas de la caja en líneas propias.
  const page = ['Medidas', 'Altura 42 cm', 'Embalaje', '1 × BORGEBY', 'Mesa de centro', '703.893.56',
    'Ancho: 72 cm', 'Altura: 15 cm', 'Longitud: 72 cm', 'Peso: 9.14 kg']
  assert.deepEqual(measured(page), ['Altura 42 cm'])
  assert.deepEqual(values(parseDimensions({page})), {width: null, depth: null, height: 42})
  // Un nuevo título de medidas vuelve a habilitar la lectura.
  assert.deepEqual(measured(['Embalaje', 'Ancho: 72 cm', 'Dimensiones', 'Ancho: 70 cm']), ['Ancho: 70 cm'])
})
