import {createHash,randomUUID} from 'node:crypto'

// Doble de carga. Conserva solo el tamaño y la huella del cuerpo que llegó al manejador.
export async function handle({req,res,path,saleId,unitId,actor,json}){
  if(req.method!=='POST' || !['/capture','/wide','/desk','/echo'].includes(path))
    return json(res,{error:'Operación de prueba desconocida'},404)
  let bytes=0
  const hash=createHash('sha256')
  for await(const chunk of req){
    bytes+=chunk.length
    if(bytes>1048576)return json(res,{error:'Carga demasiado grande'},413)
    hash.update(chunk)
  }
  const receipt={bytes,sha256:hash.digest('hex'),path,saleId,unitId,actor}
  if(path==='/echo')return json(res,receipt)
  const id=randomUUID()
  const item=path==='/desk'
    ? {id,kind:'desk',slot:'desk:0',mode:'external',width:100,depth:50,height:73,unitClp:140000}
    : {id,kind:'office',slot:'office:0',mode:'owned',width:path==='/wide'?110:43,depth:44,height:83}
  json(res,{item,receipt})
}
