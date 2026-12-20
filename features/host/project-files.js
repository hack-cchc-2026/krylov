import {createHash,randomUUID} from 'node:crypto'
import {existsSync,mkdirSync,readFileSync,renameSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import sharp from 'sharp'

const MB=1024*1024
const formats={png:'image/png',jpeg:'image/jpeg',webp:'image/webp',pdf:'application/pdf'}
const invalid=(message='Revisa los archivos del proyecto.',status=400)=>{throw Object.assign(new Error(message),{status})}

// Limitar el flujo antes de entregar el formulario al lector multipart.
async function formData(req,limit) {
  const type=req.headers['content-type']
  if(!type?.startsWith('multipart/form-data;'))invalid()
  const tooLarge=()=>invalid('La carga supera '+limit/MB+' MB. Divide el proyecto en tramos.',413)
  if(Number(req.headers['content-length'])>limit)tooLarge()
  const chunks=[]
  let size=0
  for await(const chunk of req) {
    size+=chunk.length
    if(size>limit)tooLarge()
    chunks.push(chunk)
  }
  try {
    return await new Response(Buffer.concat(chunks),{headers:{'Content-Type':type}}).formData()
  } catch {invalid()}
}

async function inspect(blob,allowPdf=false) {
  if(!(blob instanceof Blob) || !blob.size)invalid()
  if(blob.size>8*MB)invalid('Cada archivo admite hasta 8 MB.',413)
  const bytes=Buffer.from(await blob.arrayBuffer())
  let format
  if(allowPdf && bytes.subarray(0,5).toString()==='%PDF-') {
    if(!bytes.subarray(-1024).includes('%%EOF'))invalid('El PDF está incompleto.')
    format='pdf'
  } else {
    try {
      const image=sharp(bytes,{limitInputPixels:30_000_000})
      const meta=await image.metadata()
      if(!['png','jpeg','webp'].includes(meta.format))invalid()
      await image.resize(1,1).toBuffer()
      format=meta.format
    } catch {invalid('Usa una imagen PNG, JPG o WebP válida de hasta 30 megapíxeles.')}
  }
  const key=createHash('sha256').update(bytes).digest('hex')+'.'+format
  return {key,bytes}
}

// Se conserva el archivo íntegro por separado de la imagen seleccionada o
// recortada. Una lámina compartida por varios pisos se escribe una sola vez.
function store(dataDir,{key,bytes}) {
  const folder=join(dataDir,'project-files')
  const path=join(folder,key)
  if(!existsSync(path)) {
    mkdirSync(folder,{recursive:true,mode:0o700})
    const temp=join(folder,randomUUID()+'.tmp')
    writeFileSync(temp,bytes,{flag:'wx',mode:0o600,flush:true})
    renameSync(temp,path)
  }
  return key
}

export async function saveExample(dataDir,portfolio,id,source) {
  if(portfolio.file(id,'plan')!==undefined)return
  const original=store(dataDir,await inspect(new Blob([source])))
  portfolio.setFile([id],'plan',{preview:original,original})
}

async function attachment(form,name,plan,pending,allowCrop=false) {
  const preview=await inspect(form.get(name))
  const source=form.get(name+'-original')
  const keepOriginal=allowCrop && source==='keep'
  const original=keepOriginal || source===null?preview:await inspect(source,plan)
  pending.set(preview.key,preview)
  pending.set(original.key,original)
  return {preview:preview.key,original:original.key,...(keepOriginal?{keepOriginal}: {})}
}

// Se validan todos los índices antes de crear una sola ficha. Los clientes
// nunca eligen rutas ni pueden asociar archivos ajenos enviando un hash.
export async function readProject(req,dataDir) {
  const form=await formData(req,64*MB)
  const raw=form.get('action')
  if(typeof raw!=='string' || Buffer.byteLength(raw)>1048576)invalid()
  const action=JSON.parse(raw)
  if(!['create','extend','update'].includes(action?.type) || action.preview)invalid()
  const edit=action.type==='update'
  const count=edit?1:action.units?.length
  const groups=JSON.parse(form.get('groups') || '[]')
  if(!count || count>1000 || !Array.isArray(groups) || groups.length>count)invalid()
  const pending=new Map()
  const files={plans:new Map(),commit(){
    for(const file of pending.values())store(dataDir,file)
  }}
  for(const [i,indices] of groups.entries()) {
    if(!Array.isArray(indices) || !indices.length || indices.length>count)invalid()
    const plan=await attachment(form,'plan'+i,true,pending,edit)
    for(const index of indices){
      if(!Number.isInteger(index) || index<0 || index>=count || files.plans.has(index))invalid()
      files.plans.set(index,plan)
    }
  }
  if(edit && !groups.length && form.get('remove')==='plan')files.plans.set(0,null)
  if(!edit && form.has('cover'))files.cover=await attachment(form,'cover',false,pending)
  return {action,files}
}

const name=s=>s.trim().normalize('NFD').replace(/\p{Mark}/gu,'').toLowerCase()
export async function projectFile(req,res,match,{access,portfolio,dataDir,json}) {
  const [,id,kind,original]=match
  const unit=access.unit(id)
  if(!unit)return json(res,{error:'Unidad no encontrada.'},404)
  const ids=kind==='plan'?[id]:access.properties().units
    .filter(u=>u.district===unit.district && name(u.project)===name(unit.project)).map(u=>u.id)
  const current=()=>ids.map(key=>portfolio.file(key,kind)).find(value=>value!==undefined)
  res.setHeader('Cache-Control','no-store')
  if(req.method==='GET') {
    const file=current()
    if(!file)return res.writeHead(204).end()
    const key=original?file.original:file.preview
    const ext=/^[a-f0-9]{64}\.(jpeg|png|webp|pdf)$/.exec(key)?.[1]
    if(!ext)invalid('Archivo no disponible.',404)
    const content=readFileSync(join(dataDir,'project-files',key))
    if(original)res.setHeader('Content-Disposition','attachment; filename="'+(kind==='plan'?'plano':'portada')+'-'+id+'.'+ext+'"')
    return res.writeHead(200,{'Content-Type':formats[ext],'Content-Length':content.length,'X-Content-Type-Options':'nosniff'}).end(content)
  }
  if(original || !['POST','DELETE'].includes(req.method))return res.writeHead(405).end()
  const migrate=req.headers['if-none-match']==='*'
  if(migrate && current()!==undefined)return res.writeHead(204).end()
  const pending=new Map()
  const file=req.method==='DELETE'?null:await attachment(await formData(req,17*MB),kind,kind==='plan',pending)
  portfolio.refresh()
  const latest=access.unit(id)
  if(!latest || latest.project!==unit.project || latest.district!==unit.district)return res.writeHead(409).end()
  // Una migración tardía no puede restaurar una foto retirada o reemplazada.
  if(!migrate || current()===undefined){
    for(const item of pending.values())store(dataDir,item)
    portfolio.setFile(ids,kind,file)
  }
  res.writeHead(204).end()
}
