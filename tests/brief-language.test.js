import test from 'node:test'
import assert from 'node:assert/strict'
import { privateText, memory } from '../agent/conversation.js'
import { interpret } from '../agent/index.js'
import { parse } from '../agent/local.js'
import { listings } from '../market/catalog.js'

const state={market:true,today:'2026-12-16',catalog:listings,
  settings:{budget:3_000_000,work:false,locks:[],keys:'2026-12-16',deadline:'2026-12-18'}}

test('trabajar desde casa y dar un presupuesto permite personalizar la unidad',()=>{
  for(const q of [
    'Trabajo desde casa y tengo 2,5 millones',
    'Trabajo desde casa y tengo 2,5 millones. Quiero estilo Japandi.',
    'Trabajo desde casa. Quiero estilo Japandi y un tope de $2.500.000.',
    'Trabajo desde casa, estilo Japandi, hasta 2,5 millones.',
    'Estilo Japandi. Trabajo desde casa y tengo $2.500.000.'
  ]){
    assert.equal(privateText(q),false,q)
    const {patch,style}=parse(q,state)
    assert.equal(patch.budget,2_500_000,q)
    assert.equal(patch.work,true,q)
    if(q.includes('Japandi'))assert.equal(style.key,'japandi',q)
    assert.equal(memory([{q,a:'Entendido'}]).length,1,q)
  }
})

test('el presupuesto no oculta un domicilio ni habilita enviar datos personales al modelo',async t=>{
  const network=t.mock.method(globalThis,'fetch',()=>{throw Error('Acceso indebido')})
  for(const q of [
    'Trabajo desde casa 4 y tengo 2,5 millones',
    'Trabajo desde casa número 7 y tengo $2.500.000',
    'Casa 12. Trabajo desde casa y tengo 2,5 millones',
    'Trabajo desde casa y tengo 2,5 millones. Calle Norte 8',
    'Trabajo desde casa y tengo 2,5 millones. Depto 604',
    'Trabajo desde casa y tengo $2.500.000. Av. Matta 100',
    'Trabajo desde casa y tengo 2,5 millones. Contacto a@example.com',
    'Trabajo desde casa y tengo 2,5 millones. Llámame al +56 9 0000 1111',
    'Trabajo desde casa y tengo $2.500.000. RUT 22.222.222-2',
    'Trabajo desde casa y tengo 604'
  ]){
    const result=await interpret(q,state,'device',()=>assert.fail('Se generó una propuesta'))
    assert.equal(result.sensitive,true,q)
    assert.deepEqual(result.patch,{},q)
    assert.deepEqual(memory([{q,a:'Entendido'}]),[],q)
  }
  assert.equal(network.mock.callCount(),0)
})
