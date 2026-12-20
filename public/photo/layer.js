import {buildModel,disposeModel,resizeModel} from './model.js'
import {modelDimensions,modelSite,photoPositions} from './placement.js'
import {photoModels} from './collection.js'
import {unpackModel} from './spec.js'
import {dimensionsOf,placementDraft} from './transform.js'

// Las referencias comparten las reservas de la cámara, pero cada una tiene
// su propia malla y su propio borrador. Ninguna forma parte de la cotización.
export function photoLayer(scene) {
  let pieces=[],obstacles=[],shown=true
  function clear(piece) {
    if(!piece.entry)return
    const index=obstacles.indexOf(piece.entry)
    if(index>=0)obstacles.splice(index,1)
    piece.entry=null
  }
  function apply(piece,next) {
    const {mesh,base}=piece
    mesh.visible=!!next && shown
    if(!next) {
      clear(piece)
      resizeModel(mesh,base)
      mesh.position.set(0,0,0)
      mesh.rotation.y=0
      mesh.updateMatrixWorld(true)
      return
    }
    const {x,z,angle}=next
    if(!piece.entry) {
      piece.entry={place:{kind:'photoModel'},item:{kind:'photoModel',name:mesh.name}}
      obstacles.push(piece.entry)
    }
    // Cámara y colisiones conservan estas referencias durante todo el gesto.
    Object.assign(piece.entry.place,{x,z,angle})
    Object.assign(piece.entry.item,dimensionsOf(next))
    resizeModel(mesh,next)
    mesh.position.set(x,0,z)
    mesh.rotation.y=angle*Math.PI/180
    mesh.updateMatrixWorld(true)
  }
  function display(state,clearances,reserve) {
    const models=photoModels(state.settings)
    pieces.forEach(clear)
    obstacles=clearances
    // Reutilizar mallas incluso al quitar una referencia intermedia. Si dos
    // tienen las mismas piezas, cada ejemplar conserva una malla distinta.
    const unused=pieces
    pieces=models.map((model,index)=>{
      const key=JSON.stringify(model.parts)
      const found=unused.findIndex(p=>p.key===key)
      const mesh=found<0 ? buildModel(unpackModel(model)) : unused.splice(found,1)[0].mesh
      if(found<0)scene.add(mesh)
      mesh.name=model.name
      mesh.userData.photoIndex=index
      return {key,mesh,base:modelDimensions(model,mesh.userData.originalSize)}
    })
    for(const {mesh} of unused) {
      scene.remove(mesh)
      disposeModel(mesh)
    }
    if(!pieces.length)return
    const positions=photoPositions(state,reserve,pieces.map(p=>p.mesh.userData.originalSize))
    pieces.forEach((piece,index)=>{
      const model=models[index]
      const site=modelSite(state,reserve,index,positions)
      const initial=positions[index]
      piece.draft=placementDraft({site,base:piece.base,initial,apply:next=>apply(piece,next),
        fixed:!!model.source,target:model.target})
      apply(piece,initial)
    })
  }
  function visible(value) {
    shown=!!value
    for(const {mesh,entry} of pieces)mesh.visible=!!entry && shown
  }
  const current=(index=0)=>pieces[index]?.entry ?? null
  const mesh=(index=0)=>pieces[index]?.mesh ?? null
  const draft=(index=0)=>pieces[index]?.draft
  const transform=index=>draft(index)?.transform() ?? null
  return {display,visible,current,mesh,draft,transform,
    entries:()=>pieces.map((_,i)=>current(i)),
    meshes:()=>pieces.map(piece=>piece.mesh),
    positions:()=>pieces.map((_,i)=>transform(i)),
    dimensions:index=>draft(index)?.dimensions() ?? null,
    preview:patch=>draft().preview(patch),check:index=>draft(index).check(),
    roomIndex:index=>draft(index)?.roomIndex() ?? -1,
    inRoom:(room,index)=>draft(index).inRoom(room),restore:index=>draft(index)?.restore(),
    get fixed(){return draft()?.fixed}}
}
