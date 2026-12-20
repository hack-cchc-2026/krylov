import * as T from 'three'
import {reflections} from '../light.js'
import {buildModel,disposeModel,exportGLB} from './model.js'

// La comparación usa las mismas superficies del departamento, sin ejecutar
// otro ciclo de animación mientras la persona no esté girando el modelo.
export function preview(canvas,spec) {
  const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true})
  renderer.setSize(512,512,false)
  renderer.shadowMap.enabled=true
  const scene=new T.Scene()
  scene.environment=reflections(renderer)
  scene.environmentIntensity=.6
  const camera=new T.PerspectiveCamera(33,1,.005,100)
  const model=buildModel(spec)
  const box=new T.Box3().setFromObject(model,true)
  const size=box.getSize(new T.Vector3())
  const center=box.getCenter(new T.Vector3())
  const sun=new T.DirectionalLight(0xfff8ef,1.8)
  sun.position.set(-2,5,3)
  sun.castShadow=true
  sun.shadow.mapSize.set(1024,1024)
  sun.shadow.normalBias=.0015
  const floor=new T.Mesh(new T.PlaneGeometry(30,30),new T.ShadowMaterial({opacity:.13}))
  floor.rotation.x=-Math.PI/2
  floor.position.y=-.001
  floor.receiveShadow=true
  scene.add(model,floor,sun,new T.HemisphereLight(0xffffff,0xede9ff,1.4))
  let yaw=.45,pitch=.26,drag
  function render(angle=yaw) {
    yaw=angle
    model.rotation.y=yaw
    const w=Math.abs(Math.cos(yaw))*size.x+Math.abs(Math.sin(yaw))*size.z
    const d=Math.abs(Math.sin(yaw))*size.x+Math.abs(Math.cos(yaw))*size.z
    const h=size.y*Math.cos(pitch)+d*Math.sin(pitch)
    const distance=.5*(d*Math.cos(pitch)+size.y*Math.sin(pitch))+2.25*Math.max(w,h)
    camera.position.set(0,Math.sin(pitch)*distance,Math.cos(pitch)*distance).add(center)
    camera.lookAt(center)
    renderer.render(scene,camera)
  }
  canvas.onpointerdown=e=>{
    canvas.setPointerCapture(e.pointerId)
    drag={x:e.clientX,y:e.clientY,yaw,pitch}
  }
  canvas.onlostpointercapture=()=>{drag=null}
  canvas.onpointermove=e=>{
    if(!drag)return
    pitch=T.MathUtils.clamp(drag.pitch+(e.clientY-drag.y)*.012,.03,1.35)
    render(drag.yaw+(e.clientX-drag.x)*.016)
  }
  canvas.onkeydown=e=>{
    if(!['ArrowLeft','ArrowRight'].includes(e.key))return
    e.preventDefault()
    render(yaw+(e.key==='ArrowLeft'?-.25:.25))
  }
  render()
  return {
    size:[size.x,size.z,size.y].map(n=>Math.round(n*100)).join(' × ')+' cm',
    turn:angle=>{pitch=.15;render(angle)},
    download:()=>exportGLB(model),
    destroy(){
      canvas.onpointerdown=canvas.onlostpointercapture=canvas.onpointermove=canvas.onkeydown=null
      disposeModel(model)
      floor.geometry.dispose()
      floor.material.dispose()
      sun.shadow.dispose()
      scene.environment.dispose()
      renderer.dispose()
    }
  }
}
