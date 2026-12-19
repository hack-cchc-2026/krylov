// El plano nunca sale del navegador. Se vuelve a codificar para quitar metadatos
// y se acepta únicamente contenido de imagen rasterizada.
function fileStore(id,write) {
  return new Promise((resolve,reject)=>{
    const error=()=>reject(new Error('No se pudo acceder al plano en este navegador.'))
    const request=indexedDB.open('habita-plans',1)
    request.onupgradeneeded=()=>request.result.createObjectStore('plans')
    request.onerror=error
    request.onblocked=error
    request.onsuccess=()=>{
      const db=request.result
      const tx=db.transaction('plans',write?'readwrite':'readonly')
      const table=tx.objectStore('plans')
      const job=write?write(table):table.get(id)
      tx.oncomplete=()=>{db.close();resolve(job.result)}
      tx.onabort=()=>{db.close();error()}
    }
  })
}

export const readPlan=id=>fileStore(id)
export async function hasPlan(id) {
  try {return !!(await fileStore(id))} catch {return false}
}

export async function preparePlan(file) {
  if (!file || file.size>8*1024*1024) throw new Error('Elige una imagen de hasta 8 MB.')
  const bytes=new Uint8Array(await file.slice(0,12).arrayBuffer())
  const magic=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')
  if (!/^(?:89504e470d0a1a0a|ffd8ff|52494646.{8}57454250)/.test(magic)) throw new Error('El plano debe ser un PNG, JPG o WebP.')
  let bitmap
  try {
    bitmap=await createImageBitmap(file)
    const {width,height}=bitmap
    if (width*height>30_000_000 || !width || !height) throw new Error()
    const scale=Math.min(1,3200/Math.max(width,height))
    const canvas=document.createElement('canvas')
    canvas.width=Math.round(width*scale)
    canvas.height=Math.round(height*scale)
    const context=canvas.getContext('2d')
    context.fillStyle='#fff'
    context.fillRect(0,0,canvas.width,canvas.height)
    context.drawImage(bitmap,0,0,canvas.width,canvas.height)
    return await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error()),'image/webp',0.95))
  } catch {
    throw new Error('No se pudo leer el plano. Prueba una imagen de hasta 30 megapíxeles.')
  } finally {bitmap?.close()}
}

export async function saveImage(ids,image) {
  if(!ids.length || ids.some(id=>!/^[A-Z0-9]{8}$/.test(id))) throw new Error('La unidad no está guardada.')
  await fileStore(ids[0],store=>ids.map(id=>store.put(image,id)).at(-1))
}

export async function savePlan(id,file) {
  if (!/^[A-Z0-9]{8}$/.test(id)) throw new Error('La unidad no está guardada.')
  const image=file?await preparePlan(file):null
  await fileStore(id,store=>image?store.put(image,id):store.delete(id))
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
  const image=await fileStore(id).catch(()=>null)
  if(image) {viewPlan(image);return true}
  if(!geometry)return false
  // Otro navegador recibe solo los ejes y espesores del trazado compartido.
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
