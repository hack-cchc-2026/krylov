// Solo servidor. Tarifas estándar por token en milmillonésimas de USD.
// https://developers.openai.com/api/docs/pricing
// https://developers.openai.com/api/docs/models/gpt-realtime-2.1
const realtime={input:4000,cached:400,output:24000,audio:32000,speech:64000}
const rates=new Map([
  ['gpt-realtime-2.1',realtime],
  ['gpt-realtime-2',realtime],
  ['gpt-6.1-terra',{input:1000,cached:50,output:5000,write:1250,longWrite:2500}],
  ['gpt-5.4-mini',{input:750,cached:75,output:4500}],
])
const labels={voice:'Voz',photo:'Mueble 3D',agent:'Agente de texto'}
const count=n=>Number.isSafeInteger(n) && n>=0 && n<=10_000_000

// Los totales ya incluyen la caché, el audio y el razonamiento. En Realtime
// se usa input_token_details y en Responses se usa input_tokens_details.
export function tokenCounts(usage) {
  if(!usage)return null
  const {input_tokens:input,output_tokens:output}=usage
  const details=usage.input_tokens_details ?? usage.input_token_details
  const cached=details?.cached_tokens ?? 0
  const long=details?.cache_write_tokens_details?.ttl_12h_tokens ?? 0
  const written=details?.cache_write_tokens ?? ((details?.cache_write_tokens_details?.ttl_30m_tokens ?? 0)+long)
  const audio=details?.audio_tokens ?? 0
  const cachedAudio=details?.cached_tokens_details?.audio_tokens ?? 0
  const speech=usage.output_token_details?.audio_tokens ?? 0
  const counts={input,output,cached,written,long,audio,cachedAudio,speech}
  if(!Object.values(counts).every(count) || cached+written>input || long>written ||
    cachedAudio>audio || cachedAudio>cached || audio-cachedAudio>input-cached-written || speech>output)return null
  return counts
}

export function estimate(model,usage) {
  const tokens=tokenCounts(usage)
  const rate=rates.get(model?.replace(/-\d{4}-\d\d-\d\d$/,''))
  if(!tokens || !rate)return null
  const {input,output,cached,written,long,audio,cachedAudio,speech}=tokens
  if(rate.audio && input && usage.input_token_details?.audio_tokens==null)return null
  if(audio && cached && usage.input_token_details?.cached_tokens_details?.audio_tokens==null)return null
  if((audio || speech) && !rate.audio || written && !rate.write)return null
  const text=input-cached-written-(audio-cachedAudio)
  return text*rate.input+cached*rate.cached+(output-speech)*rate.output+
    (audio-cachedAudio)*(rate.audio ?? 0)+speech*(rate.speech ?? 0)+
    (written-long)*(rate.write ?? 0)+long*(rate.longWrite ?? 0)
}

const usd=n=>'USD '+(n/1e9).toFixed(9).replace(/(\.\d{6}\d*?)0+$/,'$1')
export function createMeter(budget=process.env.HABITA_BUDGET_USD,log=line=>console.log(line)) {
  const value=Number(budget?.trim().replace(',','.'))
  const limit=budget?.trim() && value>=0 && Number.isSafeInteger(Math.round(value*1e9)) ? Math.round(value*1e9) : null
  let sum=0,partial=false
  function summary() {
    const total='acumulado'+(partial?' parcial ':' ')+usd(sum)
    if(limit===null)return total
    return total+' · presupuesto '+(sum>limit?'excedido en ':'restante ')+usd(Math.abs(limit-sum))
  }
  function start() {
    log('[HABITA · API] Estimación por ejecución · '+summary()+
      (limit===null?' · sin presupuesto (HABITA_BUDGET_USD)':''))
  }
  function record(source,model,usage) {
    const tokens=tokenCounts(usage)
    const cost=estimate(model,usage)
    if(cost===null)partial=true
    else sum+=cost
    const detail=tokens ? [
      tokens.input+' entrada',tokens.output+' salida',
      ...(tokens.audio?['audio de entrada '+tokens.audio]:[]),
      ...(tokens.cached?['caché '+tokens.cached]:[]),
      ...(tokens.written?['escritura '+tokens.written]:[]),
    ].join(', '):''
    const counts=tokens?(tokens.input+tokens.output)+' tokens ('+detail+')':'sin conteo confirmado'
    const amount=cost===null?'importe sin confirmar':usd(cost)
    log('[HABITA · API] '+labels[source]+' · '+counts+' · '+amount+' · '+summary())
  }
  return {record,start}
}
export const meter=createMeter()

// Cada vuelta del agente y cada foto tienen su propio usage. Contabilizar
// incluso si la respuesta incompleta o el resultado no superan la validación.
export async function requestResponse(source,body,signal,request=globalThis.fetch) {
  let data
  try {
    const response=await request('https://api.openai.com/v1/responses',{
      method:'POST',redirect:'error',signal,
      headers:{Authorization:'Bearer '+process.env.OPENAI_API_KEY?.trim(),'Content-Type':'application/json'},
      body:JSON.stringify(body),
    })
    data=await response.json()
    if(!response.ok)throw new Error('Respuesta no disponible.')
    return data
  } finally {
    meter.record(source,body.model,data?.usage)
  }
}
