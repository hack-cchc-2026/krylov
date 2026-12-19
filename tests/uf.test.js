import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createUFReader, readUF } from '../market/uf.js'
import { convertUF } from '../public/uf-value.js'
import { createMarketStore } from '../market/store.js'
import { interpret } from '../agent/index.js'

const date = '2026-12-16'
const source = 'https://www.sii.cl/valores_y_fechas/uf/uf2026.htm'
const rate = {date, source, cents:4155804}
const page = (value='41.558,04') => [
  '<h2 class="title">UF 2026</h2>',
  '<table><th colspan="6"><h2>Noviembre</h2></th><tr><th><strong>16</strong></th><td>41.337,27</td></tr></table>',
  '<table><th colspan="6"><h2>Diciembre</h2></th><tr><th><strong>6</strong></th><td>41.481,24</td>',
  '<th width="40"><strong>16</strong></th><td width="200">'+value+'</td></tr></table>',
  '<table id="table_export"><tr><th>Día</th>',
  ...'Ene Feb Mar Abr May Jun Jul Ago Sep Oct Nov Dic'.split(' ').map(m=>'<th>'+m+'</th>'),
  '</tr><tr><th>16</th>', '<td></td>'.repeat(10), '<td>41.337,27</td><td>'+value+'</td></tr></table>',
].join('\n')

test('la UF debe coincidir en las tablas mensual y anual del SII para ese día',()=>{
  assert.equal(readUF(page(),date),4155804)
  assert.equal(readUF(page(),'2026-11-16'),4133727)
  for (const day of ['2026-12-06','2026-12-15','2026-01-16','2025-12-16','2026-12-32'])
    assert.throws(()=>readUF(page(),day))
  for (const html of [page(''),page('41,558.04'),page('41.55,80'),page('0.000,00'),
    page().replace('41.558,04','41.000,00'),page().replace('Dic','Ene'),page()+page()])
    assert.throws(()=>readUF(html,date))
})

test('una solicitud diaria comparte solo la tabla pública. No se arrastra el día anterior',async()=>{
  let clock = date, calls = 0
  const read = createUFReader(async(url,options)=>{
    calls++
    assert.equal(url,source)
    assert.deepEqual(Object.keys(options).sort(),['redirect','signal'])
    assert.equal(options.redirect,'error')
    return new Response(page())
  },()=>clock)
  assert.deepEqual(await Promise.all([read(),read()]),[rate,rate])
  assert.deepEqual(await read(),rate)
  assert.equal(calls,1)
  clock='2026-12-17'
  await assert.rejects(read())
  assert.equal(calls,2)
})

test('se rechaza una respuesta con error o recibida pasado el cambio de día y se permite volver a consultar',async()=>{
  let clock = date
  const read = createUFReader(async()=>{
    clock='2026-11-16'
    return new Response(page())
  },()=>clock)
  await assert.rejects(read())
  assert.equal((await read()).date,clock)
  const failed = createUFReader(async()=>new Response(page(),{status:502}),()=>date)
  await assert.rejects(failed())
})

test('el tope se trunca al peso, sin redondear al alza ni interpretar miles ambiguos',()=>{
  assert.equal(convertUF('60',rate.cents),2493482)
  assert.equal(convertUF('60,5',rate.cents),2514261)
  assert.equal(convertUF('60.50',rate.cents),2514261)
  assert.equal(convertUF('0,01',rate.cents),415)
  assert.equal(convertUF('1',4155899),41558)
  for(const input of ['0','0,00','-5','60.000','60,000','2,0.3','6E1','  ','999999'])
    assert.equal(convertUF(input,rate.cents),null)
})

function setup() {
  const store = createMarketStore(mkdtempSync(join(tmpdir(),'habita-uf-')),undefined,()=>date)
  const code = 'UFTEST01'
  const get = ()=>store.get(code)
  const ask = (text, read=async()=>rate) => interpret(text,get(),'device',p=>store.preview(code,p),[],undefined,read)
  return {ask,get}
}

test('el chat usa el tope UF en el borrador con fecha y equivalencia, sin compartir datos ni guardar cambios',async()=>{
  const {ask,get} = setup()
  const initial = get()
  for (const text of ['Tengo 60 UF para amoblar mi departamento','60 UF de presupuesto','Presupuesto de UF 60','60UF','60 unidades de fomento']) {
    const result = await ask(text,async(...args)=>{assert.equal(args.length,0);return rate})
    assert.equal(result.mode,'local')
    assert.equal(result.patch.budget,2493482)
    assert.match(result.message,/60 UF .*2\.493\.482 CLP .*SII .*16 dic 2026/)
  }
  const changes = await ask('Estilo Japandi, con escritorio y presupuesto de 60,5 UF')
  assert.equal(changes.patch.budget,2514261)
  assert.equal(changes.patch.style,'japandi')
  assert.equal(changes.patch.work,true)
  assert.deepEqual(get(),initial)
})

test('preguntar por el valor de la UF o su equivalente en pesos conserva la propuesta',async()=>{
  const {ask} = setup()
  for (const text of ['UF','¿Cuál es la UF de hoy?','¿A cuánto está la UF?']) {
    const result = await ask(text)
    assert.deepEqual(result.patch,{})
    assert.match(result.message,/41\.558,04 .*SII/)
  }
  const result = await ask('¿Cuánto son 60 UF?')
  assert.deepEqual(result.patch,{})
  assert.match(result.message,/2\.493\.482 CLP/)
})

test('sin dato vigente o con moneda ambigua se deriva a Preferencias y jamás se usa la cifra como pesos',async()=>{
  const {ask} = setup()
  for(const text of ['Presupuesto de 60.000 UF','Presupuesto de 60 UF y 65 UF','Sofá de 60 UF',
    'Mi presupuesto de 60 UF para el sofá','Arriendo de 60 UF','Presupuesto en UF y $600.000','60 UF + $40.000','Aumenta el presupuesto en 20 UF']) {
    const result=await ask(text)
    assert.deepEqual(result.patch,{},text)
    assert.match(result.message,/Preferencias/,text)
  }
  for(const read of [async()=>{throw new Error('Sin acceso')},async()=>({...rate,date:'2026-12-15'})]) {
    const result=await ask('Quiero un estilo Nórdico y presupuesto de 60 UF',read)
    assert.deepEqual(result.patch,{})
    assert.match(result.message,/Preferencias/)
  }
  const guarded = await ask('Calle Nueva 1234, presupuesto de 60 UF')
  assert.ok(guarded.sensitive)
})
