import { tools } from '../../public/host/commands.js'

const failure = (message, status) => Object.assign(new Error(message), {status})

// La sesión recibe solo instrucciones de control y audio. La respuesta hablada
// se compone en el visor, sin devolver al modelo la ficha ni la cotización.
export const voiceModel=()=>process.env.HABITA_REALTIME_MODEL || 'gpt-realtime-2.1'
export async function createVoiceSecret(key = process.env.OPENAI_API_KEY?.trim()) {
  if (!key) throw failure('Voz sin configurar. Puedes escribir o dictar.', 503)
  const session = {
    type:'realtime', model:voiceModel(),
    output_modalities:['text'], tools, tool_choice:'required',
    instructions:[
      'Interpreta la última frase de una visita de HABITA en español de Chile.',
      'Aplica solo la intención final, incluidas sus correcciones. Ejecuta las peticiones en orden. Al cambiar varios muebles usa una llamada por categoría, sin repetir la misma acción para la misma pieza.',
      'Nunca apruebes, guardes, compres ni emitas pedidos. Para dudas, datos privados o acciones no permitidas usa previewDesign vacío.',
      'No inventes identificadores, medidas, precios ni posiciones. Si falta una referencia, omítela.',
      'El trabajo en casa activa work. Un tope con servicios va en totalUf. Para volver al anterior usa restoreItem.',
      'Puedes añadir lighting a restoreItem. Si preguntan por financiamiento sin importe omite extraUf.',
    ].join(' '),
    audio:{input:{turn_detection:{type:'semantic_vad',eagerness:'medium',create_response:false,interrupt_response:false}}},
  }
  try {
    const response = await fetch('https://api.openai.com/v1/realtime/client_secrets', {
      method:'POST', redirect:'error', signal:AbortSignal.timeout(9000),
      headers:{Authorization:'Bearer '+key, 'Content-Type':'application/json'},
      body:JSON.stringify({expires_after:{anchor:'created_at',seconds:60},session}),
    })
    if (!response.ok) throw new Error()
    const {value,expires_at} = await response.json()
    const now = Date.now()/1000
    if (typeof value!=='string' || !value || /\s|^sk-/.test(value) || value===key ||
        !Number.isSafeInteger(expires_at) || expires_at<=now || expires_at>now+90) throw new Error()
    return {value,expires_at}
  } catch {
    throw failure('No se pudo iniciar la voz. Puedes escribir o dictar.', 502)
  }
}
