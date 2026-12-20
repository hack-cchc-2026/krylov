import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { Box3, PerspectiveCamera, Ray, Vector3 } from 'three'
import { catalog as referenceCatalog, placements as referencePlaces } from '../engine/catalog.js'
import { listings } from '../market/catalog.js'
import { layout } from '../market/layout.js'
import { furnished } from '../public/objects.js'
import { tracePlan } from '../public/plan-trace.js'
import { planTour } from '../public/plan-tour.js'
import { canVisit as inOlivo } from '../public/tour.js'
import { framePhoto } from '../public/host/framing.js'
import { frameObject, zoomLevels } from '../public/host/rooms.js'

const image=fileURLToPath(new URL('../public/atelier/plano-ejemplo.png',import.meta.url))
const {data,info}=await sharp(image).ensureAlpha().raw().toBuffer({resolveWithObject:true})
// Solo una conexión explícita activa la lavadora en este plano.
const geometry={...tracePlan({...info,data},65),height:2.55,program:{washer:{x:5,z:-2.15,angle:270}}}
const {placements,kitchen}=layout(geometry,true)
const catalog=[...new Set(listings.map(i=>i.kind))].map(kind=>listings.find(i=>i.kind===kind))
const choices=Object.fromEntries(catalog.map(item=>[item.kind,item.sku]))
const state={unit:{geometry},placements,kitchen,catalog:listings,settings:{choices}}

// Reconstruir con Three la cámara de scene.js, incluido el panel a la izquierda.
// Así la comprobación usa la proyección final y no el cálculo de framing.js.
function capture(current,kind,aspect=1.2,zoom=1,slot,context) {
  let camera
  const panel=kind==='photoModel'?0:360,h=900,w=h*aspect+panel
  const smooth=n=>Math.min(1,Math.max(0,n))**2*(3-2*Math.min(1,Math.max(0,n)))
  const scene={move(name,[x,y,z,az,el,d]){
    assert.equal(name,'inside')
    assert.ok(d>0 && d<=3.4)
    const factor=Math.max(1,Math.min(2.08,1.11/aspect))
    const field=current.unit?.geometry ? 64 : 34+(4.6-d)*12
    const fov=2*Math.atan(Math.tan(field*Math.PI/360)*factor)*180/Math.PI
    camera=new PerspectiveCamera(fov,w/h,.033,90)
    camera.zoom=.923+.145*smooth((aspect-1.02)/.5)
    camera.position.set(x+Math.sin(az)*Math.cos(el)*d,y+Math.sin(el)*d,z+Math.cos(az)*Math.cos(el)*d)
    const tilt=el*.974*smooth((.69-Math.abs(el))/.425)
    camera.lookAt(x,camera.position.y-d*Math.cos(el)*Math.tan(el-tilt),z)
    camera.setViewOffset(w,h,-panel/2,0,w,h)
    const projection=camera.projectionMatrix.elements
    projection[9]-=projection[5]*Math.tan(tilt)
    camera.updateMatrixWorld()
  }}
  const ok=kind==='photoModel' ? framePhoto(scene,current,context.photo,aspect,context.editing) :
    frameObject(scene,current,kind,zoom,aspect,slot,context)
  assert.equal(ok,true,kind+' '+aspect+' '+zoom)
  return {
    eye:camera.position,
    project(point) {
      const p=point.clone().project(camera)
      p.x=(p.x*w-panel)/(w-panel)
      return p
    },
  }
}

function envelope(item,place,floor=0) {
  const half=new Vector3(item.width/200,item.height/200,item.depth/200)
  let box=new Box3().setFromCenterAndSize(new Vector3(0,half.y,0),half.multiplyScalar(2))
  if (item.url && ['bed','night'].includes(item.kind)) {
    // Incluye almohadas, ropa de cama y lámpara, excluye solo la sombra.
    const model=furnished(item)
    for (const part of [...model.children]) if (part.material?.name==='contact') part.removeFromParent()
    box=new Box3().setFromObject(model)
  }
  const points=[]
  for (const x of [box.min.x,box.max.x]) for (const y of [box.min.y,box.max.y])
    for (const z of [box.min.z,box.max.z]) {
      const p=new Vector3(x,y,z).applyAxisAngle(new Vector3(0,1,0),place.angle*Math.PI/180)
      points.push(p.add(new Vector3(place.x,floor,place.z)))
    }
  return points
}

function checkView(camera,points,label) {
  const box=new Box3().setFromPoints(points.map(camera.project))
  assert.ok(box.min.z> -1 && box.max.z<1,label)
  assert.ok(box.min.x>-.96 && box.max.x<.96,label)
  assert.ok(box.min.y>-.86 && box.max.y<.86,label)
  const center=box.getCenter(new Vector3())
  assert.ok(Math.max(Math.abs(center.x),Math.abs(center.y))<.12,label)
  const size=box.getSize(new Vector3())
  return Math.max(size.x,size.y)/2
}

test('el 604 muestra completas las trece categorías al comparar con el panel abierto',()=>{
  const pieces=placements.map(place=>({place,item:catalog.find(i=>i.kind===place.kind)}))
  const {canVisit}=planTour(geometry,()=>true)
  assert.equal(catalog.length,13)
  for (const item of catalog) {
    const base={tv:'console',coffee:'rug'}[item.kind]
    const place=placements.find(p=>p.kind===(item.kind==='tv'?'console':item.kind))
    const floor=base ? catalog.find(i=>i.kind===base).height/100 : 0
    const points=envelope(item,place,floor)
    for (const aspect of [.42,.86,1.6]) for (const zoom of zoomLevels) {
      const camera=capture(state,item.kind,aspect,zoom)
      const label=[item.kind,aspect,zoom].join(' ')
      assert.ok(checkView(camera,points,label)>.3,label)
      assert.ok(canVisit(camera.eye.x,camera.eye.z,pieces),label)
      assert.ok(camera.eye.y>0 && camera.eye.y<geometry.height,label)
    }
  }
})

test('distingue las dos sillas y respeta la medida de una sustitución sin cobro',()=>{
  const custom={id:'one',kind:'chair',slot:'chair:1',mode:'owned',width:47,depth:50,height:137}
  const design={...state,settings:{choices,customItems:[custom]},quote:{lines:[]}}
  const snapshot=structuredClone(design)
  const [first,second]=placements.filter(p=>p.kind==='chair')
  const original=envelope(catalog.find(item=>item.kind==='chair'),first)
  checkView(capture(design,'chair',1.1,1,'chair:0'),original,'primera silla')
  const points=envelope(custom,second)
  const size=zoom=>checkView(capture(design,'chair',1.1,zoom,custom.slot),points,'segunda silla')
  assert.ok(size(1.25)>size(.8))
  assert.deepEqual(design,snapshot)
})

test('el clic incluye los pares y el puesto completo, sin interponer la TV ante el tablero',()=>{
  const at=kind=>catalog.find(item=>item.kind===kind)
  const place=kind=>placements.find(p=>p.kind===kind)
  const screen=new Box3().setFromPoints(envelope(at('tv'),place('console'),at('console').height/100))
  for (const aspect of [(1280-397)/720,(1440-446)/900,390/247,390/844]) {
    for (const kind of ['coffee','desk','night','chair','sofa','bed']) {
      const subject=placements.filter(p=>p.roomId===place(kind).roomId &&
        (p.kind===kind || kind==='desk' && p.kind==='office'))
      const points=subject.flatMap(p=>envelope(at(p.kind),p,p.kind==='coffee'?at('rug').height/100:0))
      const view=capture(state,kind,aspect,1,undefined,{size:.63})
      const box=new Box3().setFromPoints(points.map(view.project))
      const label=kind+' '+aspect
      assert.ok(box.min.x>-.96 && box.max.x<.96 && box.min.y>-.86 && box.max.y<.86,label)
      if (kind==='coffee') for (const point of points) {
        const ray=new Ray(view.eye,point.clone().sub(view.eye).normalize())
        const hit=ray.intersectBox(screen,new Vector3())
        assert.ok(!hit || view.eye.distanceTo(hit)>view.eye.distanceTo(point),label)
      }
      for (const item of listings.filter(p=>p.kind===kind)) {
        const variant={...state,settings:{choices:{...choices,[kind]:item.sku}}}
        assert.deepEqual(capture(variant,kind,aspect,1,undefined,{size:.63}).eye,view.eye,label)
      }
    }
  }
})

test('cambia de lado ante un obstáculo y no enfoca a través de un tabique',()=>{
  const room={x:0,z:0,width:6,depth:6}
  const plan={...room,height:2.55,rooms:[room],walls:[{x1:-1.4,z1:.7,x2:0,z2:.7,thickness:.1}]}
  const design={unit:{geometry:plan},catalog,placements:[
    {kind:'chair',x:0,z:0,angle:0},{kind:'fridge',x:.4,z:.9,angle:0},
  ]}
  const {eye}=capture(design,'chair')
  const center=new Vector3(0,.4,0)
  const ray=new Ray(eye,center.clone().sub(eye).normalize())
  for (const box of [
    new Box3(new Vector3(-1.4,0,.65),new Vector3(0,2.55,.75)),
    new Box3(new Vector3(.13,0,.59),new Vector3(.67,1.54,1.21)),
  ]) assert.ok(!ray.intersectsBox(box))
})

test('rechaza posiciones imposibles o ausentes y limita el respaldo sin plano',()=>{
  const scene={move:assert.fail,focus:assert.fail}
  for (const args of [['chair',1,1,'chair:9'],['desk',1,1,'office:0'],['fake'],['bed',NaN],['bed',1,0]])
    assert.equal(frameObject(scene,state,...args),false)
  const plan={...geometry,rooms:[{x:-3.82,z:1.625,width:.35,depth:.35}]}
  assert.equal(frameObject(scene,{...state,unit:{geometry:plan}},'bed'),false)
  assert.equal(frameObject(scene,{placements},'chair',1,1,'chair:1'),false)
  let focused
  assert.equal(frameObject({focus:kind=>focused=kind},{placements},'desk'),true)
  assert.equal(focused,'desk')
})

test('en Arrayán y Olivo se edita en perspectiva con sitio bajo la pieza para los controles',()=>{
  const item={kind:'photoModel',width:55,depth:37,height:87}
  const reference={catalog:referenceCatalog,placements:referencePlaces}
  for (const [design,x,z] of [[state,-3.3,-.5],[reference,.625,.66]]) {
    for (const angle of [22.5,137,311.83]) for (const aspect of [.42,1.6]) {
      const place={kind:item.kind,x,z,angle},photo={item,place}
      const hull=envelope(item,place)
      function view(editing) {
        const camera=capture(design,item.kind,aspect,1,undefined,{photo,editing})
        const bounds=new Box3().setFromPoints(hull.map(camera.project))
        assert.ok(bounds.min.z> -1 && bounds.max.z<1)
        assert.ok(bounds.min.x>-.95 && bounds.max.x<.95)
        assert.ok(bounds.min.y>(editing?-.55:-.85) && bounds.max.y<.85)
        if (editing) {
          const center=bounds.getCenter(new Vector3())
          assert.ok(center.y>.08 && center.y<.28)
          assert.ok(camera.eye.y>.9 && camera.eye.y<2)
          assert.ok(Math.hypot(camera.eye.x-x,camera.eye.z-z)>.65)
        }
        const size=bounds.getSize(new Vector3())
        return Math.max(size.x,size.y)
      }
      assert.ok(view(true)<view(false))
    }
  }
})

test('las cámaras no pisan el extremo de un mueble girado y dejan las esquinas libres',()=>{
  const room={width:4,depth:4,walls:[],height:2.5}
  const angle=45.5
  const piece={place:{x:0,z:0,angle},item:{kind:'photoModel',width:170,depth:36}}
  for (const visit of [inOlivo,planTour(room,()=>true).canVisit]) {
    assert.equal(visit(.45,-.45,[piece]),false)
    assert.equal(visit(.45,.45,[piece]),true)
  }
})
