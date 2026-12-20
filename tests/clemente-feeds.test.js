import test from 'node:test'
import assert from 'node:assert/strict'
import { listings } from '../market/catalog.js'
import { createReader, parseListing } from '../market/feeds.js'
import { listing, stores } from '../market/shops.js'

const table = listings.find(item => item.sku === '306.378.34')
const tv = listings.find(item => item.sku === '132106787')
function page(item, fields, variant) {
  const offers = { priceCurrency:'CLP', availability:'https://schema.org/InStock', ...fields }
  const data = { '@type':'Product', sku:item.sku, offers }
  const html = '<script type="application/ld+json">' + JSON.stringify(data) + '</script>'
  if (!variant) return html
  const next = { props:{ pageProps:{ productData:{ variants:[variant] } } } }
  return html + '<script id="__NEXT_DATA__">' + JSON.stringify(next) + '</script>'
}
const ikea = fields => page(table, { price:99990, seller:{name:'IKEA'}, ...fields })
const physical = ikea({ availability:'https://schema.org/InStoreOnly' })
const television = (limit='2') => page(tv, { price:184990 }, {
  id:tv.sku, isOnlineSellable:true, isPurchaseable:true,
  qtyLimits:{ value:limit },
  offerings:[{ isActive:true, sellerName:'Sodimac' }],
  prices:[{ type:'internetPrice', price:['184.990'] }],
})

test('PINNTORP conserva el importe presencial como referencia y Caixun confirma el nuevo precio web', async () => {
  const read = createReader(async url => new Response(url === table.url ? physical : television()))
  const results = await read([table, { ...tv, price:189990, validUntil:'2000-01-01' }])
  const local = results.get(table.sku)
  assert.equal(local.price, 99990)
  assert.equal(local.availability, 'unknown')
  assert.equal(local.error, 'Solo en tienda física')
  assert.ok(Date.parse(local.checkedAt))
  const online = results.get(tv.sku)
  assert.equal(online.availability, 'listed')
  assert.equal(online.price, 184990)
  assert.equal(online.maxUnits, 2)
  assert.equal(online.error, null)
  assert.equal(online.validUntil, undefined)
  assert.throws(() => parseListing(table, ikea({ availability:'InStoreOnly', price:0 })), /Precio/)
  assert.throws(() => parseListing(tv, television('sin confirmar')), /Disponibilidad/)
})

test('dos consultas simultáneas a la misma variante comprueban al vendedor de cada una', async () => {
  const read = createReader(async () => new Response(television()))
  const [same, other] = await Promise.all([read([tv]), read([{ ...tv, seller:'Otro' }])])
  assert.equal(same.get(tv.sku).availability, 'listed')
  assert.deepEqual(other.get(tv.sku), { availability:'unknown', error:'Revisar vendedor' })
})

test('separa fallas de red, vendedor, vigencia y stock sin divulgar el texto del proveedor', async () => {
  const responses = [
    new Error('dato privado'),
    new Response('dato privado', { status:503 }),
    new Response(ikea({ seller:{name:'dato privado'} })),
    new Response(ikea({ priceValidUntil:'2000-01-01' })),
    new Response(ikea({ priceValidUntil:'2099-02-31' })),
    new Response(ikea({ availability:'https://schema.org/PreOrder' })),
    new Response(ikea({ availability:'https://schema.org/OutOfStock' })),
    new Response(ikea()),
  ]
  const read = createReader(async () => {
    const response = responses.shift()
    if (response instanceof Error) throw response
    return response
  })
  const next = async () => (await read([table])).get(table.sku)
  for (const error of ['Sin conexión con la tienda', 'Sin conexión con la tienda', 'Revisar vendedor',
    'Precio vencido', 'Precio vencido', 'Disponibilidad sin confirmar']) {
    assert.deepEqual(await next(), { availability:'unknown', error })
  }
  assert.equal((await next()).availability, 'sold')
  const verified = await next()
  assert.equal(verified.availability, 'listed')
  assert.equal(verified.error, null)
})

test('VTEX informa la causa en Pedidos y sigue rechazando la ficha para el carrito', async () => {
  const item = listings.find(product => product.supplier === 'Midea')
  const store = stores[item.supplier]
  const seller = { sellerName:'Otro', sellerId:store.id, commertialOffer:{
    Price:item.price, AvailableQuantity:1, PriceValidUntil:'2000-01-01T12:00:00Z',
  } }
  const request = async () => Response.json([{ linkText:new URL(item.url).pathname.split('/')[1],
    items:[{ itemId:item.sku, referenceId:[{ Key:'RefId', Value:item.reference }], sellers:[seller] }],
  }])
  const read = createReader(request)
  for (const error of ['Revisar vendedor', 'Precio vencido']) {
    assert.equal(await listing(item,request), null)
    assert.deepEqual((await read([item])).get(item.sku), { availability:'unknown', error })
    seller.sellerName = store.seller
  }
})
