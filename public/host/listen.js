import {spokenCommands} from './commands.js'
import {voicePath} from './rtc.js'

const permission='Revisa el permiso del micrófono en el navegador y en los ajustes del equipo.'
const absent='No se encontró un micrófono. Conecta uno o escribe tu pedido.'
const silence='No alcancé a oírte. Acércate al micrófono e inténtalo de nuevo.'
const unclear='No entendí el cambio. Prueba decir «Ver camas» o «Prueba otro sofá».'
function explain(error) {
  const name=error?.error || error?.name
  if (['NotAllowedError','SecurityError','not-allowed','service-not-allowed'].includes(name)) return permission
  if (['NotFoundError','audio-capture'].includes(name)) return absent
  if (name==='NotReadableError') return 'Otra aplicación está usando el micrófono. Libéralo y vuelve a hablar.'
  if (name==='no-speech') return silence
  if (name==='network') return 'Se perdió la conexión con el servicio de voz. Puedes escribir aquí.'
  return 'El reconocimiento de voz no está disponible en este navegador. Puedes escribir aquí.'
}

// El dispositivo toma una sola frase. Dictar devuelve texto para revisar.
// Hablar entrega únicamente operaciones al mismo planificador de Realtime.
export function listen({saleId,unitDesign,version,local,dictation,ready,processing,level,onTurn,onText,onError,rooms}) {
  const controller=new AbortController()
  const {signal}=controller
  let stream,context,node,recognizer,timer,completed=false
  function timeout(ms,message) {
    clearTimeout(timer)
    timer=setTimeout(()=>fail(message),ms)
  }
  function release() {
    clearTimeout(timer)
    if (recognizer) {
      recognizer.onstart=recognizer.onresult=recognizer.onend=recognizer.onerror=null
      recognizer.abort?.()
      recognizer=null
    }
    if (node) { node.port.onmessage=null; node.disconnect() }
    stream?.getTracks().forEach(track=>track.stop())
    context?.close().catch(()=>{})
    context=node=stream=null
  }
  function close() {
    controller.abort()
    release()
  }
  function fail(message) {
    if (signal.aborted || completed) return
    close()
    onError(new Error(message))
  }
  function accept({calls,text}) {
    if (signal.aborted || completed) return
    if (dictation && !text?.trim()) return fail(silence)
    if (!dictation && !calls?.length) return fail(unclear)
    completed=true
    release()
    if (dictation) onText(text.trim())
    else onTurn(calls)
  }
  async function send(audio) {
    release()
    processing()
    timeout(18000,'La respuesta tardó demasiado. Inténtalo de nuevo.')
    try {
      const response=await fetch(voicePath(saleId,unitDesign)+'/local',{
        method:'POST',mode:'same-origin',redirect:'error',signal,body:audio,
        headers:{'Content-Type':'application/octet-stream','X-Habita-Version':String(version),
          'X-Habita-Mode':dictation?'dictation':'action'},
      })
      if (response.status===409) return fail('Cambió la propuesta. Revisa la versión actual antes de continuar.')
      if (!response.ok) return fail('No pude interpretar la frase en este equipo. Puedes escribir aquí.')
      accept(await response.json())
    } catch { fail('Se interrumpió la conexión con HABITA. Puedes escribir aquí.') }
  }
  async function device() {
    if (!navigator.mediaDevices?.getUserMedia) return fail(absent)
    context=new AudioContext({sampleRate:16000})
    await context.resume()
    if (signal.aborted) return
    await context.audioWorklet.addModule('/host/pcm.js')
    if (signal.aborted) return
    stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true}})
    if (signal.aborted) return release()
    const track=stream.getAudioTracks()[0]
    if (!track || track.readyState!=='live') return fail(absent)
    track.onended=()=>fail('El micrófono se desconectó. Puedes escribir aquí.')
    const data=new Int16Array(16000*20)
    let length=0,quiet=0,loud=0,started=false
    node=new AudioWorkletNode(context,'habita-phrase',{numberOfOutputs:0})
    node.port.onmessage=({data:part})=>{
      if (signal.aborted || !node) return
      const rms=Math.sqrt(part.reduce((sum,n)=>sum+n*n,0)/part.length)/32768
      level?.(Math.min(1,rms*10))
      if (rms>.012) { loud++; quiet=0 }
      else { quiet++; if (!started) loud=0 }
      if (!started && loud>=3) started=true
      if (!started && length>8000) {
        data.copyWithin(0,length-4000,length)
        length=4000
      }
      if (length+part.length>data.length) return fail('La frase fue muy larga. Prueba un pedido más corto.')
      data.set(part,length)
      length+=part.length
      if (started && quiet>=30) send(data.slice(0,length))
    }
    context.createMediaStreamSource(stream).connect(node)
    ready()
    timeout(22000,silence)
  }
  function browser() {
    const Recognition=window.SpeechRecognition || window.webkitSpeechRecognition
    if (!Recognition) return fail(explain())
    recognizer=new Recognition()
    recognizer.lang='es-CL'
    recognizer.interimResults=false
    recognizer.continuous=false
    recognizer.onstart=()=>{ready(); timeout(20000,silence)}
    recognizer.onerror=error=>fail(explain(error))
    recognizer.onend=()=>fail(silence)
    recognizer.onresult=event=>{
      const text=event.results[0][0].transcript.trim()
      processing()
      accept(dictation?{text}:{calls:spokenCommands(text,rooms)})
    }
    recognizer.start()
  }
  timeout(15000,'El micrófono no se activó. Revisa el permiso para este sitio.')
  Promise.resolve().then(local?device:browser).catch(error=>fail(explain(error)))
  return {close}
}
