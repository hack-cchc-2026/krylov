import { Box3, Matrix4, Ray, Vector3 } from 'three'
import { spaces, inSpace, kitchenReserves } from '../room-space.js'
import { planTour } from '../plan-tour.js'
import { canVisit as inOlivo, inspection } from '../tour.js'

// El catálogo expresa las medidas en cm y el plano, en metros. Una pieza
// propia sigue ocupando su posición aunque ya no aparezca en la cotización.
function furniture(state, reserve, scene, current) {
  const {settings={},catalog=[],placements=[]}=state
  const placed=[],counts=new Map()
  function itemAt(kind,slot,preferred) {
    const replacement=settings.customItems?.find(item=>item.slot===slot)
    const sku=preferred ?? settings.choices?.[kind] ?? state.quote?.lines?.find(line=>line.kind===kind)?.sku
    const item=replacement ?? catalog.find(item=>item.kind===kind && (sku===undefined || item.sku===sku))
    if (!item || preferred || replacement || reserve!==kind) return item
    // Una sola toma para toda la comparación, incluidas las variantes más altas.
    const variants=catalog.filter(p=>p.kind===kind)
    const maximum=key=>Math.max(item[key],...variants.map(p=>p[key] || 0))
    return {...item,width:maximum('width'),depth:maximum('depth'),height:maximum('height')}
  }
  function add(place,kind,slot,floor=0,item=itemAt(kind,slot,kind===place.kind ? place.sku : null)) {
    if (![item?.width,item?.depth,item?.height].every(n=>Number.isFinite(n) && n>0)) return
    const {x,z,angle=0}=place
    if (![x,z,angle].every(Number.isFinite)) return
    // En objects.js la ropa de cama y las lámparas se montan después
    // de escalar el producto. Incluirlas sin alterar sus medidas comerciales.
    const bedding=item.url && kind==='bed'
    const width=item.width/200+(bedding ? .12 : 0),depth=item.depth/200+(bedding ? .09 : 0)
    const top=floor+item.height/100+(bedding ? .38 : item.url && kind==='night' ? .35 : 0)
    if (angle%90) {
      // Mantener las ocho esquinas reales. La caja que las contiene también
      // encierra las esquinas de suelo libre alrededor de una mesa oblicua.
      const local=new Box3(new Vector3(-width,floor,-depth),new Vector3(width,top,depth))
      const world=new Matrix4().makeRotationY(angle*Math.PI/180).setPosition(x,0,z)
      const vertices=corners(local).map(p=>p.applyMatrix4(world))
      const box=new Box3().setFromPoints(vertices)
      placed.push({place,item,kind,slot,box,vertices,local,inverse:world.invert()})
    } else {
      const w=angle%180?depth:width,d=angle%180?width:depth
      const box=new Box3(new Vector3(x-w,floor,z-d),new Vector3(x+w,top,z+d))
      placed.push({place,item,kind,slot,box})
    }
    return top
  }
  for (const place of placements) {
    const {kind}=place
    const index=counts.get(kind) ?? 0
    counts.set(kind,index+1)
    const floor=kind==='coffee'?(itemAt('rug','rug:0')?.height || 0)/100:0
    const top=add(place,kind,place.slot ?? kind+':'+index,floor)
    if (kind==='console' && top) add(place,'tv','tv:'+index,top)
  }
  for(const [i,counter] of kitchenReserves(state.kitchen).entries())
    add(counter.place,'counter','counter:'+i,0,counter.item)
  const plant=scene.plantReserve?.()
  if(plant)add(plant.place,'olive','olive:0',0,plant.item)
  const photos=scene.photoEntries?.() ?? [current ?? scene.photoModel?.()]
  photos.forEach((photo,i)=>{
    if(photo?.place && photo.item)add(photo.place,'photoModel','photoModel:'+i,0,photo.item)
  })
  return placed
}

function corners(box) {
  const points=[]
  for (const x of [box.min.x,box.max.x]) for (const y of [box.min.y,box.max.y])
    for (const z of [box.min.z,box.max.z]) points.push(new Vector3(x,y,z))
  return points
}

// En la toma «inside» y hasta 3,4 m, scene.js usa 64° de campo vertical.
// El desplazamiento del panel ya está restado del ancho que recibe esta función.
const smooth=v=>v<=0?0:v>=1?1:v*v*(3-2*v)
function lens(aspect,fov=64) {
  const zoom=.923+.145*smooth((aspect-1.02)/.5)
  const y=Math.tan(fov*Math.PI/360)*Math.max(1,Math.min(2.08,1.11/aspect))/zoom
  return {x:y*aspect,y}
}

// Corregir la perspectiva en el mismo sentido que scene.js. El centro de
// las ocho esquinas proyectadas suele quedar más bajo que el centro físico.
function project(points,eye,az,el,scale) {
  const tilt=el*.974*smooth((.69-Math.abs(el))/.425)
  const ca=Math.cos(az),sa=Math.sin(az),ce=Math.cos(el-tilt),se=Math.sin(el-tilt)
  let left=Infinity,right=-Infinity,bottom=Infinity,top=-Infinity
  for (const p of points) {
    const x=p.x-eye.x,y=p.y-eye.y,z=p.z-eye.z
    const along=x*sa+z*ca,depth=-along*ce-y*se
    if (depth<.04) return
    const u=(x*ca-z*sa)/depth/scale.x
    const v=((y*ce-along*se)/depth+Math.tan(tilt))/scale.y
    left=Math.min(left,u)
    right=Math.max(right,u)
    bottom=Math.min(bottom,v)
    top=Math.max(top,v)
  }
  return {cx:(left+right)/2,cy:(bottom+top)/2,width:(right-left)/2,height:(top-bottom)/2}
}

// Medir oclusión hasta la primera cara de la pieza, sin castigar un mueble
// que queda detrás. Una mesa sobre una alfombra puede ocultar parte de ella.
function obscured(eye,points,target,barriers) {
  const ray=new Ray(eye),localRay=new Ray(),hit=new Vector3()
  const depth=piece=>{
    const local=piece.inverse?localRay.copy(ray).applyMatrix4(piece.inverse):ray
    return local.intersectBox(piece.local ?? piece.box,hit)?local.origin.distanceToSquared(hit):Infinity
  }
  let cost=0,visible=0
  for (const point of points) {
    ray.direction.lerpVectors(point,points[0],.005).sub(eye).normalize()
    const distance=depth(target)
    if (distance===Infinity) continue
    visible++
    for (const barrier of barriers) {
      if (depth(barrier)>=distance-.001) continue
      if (barrier.opaque) return Infinity
      cost+=point===points[0] ? 1 : .12
      visible--
      break
    }
  }
  return visible ? cost : Infinity
}

export function frameObject(scene,state,kind,zoom=1,aspect=1.2,slot,context=false) {
  if (![zoom,aspect].every(n=>Number.isFinite(n) && n>0)) return false
  const plan=state.unit?.geometry
  if (!plan && !(state.catalog?.length && (slot || state.settings?.furnitureMoves))) {
    const key=kind==='tv'?'console':kind
    if (!Object.hasOwn(inspection,key) || !state.placements?.some(p=>p.kind===key) ||
      (slot!=null && slot!==kind+':0') || !scene.focus) return false
    scene.focus(kind)
    return true
  }
  const pieces=furniture(state,context && kind,scene)
  const target=pieces.find(p=>p.kind===kind && (slot==null || p.slot===slot))
  if (!target) return false
  // Si solo hay una categoría, agrupar sus pares en el mismo recinto.
  // El escritorio siempre se presenta junto con su silla en el mismo recinto.
  const room=plan && spaces(plan).rooms.find(r=>inSpace(r,target.place.x,target.place.z))
  const subjects=context ? pieces.filter(p=>p===target ||
    !slot && p.kind===kind && (!room || inSpace(room,p.place.x,p.place.z)) ||
    kind==='desk' && p.kind==='office' && p.box.distanceToPoint(target.box.getCenter(new Vector3()))<1.5) : [target]
  const desired=Math.min(.84,(context?.size ?? .65)*zoom**.68)
  if (framePieces(scene,plan,pieces,target,subjects,aspect,desired)) return true
  return context && subjects.length===1 ? frameObject(scene,state,kind,zoom,aspect,slot) : false
}

// Enfocar una instancia en su lugar provisional, sin dejar su posición
// anterior como obstáculo ni confundirla con otra pieza del mismo modelo.
export function frameFurniture(scene,state,index,place,aspect,editing) {
  const placements=state.placements.with(index,place)
  const pieces=furniture({...state,placements},null,scene)
  const target=pieces.find(p=>p.place===place)
  if(!target)return false
  const subjects=pieces.filter(p=>p.place===place)
  return framePieces(scene,state.unit?.geometry,pieces,target,subjects,aspect,editing?.43:.56,editing)
}

// Al editar alejamos un poco el ojo y dejamos suelo libre bajo la pieza
// para sus controles. La referencia vive fuera del catálogo de la propuesta.
export function framePhoto(scene,state,current,aspect,editing=false) {
  if (!current || !Number.isFinite(aspect) || aspect<=0) return false
  const pieces=furniture(state,null,scene,current)
  const target=pieces.find(p=>p.kind==='photoModel' && p.place===current.place)
  if (!target) return false
  return framePieces(scene,state.unit?.geometry,pieces,target,[target],aspect,editing ? .43 : .56,editing)
}

function framePieces(scene,plan,pieces,target,subjects,aspect,desired,editing=false) {
  const {kind}=target
  const photo=kind==='photoModel'
  const bounds=new Box3()
  for (const piece of subjects) bounds.union(piece.box)
  const center=bounds.getCenter(new Vector3())
  const room=plan && spaces(plan).rooms.find(r=>inSpace(r,center.x,center.z))
  if (plan && !room) return false
  // Olivo tiene el tabique de la habitación en x=-1 y el baño en z=-.48.
  const canVisit=plan ? planTour(plan,(x,z)=>inSpace(room,x,z,.3,.3)).canVisit :
    (x,z,pieces)=>(center.x< -1?x< -1 && z>-.48:x> -1) && inOlivo(x,z,pieces)
  const ceiling=plan?.height ?? 2.48
  const barriers=(plan?.walls ?? []).map(({x1,z1,x2,z2,thickness=.12})=>({
    opaque:true,box:new Box3(new Vector3(Math.min(x1,x2),0,Math.min(z1,z2)),
      new Vector3(Math.max(x1,x2),ceiling,Math.max(z1,z2))).expandByScalar(thickness/2),
  })).concat(pieces.filter(p=>!subjects.includes(p) && p.kind!=='rug')
    .map(p=>({...p,opaque:kind==='coffee' && p.kind==='tv'})))
  const samples=subjects.map(piece=>({piece,points:[piece.box.getCenter(new Vector3()),...(piece.vertices ?? corners(piece.box))]}))
  const vertices=samples.flatMap(({points})=>points.slice(1))
  const standard=lens(aspect)
  // El campo vertical se abre en el teléfono. Bajar el ojo y el centro
  // óptico deja ver la habitación por encima del mueble en pantallas altas.
  const portrait=smooth((1.15-aspect)/.63)
  const lift=editing ? .18-.07*portrait : 0
  const front=((target.place.angle || 0)+(kind==='desk'?180:0))*Math.PI/180
  const eye=new Vector3()
  let best,score=Infinity
  for (let i=0;i<24;i++) {
    const turn=i*Math.PI/12,angle=front+turn
    const dx=Math.sin(angle),dz=Math.cos(angle)
    for (let r=.25;r<3.4;r+=.08) {
      eye.set(center.x+dx*r,0,center.z+dz*r)
      if (!canVisit(eye.x,eye.z,[])) break
      if (!canVisit(eye.x,eye.z,pieces)) continue
      for (const height of [.94,1.08,1.28,1.52,1.8,ceiling-.22]) {
        if (height>=ceiling-.1) continue
        eye.y=height
        const distance=eye.distanceTo(center)
        if (distance>3.4) continue
        // Olivo varía el campo de visión con la distancia al objeto.
        const scale=plan ? standard : lens(aspect,34+(4.6-distance)*12)
        let az=angle,el=Math.atan2(height-center.y,r)
        let view=project(vertices,eye,az,el,scale)
        if (!view || Math.max(view.width,view.height)>1) continue
        az-=Math.atan(view.cx*scale.x)
        el-=Math.atan((view.cy-lift)*scale.y)
        view=project(vertices,eye,az,el,scale)
        if (!view || Math.abs(view.cx)+view.width>.95 || Math.abs(view.cy)+view.height>.84) continue
        if (editing && (view.cy-view.height<-.55 || el>1.12)) continue
        const size=Math.max(view.width,view.height)
        // Preferir tres cuartos y desempatar siempre por el mismo lado:
        // dos modelos casi iguales no deben invertir el punto de vista.
        const side=turn>Math.PI ? 2*Math.PI-turn : turn
        let cost=Math.abs(size-desired)+Math.hypot(view.cx,view.cy-lift)+Math.abs(el-(editing ? .56 : .35))*.15+
          Math.abs(side-.4)*.1+(turn>Math.PI ? .06 : 0)
        if (editing) cost+=Math.abs(height-(1.52-.4*portrait))*.12
        if (cost>=score) continue
        if (kind==='desk' && subjects.length>1) cost+=Math.abs(side-.55)*.5
        if (kind==='coffee') cost+=Math.abs(el-.64)*.55+Math.abs(side-.42)*.25
        if (kind==='chair' && subjects.length>1) cost+=Math.abs(side-Math.PI/2)*.65
        if (kind==='night' && subjects.length>1) cost+=side*9+Math.abs(el-.62)*.6
        for (const {piece,points} of samples) cost+=obscured(eye,points,piece,barriers)
        if (cost>=score) continue
        score=cost
        const span=Math.cos(el)*distance
        best=[eye.x-Math.sin(az)*span,eye.y-Math.sin(el)*distance,eye.z-Math.cos(az)*span,az,el,distance]
      }
    }
  }
  if (!best) return false
  if (photo || editing) scene.move('inside',best,editing?440:720)
  else scene.move('inside',best)
  return true
}
