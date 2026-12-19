import * as T from 'three'
import {buildArchitecture} from './plan-architecture.js'

// Maqueta de revisión. La luz rasante hace legibles los espesores y los vanos.
export function previewModel(node,plan) {
  const renderer=new T.WebGLRenderer({antialias:true,alpha:true})
  const canvas=renderer.domElement
  canvas.setAttribute('aria-label','Maqueta de los muros detectados. Arrastra para girar.')
  canvas.tabIndex=0
  renderer.setPixelRatio(Math.min(2.4, Math.max(1.6,devicePixelRatio)))
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFSoftShadowMap
  const scene=new T.Scene(),model=buildArchitecture(T,plan)
  const camera=new T.OrthographicCamera(-1,1,1,-1,.01,800)
  const sun=new T.DirectionalLight(0xffebcd,3.45)
  const size=Math.hypot(plan.width,plan.depth)/2+1
  sun.position.set(-1.1,1.65,1.1).multiplyScalar(size)
  sun.castShadow=true
  Object.assign(sun.shadow.camera,{left:-size,right:size,top:size,bottom:-size,far:size*5})
  sun.shadow.mapSize.set(2048,2048)
  sun.shadow.normalBias=.008
  scene.add(model.group,sun,new T.HemisphereLight(0xfff8eb,0xffdabc,1.82))
  let az=2.66,el=.83,start
  function draw(){
    const w=node.clientWidth,h=node.clientHeight
    if(!w || !h)return
    renderer.setSize(w,h,false)
    const s=Math.abs(Math.sin(az)),c=Math.abs(Math.cos(az))
    const span=(plan.width*s+plan.depth*c)*Math.sin(el)+plan.height*Math.cos(el)
    const range=Math.max(span,(plan.width*c+plan.depth*s)*h/w)*.568
    Object.assign(camera,{left:-range*w/h,right:range*w/h,top:range,bottom:-range})
    camera.position.set(Math.sin(az)*Math.cos(el),Math.sin(el),Math.cos(az)*Math.cos(el)).multiplyScalar(3*size)
    camera.lookAt(0,plan.height*.36,0)
    camera.updateProjectionMatrix()
    model.update(camera,false)
    renderer.render(scene,camera)
  }
  canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);start={x:e.clientX,y:e.clientY,az,el}}
  canvas.onpointermove=e=>{
    if(!start || !canvas.hasPointerCapture(e.pointerId))return
    az=start.az+(start.x-e.clientX)*.009
    el=T.MathUtils.clamp(start.el+(e.clientY-start.y)*.006,.33,1.54)
    draw()
  }
  canvas.onkeydown=e=>{
    if(!['ArrowLeft','ArrowRight'].includes(e.key))return
    e.preventDefault()
    az+=e.key==='ArrowLeft'?.18:-.18
    draw()
  }
  node.replaceChildren(canvas)
  const observer=new ResizeObserver(draw)
  observer.observe(node)
  draw()
  return ()=>{observer.disconnect();model.dispose();sun.shadow.dispose();renderer.dispose();canvas.remove()}
}
