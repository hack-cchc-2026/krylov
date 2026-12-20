import assert from 'node:assert/strict'
import test from 'node:test'
import {fileURLToPath} from 'node:url'
import sharp from 'sharp'
import {tracePlan,retraceRooms,enclosedArea,mirrorPlan,mirrorNorth,calibrate,verifyPlan,cropImage} from '../public/plan-trace.js'

async function pixels(source) {
  const {data,info:{width,height}}=await source.ensureAlpha().raw().toBuffer({resolveWithObject:true})
  return {data,width,height}
}
const fixture=fileURLToPath(new URL('../public/atelier/plano-ejemplo.png',import.meta.url))
const near=(value,expected,margin=.02)=>assert.ok(Math.abs(value-expected)<margin,value+' ≠ '+expected)

function paper(width=480,height=400,opacity=255){
  const data=new Uint8ClampedArray(width*height*4)
  data.fill(opacity)
  function ink(x,y,w,h,shade=25){
    for(let z=y;z<y+h;z++)for(let k=x;k<x+w;k++){
      const p=4*(z*width+k)
      data[p]=data[p+1]=data[p+2]=shade
      data[p+3]=255
    }
  }
  const box=(x,y,w,h,t,shade)=>{
    ink(x-t/2,y-t/2,w+t,t,shade)
    ink(x-t/2,y+h-t/2,w+t,t,shade)
    ink(x-t/2,y-t/2,t,h+t,shade)
    ink(x+w-t/2,y-t/2,t,h+t,shade)
  }
  return {width,height,data,ink,box}
}

test('el ejemplo conserva cotas, accesos, ventanas y cuatro recintos sin confundir el mobiliario',async()=>{
  const image=await pixels(sharp(fixture))
  const plan=tracePlan(image,65)
  assert.equal(plan.width,10)
  assert.equal(plan.depth,6.5)
  assert.equal(enclosedArea(plan),65)
  assert.deepEqual(plan.frame,{x:140,y:136,width:1000,height:650})
  assert.equal(plan.rooms.length,4)
  assert.equal(plan.walls.length,15)
  const door=plan.walls.filter(w=>w.z1===-3.25 && w.z2===-3.25)
  assert.equal(door.length,2)
  near(door[1].x1-door[0].x2,.9)
  assert.ok(door.every(w=>w.thickness===.16))
  assert.deepEqual(plan.rooms[0],{x:.65,z:0,width:4.4,depth:6.5})
  assert.deepEqual(plan.rooms[3],{x:3.925,z:-2.175,width:2.15,depth:2.15})
})

test('la compresión del plano en el navegador conserva el perímetro y los tabiques',async()=>{
  for(const w of [360,680,1152]){
    const raster=await sharp(fixture).resize(w).webp({quality:88}).toBuffer()
    const model=tracePlan(await pixels(sharp(raster)),65)
    near(model.width,10,.05)
    near(model.depth,6.5,.05)
    near(enclosedArea(model),65)
    assert.equal(model.rooms.length,4)
    assert.equal(model.walls.length,15)
  }
})

test('la planta se deduce de los trazos y la escala de la superficie declarada',()=>{
  const image=paper()
  image.box(40,50,400,300,10,115)
  image.ink(156,50,8,90,115)
  image.ink(156,182,8,168,115)
  image.ink(40,195,120,8,115)
  const first=tracePlan(image,48)
  assert.deepEqual(first.frame,{x:40,y:50,width:400,height:300})
  assert.equal(first.width,8)
  assert.equal(first.depth,6)
  assert.equal(first.rooms.length,3)
  assert.equal(first.walls.length,7)
  assert.deepEqual(first.rooms[0],{x:1.2,z:0,width:5.6,depth:6})
  const second=tracePlan(image,192)
  assert.equal(second.width,16)
  assert.equal(second.depth,12)
  assert.equal(second.walls.length,first.walls.length)
  assert.equal(second.rooms[0].width,2*first.rooms[0].width)
})

test('un plano transparente con márgenes y líneas de cota no incorpora el marco del papel',()=>{
  const image=paper(480,400,0)
  image.box(8,8,464,384,2)
  image.box(60,60,360,280,8)
  image.ink(60,35,361,1)
  image.ink(430,60,1,280)
  image.ink(100,62,1,210)
  image.ink(260,60,6,280)
  for(let n=0;n<360;n++)image.ink((n*73)%480,(n*29)%400,1,1)
  const model=tracePlan(image,63)
  assert.equal(model.width,9)
  assert.equal(model.depth,7)
  assert.equal(model.walls.length,5)
  assert.equal(model.rooms.length,2)
})

test('los contornos finos sin relleno producen un solo muro por cada par de trazos',()=>{
  const image=paper(900,740)
  image.box(44.5,64.5,811,611,1)
  image.box(56.5,76.5,787,587,1)
  image.box(374.5,76.5,11,587,1)
  const model=tracePlan(image,48)
  assert.equal(model.walls.length,5)
  assert.equal(model.rooms.length,2)
  near(model.width,8)
  near(model.depth,6)
  near(model.rooms[1].width,3.3)
  near(enclosedArea(model),48)
  for(const w of model.walls)near(w.thickness,.12)
})

test('una planta de trazos simples de un píxel sigue siendo legible a alta resolución',()=>{
  const image=paper(1400,1000)
  image.box(140.5,80.5,1120,840,1)
  const model=tracePlan(image,48)
  assert.equal(model.walls.length,4)
  near(model.width,8)
  near(model.depth,6)
  near(enclosedArea(model),48)
})

test('una planta en L descuenta el vacío de fachada al calcular la escala',()=>{
  const image=paper()
  image.ink(36,46,408,8)
  image.ink(36,46,8,308)
  image.ink(36,346,248,8)
  image.ink(276,186,8,168)
  image.ink(276,186,168,8)
  image.ink(436,46,8,148)
  const model=tracePlan(image,59)
  near(model.width,10)
  near(model.depth,7.5)
  assert.equal(model.rooms.length,1)
  assert.equal(model.rooms[0].width,6)
  assert.equal(model.rooms[0].depth,7.5)
  assert.equal(enclosedArea({...model,rooms:[]}),59)
  for (const area of [11.31,40.56,78.87,176.32,254.95]){
    near(enclosedArea(tracePlan(image,area)),area,area*.001)
  }
})

test('se rechazan fotos, datos inválidos y líneas sin envolvente',async()=>{
  const image=paper()
  for(const value of [null,'65',-1,NaN,Infinity,0])assert.throws(()=>tracePlan(image,value),/superficie/)
  assert.throws(()=>tracePlan({},80),/plano/)
  assert.throws(()=>tracePlan(image,65),/perímetro/)
  image.ink(60,50,310,6)
  image.ink(60,290,310,6)
  image.ink(60,50,6,245)
  assert.throws(()=>tracePlan(image,40),/perímetro/)
  for(const filename of ['natural.webp','portada/vacant.webp','portada/furnished.webp']){
    const shot=fileURLToPath(new URL('../public/atelier/'+filename,import.meta.url))
    const photo=await pixels(sharp(shot).resize(640))
    assert.throws(()=>tracePlan(photo,80),/perímetro/)
  }
})

test('el editor recalcula recintos al mover, invertir, agregar o borrar tabiques',()=>{
  const image=paper()
  image.box(40,50,400,300,10)
  const {walls,width,depth,rooms}=tracePlan(image,48)
  const plan={walls,width,depth}
  assert.deepEqual(retraceRooms(plan),rooms)
  const divider={x1:1,z1:3,x2:1,z2:-3,thickness:.12}
  walls.push(divider)
  assert.deepEqual(retraceRooms(plan),[
    {x:-1.5,z:0,width:5,depth:6},
    {x:2.5,z:0,width:3,depth:6}
  ])
  divider.x1=divider.x2=0
  assert.equal(retraceRooms(plan)[0].width,4)
  walls.pop()
  assert.deepEqual(retraceRooms(plan),rooms)
  walls.pop()
  assert.throws(()=>retraceRooms(plan),/perímetro/)
})

test('el editor descarta diagonales, puntos, coordenadas no finitas y pérdidas de fachada',async()=>{
  const model=tracePlan(await pixels(sharp(fixture)),65)
  assert.deepEqual(retraceRooms({...model,rooms:[]}),model.rooms)
  for(const corrupt of [{z2:.8},{x1:NaN},{x2:60},{thickness:0},{x2:-5}]){
    const walls=structuredClone(model.walls)
    Object.assign(walls[0],corrupt)
    assert.throws(()=>retraceRooms({...model,walls}),/perímetro/)
  }
  const walls=model.walls.filter(s=>s.z1!==-3.25 || s.z2!==-3.25)
  assert.throws(()=>retraceRooms({...model,walls}),/perímetro/)
})

test('se distinguen tabiques anchos incluso en un recorte pequeño',()=>{
  const image=paper(240,180)
  image.box(20,15,200,150,10)
  image.ink(116,15,8,150)
  const plan=tracePlan(image,48)
  assert.equal(plan.walls.length,5)
  assert.equal(plan.rooms.length,2)
  assert.equal(plan.width,8)
  assert.equal(plan.depth,6)
})

test('el espejo conserva el área, los recintos y los grosores, y dos espejos devuelven el plano original',async()=>{
  const plan=tracePlan(await pixels(sharp(fixture)),65)
  for(const axis of ['x','z']){
    const mirrored=mirrorPlan(plan,axis)
    assert.equal(enclosedArea(mirrored),65)
    assert.equal(mirrored.rooms.length,plan.rooms.length)
    assert.equal(mirrored.walls.length,plan.walls.length)
    assert.deepEqual(mirrored.walls.map(w=>w.thickness),plan.walls.map(w=>w.thickness))
    assert.notDeepEqual(mirrored.walls,plan.walls)
    assert.deepEqual(mirrored.rooms.map(r=>r.width*r.depth).sort(),plan.rooms.map(r=>r.width*r.depth).sort())
    assert.deepEqual(mirrorPlan(mirrored,axis),plan)
    assert.deepEqual(retraceRooms(mirrored),mirrored.rooms)
  }
  // Un recinto en el borde izquierdo pasa al borde derecho.
  const [left]=plan.rooms.filter(r=>r.x-r.width/2<-4.9)
  const flipped=mirrorPlan(plan,'x').rooms.find(r=>r.width===left.width && r.depth===left.depth && r.z===left.z)
  assert.equal(flipped.x,-left.x)
  assert.throws(()=>mirrorPlan(plan,'y'),/eje/)
  // El plano original no se modifica y no aparece el cero negativo.
  assert.ok(!JSON.stringify(mirrorPlan(plan,'x')).includes('-0,') && !Object.is(mirrorPlan(plan,'x').walls[0].x1,-0))
})

test('el norte se refleja con el mismo eje que el plano',()=>{
  assert.equal(mirrorNorth(30),330)
  assert.equal(mirrorNorth(0),0)
  assert.equal(mirrorNorth(90),270)
  assert.equal(mirrorNorth(12.5),347.5)
  assert.equal(mirrorNorth(30,'z'),150)
  assert.equal(mirrorNorth(180,'z'),0)
  assert.equal(mirrorNorth(0,'z'),180)
  for(const axis of ['x','z'])for(const n of [0,17,90,181.25,359.99])assert.equal(mirrorNorth(mirrorNorth(n,axis),axis),n)
  assert.throws(()=>mirrorNorth(360),/norte/i)
  assert.throws(()=>mirrorNorth(10,'y'),/eje/)
})

test('una cota de 10 m sobre el ancho del ejemplo da 65 m² y deja el plano verificado',async()=>{
  const plan=tracePlan(await pixels(sharp(fixture)),65)
  const before=verifyPlan(plan,65)
  assert.equal(before.status,'pending')
  assert.match(before.reasons.join(' '),/calibrar/)
  const result=calibrate(plan,{pixels:plan.frame.width,meters:10},plan.frame,65)
  assert.equal(result.area,65)
  assert.equal(result.areaDelta,0)
  assert.deepEqual(result.plan.calibration,{pixels:1000,meters:10})
  assert.deepEqual(verifyPlan(result.plan,65),{status:'verified',reasons:[]})
  // El plano de entrada no cambia y la tolerancia es de 0,05 m² o el 1 %.
  assert.equal(plan.calibration,undefined)
  assert.equal(verifyPlan(result.plan,65.5).status,'verified')
  assert.equal(verifyPlan(result.plan,66).status,'pending')
  // Una cota mal medida (la mitad de la longitud real) se detecta por el área.
  const wrong=calibrate(plan,{pixels:plan.frame.width,meters:5},plan.frame,65)
  assert.equal(wrong.area,16.25)
  assert.equal(wrong.areaDelta,-48.75)
  assert.match(verifyPlan(wrong.plan,65).reasons.join(' '),/\(16,25 m²\) no coincide con la declarada \(65 m²\)/)
  for(const bad of [{pixels:0,meters:10},{pixels:100,meters:0},{pixels:100,meters:NaN},{pixels:3,meters:10}])
    assert.throws(()=>calibrate(plan,bad,plan.frame,65),/cota/)
  assert.equal(verifyPlan({...result.plan,calibration:{pixels:-1,meters:10}},65).status,'pending')
})

test('un recorte erróneo del 60 % se traza sin error, pero queda pendiente con su motivo',async()=>{
  const image=await pixels(sharp(fixture))
  const {frame}=tracePlan(image,65)
  const crop=cropImage(image,{x:frame.x-20,y:frame.y-20,width:Math.round(frame.width*.6),height:frame.height+40})
  assert.equal(crop.width,600)
  assert.equal(crop.data.length,crop.width*crop.height*4)
  const plan=tracePlan(crop,65)
  // La escala se fuerza a la superficie declarada, así que el trazador no avisa del error.
  near(enclosedArea(plan),65,.05)
  assert.notEqual(plan.width,10)
  assert.equal(verifyPlan(plan,65).status,'pending')
  const measured=calibrate(plan,{pixels:plan.frame.width,meters:6},plan.frame,65)
  const result=verifyPlan(measured.plan,65)
  assert.equal(result.status,'pending')
  assert.match(result.reasons[0],/no coincide con la declarada/)
  assert.notEqual(measured.areaDelta,0)
})

test('el recorte asistido copia solo el rectángulo pedido y rechaza los fuera de la imagen',()=>{
  const image=paper(100,80)
  image.ink(10,10,20,20,40)
  const crop=cropImage(image,{x:10,y:10,width:20,height:20})
  assert.equal(crop.width,20)
  assert.ok(crop.data.every((v,i)=>i%4===3?v===255:v===40))
  crop.data[0]=7
  assert.equal(image.data[4*(10*100+10)],40)
  for(const rect of [{x:-1,y:0,width:20,height:20},{x:90,y:0,width:20,height:20},{x:0,y:0,width:8,height:20},{x:0,y:0,width:NaN,height:20},undefined])
    assert.throws(()=>cropImage(image,rect),/recorte/)
})
