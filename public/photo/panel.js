import {template} from './stage-view.js'
import {guessTarget,packModel,unpackModel,targets} from './spec.js'
import {preview} from './preview.js'
import {mountEditor,downloadModel} from './editor.js'
import {maxPhotoModels,photoModels,photoPatch,placedModels} from './collection.js'

// El detector recibe hasta 1800 px. Para el envío de la foto completa se
// crea otra copia de 768 px sin metadatos y con la orientación ya aplicada.
async function images(file) {
  if(!file?.size || file.size>16*1024*1024 || !/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type))
    throw Error()
  const image=await createImageBitmap(file)
  const canvas=document.createElement('canvas')
  const jpeg=max=>{
    const scale=Math.min(1,max/Math.max(image.width,image.height))
    canvas.width=Math.max(1,Math.round(image.width*scale))
    canvas.height=Math.max(1,Math.round(image.height*scale))
    const ctx=canvas.getContext('2d')
    ctx.fillStyle='#fff'
    ctx.fillRect(0,0,canvas.width,canvas.height)
    ctx.drawImage(image,0,0,canvas.width,canvas.height)
    return canvas.toDataURL('image/jpeg',.92)
  }
  try{return {original:jpeg(768),large:jpeg(1800)}}
  finally{image.close()}
}

const axes=[['width','Width'],['depth','Depth'],['height','Height']]
const certainty={high:'alta',medium:'media',low:'baja'}

export function mountPhoto(host) {
  const root=document.createElement('div')
  const shadow=root.attachShadow({mode:'open'})
  shadow.innerHTML=template
  host.slot.append(root)
  const get=id=>shadow.getElementById(id)
  const dialog=shadow.querySelector('dialog')
  const editor=mountEditor(host)
  const collection=get('addedFurniture'),list=get('addedList')
  let photoIndex,collectionRevision
  const drop=get('drop'),shots=get('shots'),target=get('target'),pair=get('mesaPair'),linkForm=get('linkForm')
  const privacy=get('privacy').textContent
  const saleId=host.read().saleId
  let controller,turntable,selection,listing=null,tab='photo',busy=false
  for(const type of targets)target.add(new Option(type==='Auto'?'Automático':type,type))
  const live=signal=>!signal.aborted && host.read().saleId===saleId
  function message(text,phase='ready') {
    const box=get('mesaState')
    box.hidden=!text
    box.dataset.phase=phase
    box.querySelector('span').textContent=text
  }
  function step(n) {
    shadow.querySelectorAll('li').forEach((el,i)=>{
      if(i+1===n)el.setAttribute('aria-current','step')
      else el.removeAttribute('aria-current')
    })
  }
  // Dos vías para el mismo resultado: una foto (propia o de un mueble visto
  // en otra parte) o el enlace de un producto con sus medidas declaradas.
  function showSource(name=tab) {
    tab=name
    collection.hidden=!list.childElementCount
    get('sourceTabs').hidden=false
    for(const [id,value] of [['tabPhoto','photo'],['tabLink','link']]) {
      get(id).setAttribute('aria-selected',String(value===tab))
      get(id).tabIndex=value===tab?0:-1
    }
    drop.hidden=tab!=='photo'
    linkForm.hidden=tab!=='link'
  }
  function hideSource() {
    collection.hidden=get('sourceTabs').hidden=drop.hidden=linkForm.hidden=true
  }
  function reset() {
    controller?.abort()
    controller=new AbortController()
    turntable?.destroy()
    selection=turntable=listing=null
    busy=get('tools').inert=false
    get('again').textContent='Empezar de nuevo'
    shots.inert=false
    get('privacy').textContent=privacy
    shots.replaceChildren()
    get('bringFiles').value=''
    get('shot').removeAttribute('src')
    get('shotCaption').textContent='Tu foto'
    for(const id of ['shots','tools','view','adjust','download','undo','size','privacy','kind','mesaPair','result','listing','sourceLink'])
      get(id).hidden=true
    get('generate').hidden=false
    get('generate').disabled=target.disabled=get('linkRead').disabled=get('listingDims').disabled=false
    get('original').hidden=false
    showSource()
    message('')
    step(1)
  }
  async function request(path,body,signal) {
    const response=await fetch(host.baseUrl+path,{method:'POST',mode:'same-origin',redirect:'error',
      headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal})
    if(!response.ok) {
      // Los mensajes del lector de fichas están pensados para quien usa HABITA.
      const text=await response.json().then(data=>typeof data?.error==='string'?data.error:'',()=>'')
      throw Object.assign(Error(text),{status:response.status})
    }
    return response.json()
  }
  function choose(button,image,kind,mode) {
    selection={image,mode}
    target.value=kind
    get('shot').src=image
    for(const child of shots.children)child.setAttribute('aria-pressed',String(child===button))
  }
  function addChoice(label,image,kind,mode) {
    const button=document.createElement('button')
    const img=new Image()
    img.src=image
    img.alt=''
    button.append(img,label)
    button.onclick=()=>{if(!busy)choose(button,image,kind,mode)}
    shots.append(button)
    return button
  }
  async function take(file) {
    reset()
    const {signal}=controller
    hideSource()
    message('Buscando muebles en la foto…','busy')
    let photo
    try {photo=await images(file)}
    catch {
      if(live(signal)){
        showSource('photo')
        message('Prueba con una foto JPG, PNG o WebP de hasta 16 MB.','issue')
      }
      return
    }
    if(!live(signal))return
    pair.hidden=false
    pair.setAttribute('data-single','')
    get('shot').src=photo.original
    let choices=[]
    try {({choices}=await request('/isolate',{image:photo.large},signal))}
    catch { /* La foto completa también funciona sin recorte. */ }
    if(!live(signal))return
    const original=addChoice('Original',photo.original,'Auto','url')
    choose(original,photo.original,'Auto','url')
    for(const [i,choice] of choices.entries()){
      // El fondo atenuado conserva los bordes finos de patas y respaldos.
      const mode=choice.confidence>=.4?'soft':'url'
      const button=addChoice(choice.label,choice[mode],choice.kind,mode)
      if(i===0)choose(button,choice[mode],choice.kind,mode)
    }
    shots.hidden=!choices.length
    get('privacy').hidden=get('kind').hidden=get('tools').hidden=false
    message(choices.length?'Elige la foto original o un mueble detectado.':'Usaremos la foto completa. Puedes indicar qué mueble es.')
    step(2)
  }
  // Lee la ficha en el servidor de HABITA. La foto mejor aislada llega primero
  // y queda elegida. Se puede elegir otra y completar las medidas ausentes.
  async function readLink() {
    const value=get('linkUrl').value.trim()
    if(!value)return message('Pega el enlace completo del producto.','issue')
    reset()
    const {signal}=controller
    hideSource()
    message('Leyendo la ficha y eligiendo la mejor foto…','busy')
    let data
    try {data=await request('/listing',{url:value},signal)}
    catch(error) {
      if(live(signal)) {
        showSource('link')
        message(error.message || 'No se pudo leer la ficha. Revisa el enlace o sube una foto.','issue')
      }
      return
    }
    if(!live(signal))return
    const photos=data.images.useful.filter(photo=>photo.image)
    if(!photos.length) {
      showSource('link')
      return message('La ficha no trae fotos útiles del producto. Sube una foto del mueble.','issue')
    }
    listing=data
    get('listingTitle').textContent=data.title || 'Producto sin nombre'
    const store=get('listingStore')
    store.href=data.url
    store.textContent='Ver ficha en '+data.store
    for(const [axis,id] of axes) {
      const found=data.dimensions[axis]
      get('dim'+id).value=found ? found.value : ''
      get('dim'+id).readOnly=!!found
      const note=get('dim'+id+'Note')
      note.textContent=found ? 'Certeza '+certainty[found.confidence] : 'No declarada'
      note.dataset.level=found ? found.confidence : 'none'
    }
    get('listingNote').textContent=data.notes.join(' ')
    get('listingNote').hidden=!data.notes.length
    get('listing').hidden=false
    pair.hidden=false
    pair.setAttribute('data-single','')
    get('shotCaption').textContent=data.store
    const kind=guessTarget(data.title)
    for(const [i,photo] of photos.entries()) {
      const button=addChoice(i?'Foto '+(i+1):'Más aislada',host.baseUrl+'/'+photo.image,kind,'url')
      if(!i) {
        const mark=document.createElement('span')
        mark.className='auto'
        mark.textContent='Auto'
        mark.title='Elegida automáticamente'
        button.append(mark)
        choose(button,host.baseUrl+'/'+photo.image,kind,'url')
      }
    }
    shots.hidden=photos.length<2
    get('privacy').textContent='Al generar, enviarás la foto elegida y las medidas a un servicio externo de IA. El enlace no se envía. El modelo es una referencia visual y no cambia el pedido.'
    get('privacy').hidden=get('kind').hidden=get('tools').hidden=false
    const known=axes.filter(([axis])=>data.dimensions[axis]).length
    message(known===3?'Elegimos la foto más aislada. Las medidas de la ficha son fijas.':
      known?'Completa las medidas que la ficha no declara o deja que HABITA las estime.':
      'La ficha no declara medidas. Escríbelas si las conoces.',known===3?'ready':'issue')
    step(2)
  }
  // Medidas escritas por la persona o tomadas de la ficha, en centímetros.
  function listingDimensions() {
    const dimensions={}
    for(const [axis,id] of axes) {
      const field=get('dim'+id)
      const value=listing.dimensions[axis]?.value ?? (field.value.trim()==='' ? null : Number(field.value))
      if(value!==null && !(Number.isFinite(value) && value>=1 && value<=500)) {
        field.focus()
        return {ok:false}
      }
      dimensions[axis]=value===null ? null : Math.round(value*10)/10
    }
    return {ok:true,dimensions:Object.values(dimensions).some(v=>v!==null)?dimensions:null}
  }
  function sourceOf(data,dimensions) {
    const url=new URL(data.url)
    if(url.href.length>600)url.search=''
    return {store:data.store,url:url.href,dimensions}
  }
  async function jpegFrom(url,signal) {
    const response=await fetch(url,{signal,mode:'same-origin',redirect:'error'})
    if(!response.ok)throw Object.assign(Error(),{status:410})
    return (await images(await response.blob())).original
  }
  function showModel(index) {
    const {state,revision}=host.read()
    const model=photoModels(state.settings)[index]
    if(!model || revision!==collectionRevision)return open()
    photoIndex=index
    const placed=host.scene.photoModel(index)
    step(placed?3:2)
    hideSource()
    get('again').textContent='Volver'
    shots.hidden=get('generate').hidden=get('kind').hidden=get('privacy').hidden=get('listing').hidden=true
    pair.hidden=get('result').hidden=get('tools').hidden=get('download').hidden=false
    get('view').hidden=!placed
    get('undo').hidden=get('adjust').hidden=!host.autoSave()
    get('original').hidden=!selection
    pair.toggleAttribute('data-single',!selection)
    turntable=preview(get('turntable'),unpackModel(model))
    get('size').hidden=false
    const size=model.transform?['width','depth','height'].map(key=>
      model.transform[key].toLocaleString('es-CL',{maximumFractionDigits:1})).join(' × ')+' cm':turntable.size
    get('size').textContent='Ancho, fondo y alto'+(model.transform?'':model.source?.dimensions?' según la ficha':' estimados')+' · '+size+'. El pedido no cambia.'
    const link=get('sourceLink')
    link.hidden=!model.source
    if(model.source) {
      link.href=model.source.url
      link.textContent='Ver el producto en '+model.source.store
    }
    message(placed?model.name+' · En tu propuesta':model.source?'Busca un espacio libre en la planta.':'Busca otro lugar o ajusta el tamaño.',placed?'ready':'issue')
    dialog.scrollTop=0
    get('adjust').focus({preventScroll:true})
  }
  async function generate() {
    if(!selection || busy || turntable || !host.autoSave())return
    const {signal}=controller
    const before=host.read()
    const {state,revision}=before
    const models=placedModels(state.settings,host.scene)
    if(models.length>=maxPhotoModels)return message('Ya hay '+maxPhotoModels+' muebles agregados. Quita uno para agregar otro.','issue')
    const measured=listing ? listingDimensions() : {ok:true,dimensions:null}
    if(!measured.ok)return message('Revisa las medidas: cada una entre 1 y 500 cm, o déjala vacía.','issue')
    busy=get('generate').disabled=target.disabled=get('listingDims').disabled=true
    shots.inert=true
    message('Creando tu mueble en 3D…','busy')
    try {
      const type=target.value
      const {dimensions}=measured
      const image=selection.image.startsWith('data:') ? selection.image : await jpegFrom(selection.image,signal)
      const {spec}=await request('/generate',{image,mode:selection.mode,target:type,...(dimensions && {dimensions})},signal)
      if(!live(signal))return
      const photoModel=packModel(spec,type,listing ? sourceOf(listing,dimensions) : undefined)
      const draft=await host.preview(photoPatch([...models,photoModel]),revision,true)
      if(!live(signal))return host.discard(before,draft.revision)
      dialog.close()
      if(!editor.open(null,models.length,before)) {
        host.discard(before,draft.revision)
        host.notify('No se pudo abrir el editor del mueble.')
      }
    } catch(error) {
      if(live(signal))message(error.status===503?'La generación no está disponible en este momento.':
        error.status===429?'Espera un momento y vuelve a intentarlo.':
        error.status===409 || host.read().revision!==revision?'La propuesta cambió. Vuelve a abrirla.':
        error.status===410?'La foto de la ficha expiró. Vuelve a leer el enlace.':
        'No se pudo generar el mueble. Intenta con otra foto.','issue')
    } finally {
      if(live(signal))busy=get('generate').disabled=target.disabled=get('listingDims').disabled=shots.inert=false
    }
  }
  function open() {
    const {state,revision}=host.read()
    collectionRevision=revision
    const models=photoModels(state.settings)
    get('addedCount').textContent=models.length
    list.replaceChildren(...models.map((model,i)=>{
      const button=get('addedRow').content.firstElementChild.cloneNode(true)
      const entry=host.scene.photoModel(i)
      const size=model.transform || entry?.item
      const dimensions=size && axes.map(([k])=>size[k].toLocaleString('es-CL',{maximumFractionDigits:1})).join(' × ')+' cm'
      button.dataset.photoIndex=i
      button.querySelector('b').textContent=model.name
      button.querySelector('small').textContent=(model.source?.store || 'Foto')+' · '+(entry?dimensions:'Por ubicar')
      button.onclick=()=>showModel(i)
      return button
    }))
    get('linkUrl').value=''
    reset()
    if(!dialog.open)dialog.showModal()
    dialog.scrollTop=0
  }
  target.onchange=()=>{
    // Las lavadoras no tienen clase en el detector local. Evitar enviar
    // por accidente la silla o mesa detectada junto a la lavadora.
    if(target.value==='Lavadora') {
      shots.firstElementChild.click()
      target.value='Lavadora'
    }
  }
  get('generate').onclick=generate
  linkForm.onsubmit=event=>{
    event.preventDefault()
    void readLink()
  }
  get('tabPhoto').onclick=()=>showSource('photo')
  get('tabLink').onclick=()=>{
    showSource('link')
    get('linkUrl').focus()
  }
  get('sourceTabs').onkeydown=event=>{
    if(!['ArrowLeft','ArrowRight'].includes(event.key))return
    const next=tab==='photo'?'link':'photo'
    showSource(next)
    get(next==='photo'?'tabPhoto':'tabLink').focus()
  }
  get('mesaClose').onclick=()=>dialog.close()
  // El teclado del diálogo no mueve la cámara ni descarta el borrador.
  dialog.addEventListener('keydown',event=>event.stopPropagation())
  dialog.onclose=()=>{if(!dialog.open)reset()}
  get('again').onclick=()=>turntable ? open() : reset()
  get('bringFiles').onchange=e=>{if(e.target.files.length)void take(e.target.files[0])}
  drop.ondragover=e=>{e.preventDefault();drop.classList.add('over')}
  drop.ondragleave=()=>drop.classList.remove('over')
  drop.ondrop=e=>{
    e.preventDefault()
    drop.classList.remove('over')
    if(e.dataTransfer.files.length)void take(e.dataTransfer.files[0])
  }
  get('view').onclick=()=>{
    const {state,revision}=host.read()
    if(revision!==collectionRevision)return open()
    const current=host.scene.photoModel(photoIndex)
    dialog.close()
    if(current)editor.show(current,state,photoIndex)
  }
  get('adjust').onclick=()=>{
    if(host.read().revision!==collectionRevision)return open()
    dialog.close()
    editor.open(null,photoIndex)
  }
  get('undo').onclick=async()=>{
    if(!host.autoSave() || busy)return
    const {signal}=controller
    const {state,revision}=host.read()
    if(revision!==collectionRevision)return open()
    const models=placedModels(state.settings,host.scene)
    busy=get('tools').inert=true
    try {
      await host.apply(photoPatch(models.toSpliced(photoIndex,1)),revision,true)
      if(!live(signal))return
      dialog.close()
      host.notify('Mueble retirado de la propuesta.',2600)
    } catch(error) {
      if(live(signal))message(error.message || 'No se pudo quitar. Inténtalo de nuevo.','issue')
    } finally {
      if(live(signal))busy=get('tools').inert=false
    }
  }
  get('download').onclick=async()=>{
    const {signal}=controller
    try {
      const blob=await turntable.download()
      if(!live(signal))return
      downloadModel(blob)
    } catch {if(live(signal))message('No se pudo descargar. Vuelve a intentarlo.','issue')}
  }
  for(const [id,angle] of [['turnFront',0],['turnSide',Math.PI/2],['turnBack',Math.PI]])
    get(id).onclick=()=>turntable.turn(angle)
  return {open,edit:editor.open,destroy(){editor.destroy();dialog.onclose=null;reset();controller.abort();dialog.close();root.remove()}}
}
