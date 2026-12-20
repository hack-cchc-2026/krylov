import * as T from 'three'
import {buildArchitecture,structureMaps} from './plan-architecture.js'

await Promise.all(structureMaps)

function createRenderer(){
  const renderer=new T.WebGLRenderer({antialias:true,alpha:true})
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFSoftShadowMap
  return renderer
}

// La maqueta del editor y las vistas de biblioteca comparten luces y cámara.
function stage(renderer,plan,model,resolution) {
  const scene=new T.Scene()
  const camera=new T.OrthographicCamera(-1,1,1,-1,.01,800)
  const sun=new T.DirectionalLight(0xffebcd,3.45)
  const size=Math.hypot(plan.width,plan.depth)/2+1
  sun.position.set(-1.1,1.65,1.1).multiplyScalar(size)
  sun.castShadow=true
  Object.assign(sun.shadow.camera,{left:-size,right:size,top:size,bottom:-size,far:size*5})
  sun.shadow.mapSize.set(resolution,resolution)
  sun.shadow.normalBias=.008
  scene.add(model.group,sun,new T.HemisphereLight(0xfff8eb,0xffdabc,1.82))
  function draw(az,el,w,h){
    const s=Math.abs(Math.sin(az)),c=Math.abs(Math.cos(az))
    const span=(plan.width*s+plan.depth*c)*Math.sin(el)+plan.height*Math.cos(el)
    const width=plan.width*c+plan.depth*s
    if(!w || !h) {
      const scale=820/Math.max(width,span)
      w=Math.ceil(width*scale)
      h=Math.ceil(span*scale)
    }
    renderer.setSize(w,h,false)
    const range=Math.max(span,width*h/w)*.568
    Object.assign(camera,{left:-range*w/h,right:range*w/h,top:range,bottom:-range})
    camera.position.set(Math.sin(az)*Math.cos(el),Math.sin(el),Math.cos(az)*Math.cos(el)).multiplyScalar(3*size)
    camera.lookAt(0,plan.height*.36,0)
    camera.updateProjectionMatrix()
    model.update(camera,false)
    renderer.render(scene,camera)
  }
  return {draw,dispose(){sun.shadow.dispose();model.dispose()}}
}

// Se comparte un solo contexto WebGL. En cada tarjeta queda solo el fotograma
// de su modelo, incluso si al filtrar la lista se vuelven a montar las tarjetas.
let shared
export function previewImage(plan,model) {
  const renderer=shared??=createRenderer()
  const view=stage(renderer,plan,model,1024)
  try {
    view.draw(model.angle??2.76,.85)
    // Un contexto perdido puede producir un fotograma transparente sin lanzar un error.
    if(renderer.getContext().isContextLost())throw new Error('Se interrumpió la vista 3D.')
    const canvas=renderer.domElement.cloneNode()
    canvas.getContext('2d').drawImage(renderer.domElement,0,0)
    return canvas
  } finally { view.dispose() }
}

// Maqueta de revisión. La luz rasante hace legibles los espesores y los vanos.
export function previewModel(node,plan,model) {
  const renderer=createRenderer()
  const canvas=renderer.domElement
  canvas.setAttribute('aria-label','Maqueta de los muros detectados. Arrastra para girar.')
  canvas.tabIndex=0
  renderer.setPixelRatio(Math.min(2.4, Math.max(1.6,devicePixelRatio)))
  const view=stage(renderer,plan,model??buildArchitecture(T,plan,{preview:true}),2048)
  let az=model?.angle??2.66,el=.83,start
  function draw(){
    if(node.clientWidth && node.clientHeight)view.draw(az,el,node.clientWidth,node.clientHeight)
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
  const observer=new ResizeObserver(draw)
  const fallback=[...node.childNodes]
  function lost(){node.replaceChildren(...fallback)}
  function restored(){
    if(!node.isConnected)return
    draw()
    node.replaceChildren(canvas)
  }
  function dispose(){
    canvas.removeEventListener('webglcontextlost',lost)
    canvas.removeEventListener('webglcontextrestored',restored)
    observer.disconnect()
    view.dispose()
    renderer.dispose()
    canvas.remove()
  }
  try {
    draw()
    if(renderer.getContext().isContextLost())throw new Error('Se interrumpió la vista 3D.')
  } catch(error) {dispose();throw error}
  canvas.addEventListener('webglcontextlost',lost)
  canvas.addEventListener('webglcontextrestored',restored)
  node.replaceChildren(canvas)
  observer.observe(node)
  return dispose
}
