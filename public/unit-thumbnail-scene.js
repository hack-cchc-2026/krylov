import * as T from 'three'
import {buildArchitecture,builtInKitchen} from './plan-architecture.js'
import {previewImage,previewModel} from './plan-preview.js'
import {loadMap} from './envelope.js'

// El visor usa esta misma vivienda de referencia cuando no hay geometría.
const reference={width:7.78,depth:5.88,height:2.65}
const pause=()=>globalThis.scheduler?.yield?.() ?? new Promise(resolve=>setTimeout(resolve,0))

async function assemble({geometry,placements,items,style,kitchen:counter},signal) {
  const [{furnitureCache},{buildHomeSteps,interiorReady}]=await Promise.all([
    items.length?import('./furniture-cache.js'):{},
    geometry?{}:import('./house.js'),
    loadMap('oak-normal')
  ])
  await interiorReady
  if(signal.aborted)return
  const group=new T.Group()
  const structure=geometry && buildArchitecture(T,geometry,{preview:true})
  let kitchen,cut
  if(structure) {
    kitchen=builtInKitchen(T,placements,counter,geometry.height)
    group.add(structure.group,kitchen)
    cut=structure.update
  } else {
    const steps=buildHomeSteps(group)
    let step
    do {
      step=steps.next()
      if(!step.done)await pause()
      if(signal.aborted)return
    } while(!step.done)
    cut=step.value
  }
  if(items.length) {
    const {instance}=furnitureCache()
    const selected=Object.fromEntries(items.toReversed().map(item=>[item.kind,item]))
    // Intercalar las piezas con los eventos del navegador para que se pueda
    // abrir o filtrar un proyecto mientras se prepara el resto de la galería.
    let start=performance.now()
    for(const {kind,x,z,angle,sku} of placements) {
      const item=sku ? items.find(p=>p.sku===sku) : selected[kind]
      if(!item)continue
      const mesh=instance(item,kind==='console'?selected.tv:null,style)
      mesh.rotation.y=T.MathUtils.degToRad(angle)
      mesh.position.set(x,kind==='coffee'?(selected.rug?.height??0)/100:0,z)
      group.add(mesh)
      if(performance.now()-start>12) {
        await pause()
        if(signal.aborted)return
        start=performance.now()
      }
    }
  }
  return {
    group,angle:geometry?2.76:-.39,
    update(camera) {
      cut(camera,false,1000)
      kitchen?.userData.cut?.(camera,false)
    },
    dispose() {
      structure?.dispose()
      group.traverse(mesh=>{
        mesh.geometry?.dispose()
        mesh.material?.dispose()
        if(mesh.material?.map?.isCanvasTexture)mesh.material.map.dispose()
      })
    }
  }
}

// Al filtrar se reutiliza el último fotograma solo si el diseño no cambió.
const recent=new Map()
export async function showModel(node,state,interactive,signal) {
  const key=node.dataset.design+JSON.stringify(state)
  const plan=state.geometry??reference
  if(!interactive && recent.has(key)) {
    node.replaceChildren(recent.get(key))
    return
  }
  await pause()
  if(signal.aborted)return
  const model=await assemble(state,signal)
  if(!model)return
  if(interactive)return previewModel(node,plan,model)
  const canvas=previewImage(plan,model)
  node.replaceChildren(canvas)
  recent.set(key,canvas)
  if(recent.size>8)recent.delete(recent.keys().next().value)
}
