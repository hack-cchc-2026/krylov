import assert from 'node:assert/strict'

// Solo se controla el proveedor de voz, el micrófono y el altavoz.
// La página hace su propia conexión y usa su despachador habitual.
export async function installVoice(page,{session=true}={}) {
  if (session) await page.route('**/api/visits/*/voice',route=>route.fulfill({json:{
    value:'ek_prueba',expires_at:Math.floor(Date.now()/1000)+60,
  }}))
  await page.route('https://api.openai.com/v1/realtime/calls',route=>route.fulfill({
    contentType:'application/sdp',body:'respuesta',headers:{'Access-Control-Allow-Origin':'*'},
  }))
  await page.addInitScript(()=>{
    const probe = window.voiceProbe = {commands:[],spoken:[],opened:0,closed:0,stopped:0,cancelled:0}
    Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>({
      getTracks:()=>[{stop(){probe.stopped++}}],
    })}})
    window.RTCPeerConnection=class {
      addTrack(){}
      createDataChannel(){
        probe.opened++
        return probe.channel={send:data=>probe.commands.push(JSON.parse(data)),close(){probe.closed++}}
      }
      async createOffer(){return {type:'offer',sdp:'oferta'}}
      async setLocalDescription(){}
      async setRemoteDescription(){
        // Permite entregar al receptor original un evento que ya estaba en cola al cerrar.
        probe.receive=probe.channel.onmessage
        probe.channel.onopen()
      }
      close(){}
    }
    window.SpeechSynthesisUtterance=class {constructor(text){this.text=text}}
    probe.voices=[
      {voiceURI:'nube',lang:'es-419',localService:false,name:'Externa'},
      {voiceURI:'otra',lang:'en-US',localService:true,name:'Otra'},
      {voiceURI:'local-es',lang:'es-ES',localService:true,name:'Local España'},
      {voiceURI:'local-mx',lang:'es-MX',localService:true,name:'Local México'},
    ]
    const events=new EventTarget()
    probe.refreshVoices=()=>events.dispatchEvent(new Event('voiceschanged'))
    Object.defineProperty(window,'speechSynthesis',{value:{
      getVoices:()=>probe.voices,
      addEventListener:events.addEventListener.bind(events),
      removeEventListener:events.removeEventListener.bind(events),
      speak(line){
        probe.lastVoice=line.voice?.voiceURI
        probe.spoken.push(line.text)
        if (!probe.holdSpeech) queueMicrotask(()=>line.onend?.())
      },
      cancel(){probe.cancelled++},
    }})
    const emit=event=>probe.receive({data:JSON.stringify(event)})
    probe.begin=()=>{
      const item_id=crypto.randomUUID()
      emit({type:'input_audio_buffer.speech_started',item_id})
      emit({type:'input_audio_buffer.committed',item_id})
      return probe.commands.at(-1).response.metadata
    }
    probe.finish=(metadata,name,args,call_id=crypto.randomUUID())=>{
      const calls=Array.isArray(name)?name:[{name,args,call_id}]
      const event={type:'response.done',response:{id:crypto.randomUUID(),metadata,status:'completed',
        usage:{input_tokens:300,output_tokens:20,input_token_details:{audio_tokens:50,cached_tokens:0}},
        output:calls.map(call=>({type:'function_call',status:'completed',name:call.name,
          arguments:JSON.stringify(call.args),call_id:call.call_id??crypto.randomUUID()}))}}
      emit(event)
      emit(event)
    }
  })
}
export async function startVoice(page) {
  await page.locator('#voice').waitFor()
  const opened=await page.evaluate(()=>voiceProbe.opened)
  const button=page.locator('#voice-start')
  assert.equal(await button.getAttribute('data-mode'),'idle')
  await button.click()
  if (await page.locator('#voice-consent').isVisible()) {
    assert.match(await page.locator('#voice-privacy').textContent(),/OpenAI.*audio/)
    assert.equal(await page.evaluate(()=>voiceProbe.opened),opened)
    await page.locator('#voice-allow').click()
  }
  await page.locator('#voice-status').filter({hasText:'Escuchando'}).waitFor()
  assert.equal(await page.evaluate(()=>voiceProbe.opened),opened+1)
  assert.equal(await button.getAttribute('data-mode'),'listen')
  assert.match(await button.getAttribute('aria-label'),/cancelar/)
  assert.ok(await button.locator('.wave').isVisible())
}
export async function say(page,name,args={}) {
  await startVoice(page)
  await page.evaluate(({name,args})=>{
    const probe=window.voiceProbe
    probe.finish(probe.begin(),name,args)
  },{name,args})
  await page.locator('#voice-start:is([data-mode=idle],[data-mode=speaking])').waitFor()
  assert.equal(await page.locator('#voice-start .wave').isVisible(),false)
  assert.doesNotMatch(await page.locator('#voice-status').textContent(),/Escuchando/)
  const [opened,closed,stopped]=await page.evaluate(()=>[voiceProbe.opened,voiceProbe.closed,voiceProbe.stopped])
  assert.equal(closed,opened)
  assert.equal(stopped,opened)
  const text=await page.locator('#voice-output').textContent()
  assert.ok(text,'La acción debe entregar una respuesta en pantalla')
  return text
}
