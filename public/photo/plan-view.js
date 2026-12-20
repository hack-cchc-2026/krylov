import {Matrix4} from 'three'
import {floorShape,kitchenSite} from '../plan-architecture.js'
import {bathroomReserves} from '../bath-fixtures.js'
import {isDoor,itemAt,pilot,passages} from './placement.js'
import {guessTarget} from './spec.js'
import {photoModels} from './collection.js'
import {spaces} from '../room-space.js'

function draw(parent,tag,attributes={}) {
  const el=document.createElementNS('http://www.w3.org/2000/svg',tag)
  for(const [key,value] of Object.entries(attributes))el.setAttribute(key,value)
  parent.append(el)
  return el
}

// Olivo usa la arquitectura fija de house.js. Las zonas de paso sí se
// obtienen de las mismas reservas que comprueban la posición del mueble.
const olivo={
  width:7.74,depth:5.74,rooms:pilot,
  walls:[
    [-3.87,-2.87,-.835,-2.87],[.095,-2.87,3.87,-2.87],
    [-3.87,-2.87,-3.87,2.87],[3.87,-2.87,3.87,2.87],
    [-3.87,2.87,-3.74,2.87],[-1.08,2.87,-.92,2.87],[3.74,2.87,3.87,2.87],
    [-3.87,-.48,-1,-.48],[-1,-2.87,-1,-1.96],[-1,-1.04,-1,1.76],[-1,2.72,-1,2.87],
  ].map(([x1,z1,x2,z2])=>({x1,z1,x2,z2,thickness:x1===-1 || z1===-.48 ? .115 : .14}))
}

function architecture(svg,world,plan) {
  const {width,depth,rooms}=plan
  const {strips,edges,spans}=plan.walls?.length ? floorShape(plan) :
    {strips:[[-width/2,-depth/2,width/2,depth/2]],edges:[],spans:[]}
  const defs=draw(svg,'defs')
  const hatch=draw(defs,'pattern',{id:'plan-reserved',patternUnits:'userSpaceOnUse',width:.14,height:.14})
  draw(hatch,'rect',{width:.14,height:.14,fill:'#f3ece0'})
  draw(hatch,'path',{d:'M0 .14L.14 0',stroke:'#dacbb6','stroke-width':.018})
  const wood=draw(defs,'pattern',{id:'plan-oak',patternUnits:'userSpaceOnUse',width:1.6,height:.4})
  draw(wood,'rect',{width:1.6,height:.4,fill:'#fffaf1'})
  draw(wood,'path',{d:'M0 0H1.6M0 .2H1.6M.4 0V.2M1.2 .2V.4',stroke:'#eee6d9','stroke-width':.009})

  // Las franjas conservan los entrantes de la fachada incluso en plantas en L.
  const floor=strips.map(([x,z,X,Z])=>'M'+x+' '+z+'H'+X+'V'+Z+'H'+x+'Z').join('')
  draw(draw(defs,'clipPath',{id:'plan-floor'}),'path',{d:floor})
  draw(world,'path',{d:floor,fill:'#645641',opacity:.13,transform:'translate(.045 .07)'})
  const surface=draw(world,'g',{'clip-path':'url(#plan-floor)'})
  draw(surface,'path',{d:floor,fill:'url(#plan-reserved)'})
  for(const {x,z,width:w,depth:d,tiles} of plan===olivo?rooms:spaces(plan).rooms) {
    for(const [left,top,right,bottom] of tiles ?? [[x-w/2,z-d/2,x+w/2,z+d/2]])
      draw(surface,'rect',{x:left,y:top,width:right-left,height:bottom-top,fill:'url(#plan-oak)'})
  }
  for(const span of passages(plan===olivo?null:plan,{edges,spans})) {
    const {a,b,d,t,alongZ}=span
    if(isDoor(span)) {
      draw(surface,'rect',{x:alongZ?d-.78:a-t/2,y:alongZ?a-t/2:d-.78,
        width:alongZ?1.56:b-a+t,height:alongZ?b-a+t:1.56,fill:'url(#plan-reserved)'})
      draw(surface,'rect',{x:alongZ?d-.024:a,y:alongZ?a:d-.024,
        width:alongZ ? .048 : b-a,height:alongZ ? b-a : .048,fill:'#ba9a75'})
    } else {
      const opening=draw(surface,'g',{transform:alongZ?'translate('+d+' '+a+') rotate(90)':'translate('+a+' '+d+')'})
      draw(opening,'rect',{y:-t/2,width:b-a,height:t,fill:'#cee2df',stroke:'#587674','stroke-width':.02})
      const sections=Math.ceil((b-a)/1.16)
      for(let i=1;i<sections;i++)
        draw(opening,'rect',{x:(b-a)*i/sections-.018,y:-t/2,width:.036,height:t,fill:'#587674'})
    }
  }
  for(const {a,b,d,t,alongZ} of edges) {
    draw(world,'rect',{x:(alongZ?d:a)-t/2,y:(alongZ?a:d)-t/2,
      width:alongZ?t:b-a+t,height:alongZ?b-a+t:t,fill:'#34443f'})
  }
}

const photoKinds={'Silla':'chair','Sillón':'sofa','Sofá':'sofa','Mesa':'dining',
  'Mesa de centro':'coffee','Cama':'bed','Lavadora':'washer'}

// Cada símbolo ocupa 100 × 100 unidades. Su ancho y su fondo reales los
// da la misma transformación de la huella 3D, sin escalar el grosor de línea.
function symbol(parent,kind,item,selected=false) {
  const g=draw(parent,'g',{stroke:'#645849','stroke-width':1,'stroke-linejoin':'round'})
  const shape=(tag,props)=>draw(g,tag,{'vector-effect':'non-scaling-stroke',...props})
  const rect=(x,y,width,height,fill,rx=3)=>shape('rect',{x,y,width,height,fill,rx})
  const oval=(cx,cy,rx,ry,fill)=>shape('ellipse',{cx,cy,rx,ry,fill})
  const ivory='#fffcf5',oak='#d4ae83',linen='#dfcfba',steel='#dce1df',dark='#52605d'
  if(kind==='rug') {
    rect(-50,-50,100,100,'#d4d4b9',1)
    rect(-46,-44,92,88,'none',1).setAttribute('stroke','#acaa8e')
  } else if(kind==='bed') {
    rect(-50,-50,100,100,oak)
    rect(-48,-45,96,94,ivory,5)
    if(item?.width<130)rect(-33,-42,66,19,ivory,5)
    else for(const x of [-44,2])rect(x,-42,42,19,ivory,5)
    rect(-49,-18,98,67,'#c7d1bd',4)
    rect(-49,-19,98,10,'#e4e7d8')
    rect(-49,28,98,14,'#e1c2a3',1)
  } else if(kind==='sofa') {
    rect(-50,-50,100,100,'#bd8060',9)
    for(const x of [-41,0]) {
      rect(x,-31,41,80,'#dfaa88',6)
      rect(x,-48,41,25,'#e4b69a',6)
    }
  } else if(kind==='chair' || kind==='office') {
    rect(-47,-42,94,92,kind==='office'?steel:linen,20)
    rect(-49,-50,98,18,oak,9)
  } else if(kind==='dining' || kind==='coffee') {
    if(item?.finish?.includes('Rectangular') || (kind==='coffee' && item?.url)) {
      rect(-50,-50,100,100,oak)
      rect(-46,-44,92,88,'none').setAttribute('stroke','#b08b66')
    } else {
      oval(0,0,50,50,oak)
      oval(0,0,46,45,'none').setAttribute('stroke','#b08b66')
    }
  } else if(kind==='night') {
    rect(-50,-50,100,100,oak)
    oval(0,-3,25,21,ivory)
  } else if(kind==='desk') {
    rect(-50,-50,100,100,oak)
    rect(-18,-15,36,42,steel)
    rect(-18,-24,36,9,dark)
  } else if(kind==='console') {
    rect(-50,-50,100,100,oak)
    rect(-18,-16,36,35,steel)
    rect(-45,-7,90,14,dark)
  } else if(kind==='olive') {
    oval(0,0,32,24,'#ad8668')
    for(let i=0;i<8;i++)
      oval(0,-22,15,25,i%2?'#a3b283':'#768f69').setAttribute('transform','rotate('+i*45+')')
  } else if(kind==='washer' || kind==='fridge') {
    rect(-50,-50,100,100,steel)
    rect(-49,35,98,15,ivory)
    if(kind==='washer')oval(0,-5,30,30,'#b5c3c3')
    else rect(-40,39,36,5,dark)
  } else if(kind==='counter') {
    rect(-50,-50,100,100,'#e5ddcf',1)
    rect(-47,-27,35,54,steel)
    oval(-29,0,3,6,ivory)
    rect(6,-35,39,70,dark)
    for(const x of [16,35])for(const y of [-16,16])oval(x,y,6,12,steel)
  } else rect(-50,-50,100,100,linen,6)
  if(selected) {
    g.setAttribute('opacity',kind==='rug' ? .6 : .9)
    const tint=rect(-50,-50,100,100,'currentColor')
    tint.setAttribute('fill-opacity',.42)
    tint.setAttribute('stroke','currentColor')
    tint.setAttribute('stroke-width',2)
  }
  return g
}

function pose({x,z,angle=0,width,depth}) {
  return 'translate('+x+' '+z+') rotate('+(-angle)+') scale('+width/10000+' '+depth/10000+')'
}

export function planView(stage,state,index,reserve,positions,photoIndex=0) {
  const svg=draw(stage,'svg',{class:'furniture-plan',role:'img','aria-label':'Planta 2D del departamento. Las zonas rayadas están reservadas.'})
  svg.style.background='radial-gradient(ellipse at center,#fcfaf5,#ebe9e1)'
  const world=draw(svg,'g')
  const plan=state.unit?.geometry
  architecture(svg,world,plan || olivo)

  const add=(kind,place,item)=>symbol(world,kind,item).setAttribute('transform',pose({...item,...place}))
  function reservedArea({x,z,angle},width,depth) {
    draw(world,'rect',{transform:'translate('+x+' '+z+') rotate('+(-angle)+')',
      x:-width/2,y:-depth/2,width,height:depth,rx:.025,
      fill:'url(#plan-reserved)',stroke:'#71665a','stroke-width':.022})
  }
  const kitchen=plan && kitchenSite(state.basePlacements ?? state.placements,state.kitchen)
  if(kitchen) {
    const {x,z,angle}=kitchen
    const counter=draw(world,'g',{transform:'translate('+x+' '+z+') rotate('+(-angle*180/Math.PI)+')'})
    const {width,depth,legacy}=kitchen
    draw(counter,'rect',{x:-width/2,y:-depth/2,width,height:depth,fill:'url(#plan-reserved)'})
    const size=legacy?{x:.125,z:0,width:148,depth:68}:{x:0,z:0,width:100*width,depth:100*depth}
    symbol(counter,'counter').setAttribute('transform',pose(size))
    if(kitchen.extension)reservedArea(kitchen.extension,kitchen.extension.width,kitchen.extension.depth)
  } else if(!plan)add('counter',{x:1.95,z:-2.46},{width:203,depth:68})
  for(const {place,item} of bathroomReserves(plan))reservedArea(place,item.width/100,item.depth/100)
  if(reserve)add('olive',reserve.place,reserve.item)
  else if(!plan)add('olive',{x:3.335,z:-.547},{width:59,depth:80})
  // La alfombra queda debajo incluso si en el catálogo sigue a la mesa.
  for(const carpet of [true,false])state.placements.forEach((place,i)=>{
    const {kind}=place
    if(i===index || (kind==='rug')!==carpet)return
    const item=itemAt(state,place)
    if(item)add(kind,place,item)
  })
  const models=photoModels(state.settings)
  const photoKind=model=>photoKinds[model?.target] || photoKinds[guessTarget(model?.name)]
  models.forEach((model,i)=>{
    if(index==null && i===photoIndex)return
    const t=positions ? positions[i] : model.transform
    if(t)add(photoKind(model),t,t)
  })
  const selected=state.placements[index]
  const active=symbol(world,selected?.kind ?? photoKind(models[photoIndex]),selected && itemAt(state,selected),true)
  const matrix=new Matrix4()
  let framing,position='',validity
  function update(transform,valid,camera,width,height) {
    // En proyección ortográfica, restringir la matriz a y=0 da directamente
    // la transformación afín del SVG, incluido cualquier zoom o desplazamiento.
    const m=matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).elements
    const next='matrix('+[m[0]*width/2,-m[1]*height/2,m[8]*width/2,-m[9]*height/2,
      (m[12]+1)*width/2,(1-m[13])*height/2].join(' ')+')'
    if(framing!==next)world.setAttribute('transform',framing=next)
    const current=transform && pose(transform)
    if(position!==current) {
      active.style.display=current?'':'none'
      if(current)active.setAttribute('transform',current)
      position=current
    }
    if(validity!==valid) {
      active.setAttribute('color',valid?'#00755b':'#c74020')
      validity=valid
    }
  }
  return {element:svg,update,remove:()=>svg.remove()}
}
