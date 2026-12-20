import test from 'node:test'
import assert from 'node:assert/strict'
import {getEventListeners} from 'node:events'
import {WebGLRenderTarget} from 'three'
import {lightBuffers} from '../public/motion-quality.js'

test('la luz conserva la resolución, libera los destinos ocultos y recupera ambos modos',()=>{
  const page=new EventTarget()
  const targets=[4,0,0,0].map(samples=>new WebGLRenderTarget(1,1,{samples}))
  const prepare=lightBuffers(page,targets.slice(0,2),targets.slice(2))
  const sizes=()=>targets.map(t=>[t.width,t.height,t.samples])
  const listeners=()=>getEventListeners(page,'visibilitychange').length
  const visible=show=>{
    page.hidden=!show
    page.dispatchEvent(new Event('visibilitychange'))
  }
  prepare(1329,1203)
  assert.deepEqual(sizes(),[[1329,1203,4],[1329,1203,0],[665,602,0],[665,602,0]])
  const releases=targets.map(()=>0)
  targets.forEach((t,i)=>t.addEventListener('dispose',()=>releases[i]++))
  for(let i=0;i<60;i++)prepare(1329,1203)
  assert.equal(listeners(),1)
  assert.deepEqual(releases,[0,0,0,0])
  visible(false)
  assert.equal(listeners(),0)
  assert.deepEqual(releases,[1,1,1,1])
  visible(true)
  prepare(1329,1203)
  assert.equal(listeners(),1)
  assert.deepEqual(releases,[1,1,1,1])
  prepare(780,1688)
  assert.deepEqual(sizes(),[[780,1688,4],[780,1688,0],[390,844,0],[390,844,0]])
  assert.deepEqual(releases,[2,2,2,2])
  visible(false)
  assert.deepEqual(releases,[3,3,3,3])
  assert.equal(listeners(),0)
})
