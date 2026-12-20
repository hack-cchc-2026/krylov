import {facade} from './unit-building.js'
import {readImage,saveFile,prepareImage,filePath} from './unit-plan.js'
import {icon} from './ui.js'

const readCover=rows=>readImage(rows[0].id,'cover')
const saveCover=(rows,image,original)=>saveFile(rows[0].id,'cover',image,original)

function photo(blob,alt,onError) {
  const image=new Image()
  const url=URL.createObjectURL(blob)
  image.alt=alt
  image.onload=()=>URL.revokeObjectURL(url)
  image.onerror=()=>{
    URL.revokeObjectURL(url)
    onError?.()
  }
  image.src=url
  return image
}

let sequence=0
export async function projectCover(figure,rows) {
  figure.classList.add('project-cover')
  const renderModel=()=>{
    figure.classList.remove('has-photo')
    figure.setAttribute('role','img')
    figure.setAttribute('aria-label','Maqueta de '+rows[0].project)
    const floors=[...Map.groupBy(rows,u=>u.floor)].sort(([a],[b])=>a-b)
    // Al igual que en Gestión se muestran hasta diez niveles. Cada maqueta
    // tiene sus propias referencias a árboles, texturas y sombras del SVG.
    const prefix='building-'+(++sequence)+'-'
    figure.innerHTML=facade(floors.slice(-10)).replace(/(id="|href="#|url\(#)/g,'$1'+prefix)
  }
  const image=await readCover(rows).catch(()=>null)
  if(!figure.isConnected)return
  if(!image)return renderModel()
  figure.classList.add('has-photo')
  figure.replaceChildren(photo(image,'Foto del edificio '+rows[0].project,renderModel))
}

// En el asistente, volver de paso conserva el borrador sin escribir todavía.
// Al gestionar un proyecto, cada cambio se guarda antes de mostrar la foto.
export function coverDraft(rows) {
  let image=null,original=null,busy=false
  async function mount(target) {
    target.classList.add('cover-field')
    target.innerHTML=`<div class="cover-input">
      <label>
        <span class="cover-thumbnail">${icon('photo')}</span>
        <span class="cover-copy"><b></b><span role="status"></span></span>
        <input type="file" accept="image/jpeg,image/png,image/webp">
      </label>
      <button type="button" aria-label="Quitar foto del edificio" hidden>${icon('close')}Quitar</button>
    </div>
    <div class="cover-help">La foto se guarda en el proyecto. Sin foto se usa la maqueta.
      ${rows?'<a hidden download href="'+filePath(rows[0].id,'cover')+'/original">Descargar original</a>':''}</div>
    <div role="alert"></div>`
    const input=target.querySelector('input')
    const remove=target.querySelector('button')
    const thumbnail=target.querySelector('.cover-thumbnail')
    const message=target.querySelector('[role=status]')
    const error=target.querySelector('[role=alert]')
    function show() {
      if(image)thumbnail.replaceChildren(photo(image,'Foto del edificio'))
      else thumbnail.innerHTML=icon('photo')
      remove.hidden=!image
      if(rows)target.querySelector('a[download]').hidden=!image
      const label=(image?'Cambiar':'Subir')+' foto del edificio'
      target.querySelector('b').textContent=label
      input.setAttribute('aria-label',label)
      message.textContent=image?(rows?'Portada guardada':'Lista para guardar'):'Opcional · JPG, PNG o WebP · Hasta 8 MB'
    }
    async function change(action) {
      if(busy)return
      busy=input.disabled=remove.disabled=true
      error.textContent=''
      message.textContent='Preparando portada…'
      try {
        image=await action()
      } catch(e) {
        error.textContent=e.message || 'No pudimos guardar la portada. Inténtalo de nuevo.'
      } finally {
        busy=input.disabled=remove.disabled=false
        show()
      }
    }
    input.oninput=event=>event.stopPropagation()
    input.onchange=event=>{
      event.stopPropagation()
      const file=input.files[0]
      input.value=''
      if(!file)return
      change(async()=>{
        const next=await prepareImage(file,{maxSide:1400,quality:.86})
        if(rows)await saveCover(rows,next,file)
        else original=file
        return next
      })
    }
    remove.onclick=async()=>{
      await change(async()=>{
        if(rows)await saveCover(rows,null)
        original=null
        return null
      })
      input.focus({preventScroll:true})
    }
    if(rows)await change(()=>readCover(rows))
    else show()
  }
  return {
    mount,
    get dirty(){return !!image},
    get busy(){return busy},
    append(form){if(image){form.set('cover',image);form.set('cover-original',original)}}
  }
}

export const manageCover=(target,rows)=>coverDraft(rows).mount(target)
