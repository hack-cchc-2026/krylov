import test from 'node:test'
import assert from 'node:assert/strict'
import {today,dayAfter} from '../engine/calendar.js'
import { identifySodimacStep, readSodimacHome, sodimacHomeQuote } from '../checkout/sodimac-home.js'

// Casos de contrato locales. Ninguno de estos datos se envía al comercio ni
// representa una tarifa validada en un checkout autenticado.
const line={sku:'110007607',qty:1,subtotal:279990,supplier:'Sodimac',seller:'Sodimac'}
const place={street:'Av. Irarrázaval',number:'3550',district:'Ñuñoa'}
const address='Avenida Irarrázaval 3550, Ñuñoa'
const item='Cód. del producto: 110007607\nVendido por Sodimac\nCantidad: 1\nStock disponible'
const summary='Resumen de la compra\nProductos (1)\n$449.990\nDescuentos (1)\n- $170.000\nEnvío a domicilio\n$7.990\nTotal:\n$287.980'
const text=['Envío a domicilio',address,'Llega mañana',item,summary].join('\n')
const quote=(value=text,lines=[line])=>sodimacHomeQuote(value,lines,place,'2026-12-15')
const expected={source:'checkout',addressMatched:true,stockVerified:true,date:'2026-12-16',cost:7990,subtotal:279990}

test('Sodimac calcula el neto y verifica SKU, tienda, unidades y stock por domicilio',()=>{
  assert.deepEqual(quote(),expected)
  assert.deepEqual(quote(text.replace(address,'AV. IRARRAZAVAL N° 3550\nÑUÑOA')),expected)
  assert.deepEqual(quote(text.replace('mañana','el 16 de diciembre')),expected)
  assert.deepEqual(quote(text.replace('Llega mañana','Fecha de entrega:\n16 de diciembre')),expected)
  assert.deepEqual(quote(text.replace('$7.990','Gratis').replace('$287.980','$279.990')),{...expected,cost:0})
  assert.deepEqual(quote(text.replace(item,'')),{...expected,stockVerified:false})
  assert.deepEqual(quote(text.replace('Stock disponible','')),{...expected,stockVerified:false})
})

test('Sodimac descarta ambigüedad, comuna sin calle, mezcla de modalidades y contradicción',()=>{
  for(const other of ['Entrega en Ñuñoa','Irarrázaval 3550A, Ñuñoa','Irarrázaval 3550, Ñuñoa Norte',
    'Irarrázaval 35500, Ñuñoa','Irarrázaval 3550, Providencia','Nueva Irarrázaval 3550, Ñuñoa']) {
    assert.equal(quote(text.replace(address,other)),null,other)
  }
  for(const extra of ['Av. Irarrázaval 1550, Ñuñoa','Calle del Lago 22, Santiago','Irarrázaval 3550, Ñuñoa',
     'Entrega por calcular','2 entregas','Costo referencial','Sujeto a disponibilidad']){
    assert.equal(quote(text.replace(address,address+'\n'+extra)),null,extra)
  }
  for(const [find,value] of [['mañana','entre el 17 y el 18 de diciembre'],['mañana','el 14 de diciembre'],
    ['mañana','el 16 de diciembre\nLlega mañana'],['mañana','mañana o el 18 de diciembre'],['Stock disponible','Sin stock'],['Stock disponible','No disponible'],
    ['mañana','mañana y el 18 de diciembre'],['mañana','mañana\nOtra entrega el 20 de diciembre'],['$7.990','$7.990 - $8.900'],
    ['Stock disponible','Retiro en tienda'],['Cantidad: 1','Cantidad: 2'],['Vendido por Sodimac','Vendido por Otro vendedor'],
    ['110007607','110007608'],['Productos (1)','Productos (2)'],['$449.990','$449.991'],['$170.000','$160.000'],
    ['$287.980','$287.990'],['$7.990','desde $7.990'],['$7.990',''],['$7.990','$7.990\nEnvío $7.990'],
    ['$7.990','$7.990,01'],['$287.980','$287.980\nTotal: $287.980'],['Envío a domicilio','Facturación']]){
    assert.equal(quote(text.replace(find,value)),null,value)
  }
})

test('Sodimac no divide la tarifa de un carro de varias líneas ni adjudica stock al vendedor incorrecto',()=>{
  const lamp={...line,sku:'987654321',seller:'Retail',qty:2,subtotal:20000}
  const cart=text.replace(item,item+'\nSKU 987654321\nVendido por Retail\nCantidad: 2\nStock disponible')
    .replace('Productos (1)','Productos (3)').replace('449.990','469.990').replace('287.980','307.980')
  assert.deepEqual(quote(cart,[line,lamp]),{...expected,subtotal:299990})
  assert.equal(quote(cart,[line]),null)
  assert.equal(quote(cart,[line,{...lamp,seller:'Sodimac'}]),null)
  assert.equal(quote(cart,[line,lamp,line]),null)
  assert.equal(quote(cart.replace('SKU 987654321',''),[line,lamp]),null)
  assert.equal(quote(cart.replace('Stock disponible',''),[line,lamp]).stockVerified,false)
})

test('Sodimac solo inspecciona la pantalla de entrega oficial y se detiene ante identificación',async()=>{
  for (const url of ['https://www.sodimac.cl.ejemplo.invalid/sodimac-cl/checkout/delivery',
    'http://www.sodimac.cl/sodimac-cl/checkout/delivery','https://www.sodimac.cl/sodimac-cl/checkout/payment',
    'https://www.sodimac.cl/sodimac-cl/articulo/110007607']){
    assert.equal(await identifySodimacStep({url:()=>url}),null)
    assert.equal(await readSodimacHome({url:()=>url},[line],place),null)
  }
  const valid='https://www.sodimac.cl/sodimac-cl/'
  assert.equal(await identifySodimacStep({url:()=>valid+'basket'}),'cart')
  let path='checkout/delivery'
  const page={url:()=>valid+path,locator:()=>({evaluate:async()=>({step:'identity'})})}
  assert.equal(await identifySodimacStep(page),'identity')
  assert.equal(await readSodimacHome(page,[line],place),null)
  const body={innerText:text,querySelectorAll:()=>[]}
  page.locator=()=>({evaluate:(read,include)=>read(body,include)})
  assert.equal(await identifySodimacStep(page),'review')
  assert.deepEqual(await readSodimacHome(page,[line],place),{...expected,date:dayAfter(today(),1)})
  body.innerText='Ingresa tu correo electrónico para continuar\n'+text
  assert.equal(await identifySodimacStep(page),'identity')
  assert.equal(await readSodimacHome(page,[line],place),null)
  page.locator=()=>({evaluate:async()=>{path='checkout/payment';return {step:'review',text}}})
  assert.equal(await readSodimacHome(page,[line],place),null)
})
