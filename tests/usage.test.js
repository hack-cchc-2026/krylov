import assert from 'node:assert/strict'
import test from 'node:test'
import {createMeter,estimate,requestResponse} from '../features/usage.js'

const voice={input_tokens:1000,output_tokens:100,
  input_token_details:{audio_tokens:100,text_tokens:900,cached_tokens:200,
    cached_tokens_details:{audio_tokens:20,text_tokens:180}},
  output_token_details:{audio_tokens:0,text_tokens:100,reasoning_tokens:70}}
const photo={input_tokens:1500,output_tokens:400,
  input_tokens_details:{cached_tokens:1000,cache_write_tokens:250,
    cache_write_tokens_details:{ttl_30m_tokens:200,ttl_12h_tokens:50}}}
const agent={input_tokens:200,output_tokens:10,input_tokens_details:{cached_tokens:100}}

test('la foto usa los dos plazos de caché y el texto reconoce versiones fechadas',()=>{
  assert.equal(estimate('gpt-6.1-terra',photo),2_675_000)
  assert.equal(estimate('gpt-5.4-mini-2026-03-17',agent),127_500)
  assert.equal(estimate('gpt-6.1-terra',{input_tokens:10,output_tokens:1}),15_000)
})

test('voz separa audio y texto sin duplicar caché ni razonamiento',()=>{
  assert.equal(estimate('gpt-realtime-2.1',voice),7_920_000)
  assert.equal(estimate('gpt-realtime-2',{...voice,output_token_details:{audio_tokens:10}}),8_320_000)
  assert.equal(estimate('gpt-realtime-2.1',{input_tokens:20,output_tokens:0}),null)
})

test('el total y el presupuesto pertenecen a esta ejecución, sin impedir sobregiros',()=>{
  const lines=[]
  const log=line=>lines.push(line)
  const m=createMeter('0,01',log)
  m.start()
  m.record('voice','gpt-realtime-2.1',voice)
  m.record('photo','gpt-6.1-terra',photo)
  m.record('agent','gpt-5.4-mini',agent)
  assert.match(lines[0],/restante USD 0.010000/)
  assert.match(lines[1],/Voz · 1100 tokens .*USD 0.007920 · acumulado USD 0.007920 · presupuesto restante USD 0.002080/)
  assert.match(lines[2],/Mueble 3D .*USD 0.002675 · acumulado USD 0.010595 · presupuesto excedido en USD 0.000595/)
  assert.match(lines[3],/texto .*USD 0.0001275 · acumulado USD 0.0107225/)
  createMeter('',log).start()
  assert.match(lines.at(-1),/acumulado USD 0.000000 · sin presupuesto/)
})

test('un uso ausente, modelo desconocido o campos incoherentes dejan el total parcial',()=>{
  const lines=[]
  const m=createMeter('',line=>lines.push(line))
  for(const bad of [undefined,{}, {...agent,input_tokens:1}, {...agent,output_tokens:-1}])
    m.record('agent','gpt-5.4-mini',bad)
  m.record('agent','desconocido',agent)
  assert.ok(lines.every(l=>l.includes('importe sin confirmar')))
  m.record('photo','gpt-6.1-terra',photo)
  assert.match(lines.at(-1),/acumulado parcial USD 0.002675/)
})

test('una respuesta incompleta se cobra antes de interpretar su contenido, sin exponerlo',async t=>{
  const lines=[]
  t.mock.method(console,'log',line=>lines.push(line))
  const body={model:'gpt-6.1-terra',input:'privado'}
  const response={status:'incomplete',usage:photo,output:[{text:'privado'}]}
  const result=await requestResponse('photo',body,null,async()=>Response.json(response))
  assert.equal(result.status,'incomplete')
  assert.equal(lines.length,1)
  assert.match(lines[0],/Mueble 3D · 1900 tokens .*USD 0.002675/)
  assert.doesNotMatch(lines[0],/privado/)
})
