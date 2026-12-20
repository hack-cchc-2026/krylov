import {OrthographicCamera,Vector3,MathUtils} from 'three'
import {planView} from './plan-view.js'

// La planta comparte las coordenadas del suelo con la escena. Se mantiene
// su encuadre al alternar vistas para poder volver al mismo detalle.
export function planCamera(stage,state,index,reserve,positions,photoIndex) {
  const plan=state.unit?.geometry
  const w=plan?.width ?? 7.8,d=plan?.depth ?? 5.8
  const camera=new OrthographicCamera(-1,1,1,-1,.01,50)
  camera.up.set(0,0,-1)
  const layer=planView(stage,state,index,reserve,positions,photoIndex)
  let scale=1,x=0,z=0
  function project(t,valid,width,height) {
    // Dejar visibles la barra superior y las herramientas también en móvil.
    const top=height<526?62:width<761?121:104
    const bottom=height<526?129:width<526?191:218
    const visible=Math.max(height-top-bottom,height*.36)
    scale=Math.min((width-36)/(w+.35),visible/(d+.35))
    const half=width/(2*scale),vertical=height/(2*scale)
    Object.assign(camera,{left:-half,right:half,top:vertical,bottom:-vertical})
    const center=z+(bottom-top)/(2*scale*camera.zoom)
    camera.position.set(x,20,center)
    camera.lookAt(x,0,center)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    layer.update(t,valid,camera,width,height)
  }
  function pan(dx,dy) {
    const ratio=scale*camera.zoom
    x=MathUtils.clamp(x-dx/ratio,-w,w)
    z=MathUtils.clamp(z-dy/ratio,-d,d)
  }
  function zoom(factor,p) {
    const next=MathUtils.clamp(camera.zoom/factor,.65,7)
    if(p) {
      const r=stage.getBoundingClientRect()
      const hit=new Vector3(2*(p.x-r.left)/r.width-1,1-2*(p.y-r.top)/r.height,0).unproject(camera)
      const fraction=1-camera.zoom/next
      x+=(hit.x-x)*fraction
      z+=(hit.z-z)*fraction
    }
    camera.zoom=next
  }
  function focus(t,changedRoom) {
    // El selector mantiene la escala de la planta y solo sigue a la pieza
    // si se estaba viendo un detalle. Centrar mueble sí acerca la cámara.
    if(changedRoom && camera.zoom<=1) {
      x=z=0
      return
    }
    x=t.x
    z=t.z
    if(!changedRoom)camera.zoom=MathUtils.clamp(Math.min(w,d)*30/Math.max(t.width,t.depth),1.4,4)
  }
  return {...layer,project,pan,zoom,focus,camera}
}
