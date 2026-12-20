import { mergeStatic } from './mesh-runtime.js'
import { maps, hangArt } from './envelope.js'
import { oliveTree, roundedPanel } from './studio.js'
import { paint } from './house.js'
import { floorShape, wallRise, kitchenSite } from './plan-architecture.js'

const radians=p=>(p.angle||0)*Math.PI/180
const materialFor=T=>(color,props)=>new T.MeshStandardMaterial({color,roughness:.76,...props})

function plant(T){
  const base=new T.Group()
  const parts=new Map()
  const mesh=(_,geo,mat,x,y,z)=>{
    if(!parts.has(mat))parts.set(mat,[])
    parts.get(mat).push({geo,x,y,z})
  }
  const round=(group,m,x,y,z,r,h)=>mesh(group,new T.CylinderGeometry(r,r,h,32),m,x,y,z)
  let seed=604
  const random=()=>(seed=seed*16807%2147483647)/2147483647
  const {treeX,treeZ}=oliveTree({base,mesh,round,material:materialFor(T),random,
    paint:typeof document==='undefined'?()=>null:paint})
  // Una malla por material para las hojas, corteza, ramas y macetero.
  for(const [mat,geometries] of parts){
    // El macetero calcula su sombra en coordenadas locales antes de trasladarse.
    const merged=mergeStatic(geometries.map(({geo,x,y,z})=>geo.translate(x,y,z)))
    const m=new T.Mesh(merged.translate(-treeX,0,-treeZ),mat)
    m.castShadow=m.receiveShadow=!mat.transparent
    base.add(m)
  }
  return base
}

function candidate(shape,placements,clearances,counter){
  const sofa=placements.find(p=>p.kind==='sofa')
  if(!sofa || shape.fallback)return
  const angle=radians(sofa),sin=Math.sin(angle),cos=Math.cos(angle)
  // La maceta se prueba contra la huella de todas las alternativas de SKU.
  // Se reservan además el mesón y ambos lados de los pasos. Si no hay una
  // esquina al lado del brazo, se prueba el extremo trasero del respaldo.
  const obstacles=[]
  const clearanceFloor={sofa:[1.95,.98],chair:[.48,.52],office:[.48,.52],
    rug:[2.30,1.60],bed:[1.54,2.02],night:[.41,.51],console:[1.25,.42]}
  for(const p of placements){
    const variants=clearances.filter(c=>c.place===p || (c.place.kind===p.kind &&
      c.place.x===p.x && c.place.z===p.z)).map(c=>c.item)
    const [w,d]=clearanceFloor[p.kind] || [1,.86]
    const width=Math.max(w,...variants.map(i=>i.width/100).filter(Number.isFinite))
    const depth=Math.max(d,...variants.map(i=>i.depth/100).filter(Number.isFinite))
    const swap=Boolean(p.angle%180)
    obstacles.push({x:p.x,z:p.z,w:swap?depth:width,d:swap?width:depth,
      margin:p===sofa ? .42 : p.kind==='rug' ? .29 : .97})
  }
  for(const site of [counter,counter?.extension].filter(Boolean)){
    const {x,z,width,depth}=site
    const swap=Math.abs(Math.sin(site===counter?site.angle:radians(site)))>.5
    obstacles.push({x,z,w:swap?depth:width,d:swap?width:depth,margin:.97})
  }
  const walls=[...shape.edges,...shape.spans]
  const distance=(x,z,e)=>{
    const normal=e.alongZ?x:z,along=e.alongZ?z:x
    return Math.hypot(Math.max(0,Math.abs(normal-e.d)-e.t/2),Math.max(0,along-e.b,e.a-along))
  }
  let best,score=Infinity
  for(const side of [-1,1])for(const lateral of [1.5,1.57,1.63,.74,.58]) {
    for(const forward of lateral<1 ? [-1.03,-1.13] : [-.39,-.29,-.47,-.17,0]){
      const x=sofa.x+side*lateral*cos+forward*sin
      const z=sofa.z-side*lateral*sin+forward*cos
      if(!shape.contains(x,z))continue
      if(obstacles.some(o=>Math.hypot(Math.max(0,Math.abs(o.x-x)-o.w/2),
        Math.max(0,Math.abs(o.z-z)-o.d/2))<o.margin))continue
      // Dejar al menos 77 cm desde el borde del macetero hasta el muro.
      if(walls.some(e=>distance(x,z,e)<.98))continue
      if(shape.spans.some(e=>(!e.out || e.b-e.a<=1.1) && distance(x,z,e)<1.14))continue
      const sun=Math.min(4,...shape.spans.filter(e=>e.out && e.b-e.a>1.1).map(e=>distance(x,z,e)))
      const cost=Math.abs(forward+.39)+Math.abs(lateral-1.5)+sun*.035
      if(cost<score){
        best={x,z,angle}
        score=cost
      }
    }
  }
  return best
}

function backWall(shape,bed){
  const angle=radians(bed),alongZ=Boolean(bed.angle%180)
  const dir=Math.round(alongZ?Math.sin(angle):Math.cos(angle))
  const normal=alongZ?bed.x:bed.z,u=alongZ?bed.z:bed.x
  for(const edge of shape.edges){
    if(edge.alongZ!==alongZ || u-.84<edge.a || u+.84>edge.b)continue
    const d=edge.d+dir*(edge.t/2+.024)
    const gap=(normal-d)*dir
    if(gap<.98 || gap>1.24)continue
    // El lienzo se cuelga únicamente en un paño continuo detrás del respaldo.
    if(shape.edges.some(e=>e.alongZ!==alongZ && Math.abs(e.d-u)<.84+e.t/2 &&
      e.a<d+.06 && e.b>d-.06))continue
    return {x:alongZ?d:u,z:alongZ?u:d,angle,edge}
  }
}

function picture(T,parent,wall,portrait){
  const material=materialFor(T)
  const mesh=(group,geo,mat,x,y,z)=>{
    const m=new T.Mesh(geo,mat)
    m.position.set(x,y,z)
    m.castShadow=m.receiveShadow=true
    group.add(m)
  }
  const box=(g,m,x,y,z,w,h,d,r)=>mesh(g,roundedPanel(w,h,d,2,r),m,x,y,z)
  const walnut=material(0xbda989,{map:maps.oak}),ink=material(0x2a2828)
  hangArt({mesh,box,walnut,ink,material},parent,wall.x,1.635,wall.z,wall.angle,portrait?.758:1.447,portrait?.916:.815,portrait)
}

// La ambientación se retira con los muebles. Las coordenadas son las de
// la cubierta a medida entre los dos electrodomésticos de la propuesta.
function stillLife(T,site){
  const group=new T.Group()
  group.position.set(site.x,.906,site.z)
  group.rotation.y=site.angle
  if(!site.legacy)group.translateX(.2175)
  const boards=[]
  for(const [x,z,w,h,tilt] of [[-.889,-.258,.226,.36,-.228],[-.737,-.211,.168,.268,-.277]]){
    const shape=roundedPanel(w,h,.019,2,.008)
    const uv=shape.attributes.uv
    for(let i=0;i<uv.count;i++)uv.setXY(i,x+uv.getX(i)*w*.71,z+uv.getY(i)*h*.76)
    boards.push(shape.rotateX(tilt).translate(x,h*Math.cos(tilt)*.5+.002,z))
  }
  const oak=new T.MeshStandardMaterial({color:0xdecab1,roughness:.46,map:maps.oak})
  group.add(new T.Mesh(mergeStatic(boards),oak))
  const forms=[]
  function vessel(x,z,scale,tint,profile){
    const points=profile.map(([r,h])=>new T.Vector2(r*scale,h*scale))
    const geo=new T.LatheGeometry(points,36)
    const rgb=new T.Color(tint),colors=[]
    for(let i=0;i<geo.attributes.position.count;i++){
      const depth=i%profile.length
      const light=depth<3?.57:depth===profile.length-1?.22:1
      colors.push(rgb.r*light,rgb.g*light,rgb.b*light)
    }
    geo.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    forms.push(geo.translate(x,0,z))
  }
  const vesselProfile=[[0,0],[.298,0],[.31,.059],[.398,.096],[.461,.22],[.468,.544],
    [.425,.734],[.24,.881],[.228,.945],[.231,.98],[.219,1],[.187,1],[.187,.851]]
  vessel(-.98,-.054,.207,0x84917e,vesselProfile)
  vessel(-.778,-.045,.133,0xf4e6d6,vesselProfile)
  vessel(-.63,-.151,.212,0x504e2d,[[0,0],[.116,0],[.135,.018],[.142,.613],[.061,.714],[.06,.973],[.07,.98],[.07,1],[.045,1],[.045,.92]])
  group.add(new T.Mesh(mergeStatic(forms),new T.MeshStandardMaterial({vertexColors:true,roughness:.33})))
  for(const m of group.children)m.castShadow=m.receiveShadow=true
  return group
}

// La misma reserva se valida en el servidor al mover un mueble propio.
export function plantReserve(shape,placements,clearances,kitchen) {
  const site=candidate(shape,placements,clearances,kitchenSite(placements,kitchen))
  if(site)return {place:{kind:'olive',x:site.x,z:site.z,angle:Math.round(site.angle*180/Math.PI)},
    item:{kind:'olive',width:59,depth:80,height:182}}
}

export function planDecor(T,plan,placements,clearances=[],kitchen){
  const group=new T.Group()
  const shape=floorShape(plan)
  const counter=kitchenSite(placements,kitchen)
  if(counter?.width>=2)group.add(stillLife(T,counter))
  const reserve=plantReserve(shape,placements,clearances,kitchen)
  if(reserve){
    const site=reserve.place
    const olive=plant(T)
    olive.name='olive'
    olive.position.set(site.x,0,site.z)
    olive.scale.setScalar(.87)
    olive.rotation.y=radians(site)
    group.add(olive)
    group.userData.reserve=reserve
  }
  const height=plan.height || 2.55
  if(height>2.18 && maps.natural.image.width>1){
    const pictures=[]
    for(const [i,bed] of placements.filter(p=>p.kind==='bed').entries()){
      const wall=backWall(shape,bed)
      if(!wall)continue
      const art=new T.Group()
      art.name='art'
      picture(T,art,wall,i>0)
      group.add(art)
      pictures.push({art,wall})
    }
    // «level» entrega la altura animada del muro; sin ella se usa el objetivo.
    group.userData.cut=(camera,inside,level)=>{
      for(const {art,wall} of pictures)
        art.visible=height*(level?.(wall.edge) ?? wallRise(T,wall.edge,camera,inside,height))>2.12
    }
  }
  return group
}
