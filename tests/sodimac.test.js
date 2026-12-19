import test from 'node:test'
import assert from 'node:assert/strict'
import {matchesProduct,readBasket,resolveDelivery} from '../checkout/sodimac.js'

test('Sodimac valida el SKU de producto y el vendedor, incluso en marketplace',()=>{
  const page = 'SOFA GALICIA\nVendido por \nMuebles Caburga\nSeller Info\nCód. del producto: 132851667\nCód. tienda: 132851668'
  const line = {seller:'MUEBLES CABURGA',sku:'132851667'}
  assert.ok(matchesProduct(page,line))
  assert.ok(!matchesProduct(page,{...line,sku:'132851668'}))
  assert.ok(!matchesProduct(page.replace('132851667','132851667-2'),line))
  assert.ok(!matchesProduct(page,{...line,seller:'Sodimac'}))
  assert.ok(!matchesProduct(page,{...line,seller:'Muebles'}))
})

test('Sodimac comprueba las cantidades con el total publicado tras descuentos',()=>{
  const page = 'Entrega en Ñuñoa\nResumen de la compra\nProductos (3)\n$359.970\nDescuentos (1)\n- $66.900\nTotal:\n$293.070\nContinuar'
  const rows = [['qty-146410479','2'],['qty-110456163','1']]
  assert.deepEqual(readBasket(page,rows,'Ñuñoa'),{localized:true,subtotal:293070,quantities:{146410479:2,110456163:1}})
  assert.equal(readBasket(page,rows,'Santiago').localized,false)
  assert.equal(readBasket(page,rows.slice(1),'Ñuñoa').subtotal,null)
  assert.equal(readBasket(page.replace('Total:','Subtotal:'),rows,'Ñuñoa').subtotal,null)
  assert.equal(readBasket('',[],'Ñuñoa').subtotal,null)
})

test('Sodimac diferencia la contradicción del despacho rechazado y la comuna incorrecta',()=>{
  const modal = 'En tienda\nEnvio\nRetiro\nÑuñoa, Metropolitana De Santiago\nNo disponible para envío.'
  assert.deepEqual(resolveDelivery('Envío a domicilio\nLlega mañana',modal,'Ñuñoa'),{conflict:true})
  assert.deepEqual(resolveDelivery('Sin envío a domicilio',modal,'Ñuñoa'),{unavailable:true})
  assert.equal(resolveDelivery('Envío a domicilio',modal,'Vitacura'),null)
  const price = modal.replace('No disponible para envío.','Llega mañana\n$7.990')
  assert.deepEqual(resolveDelivery('Sin envío a domicilio',price,'Ñuñoa'),{conflict:true})
  assert.equal(resolveDelivery('Envío a domicilio',price,'Ñuñoa')?.options?.[0]?.cost,7990)
})
