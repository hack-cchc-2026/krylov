import {fileURLToPath} from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {inferProgram} from '../public/room-signals.js'
import {roomAt,roomProgram} from '../public/room-program.js'
import {tracePlan,mirrorPlan} from '../public/plan-trace.js'
import {validateGeometry} from '../property/geometry.js'
import {separateKitchen} from './separate-kitchen.js'

async function rgba(source) {
  const {data,info}=await source.ensureAlpha().raw().toBuffer({resolveWithObject:true})
  return {...info,data}
}
function validated(plan,guess) {
  const {width,depth,walls}=plan
  const {program,primary}=guess
  return validateGeometry({width,depth,walls,program,primary,height:2.55,scale:'area'})
}

test('una lámina con símbolos permite ubicar la cocina integrada y el acceso en ambos espejos',async()=>{
  const file=new URL('../public/atelier/plano-ejemplo.png',import.meta.url)
  const image=await rgba(sharp(fileURLToPath(file)))
  const plan=tracePlan(image,65)
  const snapshot=structuredClone(plan)
  for(const axis of ['none','x','z']){
    const mirrored=axis==='none'?plan:mirrorPlan(plan,axis)
    const source=axis==='none'?image:await rgba(sharp(fileURLToPath(file)).flip(axis==='z').flop(axis==='x'))
    const result=inferProgram(source,mirrored,{bedrooms:2,bathrooms:1})
    const {rooms,entrance,kitchen,primary}=roomProgram(validated(mirrored,result))
    const sx=axis==='x'?-1:1,sz=axis==='z'?-1:1
    assert.equal(rooms.filter(r=>r.type==='bedroom').length,2)
    assert.equal(roomAt(rooms,4*sx,-2*sz).type,'bathroom')
    assert.equal(roomAt(rooms,1*sx,-2*sz).type,'living')
    assert.equal(roomAt(rooms,-3*sx,2*sz),rooms[primary])
    assert.ok(Math.abs(entrance.x+.87*sx)<.03)
    assert.ok(Math.abs(kitchen.x-2.18*sx)<.03)
    assert.equal(kitchen.angle,sz>0?0:180)
    assert.equal(result.confidence.kitchen,'alta')
    assert.equal(result.program.washer,undefined)
  }
  assert.deepEqual(plan,snapshot)
})

// Dos distribuciones con los mismos muros. Cambian solo las señales
// dibujadas sobre el fondo de la lámina, sin nombres ni identificadores.
const sample={...separateKitchen,frame:{x:50,y:50,width:500,height:350}}
async function symbols(x) {
  const redPlate='<rect x="-15" y="0" width="30" height="25" fill="black"/>'+
    [-7,7].flatMap(cx=>[6,18].map(cy=>`<circle cx="${cx}" cy="${cy}" r="4" fill="#c00"/>`)).join('')
  return rgba(sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="450">
    <rect x="0" y="0" width="600" height="450" fill="#ccc"/>
    <g transform="translate(${300+x*50},56)"><rect x="-62" width="124" height="30" fill="white"/>${redPlate}</g>
    <rect x="464" y="314" width="72" height="34" fill="white"/>
  </svg>`)))
}

test('las hornillas tienen prioridad frente al tamaño y el baño tiene respaldo visual',async()=>{
  for(const x of [-3.25,3.5]){
    const guess=inferProgram(await symbols(x),sample,sample.program)
    const {rooms,kitchen}=roomProgram(validated(sample,guess))
    assert.equal(roomAt(rooms,x,-2).type,'kitchen')
    assert.equal(roomAt(rooms,-x,-2).type,'bedroom')
    assert.equal(rooms.filter(r=>r.type==='bedroom').length,2)
    const bath=roomAt(rooms,4,1.6)
    assert.equal(bath.type,'bathroom')
    assert.equal(guess.confidence.labels[bath.id],'alta')
    assert.equal(kitchen.angle,0)
    assert.ok(Math.abs(kitchen.x-x)<.05)
    assert.equal(guess.program.washer,undefined)
  }
})

test('una etiqueta o ancla existente prevalece sobre las señales y las sucesivas lecturas',async()=>{
  const image=await symbols(-3.25)
  const program={...sample.program,labels:[
    {id:'r27',x:-3,z:-2,type:'office'},{id:'r18',x:3,z:-2,type:'kitchen'}
  ],kitchen:{x:3,z:-3.5,angle:0},washer:{x:5,z:-1,angle:270},entrance:{x:-.55,z:-3.5}}
  const plan={...sample,program}
  const before=structuredClone(program)
  const guess=inferProgram(image,plan,{bedrooms:1,bathrooms:1})
  validated(plan,guess)
  for(const label of before.labels)assert.deepEqual(guess.program.labels.find(p=>p.id===label.id),label)
  for(const service of ['kitchen','washer','entrance'])assert.deepEqual(guess.program[service],before[service])
  assert.deepEqual(program,before)
  const repeat=inferProgram(image,{...plan,program:guess.program,primary:guess.primary})
  assert.deepEqual(repeat.program,guess.program)
})

test('sin símbolos no se fija un mesón ni se inventan recintos o conexiones para completar la ficha',()=>{
  const guess=inferProgram(undefined,sample,{bedrooms:6,bathrooms:1})
  const {rooms}=roomProgram(validated(sample,guess))
  assert.ok(rooms.some(r=>r.type==='living'))
  assert.ok(rooms.some(r=>r.type==='bathroom'))
  assert.ok(guess.warnings.some(w=>w.includes('dormitorios')))
  assert.equal(guess.program.kitchen,undefined)
  assert.equal(guess.program.washer,undefined)
})

test('entre un pasillo de 3,9 m² y un baño de 4,6 m², la proporción corrige la estimación por superficie',()=>{
  const walls=[
    [-3.3,-2.5,3.3,-2.5],[3.3,-2.5,3.3,2.5],[-3.3,2.5,3.3,2.5],[-3.3,-2.5,-3.3,2.5],
    [1,-2.5,1,-1.5],[1,-.7,1,2.5],[2.3,-2.5,2.3,.5],
    [-3.3,.5,-.6,.5],[.2,.5,1.2,.5],[2,.5,3.3,.5]
  ].map(([x1,z1,x2,z2])=>({x1,z1,x2,z2,thickness:.12}))
  const plan={width:6.6,depth:5,walls,program:{bedrooms:1,bathrooms:1}}
  for(const program of [plan.program,inferProgram(null,plan).program]){
    const {rooms}=roomProgram({...plan,program})
    assert.equal(roomAt(rooms,1.6,-1).type,'hall')
    assert.equal(roomAt(rooms,2,1.5).type,'bathroom')
  }
})

test('si la persona ya marcó una cocina separada, las hornillas de otro recinto no trasladan su frente',async()=>{
  const plan={...sample,program:{...sample.program,labels:[{id:'r21',type:'kitchen',x:3,z:-2}]}}
  const guess=inferProgram(await symbols(1),plan)
  const {rooms,kitchen}=roomProgram(validated(plan,guess))
  assert.equal(roomAt(rooms,1,-2).type,'living')
  assert.equal(roomAt(rooms,3,-2).type,'kitchen')
  assert.equal(kitchen,undefined)
  assert.ok(guess.warnings.some(w=>w.includes('frente de cocina')))
})
