import { T } from './mesh-runtime.js'

// Vista inferior ortográfica de los triángulos ya escalados al SKU. La primera
// superficie por encima de cada punto define su distancia al suelo. Guardamos
// el resultado por modelo, sin recalcular al mover la cámara o girar el mueble.
function underside(meshes, span, depth, width, height) {
  const profile = new Float32Array(width*height).fill(2)
  const px=width/span, pz=height/depth
  for(const {geometry} of meshes){
    const xyz=geometry.attributes.position.array
    const ids=geometry.index?.array
    const count=ids?.length ?? xyz.length/3
    for(let i=0; i<count; i+=3){
      const a=3*(ids?ids[i]:i), b=3*(ids?ids[i+1]:i+1), c=3*(ids?ids[i+2]:i+2)
      const h=xyz[a+1]
      if(Math.min(h,xyz[b+1],xyz[c+1])>.84)continue
      const x=xyz[a]*px+(width-1)*.5, z=(height-1)*.5-xyz[a+2]*pz
      const u=(xyz[b]-xyz[a])*px, v=(xyz[a+2]-xyz[b+2])*pz
      const s=(xyz[c]-xyz[a])*px, t=(xyz[a+2]-xyz[c+2])*pz
      const det=u*t-s*v
      if(Math.abs(det)<.00001)continue
      const x0=Math.max(0,Math.ceil(x+Math.min(0,u,s)))
      const x1=Math.min(width-1,Math.floor(x+Math.max(0,u,s)))
      const z0=Math.max(0,Math.ceil(z+Math.min(0,v,t)))
      const z1=Math.min(height-1,Math.floor(z+Math.max(0,v,t)))
      for(let j=z0;j<=z1;j++) for(let k=x0;k<=x1;k++){
        const p=((k-x)*t-(j-z)*s)/det
        const q=((j-z)*u-(k-x)*v)/det
        if(p<-.00001 || q<-.00001 || p+q>1.00001)continue
        const index=j*width+k
        profile[index]=Math.min(profile[index],h+p*(xyz[b+1]-h)+q*(xyz[c+1]-h))
      }
    }
  }
  return profile
}

// Promedio separable de radio constante. Dos pasadas forman un núcleo
// triangular que suaviza el contorno sin perder el apoyo de una pata fina.
function blur(input,temp,w,h,r) {
  const scale=1/(2*r+1)
  for(let i=0; i<w*h; i+=w){
    let sum=0
    for(let x=0;x<r;x++)sum+=input[i+x]
    for(let x=0;x<w;x++){
      if(x+r<w)sum+=input[i+x+r]
      if(x>r)sum-=input[i+x-r-1]
      temp[i+x]=sum*scale
    }
  }
  for(let x=0;x<w;x++){
    let sum=0
    for(let y=0;y<r;y++)sum+=temp[y*w+x]
    for(let y=0;y<h;y++){
      if(y+r<h)sum+=temp[(y+r)*w+x]
      if(y>r)sum-=temp[(y-r-1)*w+x]
      input[y*w+x]=sum*scale
    }
  }
}

const shadows = new Map()
export function contactMaterial(key,{data,width,height}){
  if (!shadows.has(key)) {
    const map=new T.DataTexture(data,width,height)
    map.generateMipmaps=true
    map.minFilter=T.LinearMipmapLinearFilter
    map.magFilter=T.LinearFilter
    map.anisotropy=4
    map.needsUpdate=true
    const mat=new T.MeshBasicMaterial({color:0x180e06,map,transparent:true,depthWrite:false})
    mat.name='contact'
    shadows.set(key,mat)
  }
  return shadows.get(key)
}

export function footprint(w,d,key,meshes,level=.002){
  const span=w+.65, depth=d+.65
  if(!shadows.has(key)){
    const density=Math.min(125,256/Math.max(span,depth))
    const width=Math.ceil(span*density), height=Math.ceil(depth*density)
    const distance=underside(meshes,span,depth,width,height)
    const n=distance.length, alpha=new Float32Array(n)
    const mask=new Float32Array(n), temp=new Float32Array(n)
    // Conos de visibilidad en cuatro escalas. Los tableros altos producen
    // una penumbra extendida. El apoyo contra el suelo la concentra.
    for (const [radius,range,strength] of [[.18,.84,.216],[.076,.29,.31],[.033,.105,.36],[.009,.032,.64]]) {
      for(let i=0;i<n;i++)mask[i]=Math.max(0,1-distance[i]/range)
      const r=Math.max(1,Math.round(radius*density))
      blur(mask,temp,width,height,r)
      blur(mask,temp,width,height,r)
      for(let i=0;i<n;i++)alpha[i]+=mask[i]*strength
    }
    const data=new Uint8Array(n*4).fill(255)
    for(let i=0;i<n;i++){
      data[i*4+3]=Math.min(239,alpha[i]*255)
    }
    contactMaterial(key,{data,width,height})
  }
  const plane=new T.Mesh(new T.PlaneGeometry(span,depth),shadows.get(key))
  plane.rotation.x=-Math.PI/2
  plane.position.y=level
  return plane
}
