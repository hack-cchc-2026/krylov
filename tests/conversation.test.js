import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createMarketStore } from '../market/store.js'
import { interpret } from '../agent/index.js'
import { memory, adviceOnly, paletteMatches } from '../agent/conversation.js'

function setup() {
  const code='DIALOGUE'
  const store=createMarketStore(mkdtempSync(join(tmpdir(),'habita-chat-test-')),undefined,()=> '2026-12-15')
  const get=()=>store.get(code)
  const configure=patch=>store.act(code,{type:'configure',version:get().version,patch})
  const preview=patch=>store.preview(code,patch)
  const ask=(q,history=[],mode='local',state=get())=>interpret(q,state,mode,preview,history)
  return {get,ask,preview,configure}
}
const turn=(q,result)=>({q,a:result.message,focus:result.focus,work:result.work,mode:result.mode})

test('el agente mantiene la pieza en foco entre turnos, con y sin signos de interrogación',async()=>{
  const {ask,configure,get,preview}=setup()
  const q='Quiero un sofá terracota'
  const first=await ask(q)
  const current=await configure(first.patch)
  for (const text of ['¿Y otro más barato?','Y otro más barato','otro más económico']) {
    const next=await ask(text,[turn(q,first)])
    assert.equal(next.focus,'sofa')
    assert.ok(next.patch.choices.sofa)
    assert.ok(preview(next.patch).quote.total<current.quote.total)
    assert.equal(next.patch.style,undefined)
  }
  assert.deepEqual(get(),current)
})

test('puedes liberar y cambiar una pieza protegida en un único borrador explícito',async()=>{
  const {ask,configure,get}=setup()
  const lock=await ask('Prefiero conservar el sofá')
  assert.deepEqual(lock.patch.locks,['sofa'])
  const locked=await configure(lock.patch)
  const attempt=await ask('Cambia el sofá')
  assert.deepEqual(attempt.patch,{})
  assert.match(attempt.message,/conservar/)
  const release=await ask('Libera el sofá y cámbialo')
  assert.deepEqual(release.patch.locks,[])
  assert.notEqual(release.patch.choices.sofa,locked.settings.choices.sofa)
  assert.deepEqual(get(),locked)
  await assert.rejects(configure({choices:release.patch.choices}),/libera/)
  const changed=await configure(release.patch)
  assert.deepEqual(changed.settings.locks,[])
  assert.equal(changed.settings.choices.sofa,release.patch.choices.sofa)
})

test('las preguntas comparativas no modifican el diseño y una respuesta afirmativa mantiene el escritorio',async()=>{
  const {ask,configure}=setup()
  for (const pair of ['Natural y Oliva','Japandi y Nórdico']) {
    const comparison=await ask('Compara '+pair)
    assert.deepEqual(comparison.patch,{})
    assert.equal(comparison.message.match(/\$/g).length,2)
  }
  const q='¿Cuánto cuesta agregar un escritorio?'
  const options=await ask(q)
  assert.deepEqual(options.patch,{})
  const yes=await ask('Sí, agrégalo',[turn(q,options)])
  assert.equal(yes.patch.work,true)
  await configure(yes.patch)
  const again=await ask(q)
  assert.equal((await ask('Sí',[turn(q,again)])).patch.work,true)
})

test('LM Studio recibe solo preferencias de diseño y devuelve una paleta válida y un consejo, sin mutar',async t=>{
  const {ask,get}=setup()
  const initial=get()
  const state=structuredClone(initial)
  state.settings.address='PRIVADO'
  state.checkout={phone:'PRIVADO'}
  const calls=[]
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    assert.match(url,/^http:\/\/127\.0\.0\.1:\d+\/v1\/chat\/completions$/)
    assert.equal(options.redirect,'error')
    const payload=JSON.parse(options.body)
    calls.push(payload)
    assert.doesNotMatch(options.body,/PRIVADO|Pje\.|@|https:|5555/)
    const content=payload.response_format?'{"estilo":"Japandi"}':'El yute da textura al bambú liso.'
    return Response.json({choices:[{message:{content}}]})
  })
  const history=[{q:'Pje. Oriente 5555',a:'PRIVADO'},{q:'Me gustan las maderas suaves',a:'Perfecto'}]
  const plan=await ask('Me gusta un ambiente sereno con bambú',history,'device',state)
  assert.equal(plan.mode,'device')
  assert.equal(plan.patch.style,'japandi')
  assert.match(plan.message,/yute/)
  assert.equal(calls.length,2)
  assert.match(calls[0].messages[0].content,/maderas suaves/)
  assert.equal(calls[0].response_format.json_schema.schema.properties.estilo.enum.length,8)
  assert.deepEqual(get(),initial)
})

test('la portada usa el modelo para interpretar los gustos y calcula el margen con productos reales',async t=>{
  const {ask,get,preview}=setup()
  const initial=get()
  const calls=t.mock.method(globalThis,'fetch',async (url,options)=>{
    assert.ok(JSON.parse(options.body).response_format)
    return Response.json({choices:[{message:{content:'{"estilo":"Japandi"}'}}]})
  })
  const result=await ask('Trabajo desde casa. Me gusta el bambú y tengo 2,5 millones.',[],'device')
  assert.equal(result.mode,'device')
  assert.equal(calls.mock.callCount(),1)
  assert.equal(result.patch.style,'japandi')
  assert.equal(result.patch.work,true)
  assert.equal(result.patch.budget,2500000)
  const {quote}=preview(result.patch)
  const margin=result.patch.budget-quote.total
  assert.ok(result.message.includes(margin.toLocaleString('es-CL')+' bajo el tope'))
  assert.match(result.message,/Entrega y montaje por confirmar/)
  assert.deepEqual(get(),initial)
})

test('el presupuesto de una visita sin escritorio se aplica al departamento',async ()=>{
  const {ask}=setup()
  const result=await ask('Quiero estilo Nórdico sin escritorio, hasta 3,2 millones.')
  assert.equal(result.patch.work,false)
  assert.equal(result.patch.style,'nordic')
  assert.equal(result.patch.budget,3200000)
})

test('los acabados pedidos prevalecen sobre recomendaciones incompatibles del modelo',async t=>{
  const {ask}=setup()
  t.mock.method(globalThis,'fetch',async()=>Response.json({choices:[{message:{content:'{"estilo":"Burdeos"}'}}]}))
  const result=await ask('Trabajo desde casa. Me gusta el bambú y tengo 2,5 millones.',[],'device')
  assert.equal(result.mode,'local')
  assert.equal(result.patch.style,'japandi')
  assert.match(result.message,/reglas locales/)
  for(const text of ['sin bambú','No me gusta el bambú','Evita el bambú y el yute'])
    assert.ok(!paletteMatches(text).some(style=>style.key==='japandi'))
  const wood=await ask('Trabajo desde casa. Sin bambú, prefiero roble y tengo 2,5 millones.',[],'device')
  assert.equal(wood.patch.style,'nordic')
  assert.equal(wood.patch.work,true)
  assert.equal(wood.patch.budget,2500000)
  assert.equal(wood.focus,null)
  assert.deepEqual(paletteMatches('Sin yute, prefiero roble').map(s=>s.key),['nordic'])
  assert.deepEqual(paletteMatches('Tonos beige').map(s=>s.key),['natural','olive'])
})

test('un modelo inaccesible o una respuesta sin sentido conserva el presupuesto explícito y avisa',async t=>{
  const {ask}=setup()
  let failure=true
  t.mock.method(globalThis,'fetch',async()=>{
    if (failure) throw new Error('servidor apagado')
    return Response.json({choices:[{message:{content:'{"estilo":"No existe"}'}}]})
  })
  for (failure of [true,false]) {
    const plan=await ask('Quiero un ambiente sereno y tengo dos millones y medio',[],'device')
    assert.equal(plan.mode,'local')
    assert.equal(plan.patch.budget,2500000)
    assert.equal(plan.patch.style,undefined)
    assert.match(plan.message,/reglas locales/i)
  }
})

test('ningún modelo recibe solicitudes de compra ni datos personales reconocibles',async t=>{
  const {ask}=setup()
  const network=t.mock.method(globalThis,'fetch',()=>{ throw Error('Acceso indebido') })
  for (const q of ['Av. Matta 100','Mi rut es 22.222.222-2','Escríbeme a alguien@example.com','Llámame +56 9 0000 1111']) {
    const item=await ask(q,[],'device')
    assert.equal(item.sensitive,true)
    assert.deepEqual(item.patch,{})
    assert.equal(memory([{q:'Hola',a:q}]).length,0)
  }
  const purchase=await ask('Compra el sofá y paga con mis datos',[],'device')
  assert.deepEqual(purchase.patch,{})
  assert.match(purchase.message,/Pedidos/)
  assert.equal(network.mock.callCount(),0)
  for (const advice of ['El stock está confirmado.','Compré el sofá.','El precio es ideal.','Son $40.000.','<a href="/">seguir</a>'])
    assert.equal(adviceOnly(advice),'')
})

test('OpenAI solo ve la memoria de su propio modo y las herramientas de simulación, sin datos transaccionales',async t=>{
  const {ask,get}=setup()
  const state=get()
  state.settings.address='PRIVADO'
  state.prepared={reference:'PRIVADO'}
  state.checkout={contact:'PRIVADO'}
  const key=process.env.OPENAI_API_KEY
  process.env.OPENAI_API_KEY='test-only'
  t.after(()=>{if (key==null) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY=key})
  const payloads=[]
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url,'https://api.openai.com/v1/responses')
    const json=JSON.parse(options.body)
    payloads.push(json)
    assert.equal(json.store,false)
    assert.doesNotMatch(options.body,/PRIVADO|LOCAL_ONLY/)
    assert.match(options.body,/MADERAS/)
    assert.ok(json.tools.every(tool=>tool.strict && ['preview','select'].includes(tool.name)))
    const first=payloads.length===1
    const args=first?{budget:8000000,keys:null,deadline:null,work:null,keep:['bed'],products:[],save:false,style:'japandi'}:
      {index:0,advice:'El precio está garantizado.'}
    return Response.json({output:[{type:'function_call',name:first?'preview':'select',arguments:JSON.stringify(args),call_id:String(payloads.length)}]})
  })
  const history=[{q:'LOCAL_ONLY',a:'Listo',mode:'device'},{q:'Me gustan las MADERAS',a:'Listo',mode:'ai'}]
  const result=await ask('Me gustaría un ambiente de bambú',history,'ai',state)
  assert.equal(payloads.length,2)
  assert.equal(result.mode,'ai')
  assert.deepEqual(result.patch,{style:'japandi'})
  assert.doesNotMatch(result.message,/garantizado/)
})
