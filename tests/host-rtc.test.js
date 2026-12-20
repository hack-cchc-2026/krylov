import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { connectVoice } from '../public/host/rtc.js'
import { createHost } from '../public/host/mount.js'
import { tools } from '../public/host/commands.js'

// Solo se sustituyen dispositivos y transporte. La negociación, los turnos
// y la cancelación corresponden al código que utiliza el visor.
function session(t, { microphone, unitDesign, ticket, status = 200, expires = Math.floor(Date.now()/1000) + 60 } = {}) {
  const requests = [], sent = [], turns = [], errors = []
  const stats = { ready: 0, interrupts: 0, processing: 0, stops: 0, closes: 0, permissions: 0 }
  const channel = {
    readyState:'open',
    send: message => sent.push(JSON.parse(message)),
    close() {
      channel.readyState = 'closed'
      channel.onclose()
    },
  }
  const track = { stop: () => stats.stops++ }
  const stream = { getTracks: () => [track] }
  navigator.mediaDevices = { async getUserMedia({audio,video}) {
    stats.permissions++
    assert.ok(audio && !video)
    await microphone
    return stream
  } }
  globalThis.RTCPeerConnection = class {
    addTrack(input) {
      assert.equal(input,track)
      assert.equal(track.enabled,false)
    }
    createDataChannel(label) { assert.equal(label,'oai-events'); return channel }
    async createOffer() { return {type:'offer',sdp:'oferta'} }
    async setLocalDescription(value) { assert.equal(value.type,'offer') }
    async setRemoteDescription(value) {
      assert.deepEqual(value,{type:'answer',sdp:'respuesta'})
      channel.onopen()
    }
    close() { stats.closes++ }
  }
  t.mock.method(globalThis,'fetch',async (url,init) => {
    requests.push({url,init})
    if (url.startsWith('/api/'))
      return Response.json({value:'efímera',expires_at:expires},{status,headers:ticket?{'X-Habita-Turn':ticket}:{}})
    return new Response('respuesta')
  })
  const voice = connectVoice({
    saleId:'ARRAY604', unitDesign, version:3,
    ready:() => stats.ready++, interrupt:() => stats.interrupts++, processing:() => stats.processing++,
    onTurn:data => turns.push(data), onError:error => errors.push(error.message),
  })
  t.after(() => {
    voice.close()
    delete navigator.mediaDevices
    delete globalThis.RTCPeerConnection
  })
  const event = (type, fields) => channel.onmessage({data:JSON.stringify({type,...fields})})
  const speak = item_id => event('input_audio_buffer.speech_started',{item_id})
  const commit = item_id => event('input_audio_buffer.committed',{item_id})
  async function ask(id) {
    await speak(id)
    await commit(id)
    return { id:'response-'+id, metadata:sent.at(-1).response.metadata }
  }
  const done = (response, output) => event('response.done',{response:{status:'completed',...response,output}})
  return { voice, requests, stats, sent, turns, errors, event, speak, commit, ask, done, track, channel }
}
const view = { type:'function_call', name:'setView', status:'completed', call_id:'v1', arguments:'{"view":"home"}' }
const light = { ...view, name:'setLighting', call_id:'l1', arguments:'{"lighting":"night"}' }

test('un turno admite dos sustituciones ordenadas y no reenvía la respuesta repetida',async t=>{
  const {ask,done,turns,errors}=session(t)
  await setImmediate()
  const request=await ask('dos')
  const operations=[{kind:'washer',sort:'cheapest'},{kind:'fridge',sort:'expensive'}]
  const output=operations.map((args,i)=>({...view,name:'replaceObject',call_id:'replace'+i,arguments:JSON.stringify(args)}))
  await done(request,output)
  await done(request,output)
  assert.deepEqual(turns,[operations.map(args=>({name:'replaceObject',args}))])
  assert.deepEqual(errors,[])
})

test('la voz ajusta la detección sin respuestas automáticas y reserva el modo mínimo para frases breves',async t=>{
  for (const [model,duration,expected] of [
    ['gpt-realtime-2.1',2700,'minimal'],
    ['gpt-realtime-2.1',4000,undefined],
    ['gpt-realtime-2.1',null,undefined],
    ['otro-modelo',1800,undefined],
  ]) await t.test(model+' · '+duration,async t=>{
    const {sent,event,commit,stats,done,turns}=session(t)
    await setImmediate()
    const vad={type:'semantic_vad',eagerness:'medium',create_response:false,interrupt_response:false}
    await event('session.created',{session:{model,audio:{input:{turn_detection:vad}}}})
    assert.deepEqual(sent,[{type:'session.update',session:{type:'realtime',audio:{input:{
      turn_detection:{...vad,eagerness:'high'},
    }}}}])
    await event('input_audio_buffer.speech_started',{item_id:'uno',audio_start_ms:100})
    await event('input_audio_buffer.speech_stopped',{item_id:'otra',audio_end_ms:800})
    if (duration) await event('input_audio_buffer.speech_stopped',{item_id:'uno',audio_end_ms:100+duration})
    assert.equal(sent.length,1)
    await commit('uno')
    assert.equal(sent.length,2)
    assert.equal(sent[1].type,'response.create')
    assert.equal(sent[1].response.reasoning?.effort,expected)
    assert.equal(stats.stops,1)
    await done({id:'resultado',metadata:sent[1].response.metadata},[view])
    assert.deepEqual(turns,[[{name:'setView',args:{view:'home'}}]])
  })
})

test('la voz del diseño base controla la cámara sin consultar módulos de venta',async t=>{
  const state={id:'ARRAY604',unit:{id:'ARRAY604'},version:3}
  const {requests,ask,done,turns,errors}=session(t,{unitDesign:true})
  const host=createHost({snapshot:()=>({state}),notify:assert.fail})
  t.after(()=>host.destroy())
  await host.ready
  await setImmediate()
  assert.equal(host.unitDesign,true)
  assert.equal(host.has('items') || host.has('offers'),false)
  assert.deepEqual(requests.filter(r=>r.url.startsWith('/api/')).map(r=>r.url),['/api/units/ARRAY604/voice'])
  await done(await ask('planta'),[view])
  assert.deepEqual(turns,[[{name:'setView',args:{view:'home'}}]])
  assert.deepEqual(errors,[])
})

test('WebRTC usa una credencial breve, envía solo el audio del turno y espera las llamadas completas',async t => {
  const { voice,requests,stats,sent,turns,errors,event,ask,done,track,channel } = session(t)
  await setImmediate()
  assert.equal(stats.ready,1)
  assert.equal(track.enabled,true)
  assert.equal(requests.length,2)
  const [local,remote] = requests
  assert.equal(local.url,'/api/visits/ARRAY604/voice')
  assert.equal(local.init.method,'POST')
  assert.deepEqual(JSON.parse(local.init.body),{version:3})
  assert.equal(remote.url,'https://api.openai.com/v1/realtime/calls')
  assert.equal(remote.init.body,'oferta')
  assert.equal(remote.init.referrerPolicy,'no-referrer')
  assert.equal(remote.init.credentials,'omit')
  assert.equal(remote.init.redirect,'error')
  assert.deepEqual(remote.init.headers,{Authorization:'Bearer efímera','Content-Type':'application/sdp'})
  const response = await ask('uno')
  assert.ok(response.metadata.turn)
  assert.equal(stats.processing,1)
  assert.equal(stats.stops,1)
  assert.equal(channel.readyState,'open')
  assert.deepEqual(sent,[{ type:'response.create', response:{
    conversation:'none', metadata:response.metadata, input:[{type:'item_reference',id:'uno'}],
    output_modalities:['text'], tools, tool_choice:'required',
  }}])
  await event('response.function_call_arguments.done',view)
  await event('response.created',{response})
  await done({...response,id:'otra'},[view])
  assert.deepEqual(turns,[])
  await done(response,[view,light])
  assert.equal(channel.readyState,'closed')
  assert.equal(stats.closes,1)
  await done(response,[view,light])
  voice.close()
  await done(response,[view,light])
  assert.deepEqual(turns,[[{name:'setView',args:{view:'home'}},{name:'setLighting',args:{lighting:'night'}}]])
  assert.equal(sent.length,1)
  assert.equal(stats.stops,1)
  assert.equal(stats.closes,1)
  assert.deepEqual(errors,[])
})

test('cada clic toma una sola frase y descarta una segunda, incluso si llega antes de la respuesta',async t => {
  const { stats,sent,turns,errors,speak,commit,done } = session(t)
  await setImmediate()
  await speak('uno')
  await speak('dos')
  await commit('dos')
  assert.equal(sent.length,0)
  await commit('uno')
  await commit('uno')
  await speak('dos')
  await commit('dos')
  const response = {id:'respuesta',metadata:sent[0].response.metadata}
  await done(response,[light])
  await speak('tres')
  await commit('tres')
  await done(response,[view])
  assert.equal(sent.length,1)
  assert.equal(stats.interrupts,1)
  assert.equal(stats.processing,1)
  assert.equal(stats.stops,1)
  assert.deepEqual(turns,[[{name:'setLighting',args:{lighting:'night'}}]])
  assert.deepEqual(errors,[])
})

test('cancelar antes del fin de la frase cierra el micrófono sin pedir una respuesta',async t => {
  const { voice,stats,sent,speak,commit,errors,requests } = session(t,{ticket:'turno'})
  await setImmediate()
  await speak('uno')
  voice.cancel()
  await commit('uno')
  assert.equal(requests.length,2)
  assert.equal(stats.stops,1)
  assert.equal(stats.closes,1)
  assert.equal(stats.processing,0)
  assert.deepEqual(sent,[])
  assert.deepEqual(errors,[])
})

test('cancelar durante la respuesta cierra el canal y descarta el resultado tardío',async t => {
  const { voice,stats,sent,turns,errors,event,ask,done,requests } = session(t,{ticket:'turno'})
  await setImmediate()
  const first = await ask('uno')
  await event('response.created',{response:first})
  voice.cancel()
  assert.deepEqual(sent.at(-1),{type:'response.cancel',response_id:first.id})
  await done(first,[view])
  assert.equal(requests.length,3)
  assert.equal(requests[2].url,'/api/visits/ARRAY604/voice/usage')
  assert.equal(requests[2].init.body,'null')
  assert.equal(stats.stops,1)
  assert.equal(stats.closes,1)
  assert.deepEqual(turns,[])
  assert.deepEqual(errors,[])
})

test('el silencio libera el micrófono tras 12 segundos sin enviar un turno',async t => {
  t.mock.timers.enable({apis:['setTimeout']})
  const { stats,sent,errors,speak,commit } = session(t)
  await setImmediate()
  t.mock.timers.tick(11999)
  assert.equal(stats.stops,0)
  t.mock.timers.tick(1)
  await speak('tarde')
  await commit('tarde')
  assert.equal(stats.stops,1)
  assert.equal(stats.closes,1)
  assert.match(errors[0],/No detecté voz/)
  assert.deepEqual(sent,[])
})

test('la primera frase tiene su propio plazo, aunque sigan llegando señales de voz',async t => {
  t.mock.timers.enable({apis:['setTimeout']})
  const { stats,sent,errors,speak,commit } = session(t)
  await setImmediate()
  t.mock.timers.tick(11000)
  await speak('uno')
  t.mock.timers.tick(19000)
  assert.equal(stats.stops,0)
  await speak('dos')
  t.mock.timers.tick(1000)
  await commit('uno')
  assert.equal(stats.stops,1)
  assert.equal(stats.closes,1)
  assert.match(errors[0],/demasiado larga/)
  assert.deepEqual(sent,[])
})

test('un lote inválido o repetido no se ejecuta ni siquiera en parte',async t => {
  for (const [label,output] of [
    ['argumentos en lista',[view,{...light,arguments:'[]'}]],
    ['JSON incompleto',[view,{...light,arguments:'{'}]],
    ['estado incompleto',[view,{...light,status:'incomplete'}]],
    ['identificador repetido',[view,{...light,call_id:view.call_id}]],
    ['función duplicada',[view,{...view,call_id:'v2'}]],
    ['más de cinco acciones',[view,light,...['findProducts','replaceObject','readQuote','focusObject'].map(name=>({...view,name,call_id:name}))]],
    ['solo texto libre',[{type:'message'}]],
  ]) await t.test(label,async t => {
    const { turns,errors,ask,done } = session(t)
    await setImmediate()
    await done(await ask('voz'),output)
    assert.deepEqual(turns,[])
    assert.equal(errors.length,1)
  })
})

test('salir durante el permiso libera el micrófono tardío y cancela el intercambio SDP',async t => {
  const pending = Promise.withResolvers()
  const { voice,requests,stats,errors } = session(t,{microphone:pending.promise})
  await setImmediate()
  assert.equal(stats.permissions,1)
  voice.close()
  pending.resolve()
  await setImmediate()
  assert.equal(stats.ready,0)
  assert.equal(stats.stops,1)
  assert.equal(requests.length,1)
  assert.ok(requests[0].init.signal.aborted)
  assert.deepEqual(errors,[])
})

test('la conexión caduca a los 25 segundos incluso si sigue pendiente el permiso',async t => {
  t.mock.timers.enable({apis:['setTimeout']})
  const pending = Promise.withResolvers()
  const { requests,stats,errors } = session(t,{microphone:pending.promise})
  await setImmediate()
  t.mock.timers.tick(25000)
  pending.resolve()
  await setImmediate()
  assert.match(errors[0],/conexión/)
  assert.equal(stats.ready,0)
  assert.equal(stats.stops,1)
  assert.equal(requests.length,1)
})

test('la pérdida del micrófono cierra el canal sin enviar audio adicional',async t => {
  const { stats,track,errors,sent,speak,commit } = session(t)
  await setImmediate()
  await speak('uno')
  track.onended()
  await commit('uno')
  assert.match(errors[0],/micrófono/)
  assert.equal(stats.stops,1)
  assert.equal(stats.closes,1)
  assert.deepEqual(sent,[])
})

test('una versión antigua no solicita el micrófono',async t => {
  const { requests,stats,errors } = session(t,{status:409})
  await setImmediate()
  assert.equal(stats.permissions,0)
  assert.equal(requests.length,1)
  assert.match(errors[0],/vigente/)
})

test('una credencial vencida no se remite al proveedor',async t => {
  const { requests,stats,errors } = session(t,{expires:1})
  await setImmediate()
  assert.equal(stats.ready,0)
  assert.equal(stats.permissions,0)
  assert.equal(requests.length,1)
  assert.equal(errors.length,1)
})

test('una respuesta fuera de plazo cierra el micrófono y su llegada tardía no modifica la propuesta',async t => {
  t.mock.timers.enable({apis:['setTimeout']})
  const { stats,turns,errors,ask,done } = session(t)
  await setImmediate()
  const response = await ask('lento')
  t.mock.timers.tick(16000)
  await done(response,[view])
  assert.equal(stats.stops,1)
  assert.equal(stats.closes,1)
  assert.equal(errors.length,1)
  assert.deepEqual(turns,[])
})

test('el uso de un turno incompleto llega una sola vez al servidor sin audio, texto ni credenciales',async t=>{
  const {ask,done,requests,turns}=session(t,{ticket:'turno',unitDesign:true})
  await setImmediate()
  const response=await ask('uno')
  const usage={input_tokens:120,output_tokens:25,private:'PRIVADO',input_token_details:{
    audio_tokens:20,cached_tokens:17,cached_tokens_details:{audio_tokens:5,text_tokens:12}}}
  await done({...response,status:'incomplete',usage},[view])
  await done({...response,usage},[view])
  assert.equal(requests.length,3)
  const {url,init}=requests[2]
  assert.equal(url,'/api/units/ARRAY604/voice/usage')
  assert.equal(init.headers['X-Habita-Turn'],'turno')
  assert.equal(init.keepalive,true)
  assert.equal(init.signal,undefined)
  assert.equal(JSON.parse(init.body).input_token_details.cached_tokens_details.audio_tokens,5)
  assert.doesNotMatch(init.body,/PRIVADO|efímera|setView|arguments|home/)
  assert.deepEqual(turns,[])
})
