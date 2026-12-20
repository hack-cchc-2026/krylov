import {MeshBasicMaterial,GreaterDepth} from 'three'
import {arrangeFurniture} from './arrange.js'
import {furnitureDraft} from './transform.js'
import {planCamera} from './plan-camera.js'

// Solo al quedar detrás de un muro se dibuja su silueta translúcida. Las
// mallas comparten geometría y no alteran materiales ni sombras del catálogo.
function silhouette(scene,mesh) {
  let copy,material
  function update(occluded,valid) {
    if(!occluded) {
      if(copy)copy.visible=false
      return
    }
    if(!copy) {
      material=new MeshBasicMaterial({transparent:true,opacity:.48,depthWrite:false,depthFunc:GreaterDepth})
      copy=mesh.clone()
      copy.traverse(o=>{
        if(!o.isMesh)return
        if(o.material?.name==='contact')o.visible=false
        o.material=material
        o.castShadow=o.receiveShadow=false
        o.renderOrder=100
      })
      scene.add(copy)
    }
    copy.visible=true
    copy.position.copy(mesh.position)
    copy.rotation.copy(mesh.rotation)
    copy.scale.copy(mesh.scale)
    material.color.set(valid?'#81efc5':'#ff7548')
  }
  return {update,remove(){copy?.removeFromParent();material?.dispose()}}
}

export function editView({stage,scene,state,camera,index,piece,photo,photoIndex,reserve,frameAsset,resetCamera,
  hitMesh,behindWall,floor,interact,onChange,finish,reduced}) {
  const draft=piece ? furnitureDraft(state,index,piece) : photo.draft(photoIndex)
  const mesh=piece?.mesh ?? photo.mesh(photoIndex)
  const ghost=silhouette(scene,mesh)
  let flat=false,plan
  function focus(changedRoom=false) {
    // Aun si no existe un hueco automático, se puede recorrer la planta
    // con el modelo a escala completa y corregir solamente las fotos propias.
    if(!draft.transform()) {
      const {x,z}=state.unit?.geometry?.rooms[0] ?? {x:2,z:.6}
      draft.preview({x,z})
    }
    if(flat) {
      if(draft.transform())plan.focus(draft.transform(),changedRoom)
    } else frameAsset(piece || photo.current(photoIndex),index)
    interact()
  }
  function setView(mode) {
    if(flat===(mode==='2d'))return
    resetCamera()
    flat=mode==='2d'
    if(flat) {
      plan??=planCamera(stage,state,index,reserve,photo.positions(),photoIndex)
      const valid=draft.check().ok
      plan.project(draft.transform(),valid,stage.clientWidth,stage.clientHeight)
      tools.project(stage.clientWidth,stage.clientHeight,false,valid)
    } else focus()
    plan.element.style.transitionDuration=reduced()?'0s':''
    plan.element.setAttribute('aria-hidden',String(!flat))
    stage.classList.toggle('editing-plan',flat)
    interact()
  }
  const tools=arrangeFurniture({stage,draft,getCamera:()=>flat?plan.camera:camera,
    floor,hitMesh:p=>!flat && hitMesh(p,mesh),interact,onChange,focus,setView,
    finish(cancel) {
      if(cancel)draft.restore()
      plan?.remove()
      ghost.remove()
      stage.classList.remove('editing-plan')
      finish(cancel)
    }})
  return {...tools,get plan(){return flat ? plan : null},
    project(w,h,flying) {
      const t=draft.transform(),valid=draft.check().ok
      if(flat)plan.project(t,valid,w,h)
      else ghost.update(t && !flying && behindWall(t),valid)
      tools.project(w,h,!flat && flying,valid)
    }}
}
