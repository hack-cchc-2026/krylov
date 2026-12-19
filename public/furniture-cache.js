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
  let started=false
  function prepare({catalog,settings}) {
    if(started || typeof Worker==='undefined')return
    started=true
    // Primero las alternativas de las colecciones principales. Se envían
    // solo dimensiones y acabado de la selección comercial local, una vez.
    const rank=item=>item.supplemental ? 3 : item.secondary ? 2 : Number(item.styles?.[0]===settings.style)
    const limit=navigator.deviceMemory<=4 ? 30 : 48
    const variants=catalog.filter(p=>p.url && Object.hasOwn(settings.choices,p.kind) && !models.has(p.sku))
      .sort((a,b)=>rank(a)-rank(b))
      .slice(0,limit).map(({sku,kind,width,height,depth,variant,finish})=>
        ({sku,kind,width,height,depth,variant,finish,url:true}))
    if(!variants.length)return
    let worker
    try {
      worker=new Worker(new URL('./furniture-worker.js',import.meta.url),{type:'module'})
      worker.onerror=event=>{event.preventDefault();worker.terminate()}
      worker.onmessage=({data})=>{
        if(!data)return worker.terminate()
        // Si la persona ya eligió esta pieza, su modelo local es el válido.
        if(!models.has(data.sku))models.set(data.sku,assemble(data.model,data.sku))
      }
      worker.postMessage(variants)
    }catch{
      // Con un navegador sin workers, o con una política que los restringe,
      // se conserva la generación inmediata de cada modelo al seleccionarlo.
      worker?.terminate()
    }
  }
  function instance(item,tv,style,previous) {
    // La TV y su rack tienen geometrías independientes. Los cojines cambian
    // de color sin duplicar la malla por cada combinación de tapiz y estilo.
    const tint=item.url && (item.kind==='sofa' || item.kind==='bed') ? style : null
    const key=tv ? item.sku+'+'+tv.sku : item.sku
    if(previous?.name===key && previous.userData.tint===tint)return previous
    if(!models.has(item.sku))models.set(item.sku,furnished(item))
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
  return {instance,prepare}
}
