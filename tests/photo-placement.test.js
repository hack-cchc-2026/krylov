import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { placements } from '../engine/catalog.js'
import { limits } from '../engine/space.js'
import { layout, capacities } from '../market/layout.js'
import { tracePlan } from '../public/plan-trace.js'
import { placeModel } from '../public/photo/placement.js'

const chair={width:48,depth:55,height:85}

test('Arrayán 604 admite muebles propios sin mover los del catálogo ni ocupar puertas, cocina u olivo',async()=>{
  const file=new URL('../public/atelier/plano-ejemplo.png',import.meta.url)
  const {info,data}=await sharp(fileURLToPath(file)).ensureAlpha().raw().toBuffer({resolveWithObject:true})
  const geometry={...tracePlan({...info,data},65),height:2.55}
  const state={unit:{geometry},...layout(geometry,true),limits:capacities}
  const initial=structuredClone(state)
  const reserve={place:{x:2.58,z:.44,angle:270},item:{width:59,depth:80}}
  const samples=[['Silla',48,55],['Sillón',82,87],['Sofá',220,90],['Mesa',118,85],
    ['Mesa de centro',110,60],['Cama',147,200],['Lavadora',60,65]]
  for(const [target,width,depth] of samples) {
    // Para probar una cama propia se deja libre uno de los dos dormitorios.
    const available=target==='Cama' ? {...state,placements:state.placements.filter(p=>
      p.roomId!==state.placements.find(p=>p.kind==='bed').roomId)} : state
    const place=placeModel(available,{width,depth,height:90},target,reserve)
    assert.ok(place,target)
    const {x,z,angle}=place
    const w=(angle%180?depth:width)/200,d=(angle%180?width:depth)/200
    const clear=(cx,cz,a,b)=>assert.ok(Math.abs(x-cx)>=w+a || Math.abs(z-cz)>=d+b,target)
    for(const p of available.placements.filter(p=>p.kind!=='rug')) {
      const [a,b]=capacities[p.kind]
      clear(p.x,p.z,(p.angle%180?b:a)/200,(p.angle%180?a:b)/200)
    }
    clear(2.58,.44,.4,.295)
    const {x:a,z:b,width:wk,depth:dk,angle:ak}=state.kitchen
    clear(a,b,(ak%180?dk:wk)/2,(ak%180?wk:dk)/2)
    clear(-1.55,-.75,.78,.43)
    clear(-1.55,.67,.78,.43)
    clear(-.87,-3.25,.45,.78)
    if(target==='Cama')assert.ok(x< -1.55)
  }
  assert.deepEqual(state,initial)
})

test('Olivo usa las zonas libres del piloto y no reduce el modelo para forzar su encaje',()=>{
  const state={placements,limits}
  assert.ok(placeModel(state,chair,'Silla'))
  for(const width of [-1,0,NaN,Infinity,1000])assert.equal(placeModel(state,{...chair,width}),null)
  assert.equal(placeModel(state,{...chair,height:300}),null)
})

test('gira la pieza para entrar en un recinto estrecho y deja 60 cm de acceso',()=>{
  const geometry={rooms:[{x:0,z:0,width:1.35,depth:2.5}],walls:[],height:2.4}
  const state={unit:{geometry},placements:[]}
  const item={width:190,depth:52,height:76}
  const place=placeModel(state,item,'Mesa')
  assert.ok([90,270].includes(place.angle))
  geometry.rooms[0].width=1
  assert.equal(placeModel(state,item,'Mesa'),null)
})
