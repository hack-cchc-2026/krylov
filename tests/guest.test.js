// Contratos de lectura sintéticos. Estos precios y fechas solo ejercitan
// el lector local y no son ofertas de las tiendas.
import test from 'node:test'
import assert from 'node:assert/strict'
import { summaryQuote } from '../checkout/summary.js'
import { guestRoute,guestReceipt } from '../checkout/guest.js'

const place={street:'Av. Irarrázaval',number:'3550',district:'Ñuñoa'}
const address='Avenida Irarrázaval 3550, Ñuñoa'
const ikea='IKEA Chile',rosen='Rosen Chile'
const linen={sku:'16015895',qty:1,subtotal:449990,supplier:rosen}
const item='SKU 16015895\nCantidad: 1\nDisponible para despacho'
const summary=['Despacho a domicilio',address,'Entrega el 28 de diciembre',item,
  'Subtotal $449.990','Costo de envío $19.990','Total $469.980'].join('\n')
const quote=(text=summary,lines=[linen],store=rosen)=>summaryQuote(text,store,lines,place,'2026-12-15')
const expected={source:'checkout',addressMatched:true,stockVerified:true,cost:19990,date:'2026-12-28',subtotal:449990}

test('La tarifa de Rosen y el stock por domicilio exigen evidencias distintas',()=>{
  assert.deepEqual(quote(),expected)
  assert.deepEqual(quote(summary.replace(address,'AV. IRARRAZAVAL N° 3550\nÑUÑOA')),expected)
  assert.deepEqual(quote(summary.replace(item,'')),{...expected,stockVerified:false})
  assert.deepEqual(quote(summary.replace('Cantidad: 1','')),{...expected,stockVerified:false})
  assert.deepEqual(quote(summary.replace('Disponible para despacho','')),{...expected,stockVerified:false})
  assert.deepEqual(quote(summary.replace('$19.990','Sin costo').replace('$469.980','$449.990')),{...expected,cost:0})
})

test('IKEA exige todas las líneas, incluso cuando repite el subtotal accesible',()=>{
  const lines=[{sku:'004.572.35',qty:2,subtotal:119980,supplier:ikea},{sku:'000.123.45',qty:1,subtotal:330010,supplier:ikea}]
  const block='N° de artículo: 004.572.35\nCantidad: 2\nEn stock\n000.123.45\nCant. 1\nStock disponible'
  const text=summary.replace(item,block).replace('Subtotal $449.990','Subtotal\n$449.990\n$449990')
  assert.deepEqual(quote(text,lines,ikea),expected)
  assert.equal(quote(text.replace('Cantidad: 2','Cantidad: 1'),lines,ikea),null)
  assert.equal(quote(text.replace('000.123.45','004.572.35'),lines,ikea),null)
  assert.equal(quote(text.replace('000.123.45',''),lines,ikea),null)
  assert.equal(quote(text.replace('000.123.45','SKU 111.222.33'),lines,ikea),null)
})

test('No lee un destino incompleto, diferente o contradictorio',()=>{
  for(const bad of ['Ñuñoa','Irarrázaval 3550, Ñuñoa','Av. Irarrázaval 3550','Avenida Irarrázaval 3550, La Reina',
    address+'\n'+address,address.replace('3550','35501'),address.replace('3550','355'),address.replace('Irarrázaval','Grecia'),
    'Dirección de facturación: '+address,address+'\nDirección de entrega: Av. Grecia 350, Ñuñoa'])
    assert.equal(quote(summary.replace(address,bad)),null,bad)
})
test('Rechaza stock negativo, fechas ambiguas, cambios de carrito y tarifas sin confirmar',()=>{
  for(const [part,bad] of [
    ['Cantidad: 1','Cantidad: 2'],['16015895','16015896'],['Disponible para despacho','No disponible'],
    ['Entrega el 28 de diciembre','Entrega el 28 o 29 de diciembre'],['28 de diciembre','15 de noviembre de 2026'],
    ['28 de diciembre','29 de febrero de 2027'],['Entrega el 28 de diciembre','Venta el 28 de diciembre'],
    ['$19.990','Desde $19.990'],['$19.990','$19,990'],['$469.980','$469.981'],
    ['Subtotal $449.990','Subtotal $449.991'],['Costo de envío $19.990','Retiro $19.990'],
    ['Total $469.980','Total $469.980\nTotal $469.980'],['$19.990','$19.990\nDespacho gratis'],
    ['SKU 16015895','SKU 16015895\nSKU 16015895'],['Disponible para despacho','Sin cobertura'],
    ['Disponible para despacho','Stock por confirmar'],['28 de diciembre','28 de diciembre\nLlega mañana']
  ])assert.equal(quote(summary.replace(part,bad)),null,bad)
  assert.equal(quote(summary,[{...linen,subtotal:439990}]),null)
  assert.equal(quote(summary,[linen],ikea),null)
  assert.equal(quote(summary,[linen],'Sodimac'),null)
})
test('El lector limita tienda, origen, ruta y etapa antes de leer el contenido',async()=>{
  assert.equal(guestRoute('https://www.ikea.com/cl/es/checkout/details',ikea),'identity')
  assert.equal(guestRoute('https://www.rosen.cl/checkout/cart/',rosen),'cart')
  assert.equal(guestRoute('https://www.rosen.cl/checkout/#shipping',rosen),'review')
  for(const url of ['http://www.rosen.cl/checkout/','https://www.rosen.cl.ejemplo.cl/checkout/',
    'https://www.rosen.cl/checkout/#payment','https://www.rosen.cl/checkout/payment',
    'https://www.ikea.com/cl/es/checkout/summary','https://user@www.rosen.cl/checkout/']){
    assert.equal(guestRoute(url,rosen),null)
    assert.equal((await guestReceipt({url:()=>url},rosen,[linen],place)).quote,null)
  }
})
