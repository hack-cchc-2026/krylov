import {roomAt} from '../public/room-program.js'

// Tamaños de respaldo en centímetros para las vistas sin selección comercial.
// En una propuesta se usan las dimensiones de las fichas elegidas.
export const capacities={
  sofa:[195,98],coffee:[95,58],rug:[230,160],console:[125,42],
  bed:[154,202],night:[41,51],dining:[88,90],chair:[48,52],
  desk:[106,52],office:[48,52],fridge:[60,68,198],washer:[62,62,86]
}
export const pieceId=(room,kind,index=0)=>room.id+':'+kind+':'+index

// Coordenadas en metros, relativas al centro del borde trasero del conjunto.
// Una talla cambia la composición o el producto, nunca estira la geometría.
export function groupsFor(site,work,{items={},compactBeds=[],bedChoices={},seats=2,twins=[]}) {
  const groups=[]
  const rooms=type=>site.rooms.filter(r=>r.type===type)
  const at=anchor=>{
    const a=anchor.angle*Math.PI/180
    return roomAt(site.rooms,anchor.x+.25*Math.sin(a),anchor.z+.25*Math.cos(a))
  }
  function size(kind,item=items[kind]) {
    const [w,d]=capacities[kind]
    return {w:(item?.width??w)/100,d:(item?.depth??d)/100}
  }
  function part(kind,x,z,angle=0,dim=size(kind)){
    return {kind,x,z,angle,...dim}
  }
  function group(key,label,rooms,variants,options={}) {
    groups.push({key,label,rooms,variants,...options})
  }
  const living=[...rooms('living'),...rooms('studio')]
  const primary=site.rooms[site.primary]
  const bedrooms=rooms('bedroom').sort((a,b)=>Number(b===primary)-Number(a===primary) || a.id.localeCompare(b.id))
  if(!bedrooms.length && rooms('studio').length)bedrooms.push(rooms('studio')[0])
  const night=size('night')
  for(const [i,room] of bedrooms.entries()) {
    const fixed=bedChoices[pieceId(room,'bed')]
    const variants=[]
    if(twins.includes(room.id)) {
      // Una sola referencia por par, con paso central y un velador compartido.
      const item=compactBeds.filter(b=>b.width<=100).sort((a,b)=>a.width-b.width)[0]
      if(item){
        const bed=size('bed',item)
        const gap=Math.max(night.w+.24,.72)
        const parts=[-1,1].map(side=>part('bed',side*(bed.w+gap)/2,bed.d/2+.035,0,{...bed,sku:item.sku}))
        const w=2*bed.w+gap+.18,d=bed.d+.13
        variants.push({w,d,parts:[...parts,part('night',0,night.d/2)],loss:0},{w,d,parts,loss:1})
      }
      group('bed','camas gemelas en dormitorio '+(i+1),[room],variants,{wall:true})
      continue
    }
    const options=fixed?[fixed]:i?[...compactBeds,undefined]:[undefined,...compactBeds]
    for(const [k,item] of options.entries()) {
      const bed=size('bed',item)
      const width=bed.w+.18,span=width/2+night.w/2+.04
      for(const sides of [[-1,1],[-1],[1],[]]){
        const shift=sides.length===1?sides[0]*(night.w+.04)/2:0
        const parts=[part('bed',-shift,bed.d/2+.035,0,{...bed,...(item?{sku:item.sku}:{})})]
        for(const side of sides)parts.push(part('night',side*span-shift,night.d/2))
        variants.push({w:width+sides.length*(night.w+.04),d:bed.d+.13,parts,loss:k*3+2-sides.length})
      }
    }
    group('bed',i?'dormitorio '+(i+1):'dormitorio',[room],variants,{wall:true})
  }
  const sofa=size('sofa'),rug=size('rug'),coffee=size('coffee'),rack=size('console')
  const couch=part('sofa',0,sofa.d/2)
  const table=part('coffee',0,sofa.d+.39+coffee.d/2)
  const front=table.z+coffee.d/2
  const tv=part('console',0,front+.77+rack.d/2,180)
  const livingSets=[]
  if(rug.d>=coffee.d && rug.w>=coffee.w && rug.d<=front+.77) {
    const rugCenter=Math.min(Math.max(rug.d/2,sofa.d+rug.d/2-.15),front+.69-rug.d/2)
    livingSets.push({w:Math.max(sofa.w,rack.w,rug.w),d:front+.77+rack.d,loss:0,
      parts:[couch,part('rug',0,rugCenter),table,tv]})
  }
  livingSets.push(
    {w:Math.max(sofa.w,rack.w,coffee.w),d:front+.77+rack.d,loss:1,parts:[couch,table,tv]},
    {w:Math.max(sofa.w,coffee.w),d:front,loss:3,parts:[couch,table]},
    {w:sofa.w,d:sofa.d,loss:5,parts:[couch]})
  if(living.length)group('sofa','estar',living,livingSets)

  const kitchen=site.kitchen,washer=site.washer
  const kitchenRooms=kitchen?[at(kitchen)].filter(Boolean):rooms('kitchen').length?rooms('kitchen'):living
  if(kitchenRooms.length || kitchen) {
    const fridge=size('fridge'),variants=[]
    for(const [i,width] of [2.165,1.48,1.2].entries()) {
      for(const side of [1,-1]){
        const w=width+.07+fridge.w
        variants.push({w,d:Math.max(fridge.d,.69),loss:i,parts:[
          part('kitchen',-side*(w-width)/2,.345,0,{w:width,d:.69}),
          part('fridge',side*(w-fridge.w)/2,fridge.d/2)
        ]})
      }
    }
    variants.push({w:1.2,d:.69,loss:6,parts:[part('kitchen',0,.345,0,{w:1.2,d:.69})]})
    group('kitchen','cocina',kitchenRooms,variants,{wall:true,anchor:kitchen})
  }

  const dining=rooms('dining').length?rooms('dining'):living
  if(dining.length) {
    const table=size('dining'),chair=size('chair')
    const end=table.w/2+.065+chair.d/2,side=table.d/2+.065+chair.d/2
    const variants=[]
    for(const n of [6,4,2]){
      if(n>seats || n===6 && table.w<2*chair.w+.22)continue
      const cross=n>2?chair.d+.065:0
      const z=table.d/2+cross
      const parts=[part('dining',0,z),part('chair',-end,z,90),part('chair',end,z,270)]
      for(const x of n===6?[-table.w/4,table.w/4]:n===4?[0]:[]) {
        parts.push(part('chair',x,z-side),part('chair',x,z+side,180))
      }
      variants.push({w:table.w+2*(chair.d+.065),d:Math.max(table.d+2*cross,chair.w),parts,loss:seats-n})
    }
    group('dining','comedor',dining,variants,{optional:true})
  }
  const offices=rooms('office')
  if(work || offices.length) {
    const desk=size('desk'),chair=size('office')
    const targets=offices.length?offices:[...new Set([...bedrooms.slice(1),...living,...bedrooms.slice(0,1)])]
    group('desk','escritorio',targets,[{w:Math.max(desk.w,chair.w),d:desk.d+.08+chair.d,loss:0,
      parts:[part('desk',0,desk.d/2,180),part('office',0,desk.d+.08+chair.d/2,180)]}],{optional:true,wall:true})
  }
  if(washer) {
    const {w,d}=size('washer')
    group('washer','lavadora',[at(washer)].filter(Boolean),
      [{w,d,parts:[part('washer',0,d/2)],loss:0}],{optional:true,wall:true,anchor:washer})
  }
  return groups
}
