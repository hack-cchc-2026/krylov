import test from 'node:test'
import assert from 'node:assert/strict'
import {motionQuality} from '../public/motion-quality.js'

test('el visor conserva cuatro muestras al girar y tras una pausa aislada',()=>{
  const constrained=motionQuality()
  for(const t of [312,328,344,377,394,411,449,465,481,499,617,633,650,666])assert.equal(constrained(t,true),false)
})

test('presión sostenida activa filtrado espacial solo en movimiento y prueba otra vez MSAA',()=>{
  const constrained=motionQuality()
  for(let i=0;i<6;i++)assert.equal(constrained(50+i*30,true),false)
  assert.equal(constrained(230,true),true)
  assert.equal(constrained(242,false),false)
  assert.equal(constrained(3234,true),true)
  assert.equal(constrained(6310,true),false)
})
