import { tools } from './commands.js'

// Los tiempos los marca el proveedor sobre el audio, sin incluir latencia de
// red. Si falta alguno conservamos el razonamiento normal del modelo.
function briefRequest(model,start,end) {
  return /^gpt-realtime-2(?:\.1)?(?:-\d{4}-\d{2}-\d{2})?$/.test(model) &&
    Number.isFinite(start) && Number.isFinite(end) && start>=0 && end>start && end-start<=3000
}

// Solo aceptamos llamadas completas de un mismo turno. Los deltas de argumentos
// y el texto libre del modelo no pueden provocar cambios ni llegar al altavoz.
function readCalls(output) {
  const calls = output.filter(item => item.type === 'function_call')
  const names = new Set(), seen = new Set()
  if (!calls.length || calls.length > 5) throw new Error('Turno de voz inválido')
  return calls.map(({ status, name, call_id: id, arguments: raw }) => {
    if (status !== 'completed' || typeof id !== 'string' || !id || seen.has(id) ||
        typeof name !== 'string' || !name ||
        typeof raw !== 'string' || raw.length > 4096)
      throw new Error('Llamada de voz inválida')
    const args = JSON.parse(raw)
    if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('Argumentos inválidos')
    seen.add(id)
    const key=['replaceObject','findProducts','focusObject'].includes(name)?name+':'+args.kind:name
    if (names.has(key)) throw new Error('Llamada de voz repetida')
    names.add(key)
    return { name, args }
  })
}

export function voicePath(id,unitDesign=false) {
  return '/api/'+(unitDesign?'units':'visits')+'/'+encodeURIComponent(id)+'/voice'
}

export function connectVoice({ saleId, unitDesign, version, ready, interrupt, processing, onTurn, onError, onUnavailable, capabilities=()=>tools }) {
  const controller = new AbortController()
  const { signal } = controller
  let channel, peer, speaking, pending, model, startMs, endMs, tracks = []
  let ticket
  // El cierre del micrófono o del canal no debe cancelar el informe.
  // Se envían exclusivamente cantidades, nunca el audio, la frase ni las llamadas.
  function report(usage) {
    if (!ticket) return
    const turn=ticket
    ticket=null
    const input=usage?.input_token_details
    const number=n=>Number.isSafeInteger(n) && n>=0 ? n : undefined
    const input_tokens=number(usage?.input_tokens),output_tokens=number(usage?.output_tokens)
    const counts=input_tokens!==undefined && output_tokens!==undefined ? {
      input_tokens,output_tokens,
      input_token_details:{
        audio_tokens:number(input?.audio_tokens),cached_tokens:number(input?.cached_tokens),
        cached_tokens_details:{audio_tokens:number(input?.cached_tokens_details?.audio_tokens)},
      },
      output_token_details:{audio_tokens:number(usage.output_token_details?.audio_tokens)},
    } : null
    void fetch(voicePath(saleId,unitDesign)+'/usage',{
      method:'POST',mode:'same-origin',redirect:'error',keepalive:true,
      headers:{'Content-Type':'application/json','X-Habita-Turn':turn},body:JSON.stringify(counts),
    }).catch(()=>{})
  }
  let timer = setTimeout(() => fail('La conexión de voz tardó demasiado.'), 25_000)

  function timeout(ms, message) {
    clearTimeout(timer)
    timer = setTimeout(() => fail(message), ms)
  }
  function stopMicrophone() {
    for (const track of tracks) {
      track.onended = null
      track.stop()
    }
    tracks = []
  }
  function close() {
    if (signal.aborted) return
    if (pending) report(null)
    controller.abort()
    clearTimeout(timer)
    stopMicrophone()
    // La respuesta fuera de banda solo se puede cancelar por su ID.
    if (pending?.id && channel.readyState === 'open') {
      try { channel.send(JSON.stringify({ type: 'response.cancel', response_id: pending.id })) }
      catch { /* El canal también puede cerrarse mientras se cancela. */ }
    }
    channel?.close()
    peer?.close()
  }
  function fail(message = 'Voz no disponible. Puedes escribir o dictar.') {
    if (signal.aborted) return
    close()
    onError(new Error(message))
  }
  async function receive({ data }) {
    if (signal.aborted) return
    const { type, item_id: item, response, session, audio_start_ms, audio_end_ms } = JSON.parse(data)
    if (type === 'error') return fail()
    if (type === 'session.created' && !model) {
      model=session?.model
      const vad=session?.audio?.input?.turn_detection
      if (!speaking && vad?.type==='semantic_vad' && vad.eagerness==='medium') {
        channel.send(JSON.stringify({type:'session.update',session:{type:'realtime',audio:{input:{
          turn_detection:{type:'semantic_vad',eagerness:'high',create_response:false,interrupt_response:false},
        }}}}))
      }
      return
    }
    if (type === 'input_audio_buffer.speech_started') {
      if (speaking || typeof item !== 'string' || !item) return
      speaking = item
      startMs=audio_start_ms
      timeout(20_000, 'La frase fue demasiado larga. Vuelve a intentarlo.')
      interrupt()
      return
    }
    if (type === 'input_audio_buffer.speech_stopped' && speaking && item===speaking) {
      endMs=audio_end_ms
      return
    }
    if (type === 'input_audio_buffer.committed') {
      if (pending || !item || item !== speaking) return
      // Solo una frase por clic. Se libera el dispositivo antes de solicitar
      // la respuesta y se ignora cualquier audio en tránsito.
      stopMicrophone()
      const turn = crypto.randomUUID()
      pending = { turn }
      timeout(15_000, 'La voz no respondió a tiempo.')
      processing()
      // La aplicación conserva el contexto. En cada petición declaramos las
      // funciones de esta versión del visor y referenciamos solo su frase.
      channel.send(JSON.stringify({
        type: 'response.create',
        response: {
          conversation: 'none', metadata: { turn },
          input: [{ type: 'item_reference', id: item }],
          output_modalities: ['text'], tools:capabilities(), tool_choice: 'required',
          ...(briefRequest(model,startMs,endMs) && {reasoning:{effort:'minimal'}}),
        },
      }))
      return
    }
    if (!pending || response?.metadata?.turn !== pending.turn) return
    if (type === 'response.created') pending.id ??= response.id
    if (type !== 'response.done' || (pending.id && pending.id !== response.id)) return
    report(response.usage)
    pending = null
    if (response.status !== 'completed') return fail('No se completó el turno de voz.')
    const calls = readCalls(response.output)
    close()
    await onTurn(calls)
  }

  async function start() {
    const session = await fetch(voicePath(saleId,unitDesign), {
      method: 'POST', mode: 'same-origin', redirect: 'error', cache: 'no-store', signal,
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ version }),
    })
    if (session.status === 409) return fail('Cambió la propuesta. Revisa la versión vigente.')
    if (session.status===503 && onUnavailable && !signal.aborted) {
      close()
      return onUnavailable()
    }
    if (!session.ok) return fail()
    ticket=session.headers.get('X-Habita-Turn')
    const secret = await session.json()
    if (signal.aborted) return
    if (typeof secret.value !== 'string' || !secret.value.trim() || !Number.isSafeInteger(secret.expires_at) ||
        secret.expires_at * 1000 <= Date.now()) return fail()
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true } })
    // El permiso del micrófono puede resolverse después de salir de la visita.
    tracks = stream.getTracks()
    if (signal.aborted) return stopMicrophone()
    const [track] = tracks
    track.enabled = false
    track.onended = () => fail('Se desconectó el micrófono.')
    peer = new RTCPeerConnection()
    peer.onconnectionstatechange = () => {
      if (['failed', 'disconnected', 'closed'].includes(peer.connectionState)) fail()
    }
    peer.addTrack(track, stream)
    channel = peer.createDataChannel('oai-events')
    channel.onopen = () => {
      if (signal.aborted || track.enabled) return
      track.enabled = true
      timeout(12_000, 'No detecté voz. Pulsa de nuevo para hablar.')
      ready()
    }
    channel.onclose = channel.onerror = () => fail()
    channel.onmessage = event => receive(event).catch(() => fail('No se pudo interpretar el turno de voz.'))
    const offer = await peer.createOffer()
    await peer.setLocalDescription(offer)
    if (signal.aborted) return
    if (secret.expires_at * 1000 <= Date.now()) return fail('Vuelve a iniciar la voz.')
    const answer = await fetch('https://api.openai.com/v1/realtime/calls', {
      method: 'POST', body: offer.sdp, signal, redirect: 'error', credentials: 'omit',
      referrerPolicy: 'no-referrer',
      headers: { Authorization: 'Bearer ' + secret.value, 'Content-Type': 'application/sdp' },
    })
    if (!answer.ok) return fail()
    const sdp = await answer.text()
    if (!signal.aborted) await peer.setRemoteDescription({ type: 'answer', sdp })
  }
  start().catch(error => fail(error.name === 'NotAllowedError' ? 'Revisa el permiso del micrófono en el navegador.' :
    error.name==='NotFoundError'?'No hay un micrófono conectado. Puedes escribir aquí.':
    error.name==='TypeError'?'No hay conexión con el servicio de voz. Puedes escribir aquí.':undefined))
  return { close, cancel: close }
}
