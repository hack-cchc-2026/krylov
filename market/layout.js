import { bedroomsFor } from '../public/plan-trace.js'

// Las reservas cubren las dimensiones máximas de cada familia de productos.
// Se mantiene el mismo encuadre y la misma posición al comparar dos SKU.
export const capacities={
  sofa:[195,98],coffee:[95,58],rug:[230,160],console:[125,42],
  bed:[154,202],night:[41,51],dining:[88,90],chair:[48,52],
  desk:[106,52],office:[48,52],fridge:[60,68,198],washer:[62,62,86]
}
const groups={
  appliances:{label:'línea blanca',w:1.44,d:.72,angles:[0,90,270,180],parts:[
    ['fridge',.37,.36],['washer',-.37,.33]]},
  bed:{label:'dormitorio',w:2.56,d:2.06,angles:[90,0,270,180],parts:[
    ['bed',0,1.03],['night',-1.03,.295],['night',1.03,.295]]},
  sofa:{label:'estar',w:2.32,d:3.38,angles:[270,90,0,180],parts:[
    ['sofa',0,.51],['rug',0,1.64],['coffee',0,1.72],['console',0,3.15,180]]},
  kitchen:{label:'línea blanca',w:3.04,d:.72,angles:[0,90,270,180],parts:[
    ['fridge',1.19,.36],['washer',-.94,.33]]},
  dining:{label:'comedor',w:2.06,d:.94,angles:[0,90],parts:[
    ['dining',0,.47],['chair',-.765,.47,90],['chair',.765,.47,270]]},
  desk:{label:'escritorio',w:1.14,d:1.14,angles:[0,180,90,270],parts:[
    ['desk',0,.28,180],['office',0,.84,180]]}
}
const intersects=(a,b,gap=0)=>Math.abs(a.x-b.x)*2<a.w+b.w+gap*2 && Math.abs(a.z-b.z)*2<a.d+b.d+gap*2
const round=n=>Math.round(n*1000)/1000
const interval=(center,span)=>{
  if(span<-.001)return []
  const n=Math.max(1,Math.min(14,Math.ceil(span/.18)))
  return [...new Set([center,...Array.from({length:n+1},(_,i)=>center+span*(i/n-.5))])]
}
function barriers(walls) {
  const blocks=[]
  for(const {x1,x2,z1,z2,thickness:t} of walls) {
    blocks.push({x:(x1+x2)/2,z:(z1+z2)/2,w:Math.abs(x2-x1)+t,d:Math.abs(z2-z1)+t})
    const vertical=x1===x2
    const end=vertical?Math.max(z1,z2):Math.max(x1,x2)
    let next=Infinity
    for(const line of walls) {
      if(vertical ? Math.abs(line.x1-x1)+Math.abs(line.x2-x1)>.1 : Math.abs(line.z1-z1)+Math.abs(line.z2-z1)>.1)continue
      const start=vertical?Math.min(line.z1,line.z2):Math.min(line.x1,line.x2)
      if(start>end) next=Math.min(next,start)
    }
    // Se reserva el paso a ambos lados de huecos del tamaño de una puerta.
    if(next-end>=.52 && next-end<=1.24) {
      const c=(next+end)/2
      blocks.push(vertical?{x:x1,z:c,w:1.56,d:next-end+.06}:{x:c,z:z1,w:next-end+.06,d:1.56})
    }
  }
  return blocks
}
export function layout(plan,work) {
  const fixed=barriers(plan.walls),occupied=[],placements=[],missing=[]
  const [living]=plan.rooms
  const bedrooms=bedroomsFor(plan.rooms)
  const primary=plan.rooms[plan.primary]
  if(primary) bedrooms.sort((a,b)=>Number(b===primary)-Number(a===primary))
  function add(key,rooms,compact=false) {
    const {w,d,parts,angles,label}=groups[key]
    let best,score=Infinity
    for (const room of rooms) {
      for(const [index,angle] of angles.entries()) {
        const sin=Math.round(Math.sin(angle*Math.PI/180)),cos=Math.round(Math.cos(angle*Math.PI/180))
        const width=sin?d:w,depth=sin?w:d
        const xs=interval(room.x,room.width-width-.3),zs=interval(room.z,room.depth-depth-.3)
        for(const x of xs) for(const z of zs) {
          const box={x,z,w:width,d:depth}
          if(fixed.some(wall=>intersects(box,wall,.018)) || occupied.some(item=>intersects(box,item,key==='dining'?.43:.31))) continue
          const back=sin ? room.width/2+(x-room.x)*sin-d/2 : room.depth/2+(z-room.z)*cos-d/2
          const side=Math.abs(cos*(x-room.x)-sin*(z-room.z))
          const cost=index*.15 + (key==='dining' ? Math.hypot(x-room.x,z-room.z)*.2 :
            back*2+side*.4) + (key==='sofa'?-z*.8:key==='kitchen'?z*.35:0)
          if(cost<score) {
            const at=(across,forward)=>({x:round(x+cos*across+sin*(forward-d/2)),z:round(z-sin*across+cos*(forward-d/2))})
            best={box,items:parts.map(([kind,a,f,r=0])=>({kind,...at(a,f),angle:(angle+r)%360}))}
            score=cost
          }
        }
      }
      if(best)break
    }
    if(!best) {
      if(key==='kitchen' && !compact) return add('appliances',rooms,true)
      missing.push(label)
      return
    }
    occupied.push(best.box)
    placements.push(...best.items)
  }
  add('bed',primary?[primary]:bedrooms.length?bedrooms:[living])
  add('sofa',[living])
  add('kitchen',[living])
  add('dining',[living])
  if(work) add('desk',[...bedrooms.slice(1),living,...bedrooms.slice(0,1)])
  return {placements,missing}
}
