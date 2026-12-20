import sharp from 'sharp'
import {profiles} from './profiles.js'
import {generate,validDimensions} from './generate.js'

const prefix='data:image/jpeg;base64,'
const invalidPhoto='No se pudo leer la foto. Prueba con otra.'
const failed='No se pudo generar el mueble. Intenta con otra foto.'
const conflict='La propuesta cambió. Vuelve a abrirla para continuar.'
const active={isolate:new Set(),generate:new Set()}
class InvalidPhoto extends Error {
  constructor(status=400) { super(invalidPhoto); this.status=status }
}

async function input(req,isolate) {
  if(req.headers['content-type']?.split(';')[0].trim()!=='application/json')throw new InvalidPhoto(415)
  const limit=isolate ? 6*1024*1024 : 1536*1024
  if(Number(req.headers['content-length'])>limit)throw new InvalidPhoto(413)
  const chunks=[]
  let total=0
  for await(const chunk of req.iterator({destroyOnReturn:false})) {
    const bytes=Buffer.from(chunk)
    total+=bytes.length
    if(total>limit)throw new InvalidPhoto(413)
    chunks.push(bytes)
  }
  let data
  try { data=JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { throw new InvalidPhoto() }
  const allowed=isolate ? ['image'] : ['image','mode','target','dimensions']
  if(!data || !Object.keys(data).every(key=>allowed.includes(key)))throw new InvalidPhoto()
  const {image,target='Auto',mode='url',dimensions=null}=data
  if(typeof image!=='string' || !image.startsWith(prefix) || !['url','soft','cut'].includes(mode) ||
    !(profiles.has(target) || ['Auto','Automático'].includes(target)) || !validDimensions(dimensions))throw new InvalidPhoto()
  const encoded=image.slice(prefix.length)
  const bytes=Buffer.from(encoded,'base64')
  if(bytes.toString('base64')!==encoded || bytes[0]!==255 || bytes[1]!==216)throw new InvalidPhoto()

  // Volvemos a codificar solo los píxeles para excluir metadatos, ubicación
  // y cualquier dato que se haya adjuntado al JPEG de la cámara.
  const side=isolate?1800:768
  try {
    const source=sharp(bytes,{limitInputPixels:side*side,failOn:'warning'})
    const {format,width,height}=await source.metadata()
    if(format!=='jpeg' || width>side || height>side)throw new InvalidPhoto()
    return {photo:await source.rotate().jpeg({quality:95}).toBuffer(),target,mode,dimensions}
  } catch { throw new InvalidPhoto() }
}

// El servidor de HABITA ya comprobó la sesión, el origen y la visita.
// El detector comparte una sesión de CPU. Dos visitas distintas pueden
// generar a la vez, pero un doble clic nunca duplica la misma generación.
export async function handle(ctx) {
  const {actor,req,res,path,json,saleId,store,offers}=ctx
  const reply=(data,status=200)=>json(res,data,status)
  const error=(status,message)=>reply({error:message},status)
  if(actor?.role!=='staff' || !actor.orgId || !saleId)return error(403,'Abre la visita para continuar.')
  if(!['/isolate','/generate'].includes(path))return error(404,'Opción no disponible.')
  if(req.method!=='POST')return error(405,'Solicitud no válida.')
  const isolate=path==='/isolate'
  const running=isolate?active.isolate:active.generate
  if(running.has(saleId) || running.size>=(isolate?1:2))return error(429,'Espera un momento y vuelve a intentarlo.')
  const controller=new AbortController()
  const cancel=()=>controller.abort()
  const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(isolate?30000:120000)])
  res.once?.('close',cancel)
  running.add(saleId)
  try {
    const {photo,target,mode,dimensions}=await input(req,isolate)
    signal.throwIfAborted()
    const current=store?.get(saleId)
    const locked=state=>state?.prepared || state?.approved || offers?.read(saleId)?.decision?.status==='approved'
    if(locked(current))return error(409,conflict)
    let result
    if(isolate) {
      const {detect}=await import('./focus.mjs')
      result={choices:await detect(photo,null,null,signal)}
    } else {
      if(!process.env.OPENAI_API_KEY?.trim())return error(503,'La generación no está disponible en este momento.')
      result={spec:await generate(prefix+photo.toString('base64'),target,mode,signal,ctx.fetch,dimensions)}
    }
    signal.throwIfAborted()
    const next=store?.get(saleId)
    if(locked(next) || next?.version!==current?.version)return error(409,conflict)
    return reply(result)
  } catch (cause) {
    if(controller.signal.aborted || res.destroyed)return
    if(cause instanceof InvalidPhoto)return error(cause.status,invalidPhoto)
    return error(signal.aborted?504:502,isolate?'No se pudo detectar el mueble. Usa la foto original.':failed)
  } finally {
    running.delete(saleId)
    res.off?.('close',cancel)
  }
}
