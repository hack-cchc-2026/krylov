import test from 'node:test'
import assert from 'node:assert/strict'
import { catalog as models, placements } from '../engine/catalog.js'
import { listings } from '../market/catalog.js'
import { validSource, parseListing, createReader } from '../market/feeds.js'
import { districts, nearby } from '../market/locality.js'
import { assess, evaluate, selection } from '../market/quote.js'

const date = '2026-12-15'
const checkedAt = date + 'T16:00:00Z'
const styles = ['natural', 'clay', 'olive']
const preferences = { district: 'Ñuñoa', style: 'natural', priority: 'style', locks: [] }

test('cada código identifica una ficha chilena, una variante visual y medidas positivas', () => {
  assert.deepEqual(new Set(listings.map(p => p.kind)), new Set([...placements.map(p => p.kind), 'tv']))
  for (const key of ['sku', 'url']) assert.equal(new Set(listings.map(p => p[key])).size, listings.length)
  for (const p of listings) {
    assert.ok(validSource(p) && p.seller && p.finish && Date.parse(p.checkedAt), p.sku)
    assert.ok(Number.isSafeInteger(p.price) && p.price > 0, p.sku)
    assert.ok(p.styles.length && p.styles.every(s => styles.includes(s)), p.sku)
    assert.ok([p.width, p.depth, p.height].every(n => Number.isFinite(n) && n > 0), p.sku)
    if (p.kind === 'tv') assert.ok(Number.isFinite(p.weight) && p.weight > 0, p.sku)
    else assert.ok(models.some(m => m.kind === p.kind && m.variant === p.variant), p.sku)
  }
})

// Fichas mínimas para aislar las reglas del precio y el vendedor. Ninguna prueba sale a internet.
const ikea = { supplier: 'IKEA Chile', sku: '123.456.78', url: 'https://www.ikea.com/cl/es/p/modelo-12345678/' }
const offer = {
  price: '123000', priceCurrency: 'CLP', availability: 'https://schema.org/InStock', seller: { name: 'IKEA' },
}
function page(item, offers, variants) {
  const data = { '@graph': [{ '@type': 'Product', sku: item.sku, offers }] }
  const product = '<script type="application/ld+json">' + JSON.stringify(data) + '</script>'
  if (!variants) return product
  const next = { props: { pageProps: { productData: { variants } } } }
  return product + '<script id="__NEXT_DATA__" type="application/json">' + JSON.stringify(next) + '</script>'
}

test('el lector exige el código, la moneda, el vendedor y un precio vigente sin ambigüedad', () => {
  const read = patch => parseListing(ikea, page(ikea, { ...offer, ...patch }), date)
  assert.equal(read({ priceValidUntil: date }).price, Number(offer.price))
  for (const patch of [
    { sku: 'otro' }, { priceCurrency: 'USD' }, { seller: { name: 'Otro' } }, { price: '0' },
    { priceValidUntil: '2026-12-14' }, { availability: 'https://schema.org/PreOrder' },
  ]) assert.throws(() => read(patch))
  assert.throws(() => parseListing(ikea, page(ikea, [offer, { ...offer, price: '987000' }])))
  const rosen = { supplier: 'Rosen Chile', sku: '1122' }
  const sold = { ...offer, seller: { name: rosen.supplier }, availability: 'https://schema.org/OutOfStock' }
  assert.equal(parseListing(rosen, page(rosen, sold)).availability, 'sold')
})

test('Sodimac ofrece el precio de internet sin tarjeta para la variante y el vendedor correctos', () => {
  const item = { supplier: 'Sodimac', seller: 'Proveedor', sku: '98765' }
  const prices = [
    { type: 'cmrPrice', price: ['89.990'] },
    { type: 'normalPrice', price: ['149.990'], crossed: true },
    { type: 'internetPrice', price: ['99.990'], validity: '16/12/2026' },
  ]
  const seller = { sellerName: 'PROVEEDOR', isActive: true, offeringId: item.sku }
  const variant = {
    id: item.sku, isOnlineSellable: true, isPurchaseable: true, offerings: [seller], prices, qtyLimits: { value: 2 },
  }
  const offers = [89990, 99990].map(price => ({ ...offer, price, seller: { name: 'Sodimac' } }))
  const read = patch => parseListing(item, page(item, offers, [
    { ...variant, id: 'otro', isPurchaseable: false }, { ...variant, ...patch },
  ]), date)
  const result = read()
  assert.equal(result.price, 99990)
  assert.equal(result.validUntil, '2026-12-16')
  assert.equal(result.maxUnits, 2)
  assert.equal(read({ isOnlineSellable: false }).availability, 'sold')
  assert.throws(() => read({ offerings: [{ ...seller, sellerName: 'Otro' }] }), /vendedor/)
  assert.throws(() => read({ prices: prices.slice(0, 2) }), /precio general/)
  assert.throws(() => read({ prices: [{ type: 'internetPrice', price: ['105.000'] }] }), /distintos/)
})

test('la consulta comparte lecturas en curso y nunca confunde una caída con stock repuesto', async () => {
  let calls = 0
  const refresh = createReader(async (url, options) => {
    ++calls
    assert.equal(url, ikea.url)
    assert.equal(options.redirect, 'error')
    if (calls === 1) return new Response(page(ikea, offer))
    throw new Error('sin conexión')
  })
  const responses = await Promise.all([refresh([ikea]), refresh([ikea])])
  for (const response of responses) assert.equal(response.get(ikea.sku).availability, 'listed')
  assert.equal(calls, 1)
  for (const availability of ['listed', 'sold']) {
    const result = (await refresh([{ ...ikea, availability }])).get(ikea.sku)
    assert.equal(result.availability, availability === 'sold' ? 'sold' : 'unknown')
    assert.ok(result.error)
    assert.equal(result.price, undefined)
    assert.equal(result.checkedAt, undefined)
  }
  for (const url of ['https://www.ikea.com.ejemplo.cl/cl/es/p/a', 'https://www.ikea.com/es/es/p/b']) {
    assert.equal((await refresh([{ ...ikea, url }])).get(ikea.sku).availability, 'unknown')
  }
  assert.equal(calls, 3)
})

test('la vigencia usa el día de Santiago y el límite de venta cubre todas las unidades', () => {
  const item = { ...ikea, kind: 'chair', styles, availability: 'listed', checkedAt }
  const status = patch => assess([{ ...item, ...patch }], preferences, date)[0].status
  assert.equal(status({ checkedAt: '2026-12-15T01:00:00Z' }), 'unknown')
  assert.equal(status({ checkedAt: '2026-12-15T03:00:00Z' }), 'listed')
  assert.equal(status({ validUntil: '2026-12-14' }), 'unknown')
  assert.equal(status({ maxUnits: 1 }), 'sold')
  assert.equal(status({ maxUnits: 2 }), 'listed')
  assert.equal(status({ kind: 'night', maxUnits: 1 }), 'sold')
  assert.equal(status({ kind: 'desk', maxUnits: 1 }), 'listed')
})

test('la cercanía distingue tienda, punto de retiro y vendedor externo sin atribuirle una sucursal', () => {
  const direct = { supplier: 'Sodimac', seller: 'SODIMAC' }
  const external = { ...direct, seller: 'Tercero', url: 'https://www.sodimac.cl/sodimac-cl/articulo/1' }
  const places = [nearby(direct, 'Ñuñoa'), nearby(ikea, 'Ñuñoa'), nearby(ikea, 'Lo Barnechea'), nearby(external, 'Ñuñoa')]
  assert.deepEqual(places.map(p => p.level), [0, 1, 2, 3])
  assert.ok(places.every(p => p.source.startsWith('https://')))
  assert.ok(places[0].address && places[1].address)
  assert.equal(places[3].address, undefined)
})

test('se distingue una referencia entre comunas de una tienda en la comuna y de la cobertura desconocida',()=>{
  assert.equal(districts.length,346)
  const local=nearby(ikea,'Las Condes')
  const other=nearby(ikea,'Concón')
  assert.equal(local.approxKm,undefined)
  assert.match(other.text,/Viña del Mar .*entre municipios/)
  assert.ok(other.approxKm>10 && other.approxKm<15)
  for (const name of ['Antártica','Isla de Pascua','Juan Fernández']) {
    assert.match(nearby(ikea,name).text,/Consultar cobertura/)
    assert.equal(nearby(ikea,name).approxKm,undefined)
  }
})

test('cambiar la prioridad altera la selección sin desplazar piezas protegidas ni elegir agotados', () => {
  const base = { kind: 'chair', checkedAt, availability: 'listed', styles: ['natural'], supplier: 'Sodimac' }
  const catalog = assess([
    { ...base, sku: 'local', price: 80000, styles: ['clay'] },
    { ...base, sku: 'estilo', price: 90000, supplier: 'IKEA Chile' },
    { ...base, sku: 'ahorro', price: 60000, seller: 'Tercero' },
    { ...base, sku: 'agotada', price: 40000, availability: 'sold' },
    { ...base, sku: 'pendiente', price: 30000, availability: 'unknown' },
  ], preferences, date)
  const choose = (priority, locks = []) => selection(catalog, { priority, locks, choices: { chair: 'estilo' } }).chair
  assert.equal(choose('style'), 'estilo')
  assert.equal(choose('near'), 'local')
  assert.equal(choose('price'), 'ahorro')
  assert.equal(choose('near', ['chair']), 'estilo')
})

// Las pruebas de encaje y presupuesto usan la planta y las fichas del catálogo,
// con un instante de consulta común para que no caduquen al cambiar de día.
function fixture(patch = {}) {
  const settings = { ...preferences, work: true, keys: date, deadline: '2026-12-22', budget: 100000000, ...patch }
  const catalog = assess(listings.map(p => ({ ...p, checkedAt, validUntil: date })), settings, date)
  settings.choices = selection(catalog, settings)
  const chosen = kind => catalog.find(p => p.sku === settings.choices[kind])
  return { settings, catalog, chosen }
}

test('cada estilo cabe en la planta y separa precios de productos de cargos y fechas pendientes', () => {
  for (const district of districts) for (const style of styles) {
    const { settings, catalog, chosen } = fixture({ district, style })
    const { quote } = evaluate(settings, catalog)
    assert.deepEqual(quote.reasons, [], district + ' ' + style)
    assert.equal(quote.unverified, 0)
    assert.equal(quote.total, quote.schedule.reduce((sum, group) => sum + group.subtotal, 0))
    assert.equal(quote.total, placements.reduce((sum, p) => sum + chosen(p.kind).price, chosen('tv').price))
    assert.deepEqual([quote.assembly, quote.delivery, quote.date], [null, null, null])
    for (const group of quote.schedule) for (const sku of group.skus) {
      const item = catalog.find(p => p.sku === sku)
      assert.equal(group.supplier, item.supplier)
      assert.equal(group.seller, item.seller)
    }
  }
})

test('el rack debe admitir ancho, fondo y peso del televisor y el sofá debe caber', () => {
  for (const dimension of ['width', 'depth', 'weight', 'sofa']) {
    const { settings, catalog, chosen } = fixture()
    if (dimension === 'sofa') chosen('sofa').width = 250
    else if (dimension === 'weight') chosen('console').maxWeight = chosen('tv').weight - 1
    else chosen('tv')[dimension] = chosen('console')[dimension] + 1
    const { quote } = evaluate(settings, catalog.filter(p => p === chosen(p.kind)))
    assert.equal(quote.feasible, false, dimension)
    assert.match(quote.reasons.join(), dimension === 'sofa' ? /250/ : /rack/)
  }
})

test('el ajuste combina faltantes, respeta los bloqueos y descarta alternativas sin verificar', () => {
  const { settings, catalog, chosen } = fixture({ work: false })
  chosen('chair').status = chosen('bed').status = 'sold'
  const run = () => evaluate(settings, catalog)
  const { quote, savings } = run()
  assert.ok(!quote.lines.some(l => ['desk', 'office'].includes(l.kind)))
  assert.deepEqual(Object.keys(savings.choices).sort(), ['bed', 'chair'])
  const fixed = evaluate({ ...settings, choices: { ...settings.choices, ...savings.choices } }, catalog)
  assert.equal(fixed.quote.feasible, true)
  assert.equal(fixed.quote.total, savings.total)
  settings.locks = ['bed']
  assert.equal(run().savings, null)
  settings.locks = []
  for (const p of catalog) if (p.kind === 'bed' && p !== chosen('bed')) p.status = 'unknown'
  assert.equal(run().savings, null)
  chosen('bed').status = 'unknown'
  assert.equal(run().quote.unverified, 1)
})

test('el límite considera ambas sillas y el reemplazo mínimo conserva el resto del pedido', () => {
  const { settings, catalog, chosen } = fixture()
  const active = catalog.filter(p => p === chosen(p.kind))
  const chair = chosen('chair')
  const replacement = { ...chair, sku: 'alternativa', price: chair.price - 1 }
  active.push(replacement)
  const run = () => evaluate(settings, active)
  settings.budget = run().quote.total - 2
  assert.deepEqual(run().savings, { choices: { chair: replacement.sku }, total: settings.budget })
  settings.budget--
  assert.equal(run().savings, null)
})
