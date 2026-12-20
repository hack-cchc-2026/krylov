import {readFile,stat} from 'node:fs/promises'
import {gzip} from 'node:zlib'
import {promisify} from 'node:util'
import {setTimeout as delay} from 'node:timers/promises'

const compress=promisify(gzip)
const compressed=new Map()

function acceptsGzip(header='') {
  let fallback=false
  for(const part of header.toLowerCase().split(',')) {
    const [coding,weight]=part.trim().split(/\s*;\s*q\s*=\s*/)
    const allowed=weight===undefined || Number(weight)>0
    if(coding==='gzip')return allowed
    if(coding==='*')fallback=allowed
  }
  return fallback
}

// Solo archivos estáticos. Las páginas de cada sala y sus datos nunca entran aquí.
export async function sendAsset(file,type,request,response) {
  const {size,mtimeNs,ctimeNs,ino}=await stat(file,{bigint:true})
  const tag='"'+[ino,size,mtimeNs,ctimeNs].join('-')+'"'
  const headers={'Content-Type':type,'Cache-Control':'private, no-cache',ETag:'W/'+tag}
  const text=size>=1024n && (type.startsWith('text/') || type==='image/svg+xml')
  if(text)headers.Vary='Accept-Encoding'
  const matches=request.headers['if-none-match']?.split(',').some(value=>{
    const candidate=value.trim()
    return candidate==='*' || candidate.replace(/^W\//,'')===tag
  })
  if(matches)return response.writeHead(304,headers).end()

  let body
  if(text && acceptsGzip(request.headers['accept-encoding'])) {
    headers['Content-Encoding']='gzip'
    const cached=compressed.get(file)
    if(cached?.tag===tag)body=cached.body
    else {
      body=await compress(await readFile(file))
      // Acotar la memoria del servidor incluso al servir librerías grandes.
      if(body.length<=512*1024) {
        if(compressed.size>=160)compressed.delete(compressed.keys().next().value)
        compressed.set(file,{tag,body})
      }
    }
  } else if(request.method!=='HEAD')body=await readFile(file)
  headers['Content-Length']=body?.length ?? Number(size)
  response.writeHead(200,headers)
  response.end(body)
}

// Para reproducción continua, dejar medio segundo de adelanto y luego servir
// por encima del máximo del codificador (20 y 8 Mbit/s). Cada salto reinicia
// el adelanto. No se modifica ningún fotograma ni el rango solicitado.
export function playbackRate(path,request) {
  if(request.headers['sec-fetch-dest']!=='video')return 0
  if(path==='/atelier/portada/propuesta-4k.mp4')return 3_000_000
  if(path==='/atelier/portada/propuesta.mp4')return 1_250_000
  return 0
}

export function paceVideo(bytesPerSecond) {
  return async function* (source,{signal}) {
    const start=performance.now()
    let sent=0
    for await(const chunk of source) {
      sent+=chunk.length
      const remaining=1000*sent/bytesPerSecond-500-(performance.now()-start)
      if(remaining>0)await delay(remaining,undefined,{signal})
      yield chunk
    }
  }
}
