import * as T from 'three'
import { furnished, finishSurface, setTextiles } from './objects.js'

function assemble(part,sku) {
  if(part.children) {
    const group=new T.Group()
    group.position.y=part.y
    for(const child of part.children)group.add(assemble(child,sku))
    return group
  }
  const geometry=new T.BufferGeometry()
  geometry.setIndex(new T.BufferAttribute(part.index,1))
  for(const [key,array] of Object.entries(part.attributes))
    geometry.setAttribute(key,new T.BufferAttribute(array,key==='uv'?2:3))
  if(part.accents) geometry.userData.accents=part.accents
  geometry.boundingSphere=new T.Sphere(new T.Vector3().copy(part.sphere.center),part.sphere.radius)
  const mesh=new T.Mesh(geometry,finishSurface(part.name,sku,part.pixels))
  mesh.castShadow=mesh.receiveShadow=part.name!=='contact'
  mesh.position.y=part.y
  mesh.rotation.x=part.x
  return mesh
}

export function furnitureCache() {
  const models=new Map()
  // Guardar solo los buffers de las primeras opciones de la ficha abierta.
  // Los materiales y mallas se crean al probar la pieza, no al mostrar la lista.
  const prepared=new Map()
  let worker, requested=[]
  function stop() {
    worker?.terminate()
    worker=null
  }
  function prepareAlternatives(state,skus=[]) {
    if(typeof Worker==='undefined')return
    const next=state?.market ? [...new Set(skus)].slice(0,3) : []
    if(next.length===requested.length && next.every((sku,i)=>sku===requested[i]))return
    stop()
    requested=next
    for(const sku of prepared.keys())if(!next.includes(sku))prepared.delete(sku)
    const variants=next.filter(sku=>!models.has(sku) && !prepared.has(sku))
      .map(sku=>state.catalog.find(item=>item.sku===sku))
      .filter(item=>item?.url && item.kind!=='extra')
      .map(({sku,kind,width,height,depth,variant,finish})=>
        ({sku,kind,width,height,depth,variant,finish,url:true}))
    if(!variants.length)return
    try {
      const task=new Worker(new URL('./furniture-worker.js',import.meta.url),{type:'module'})
      worker=task
      task.onerror=event=>{event.preventDefault();if(worker===task)stop()}
      task.onmessageerror=()=>{if(worker===task)stop()}
      task.onmessage=({data})=>{
        if(worker!==task)return
        if(!data)return stop()
        if(data.ready) {
          const pending=variants.filter(item=>!models.has(item.sku))
          if(!pending.length)return stop()
          try{task.postMessage(pending)}catch{stop()}
        } else if(!models.has(data.sku))prepared.set(data.sku,data.model)
      }
    }catch{
      // Con un navegador sin workers, o con una política que los restringe,
      // se conserva la generación inmediata de cada modelo al seleccionarlo.
      stop()
    }
  }
  function instance(item,tv,style,previous) {
    // La TV y su rack tienen geometrías independientes. Los cojines cambian
    // de color sin duplicar la malla por cada combinación de tapiz y estilo.
    const tint=item.url && (item.kind==='sofa' || item.kind==='bed') ? style : null
    const key=tv ? item.sku+'+'+tv.sku : item.sku
    if(previous?.name===key && previous.userData.tint===tint)return previous
    if(!models.has(item.sku)) {
      const parts=prepared.get(item.sku)
      models.set(item.sku,parts ? assemble(parts,item.sku) : furnished(item))
      prepared.delete(item.sku)
    }
    const mesh=models.get(item.sku).clone()
    mesh.name=key
    mesh.userData.kind=item.kind
    mesh.userData.tint=tint
    if(tint)setTextiles(mesh,tint)
    if(tv && item.url) {
      const screen=instance(tv,null,null)
      screen.position.y=item.height/100
      mesh.add(screen)
    }
    return mesh
  }
  return {instance,prepareAlternatives}
}
