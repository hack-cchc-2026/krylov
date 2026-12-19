import * as T from 'three'
import {floorShape} from './plan-architecture.js'

// Aproximación de la luz difusa del cielo. El campo depende únicamente de la
// planta y se calcula una vez. En cada punto se integra la parte visible de
// los ventanales, descontando los muros y puertas entre el punto y el vidrio.
export function apertures(plan){
  const {spans,edges}=floorShape(plan)
  const windows=spans.filter(e=>e.out && e.b-e.a>1.1)
  if(!windows.length)return null
  const barriers=edges.concat(spans.filter(e=>e.out && e.b-e.a<=1.1))
  const sources=[]
  const orientation=[0,0,0,0]
  const stride=Math.max(.34,windows.reduce((s,e)=>s+e.b-e.a,0)/56)
  for(const {out,alongZ,d,a,b} of windows){
    const count=Math.ceil((b-a)/stride),du=(b-a)/count
    orientation[(alongZ?0:2)+(out>0?1:0)]+=b-a
    for(let k=0;k<count;k++){
      const u=a+du*(k+.5)
      sources.push({x:alongZ?d:u,z:alongZ?u:d,du,alongZ,out})
    }
  }
  // Ángulo de tarde orientado hacia las fachadas de mayor apertura.
  // Es una puesta en escena. No se conoce el norte de la planta subida.
  const [left,right,back,front]=orientation
  const signX=right>=left?1:-1,signZ=front>=back?1:-1
  const across=Math.max(left,right)>Math.max(front,back)
  const sun=new T.Vector3(signX*(across?1:.43),.47,signZ*(across?.43:1))
  // Limitar las intersecciones incluso en plantas muy segmentadas.
  const scale=Math.min(14,Math.sqrt(2.4e7/(sources.length*barriers.length*plan.width*plan.depth)))
  const w=Math.ceil(plan.width*scale),h=Math.ceil(plan.depth*scale)
  const data=new Uint8ClampedArray(w*h*4)
  for(let i=0;i<w*h;i++){
    const x=((i%w+.5)/w-.5)*plan.width,z=((Math.floor(i/w)+.5)/h-.5)*plan.depth
    let dx=0,dz=0,sky=0
    source: for(const sample of sources){
      const a=sample.x-x,b=sample.z-z
      const extent=sample.out*(sample.alongZ?a:b)
      if(extent<=0)continue
      const range=a*a+b*b
      if(range>96)continue
      for(let j=0;j<barriers.length;j++){
        const edge=barriers[j]
        const t=edge.alongZ?(edge.d-x)/a:(edge.d-z)/b
        if(t<=0 || t>=1)continue
        const u=edge.alongZ?z+t*b:x+t*a
        if(u>edge.a && u<edge.b)continue source
      }
      const inv=1/Math.sqrt(range+.18)
      const flux=sample.du*(.28+.72*extent*inv)/(1.18+.48*range)
      sky+=flux
      dx+=flux*a*inv
      dz+=flux*b*inv
    }
    data[i*4]=128+127*dx/(sky+.24)
    data[i*4+1]=128+127*dz/(sky+.24)
    data[i*4+2]=255*(1-Math.exp(-sky*.86))
    data[i*4+3]=255
  }
  const texture=new T.DataTexture(new Uint8Array(data.buffer),w,h)
  texture.magFilter=texture.minFilter=T.LinearFilter
  texture.needsUpdate=true
  return {texture,sun}
}
