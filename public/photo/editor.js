import {frameFurniture,framePhoto} from '../host/framing.js'
import {editorTemplate} from './stage-view.js'
import {furnitureKey,legacyFurnitureKey} from './furniture.js'
import {itemAt} from './placement.js'
import {photoModels,photoPatch,placedModels} from './collection.js'
import {positionOf} from './transform.js'
import {roomAt,roomViews} from '../host/rooms.js'
import {buildModel,disposeModel,exportGLB} from './model.js'
import {unpackModel,validPhotoName} from './spec.js'

const axes=['width','depth','height']
const round=n=>Math.round(n*10)/10
const instructions={
  move:'Arrastra el mueble o toca el suelo para moverlo.',
  rotate:'Arrastra a izquierda o derecha para girar.',
  size:'Arrastra hacia arriba para agrandar o hacia abajo para reducir.',
}
function environments(state) {
  const plan=state.unit?.geometry
  if(!plan)return ['Living','Dormitorio']
  const labels=new Map(roomViews(state).map(r=>[r.id,r.label]))
  labels.set('inside','Living')
  labels.set('kitchen','Cocina')
  labels.set('living','Comedor')
  labels.set('bedroom',labels.has('bedroom2')?'Dormitorio 1':'Dormitorio')
  return plan.rooms.map((r,i)=>labels.get(roomAt(state,r.x,r.z)) || 'Recinto '+(i+1))
}

export function downloadModel(blob) {
  const a=document.createElement('a')
  a.href=URL.createObjectURL(blob)
  a.download='HABITA-mueble.glb'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}

export function mountEditor(host) {
  const root=document.createElement('div')
  const shadow=root.attachShadow({mode:'open'})
  shadow.innerHTML=editorTemplate
  host.slot.append(root)
  function focus(current,state,editing=false,index=null) {
    if(!current)return
    const stage=document.getElementById('stage')
    const aspect=stage.clientWidth/stage.clientHeight
    const framed=index==null ? framePhoto(host.scene,state,current,aspect,editing) :
      frameFurniture(host.scene,state,index,current.place,aspect,editing)
    if(!framed)host.scene.move('home')
    if(!editing)host.scene.showPhotoRoom(current.place)
  }

  const get=id=>shadow.getElementById(id)
  const panel=get('photoEdit'),field=panel.querySelector('fieldset'),shortcut=get('adjustHere')
  const message=get('photoMessage'),scale=get('photoScale'),angle=get('photoAngle'),slider=get('photoRotate')
  const room=get('photoRoom'),name=get('photoName'),title=get('photoTitle'),rename=get('photoRename')
  const options=get('photoOptions'),exact=get('photoExact'),measures=panel.querySelector('.photo-measures')
  const fields=Object.fromEntries(axes.map(k=>[k,get('photo'+k[0].toUpperCase()+k.slice(1))]))
  let session,base,issue='',tool

  function render(mode=tool) {
    const {controls}=session
    const t=controls.transform(),size=t || controls.dimensions()
    const ratio=Math.round(100*size.width/base.width)
    const invalidName=name.hasAttribute('aria-invalid')
    const placement=controls.check()
    const reason=invalidName?'Usa un nombre breve y sin enlaces.':issue || placement.reason
    const text=reason || (session.flat && mode==='move' ?
      'Arrastra o toca el destino. Deja libres las zonas rayadas.' : instructions[mode])
    if(message.textContent!==text)message.textContent=text
    message.toggleAttribute('data-issue',!!reason)
    get('photoApply').disabled=!placement.ok || !!reason
    get('photo2D').setAttribute('aria-pressed',String(session.flat))
    get('photo3D').setAttribute('aria-pressed',String(!session.flat))
    get('photoFocus').disabled=get('photoTurn').disabled=get('photoMove').disabled=!t
    for(const button of panel.querySelectorAll('[data-tool]'))
      button.setAttribute('aria-pressed',String(button.dataset.tool===mode))
    for(const row of panel.querySelectorAll('[data-row]'))row.hidden=row.dataset.row!==mode
    const index=controls.roomIndex()
    room.selectedIndex=index<0 ? room.options.length-1 : index
    if(t) {
      slider.value=round(t.angle)
      angle.value=round(t.angle)
    }
    for(const k of axes) {
      const input=fields[k]
      if(input===session.rejected)input.setAttribute('aria-invalid','true')
      else {
        input.removeAttribute('aria-invalid')
        if(shadow.activeElement!==input)input.value=round(size[k])
      }
    }
    get('photoDimensions').textContent=axes.map(k=>round(size[k]).toLocaleString('es-CL')).join(' × ')+' cm'
    scale.value=ratio
    scale.setAttribute('aria-valuetext',ratio+' %')
    get('photoRatio').textContent=ratio+' %'
  }
  function mode(value) {
    if(value==='size' && session.fixed)return
    issue=''
    session.rejected=null
    tool=value
    session.controls.setMode(value)
    render()
  }
  function changed(result,{temporary,rejected=null}={}) {
    if(!session)return
    issue=result.reason || ''
    session.rejected=issue ? rejected : null
    render(temporary)
  }
  function setView(flat) {
    session.flat=flat
    session.controls.setView(flat?'2d':'3d')
    render()
  }
  get('photo2D').onclick=()=>setView(true)
  get('photo3D').onclick=()=>setView(false)
  function more(value) {
    options.hidden=!value
    get('photoMore').setAttribute('aria-expanded',String(value))
  }
  function details(value) {
    measures.hidden=!value
    exact.setAttribute('aria-expanded',String(value))
  }
  function reset() {
    const {controls,model}=session
    name.removeAttribute('aria-invalid')
    base=controls.dimensions()
    title.textContent=name.value=model.name
    rename.hidden=false
    rename.disabled=session.index!=null
    rename.querySelector('svg').style.display=rename.disabled?'none':''
    rename.title=rename.disabled?'': 'Cambiar nombre'
    rename.setAttribute('aria-label',rename.disabled?model.name:'Cambiar nombre')
    get('photoMore').hidden=rename.disabled && !host.autoSave()
    get('photoExport').hidden=rename.disabled
    get('photoRemove').hidden=!!session.beforeGeneration
    get('photoOrigin').textContent=session.fixed?'Medidas fijas':'Mi mueble'
    get('photoResize').hidden=get('photoResize').disabled=session.fixed
    for(const input of [scale,...Object.values(fields)])input.disabled=session.fixed
    name.hidden=true
    details(false)
    more(false)
    mode(!session.fixed && !controls.check().ok?'size':'move')
  }
  function resize(size,input) {
    const {controls}=session
    if(session.fixed)return
    const result=controls.preview(size)
    if(input)base=controls.dimensions()
    changed(result,{rejected:input})
  }
  scale.oninput=()=>{
    const k=scale.valueAsNumber/100
    resize(Object.fromEntries(axes.map(axis=>[axis,round(base[axis]*k)])))
  }
  for(const [axis,input] of Object.entries(fields)) {
    input.onfocus=()=>input.select()
    input.onchange=()=>{
      if(!session || panel.hidden)return
      if(!input.validity.valid)return changed({reason:'Usa una medida entre 5 y 600 cm.'},{rejected:input})
      // Modificar una dimensión conserva la precisión de las otras dos.
      const size=session.controls.dimensions()
      resize({...size,[axis]:round(input.valueAsNumber)},input)
    }
  }
  function rotate(value) {
    if(!Number.isFinite(value))return changed({reason:'Escribe un ángulo en grados.'})
    changed(session.controls.preview({angle:value}))
  }
  slider.oninput=()=>rotate(slider.valueAsNumber)
  angle.onchange=()=>rotate(angle.valueAsNumber)
  angle.onfocus=()=>angle.select()
  room.onchange=()=>session.controls.inRoom(room.selectedIndex)
  exact.onclick=()=>details(measures.hidden)
  for(const button of panel.querySelectorAll('[data-tool]'))button.onclick=()=>mode(button.dataset.tool)
  for(const button of panel.querySelectorAll('[data-nudge]'))button.onclick=()=>session.controls.nudge(button.dataset.nudge)
  get('photoFocus').onclick=()=>session.controls.focus()
  get('photoReset').onclick=()=>{session.controls.restore();reset()}
  get('photoMore').onclick=()=>more(options.hidden)
  rename.onclick=()=>{
    name.value=title.textContent
    name.hidden=false
    rename.hidden=true
    name.focus()
    name.select()
  }
  function validName() {
    const valid=validPhotoName(name.value)
    if(valid)name.removeAttribute('aria-invalid')
    else name.setAttribute('aria-invalid','true')
    render()
    return valid
  }
  name.oninput=validName
  function renameDone() {
    if(!session || name.hidden || !validName())return
    title.textContent=name.value.trim()
    name.hidden=true
    rename.hidden=false
  }
  name.onblur=renameDone
  function keydown(event) {
    if(event.key!=='Escape' || event.isComposing || event.target.closest?.('dialog'))return
    event.preventDefault()
    event.stopImmediatePropagation()
    if(!name.hidden) {
      name.value=title.textContent
      renameDone()
    } else if(!options.hidden)more(false)
    else if(!field.disabled)cancel()
  }
  panel.onkeydown=event=>{
    if(!event.target.matches('input'))return
    event.stopPropagation()
    if(event.key==='Enter') {
      event.preventDefault()
      event.target.blur()
    }
  }
  function open(index=null,photoIndex=0,beforeGeneration=null) {
    if(session)return
    const {state,revision}=host.read()
    const place=index!=null && state.placements[index]
    const model=index==null ? photoModels(state.settings)[photoIndex] :
      place && itemAt(state,place)
    if(!model || (index==null && !state.sale))return
    if(state.approved || state.prepared || (state.sale && !host.autoSave())) {
      if(index==null)show(host.scene.photoModel(photoIndex),state,photoIndex)
      return
    }
    shortcut.hidden=true
    field.disabled=false
    document.body.dataset.photoEditing=''
    const controls=host.scene.beginFurnitureEdit(state,index,changed,current=>focus(current,state,true,index),photoIndex)
    if(!controls) {
      delete document.body.dataset.photoEditing
      return
    }
    session={model,revision,controls,index,photoIndex,state,beforeGeneration,flat:false,fixed:index!=null || !!model.source}
    const outside=new Option('Elegir ambiente','')
    outside.disabled=true
    room.replaceChildren(...environments(state).map((label,i)=>new Option(label,i)),outside)
    panel.hidden=false
    reset()
    if(!controls.check().ok)setView(true)
    get('photo'+(tool==='move'?'Move':'Resize')).focus({preventScroll:true})
    window.addEventListener('keydown',keydown,true)
    return true
  }
  function close(discard) {
    const {controls}=session
    window.removeEventListener('keydown',keydown,true)
    panel.hidden=true
    delete document.body.dataset.photoEditing
    delete document.body.dataset.photoApplying
    controls.end(discard)
    session=null
  }
  function cancel() {
    const {beforeGeneration,revision}=session
    close(true)
    // Restaurar la malla no elimina un modelo nuevo de la colección del borrador.
    if(beforeGeneration && host.read().revision===revision)host.discard(beforeGeneration,revision)
  }
  function draft() {
    return {...session.model,name:title.textContent,transform:session.controls.transform()}
  }
  function patch({state,index,photoIndex,controls},remove) {
    const {settings,placements}=state
    const models=placedModels(settings,host.scene)
    if(index==null)return photoPatch(remove ? models.toSpliced(photoIndex,1) : models.with(photoIndex,draft()))
    const key=furnitureKey(placements,index)
    const furnitureMoves={...settings.furnitureMoves,[key]:positionOf(controls.transform())}
    const legacy=legacyFurnitureKey(placements,index)
    if(key!==legacy)delete furnitureMoves[legacy]
    return photoModels(settings).some(model=>!model.transform) ? {furnitureMoves,...photoPatch(models)} : {furnitureMoves}
  }
  async function apply(remove=false) {
    if(!session || field.disabled)return
    renameDone()
    if(!remove && (get('photoApply').disabled || !session.controls.check().ok))return
    const current=session
    field.disabled=true
    document.body.dataset.photoApplying=''
    const catalog=current.index!=null
    let result
    try {
      result=remove && catalog ? await host.removeFurniture(current.index,current.revision) :
        await host.apply(patch(current,remove),current.revision,true)
    } catch(error) {
      if(session!==current)return
      message.textContent=error.message || 'No se pudo aplicar. Inténtalo de nuevo.'
      message.setAttribute('data-issue','')
      return
    } finally {
      if(session===current) {
        field.disabled=false
        delete document.body.dataset.photoApplying
      }
    }
    if(session!==current || !result)return
    close(false)
    if(!remove) {
      if(catalog)focus({place:result.state.placements[current.index]},result.state,false,current.index)
      else show(host.scene.photoModel(current.photoIndex),result.state,current.photoIndex)
    }
    const feedback=remove?'Mueble retirado de la propuesta.':'Ajuste guardado en la propuesta.'
    host.notify(host.autoSave()?feedback:'Guarda los cambios de la propuesta para conservar este ajuste.',2600)
  }
  get('photoCancel').onclick=cancel
  panel.onsubmit=event=>{event.preventDefault();void apply()}
  get('photoRemove').onclick=()=>{more(false);void apply(true)}
  get('photoExport').onclick=async()=>{
    more(false)
    const current=session
    const group=buildModel(unpackModel(draft()))
    try {downloadModel(await exportGLB(group))}
    catch {if(current===session)message.textContent='No se pudo descargar. Inténtalo de nuevo.'}
    finally {disposeModel(group)}
  }
  function show(current,state,photoIndex=0) {
    if(!current)return
    focus(current,state)
    shortcut.onclick=()=>open(null,photoIndex)
    shortcut.hidden=!host.autoSave()
  }
  function dismiss(event) {
    const path=event.composedPath()
    if(!path.includes(shortcut))shortcut.hidden=true
    if(!options.hidden && !path.includes(options) && !path.includes(get('photoMore')))more(false)
  }
  const unsubscribe=host.scene.onPhotoSelect(open)
  window.addEventListener('pointerdown',dismiss,true)
  return {show,open,destroy(){
    if(session)close(true)
    unsubscribe()
    root.remove()
    window.removeEventListener('pointerdown',dismiss,true)
  }}
}
