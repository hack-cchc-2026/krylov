// Las claves antiguas se consultan únicamente para recuperar adjuntos locales.
function legacyFile(id) {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('habita-plans',1)
    request.onupgradeneeded=()=>request.result.createObjectStore('plans')
    request.onerror=request.onblocked=()=>reject(new Error('No se pudo leer la biblioteca anterior.'))
    request.onsuccess=()=>{
      const db=request.result
      const table=db.transaction('plans').objectStore('plans')
      const job=id===undefined?table.getAllKeys():table.get(id)
      job.onsuccess=()=>resolve(job.result)
      job.onerror=()=>reject(job.error)
      db.close()
    }
  })
}

export function filePath(id,kind) {
  if(!/^[A-Z0-9]{8}$/.test(id))throw new Error('La unidad no está guardada.')
  return '/api/units/'+id+'/'+kind
}
export async function readImage(id,kind) {
  const response=await fetch(filePath(id,kind),{cache:'no-store'})
  if(!response.ok)throw new Error('No se pudo recuperar la imagen del proyecto.')
  return response.status===204?null:response.blob()
}
export const readPlan=id=>readImage(id,'plan')

export async function saveFile(id,kind,image,original,migrate=false) {
  const body=new FormData()
  if(image)body.set(kind,image)
  if(original)body.set(kind+'-original',original)
  const response=await fetch(filePath(id,kind),{
    method:image?'POST':'DELETE',body:image?body:null,
    headers:migrate?{'If-None-Match':'*'}:{}
  })
  if(!response.ok)throw new Error((await response.json().catch(()=>null))?.error || 'No se pudo guardar el archivo del proyecto.')
}

// La migración solo vincula identificadores que existen en esta biblioteca.
// El servidor protege también los adjuntos reemplazados o retirados.
export async function recoverImages({units,archived={}},groupKey) {
  const keys=await legacyFile().catch(()=>[])
  const ids=new Map(units.map(u=>[u.id,u]))
  const tour=document.documentElement.dataset.tour || ''
  let failures=0
  for(const key of keys) {
    try {
      if(typeof key==='string' && ids.has(key) && !archived[key]?.plan) {
        const image=await legacyFile(key)
        if(image)await saveFile(key,'plan',image,null,true)
      } else if(Array.isArray(key) && key[0]==='cover' && key[1]===tour) {
        const entry=await legacyFile(key)
        const id=entry?.ids?.find(id=>ids.has(id) && groupKey(ids.get(id))===key[2]+'/'+key[3])
        if(id && !archived[id]?.cover)await saveFile(id,'cover',entry.image,null,true)
      }
    } catch {failures++}
  }
  return failures
}

// Validar el formato y volver a codificar sin metadatos antes de guardar.
export const preparePlan=file=>prepareImage(file)
export async function prepareImage(file,{maxSide=3200,quality=.95}={}) {
  if (!file || file.size>8*1024*1024) throw new Error('Elige una imagen de hasta 8 MB.')
  const bytes=new Uint8Array(await file.slice(0,12).arrayBuffer())
  const magic=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')
  if (!/^(?:89504e470d0a1a0a|ffd8ff|52494646.{8}57454250)/.test(magic)) throw new Error('Elige una imagen PNG, JPG o WebP.')
  let bitmap
  try {
    bitmap=await createImageBitmap(file)
    const {width,height}=bitmap
    if (width*height>30_000_000 || !width || !height) throw new Error()
    const scale=Math.min(1,maxSide/Math.max(width,height))
    const canvas=document.createElement('canvas')
    canvas.width=Math.round(width*scale)
    canvas.height=Math.round(height*scale)
    const context=canvas.getContext('2d')
    context.fillStyle='#fff'
    context.fillRect(0,0,canvas.width,canvas.height)
    context.drawImage(bitmap,0,0,canvas.width,canvas.height)
    return await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error()),'image/webp',quality))
  } catch {
    throw new Error('No se pudo leer la imagen. Prueba con una de hasta 30 megapíxeles.')
  } finally {bitmap?.close()}
}

export async function savePlan(id,file) {
  return saveFile(id,'plan',file?await preparePlan(file):null,file)
}

export function viewPlan(blob,caption='Plano adjunto') {
  const url=URL.createObjectURL(blob)
  const dialog=document.createElement('dialog')
  dialog.className='drawing-modal'
  dialog.setAttribute('aria-label','Plano adjunto')
  dialog.innerHTML=`<style>
    dialog.drawing-modal{position:fixed;inset:0;width:min(94vw,1340px);height:90dvh;padding:0;margin:auto;max-width:none;max-height:none;background:#fbfaf6;color:#173932;border:0;border-radius:12px;overflow:hidden;box-shadow:0 20px 60px #0003;font:600 14px var(--font)}
    dialog.drawing-modal::backdrop{background:#101d19ab}
    .drawing-modal>div{display:flex;align-items:center;justify-content:space-between;gap:8px;height:64px;padding:0 20px}
    .drawing-modal button{font:inherit;font-size:13px;color:inherit;background:#e6ece6;border-radius:5px;cursor:pointer;border:0;padding:10px 12px}
    .drawing-modal button:last-child{background:#153e34;color:white}
    .drawing-modal strong{margin-right:auto}
    .drawing-modal figure{height:calc(100% - 64px);overflow:auto;background:white;margin:0}
    .drawing-modal img{display:block;max-width:none;width:100%;height:100%;object-fit:contain}
    .drawing-modal figure.zoom img{width:max(145%,1280px);height:auto}
    </style><div><strong>Plano adjunto</strong><button>Ampliar</button><button autofocus>Cerrar</button></div><figure><img alt="Plano de la unidad"></figure>`
  dialog.querySelector('img').src=url
  dialog.querySelector('strong').textContent=caption
  const [zoom,close]=dialog.querySelectorAll('button')
  zoom.onclick=()=>{zoom.textContent=dialog.querySelector('figure').classList.toggle('zoom')?'Ajustar':'Ampliar'}
  close.onclick=()=>dialog.close()
  dialog.onclick=e=>{if(e.target===dialog) dialog.close()}
  dialog.onclose=()=>{URL.revokeObjectURL(url);dialog.remove()}
  document.body.append(dialog)
  dialog.showModal()
}

export async function openPlan(id,geometry) {
  const image=await readPlan(id).catch(()=>null)
  if(image) {viewPlan(image);return true}
  if(!geometry)return false
  // Si falta el adjunto, conservar los ejes y espesores del trazado.
  const {width,depth,walls}=geometry
  const canvas=document.createElement('canvas')
  const scale=1600/Math.max(width,depth)
  canvas.width=width*scale+180
  canvas.height=depth*scale+180
  const ctx=canvas.getContext('2d')
  ctx.fillStyle='#fbfaf5'
  ctx.fillRect(0,0,canvas.width,canvas.height)
  ctx.translate(canvas.width/2,canvas.height/2)
  ctx.scale(scale,scale)
  ctx.strokeStyle='#173932'
  ctx.lineCap='square'
  for(const wall of walls){
    ctx.beginPath()
    ctx.lineWidth=wall.thickness
    ctx.moveTo(wall.x1,wall.z1)
    ctx.lineTo(wall.x2,wall.z2)
    ctx.stroke()
  }
  const diagram=await new Promise(resolve=>canvas.toBlob(resolve))
  if(!diagram)return false
  viewPlan(diagram,'Trazado 3D')
  return true
}
