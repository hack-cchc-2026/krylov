import { maps } from './envelope.js'
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js'

// Cada tramo se expresa sobre un eje local. La distancia al eje siempre es
// ortogonal, de modo que se conservan los espesores que devuelve el trazado.
function segment(w) {
  const alongZ = Math.abs(w.z1-w.z2)>Math.abs(w.x1-w.x2)
  const [a,b,d] = alongZ ? [w.z1,w.z2,(w.x1+w.x2)/2] : [w.x1,w.x2,(w.z1+w.z2)/2]
  const t = Number.isFinite(w.thickness) ? Math.min(.55,Math.max(.03,w.thickness)) : .12
  return {a:Math.min(a,b), b:Math.max(a,b), d, t, alongZ}
}

function bounds({alongZ,a,b,d,t}) {
  return alongZ ? [d-t/2,a,d+t/2,b] : [a,d-t/2,b,d+t/2]
}

// Un vano es el espacio libre entre dos tramos colineales consecutivos.
// Sólo se cierra para encontrar el perímetro, nunca con un muro sólido.
function openings(edges) {
  const spans=[]
  for(const edge of edges) {
    const {d,t,b,alongZ}=edge
    const right=edges.filter(e=>e!==edge && e.alongZ===alongZ &&
      Math.abs(e.d-d)<Math.min(t,e.t)*.64 && e.a>b+.005 && e.a-b<6)
      .sort((u,v)=>u.a-v.a)[0]
    if(!right) continue
    if(edges.some(e=>e.alongZ===alongZ && Math.abs(e.d-d)<t*.5 && e.a<=b && e.b>b+.01))continue
    // Cuando los dos extremos giran en la misma dirección se trata de
    // un entrante de la fachada. No atravesar el patio con un ventanal.
    const turns=(u,key)=>edges.some(e=>e.alongZ!==alongZ &&
      Math.abs(e[key]-d)<t*.62 && Math.abs(e.d-u)<e.t*.62)
    if(['a','b'].some(key=>turns(b,key) && turns(right.a,key)))continue
    spans.push({a:b,b:right.a,d:(d+right.d)/2,t:Math.min(t,right.t),alongZ})
  }
  return spans
}
const unique=values=>[...new Set(values.map(x=>Math.round(x*1e4)/1e4))].sort((a,b)=>a-b)
function interval(points,val) {
  let lo=0,hi=points.length
  while(lo<hi) {
    const m=(lo+hi)>>1
    if(val<points[m])hi=m
    else lo=m+1
  }
  return lo-1
}

// Descomposición exacta en franjas sobre los bordes de cada pared. Una
// inundación desde el exterior elimina los entrantes en las plantas en L.
// Cerrar pequeñas juntas en la máscara evita fugas sin modificar los muros.
export function floorShape(plan) {
  const edges=plan.walls.map(segment).filter(e=>e.b-e.a>.01)
  const spans=openings(edges)
  const boxes=edges.concat(spans).map(e=>{
    const pad=e.t*.5
    return bounds({...e,a:e.a-pad,b:e.b+pad})
  })
  const minX=Math.min(...boxes.map(b=>b[0])),maxX=Math.max(...boxes.map(b=>b[2]))
  const minZ=Math.min(...boxes.map(b=>b[1])),maxZ=Math.max(...boxes.map(b=>b[3]))
  const xs=unique([minX-.1,...boxes.flatMap(b=>[b[0],b[2]]),maxX+.1])
  const zs=unique([minZ-.1,...boxes.flatMap(b=>[b[1],b[3]]),maxZ+.1])
  const w=xs.length-1,h=zs.length-1
  const cells=new Uint8Array(w*h)
  const index=(s,t)=>interval(s,t+.00005)
  for(const [x,z,X,Z] of boxes){
    const a=index(xs,x),b=index(xs,X),end=index(zs,Z)
    for(let j=index(zs,z);j<end;j++) cells.fill(1,w*j+a,w*j+b)
  }
  const queue=[0]
  cells[0]=2
  function visit(i){
    if(cells[i]===0){cells[i]=2;queue.push(i)}
  }
  for(let k=0;k<queue.length;k++){
    const i=queue[k]
    if(i%w>0)visit(i-1)
    if(i%w<w-1)visit(i+1)
    visit(i-w)
    visit(i+w)
  }
  const at=(x,z)=>{
    const i=interval(xs,x),j=interval(zs,z)
    return i<0 || j<0 || i>=w || j>=h ? -1 : j*w+i
  }
  let inner=0
  for(let j=1;j<h-1;j++)for(let i=1;i<w-1;i++)
    if(!cells[j*w+i])inner+=(xs[i+1]-xs[i])*(zs[j+1]-zs[j])
  // Un perímetro abierto no permite inferir una silueta fiable.
  const fallback=inner<plan.width*plan.depth*.31
  const strips=[]
  if(fallback) {
    strips.push([Math.min(-plan.width/2,minX),Math.min(-plan.depth/2,minZ),
      Math.max(plan.width/2,maxX),Math.max(plan.depth/2,maxZ)])
  }else{
    let prev=new Map()
    for(let j=1;j<h-1;j++){
      const next=new Map()
      for(let i=1;i<w-1;){
        if(cells[j*w+i]===2){i++;continue}
        const a=i
        while(i<w-1 && cells[j*w+i]!==2)i++
        const key=a+','+i
        const slab=prev.get(key)||[xs[a],zs[j],xs[i],zs[j+1]]
        if(!prev.has(key))strips.push(slab)
        slab[3]=zs[j+1]
        next.set(key,slab)
      }
      prev=next
    }
  }
  const contains=(x,z)=>{
    if(fallback) {
      const [a,b,c,d]=strips[0]
      return x>=a && z>=b && x<=c && z<=d
    }
    const cell=at(x,z)
    return cell>=0 && cells[cell]!==2
  }
  for(const edge of [...edges,...spans]) {
    const {a,b,d,t,alongZ}=edge
    const c=(a+b)/2
    const test=sign=>alongZ?contains(d+sign*(t/2+.12),c):contains(c,d+sign*(t/2+.12))
    edge.out=Number(test(-1))-Number(test(1))
  }
  return {edges,spans,strips,contains,fallback}
}

// Una malla por acabado y tramo. Los detalles de un perfil comparten el
// mismo corte y no originan llamadas de dibujado por cada junta o bisel.
function geometry(T,parent) {
  const parts=new Map()
  function add(material){
    if(!parts.has(material))parts.set(material,{p:[],n:[],uv:[],rgb:[],index:[]})
    return parts.get(material)
  }
  function quad(mat,points,normal,uv,shade=[1,1,1,1]){
    const {p,n,rgb,index,uv:buf}=add(mat)
    const i=p.length/3
    for(let q=0;q<4;q++){
      const v=shade[q]
      p.push(...points[q])
      n.push(...normal)
      rgb.push(v,v,v)
    }
    buf.push(...uv)
    index.push(i,i+1,i+2,i,i+2,i+3)
  }
  function box(mat,x,y,z,width,height,depth,tint=1,openTop=false) {
    const a=x-width/2,b=x+width/2,c=z-depth/2,d=z+depth/2
    const low=y-height/2,high=y+height/2
    const shading=[tint,tint,tint,tint]
    for(const [x0,z0,x1,z1,nx,nz] of [[a,d,b,d,0,1],[b,d,b,c,1,0],[b,c,a,c,0,-1],[a,c,a,d,-1,0]]) {
      const u=(nx?depth:width)/2
      quad(mat,[[x0,low,z0],[x1,low,z1],[x1,high,z1],[x0,high,z0]],[nx,0,nz],
        [0,0,u,0,u,height/2,0,height/2],shading)
    }
    const uv=[0,0,width/2,0,width/2,depth/2,0,depth/2]
    if(!openTop)quad(mat,[[a,high,d],[b,high,d],[b,high,c],[a,high,c]],[0,1,0],uv,shading)
    quad(mat,[[a,low,c],[b,low,c],[b,low,d],[a,low,d]],[0,-1,0],uv,shading)
  }
  function finish(){
    for(const [material,{p,n,rgb,uv,index}] of parts){
      const geo=new T.BufferGeometry()
      geo.setAttribute('position',new T.Float32BufferAttribute(p,3))
      geo.setAttribute('normal',new T.Float32BufferAttribute(n,3))
      geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
      geo.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
      geo.setIndex(index)
      const m=new T.Mesh(geo,material)
      m.castShadow=Boolean(material.userData.cast)
      m.receiveShadow=true
      // Los volúmenes auxiliares no participan en la selección de muebles.
      if(!material.colorWrite)m.raycast=()=>{}
      parent.add(m)
    }
  }
  return {quad,box,finish}
}

// Fruncido y caída del lino en relación con el ancho real del vano.
function drape(T,parent,linen,height,width,side){
  const span=Math.min(.687,width*.235)
  const folds=Math.max(2,Math.round(span/.123))
  for(const right of [0,1]){
    const panel=new T.PlaneGeometry(1,1,88,42)
    const {position,uv}=panel.attributes
    const colors=[]
    for(let i=0;i<uv.count;i++){
      const u=uv.getX(i),v=uv.getY(i),t=right?1-u:u
      const gather=Math.exp(18*(v-1))
      const a=t*Math.PI*2*folds+.61*Math.sin(t*17+v*3+right)
        +.26*Math.cos(t*21-v*6)+(1-v)*.58*Math.sin(v*5+right+t*5)+.21*Math.cos(t*37-v*2)
      const wave=Math.cos(a)+.16*Math.sin(2*a+v)
      const pleat=wave*(.028+.012*(1-v))
      const flutter=.009*Math.cos(a*2-v*5)+.006*Math.sin(v*7+t*26)
      const x=(t-.17)*(span-.064*v)+.008*Math.sin(a+v*4)+.022*Math.sin(v*5+right+t*6)
      position.setXYZ(i,right?width-x:x,.018+(height-.056)*v+.008*wave,side+pleat+flutter)
      const border=(u<.014 || u>.985 || v<.037 || v>.96) ? .63 : 1
      const depth=1.39+.81*Math.sin(a+.74)+.21*Math.cos(2*a+.85)+flutter*8
      const light=depth*(.60+t*.83)*(1-gather*.56)*border*(1-.29*Math.exp(-14*v))
        *(1+.59*gather*Math.cos(a*2.1+5*v))
      const sheer=(.052+.52*t**4)*border*(.38+.62*Math.abs(Math.cos(a)))
      colors.push(light,light*.83,light*.637,1-sheer)
      uv.setXY(i,t*span*2.64,v*height*2.64)
    }
    panel.setAttribute('color',new T.Float32BufferAttribute(colors,4))
    panel.computeVertexNormals()
    const mesh=new T.Mesh(panel,linen)
    mesh.renderOrder=1
    parent.add(mesh)
  }
}

function mullions(length){
  const count=Math.ceil(length/1.16)
  return Array.from({length:count+1},(_,i)=>.019+i*(length-.038)/count)
}

function wall(T,materials,shape,height,edge,opening) {
  const {a,b,d,t,alongZ,out}=edge
  const length=b-a
  const group=new T.Group()
  const {box,quad,finish}=geometry(T,group)
  group.rotation.y=alongZ?-Math.PI/2:0
  group.position.set(alongZ?d:a,0,alongZ?a:d)
  const {plaster,trim,bronze,oak,glass}=materials
  const middle=length/2
  if(!opening) {
    const stops=[0,.085,.24,1,height-.16,height]
    const ambient=[.29,.63,.845,1,.99,.93]
    const left=-t/2,right=t/2
    // Color en vértices según la proximidad a paredes contiguas y piso.
    const corners=shape.edges.filter(e=>e.alongZ!==alongZ &&
      e.a-t<d && e.b+t>d && e.d>a-t && e.d<b+t)
    const us=unique([0,length,...corners.flatMap(e=>[-.47,-.15,-.04,0,.04,.15,.47]
      .map(dx=>dx+e.d-a).filter(u=>u>0 && u<length))])
    for(const sign of [-1,1]) {
      const side=t/2*sign
      const weights=us.map(u=>corners.reduce((v,e)=>{
        const s=sign*(alongZ?-1:1)
        if(s===1?e.b<=d+t/2:e.a>=d-t/2)return v
        return Math.min(v,1-.52*Math.exp(-Math.max(0,Math.abs(u+a-e.d)-e.t/2)*7))
      },1))
      for(let i=0;i<us.length-1;i++){
        const j=sign===1?i:i+1,k=sign===1?i+1:i
        const x=us[j],X=us[k]
        for(let r=0;r<stops.length-1;r++) {
          const y=stops[r],Y=stops[r+1]
          const shade=(u,v)=>weights[u]*ambient[v]
          quad(plaster,[[x,y,side],[X,y,side],[X,Y,side],[x,Y,side]],[0,0,sign],
            [(x+a)/2,y/2,(X+a)/2,y/2,(X+a)/2,Y/2,(x+a)/2,Y/2],
            [shade(j,r),shade(k,r),shade(k,r+1),shade(j,r+1)])
        }
      }
      const x=sign===1?length:0
      const z=sign*right,Z=sign*left
      quad(plaster,[[x,0,z],[x,0,Z],[x,height,Z],[x,height,z]],[sign,0,0],
        [0,0,t/2,0,t/2,height/2,0,height/2],[.49,.49,.86,.86])
      if(out===sign*(alongZ?-1:1))continue
      box(trim,middle,.048,side+sign*.007,length,.088,.014,.92)
      box(trim,middle,.091,side+sign*.005,length,.006,.011)
      box(trim,middle,.004,side+sign*.005,length,.008,.012,.34)
    }
    // Un canto de corte continuo y mate resalta los espesores en planta.
    box(trim,middle,height+.002,0,length,.012,t+.002,.50)
  }else if(out && length>1.1) {
    for(const y of [.026,height-.026]){
      box(bronze,middle,y,0,length,.052,.089)
      box(bronze,middle,y+.012,0,length,.015,.099,1.28)
    }
    const sign=-out*(alongZ?-1:1),side=sign*(t/2+.097)
    const posts=mullions(length)
    const rail=-sign*(t/2+.143)
    // Corredera, picaporte y protección exterior a ras de fachada. La
    // protección no añade una terraza ni superficie utilizable a la unidad.
    for(const [i,x] of posts.entries()){
      box(bronze,x,height/2,0,.038,height-.098,.073)
      box(bronze,x,height/2,0,.013,height-.098,.077,.6)
      box(bronze,x-.016,height/2,sign*.038,.006,height-.098,.004,1.73)
      if(i>0 && i<posts.length-1 && i%2){
        box(bronze,x,1.018,sign*.051,.023,.204,.025,1.3)
        for(const y of [.951,1.085])box(bronze,x,y,sign*.071,.013,.013,.046,1.64)
        box(bronze,x,1.018,sign*.097,.015,.147,.013)
      }
      box(bronze,x,.504,rail,.017,1.031,.022,1.14)
      if(i===0 || i===posts.length-1)
        box(bronze,x,1.019,rail/2,.022,.027,Math.abs(rail))
    }
    box(bronze,middle,1.019,rail,length,.022,.035,1.5)
    box(bronze,middle,1.03,rail,length,.003,.029,2.74)
    box(bronze,middle,.039,rail,length,.039,.048,.91)
    box(glass,middle,height/2,0,length-.055,height-.07,.006)
    box(glass,middle,.533,rail,length-.05,.947,.008)
    box(bronze,middle,.017,rail/2,length,.015,Math.abs(rail))
    box(bronze,middle,.025,sign*.052,length,.021,.026,1.72)
    box(bronze,middle,.037,sign*.046,length,.005,.007,2.81)
    box(trim,middle,height-.019,side,length+.14,.039,.083)
    box(bronze,middle,height-.037,side,length+.13,.003,.012)
    drape(T,group,materials.linen,height,length,side)
  }else{
    // Se perfila el espacio de paso sin colocar una hoja en el recorrido.
    for(const x of [.013,length-.013]) {
      box(oak,x,height/2,0,.026,height,t+.02)
      for(const s of [-1,1])box(oak,x,height/2,s*(t/2+.015),.055,height,.014,.9)
    }
    box(oak,middle,height-.024,0,length,.048,t+.05)
    if(out){
      box(bronze,middle,height/2,0,length-.05,height-.025,.042,.49)
      box(oak,middle,height/2,0,length-.065,height-.039,.048,.88)
      for(const sign of [-1,1]){
        box(bronze,length-.117,1.012,sign*.028,.043,.171,.01)
        box(bronze,length-.117,1.052,sign*.046,.019,.019,.033)
        box(bronze,length-.17,1.052,sign*.065,.131,.019,.012,1.45)
      }
    }
  }
  finish()
  return group
}

// La sombra exterior y la oclusión de los encuentros se evalúan una vez en
// coordenadas de planta. Son independientes de la vista y de la textura.
function attenuation(T,rects,extent,exterior) {
  const size=exterior?384:768
  const channels=new Uint8Array(size*size*4)
  if(!exterior)channels.fill(255)
  const toUV=coord=>(coord/extent+.5)*size-.5
  const toMetres=i=>((i+.5)/size-.5)*extent
  const margin=exterior?1.3:.57
  for(const [x,z,X,Z] of rects) {
    const i0=Math.max(0,Math.floor(toUV(x-margin))),j0=Math.max(0,Math.floor(toUV(z-margin)))
    const i1=Math.min(size,Math.ceil(toUV(X+margin))),j1=Math.min(size,Math.ceil(toUV(Z+margin)))
    for(let j=j0;j<j1;j++) {
      const v=toMetres(j),dz=Math.max(z-v,v-Z,0)
      for(let i=i0;i<i1;i++){
        const u=toMetres(i),dx=Math.max(x-u,u-X,0)
        const dd=dx*dx+dz*dz
        const p=(j*size+i)*4
        if(exterior) {
          channels[p+3]=Math.max(channels[p+3],Math.round(135*Math.exp(-dd*46)+58*Math.exp(-dd*3)))
        }else{
          const dist=Math.sqrt(dd)
          channels[p]*=1-.55*Math.exp(-dist*24)-.25*Math.exp(-dist*5)
        }
      }
    }
  }
  const map=new T.DataTexture(channels,size,size)
  map.minFilter=T.LinearMipmapLinearFilter
  map.magFilter=T.LinearFilter
  map.generateMipmaps=true
  map.needsUpdate=true
  return map
}

function surface(T,shape,mat,extent,height=null){
  const positions=[],uv=[],occlusion=[],indexes=[]
  const face=height===null?1:-1
  for(const [a,b,c,d] of shape.strips){
    const i=positions.length/3
    for(const [x,z] of [[a,b],[a,d],[c,d],[c,b]]) {
      positions.push(x,height??0,z)
      uv.push(z/2.04,x/2.04)
      occlusion.push(x/extent+.5,z/extent+.5)
    }
    indexes.push(...(face>0?[i,i+1,i+2,i,i+2,i+3]:[i,i+2,i+1,i,i+3,i+2]))
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  geo.setAttribute('uv1',new T.Float32BufferAttribute(occlusion,2))
  geo.setIndex(indexes)
  geo.computeVertexNormals()
  const mesh=new T.Mesh(geo,mat)
  mesh.receiveShadow=face>0
  return mesh
}

function sky(T) {
  const dome=new T.SphereGeometry(34,128,56)
  const {position,uv}=dome.attributes
  for(let i=0;i<position.count;i++){
    const angle=uv.getX(i)
    const elevation=(uv.getY(i)-.5)*Math.PI
    const latitude=.494*Math.tanh(1.93*elevation)
    // Dos fachadas especulares mantienen la continuidad de la panorámica.
    uv.setXY(i,1-Math.abs(angle*2-1),.50+latitude)
  }
  const valley=new T.MeshBasicMaterial({
    map:maps.andes,color:new T.Color(2.64,2.72,2.97),side:T.BackSide,
  })
  // La exposición se mide dentro. En el exterior se conservan las luces
  // de montaña, se atenúa el verde y se funde el cielo hasta el cenit.
  valley.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      vec3 hills=texture2D(map,vMapUv).rgb;
      float value=dot(hills,vec3(.3,.55,.15));
      vec3 haze=mix(vec3(.034,.036,.039),vec3(.051,.062,.081),smoothstep(.26,.62,vMapUv.y));
      vec3 c=mix(vec3(value),hills,.76)+haze;
      diffuseColor.rgb*=mix(c,vec3(.36,.57,.84),smoothstep(.852,.987,vMapUv.y));
    `)
  }
  const mesh=new T.Mesh(dome,valley)
  // Los empalmes de la panorámica caen en las esquinas, lejos de los
  // ejes de los principales ventanales.
  mesh.userData.horizon=true
  mesh.rotation.y=Math.PI/4
  mesh.position.y=2.67
  return mesh
}

export function wallRise(T,edge,camera,interior,height) {
  if(interior)return 1
  const {x,y,z}=camera.position
  const {out,alongZ}=edge
  const view=(alongZ?x:z)/Math.max(.01,Math.hypot(x,z))
  const target=out ? .063+.937*(1-T.MathUtils.smoothstep(view*out,-.28,.17)) :
    .21+.22*(1-Math.abs(view))
  return 1-(1-target)*T.MathUtils.smoothstep(y,height+.18,height+2.35)
}

export function buildArchitecture(T,plan) {
  const shape=floorShape(plan)
  const height=plan.height || 2.55
  const group=new T.Group()
  const extent=Math.max(plan.width,plan.depth)+3
  const material=(color,params={},cast=false)=>{
    const m=new T.MeshStandardMaterial({vertexColors:true,color,roughness:.76,...params})
    m.userData.cast=cast
    return m
  }
  const relief={map:maps.plaster,normalMap:maps['plaster-normal'],normalScale:new T.Vector2(.29,.29)}
  const ao=attenuation(T,shape.edges.map(bounds),extent,false)
  ao.channel=1
  const veil=new T.MeshBasicMaterial({map:maps.plaster,vertexColors:true,transparent:true,
    side:T.DoubleSide,depthWrite:false,forceSinglePass:true})
  // Fibra de lino. Las dos direcciones se filtran según el tamaño del píxel.
  veil.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      #include <map_fragment>
      vec2 weave=vMapUv*vec2(834.,1137.);
      float thread=dot(sin(weave),1.-smoothstep(vec2(.8),vec2(3.12),fwidth(weave)));
      diffuseColor.rgb*=1.+.07*thread;
    `)
  }
  const materials={
    plaster:material(0xfffcf7,relief,true),
    trim:material(0xf6ecdf,{roughness:.49},true),
    bronze:material(0x5d5046,{roughness:.44,metalness:.46},true),
    oak:material(0xeee0cf,{map:maps.oak,roughness:.58},true),
    linen:veil,
    glass:material(0xb3c4ce,{transparent:true,depthWrite:false,opacity:.071,roughness:.24}),
    boards:material(0xf1f3fa,{map:maps.wood,normalMap:maps['wood-normal'],normalScale:new T.Vector2(1.12,1.12),
      aoMap:ao,roughnessMap:maps['wood-rough'],roughness:.97,vertexColors:false}),
    ceiling:material(0xf8f6f4,{...relief,vertexColors:false,aoMap:ao,aoMapIntensity:.41,
      emissive:new T.Color(.13,.15,.185)}),
    stone:material(0xf6ede2,relief)
  }
  // La sección es sólo para la cámara. Un único volumen invisible proyecta
  // la sombra de la envolvente completa aunque se retire la fachada frontal.
  const mask=new T.MeshBasicMaterial({colorWrite:false,depthWrite:false})
  mask.userData.cast=true
  materials.mask=mask
  const floor=surface(T,shape,materials.boards,extent)
  const ceiling=surface(T,shape,materials.ceiling,extent,height)
  const horizon=sky(T)
  ceiling.visible=horizon.visible=false
  group.add(floor,ceiling,horizon)
  // El corte de maqueta retira la losa a la vista. Si hay ventanas la
  // losa todavía debe detener el sol directo en cada habitación.
  if(shape.spans.some(e=>e.out && e.b-e.a>1.1)){
    const roof=new T.Mesh(ceiling.geometry,mask)
    roof.castShadow=true
    roof.raycast=()=>{}
    group.add(roof)
  }
  const base=geometry(T,group)
  for(const [x,z,X,Z] of shape.strips){
    const cx=(x+X)/2,cz=(z+Z)/2
    base.box(materials.stone,cx,-.079,cz,X-x,.158,Z-z,1,true)
    base.box(materials.bronze,cx,-.175,cz,X-x,.035,Z-z,.67,true)
  }
  for(const e of [...shape.edges,...shape.spans]){
    if(!e.out && shape.spans.includes(e))continue
    // Los tabiques interiores siguen tapando luz al abatir la maqueta.
    const length=e.b-e.a
    const block=(m,u,y,w,h,t)=>{
      if(e.alongZ)base.box(m,e.d,y,e.a+u,t,h,w)
      else base.box(m,e.a+u,y,e.d,w,h,t)
    }
    if(!shape.spans.includes(e) || length<=1.1){
      block(mask,length/2,height/2,length,height,e.t)
    }else{
      block(materials.bronze,length/2,.012,length,.024,.092)
      block(mask,length/2,height-.026,length,.052,.089)
      for(const u of mullions(length))block(mask,u,height/2,.038,height,.073)
    }
  }
  base.finish()
  const halo=attenuation(T,shape.strips,extent,true)
  const shadow=new T.Mesh(new T.PlaneGeometry(extent,extent),
    new T.MeshBasicMaterial({map:halo,opacity:.67,depthWrite:false,transparent:true,forceSinglePass:true}))
  shadow.rotation.x=-Math.PI/2
  shadow.scale.y=-1
  shadow.material.side=T.DoubleSide
  shadow.position.set(.06,-.195,-.02)
  group.add(shadow)
  const layers=[]
  function dress(edge,opening=false) {
    const body=wall(T,materials,shape,height,edge,opening)
    if(edge.out)body.children.forEach(m=>{m.castShadow=false})
    group.add(body)
    layers.push({edge,body,opening})
  }
  for(const edge of shape.edges)dress(edge)
  for(const edge of shape.spans)if(edge.b-edge.a>.54)dress(edge,true)
  function update(camera,interior=false) {
    const {x,z}=camera.position
    ceiling.visible=horizon.visible=Boolean(interior)
    horizon.position.set(x,2.67,z)
    shadow.visible=!interior
    for(const {body,edge,opening} of layers){
      const {out}=edge
      const rise=wallRise(T,edge,camera,interior,height)
      // Los marcos se pliegan hasta el umbral antes de salir del recorrido.
      const scale=opening ? T.MathUtils.smoothstep(rise,out ? .063 : .43,1) : rise
      body.scale.y=Math.max(.001,scale)
      body.visible=scale>.007
    }
  }
  function dispose(){
    group.traverse(m=>m.geometry?.dispose())
    for(const m of [...Object.values(materials),horizon.material,shadow.material])m.dispose()
    halo.dispose()
    ao.dispose()
    group.removeFromParent()
  }
  return {group,update,dispose,contains:shape.contains}
}

// La reserva de cocina en layout.js asegura una luz de 1,52 m entre equipos.
// Cuando sólo cabe la pareja compacta, queda libre el muro original.
export function kitchenSite(placements) {
  const washer=placements?.find(p=>p.kind==='washer')
  const fridge=placements?.find(p=>p.kind==='fridge')
  if(!washer || !fridge)return null
  const dx=fridge.x-washer.x,dz=fridge.z-washer.z
  if(Math.abs(Math.hypot(dx,dz)-2.13)>.002)return null
  const angle=washer.angle===undefined?Math.atan2(-dz,dx):washer.angle*Math.PI/180
  return {angle,x:washer.x+.94*Math.cos(angle),z:washer.z-.94*Math.sin(angle)}
}

export function builtInKitchen(T,placements) {
  const kitchen=new T.Group()
  const site=kitchenSite(placements)
  if(!site)return kitchen
  const {x,z,angle}=site
  kitchen.rotation.y=angle
  kitchen.position.set(x,0,z)
  const lower=geometry(T,kitchen)
  let {box}=lower
  function finishMaterial(color,roughness,extra={}) {
    const m=new T.MeshStandardMaterial({color,roughness,vertexColors:true,...extra})
    m.userData.cast=true
    return m
  }
  const oak=finishMaterial(0xeadfcf,.49,{
    map:maps.oak,normalMap:maps['oak-normal'],normalScale:new T.Vector2(.24,.24)})
  const lacquer=finishMaterial(0x889080,.36)
  const quartz=finishMaterial(0xfffafa,.37,{
    map:maps.plaster,normalMap:maps['plaster-normal'],normalScale:new T.Vector2(.10,.10)})
  const grout=finishMaterial(0x9d907f,.75)
  const tile=finishMaterial(0xf4ece3,.19,{emissive:0x834822,emissiveIntensity:.34})
  const brass=finishMaterial(0xd0af7c,.28,{metalness:.54})
  const graphite=finishMaterial(0x292b29,.28,{metalness:.24})
  const induction=finishMaterial(0x232324,.16,{metalness:.26})
  const steel=finishMaterial(0xa7a29a,.33,{metalness:.45})
  const light=new T.MeshBasicMaterial({color:new T.Color(3.6,2.6,1.41),vertexColors:true})
  // Un quiebre oscuro bajo los cajones distingue el retranqueo del zócalo.
  box(graphite,.125,.052,-.023,1.48,.104,.488)
  box(graphite,.125,.484,-.021,1.483,.759,.579)
  box(oak,.125,.484,-.302,1.483,.759,.038,.72)
  box(oak,.855,.43,-.01,.024,.86,.627)
  box(oak,-.605,.43,-.01,.024,.86,.627)
  box(oak,-1.288,.433,-.004,.024,.866,.653)
  for(const [x,w,start,end] of [[-.253,.684,.11,.845],[.119,.044,.11,.845],
    [.495,.697,.11,.425],[.495,.697,.425,.661],[.495,.697,.661,.845]]){
    const mid=(start+end)/2
    box(oak,x,mid,.291,w-.005,end-start-.006,.034,.88)
    box(oak,x,end-.004,.308,w-.006,.002,.001,1.39)
    box(oak,x,start+.004,.308,w-.006,.002,.001,.57)
    if(w>.1) {
      box(brass,x,end-.036,.327,.218,.009,.009,1.19)
      for(const s of [-1,1])box(brass,x+s*.094,end-.036,.318,.009,.009,.022)
    }
  }
  // Encimera de cuarzo con hueco pasante y cubeta bajo cubierta.
  const sx=-.251
  for(const [a,b,c,d] of [[-1.3,sx-.266,-.342,.341],[sx+.266,.865,-.342,.341],
    [sx-.266,sx+.266,-.342,-.146],[sx-.266,sx+.266,.224,.341]]){
    box(quartz,(a+b)/2,.884,(c+d)/2,b-a,.044,d-c)
  }
  box(quartz,-.2175,.884,.342,2.165,.044,.004)
  box(steel,sx,.687,.039,.546,.012,.382,.43)
  for(const s of [-1,1]){
    box(steel,sx+s*.272,.776,.039,.012,.171,.382,.62)
    box(steel,sx,.776,.039+s*.191,.535,.171,.012,.58)
  }
  function round(geo,mat,x,y,z){
    const m=new T.Mesh(geo,mat)
    m.position.set(x,y,z)
    m.castShadow=m.receiveShadow=true
    kitchen.add(m)
    return m
  }
  const metal=brass.clone()
  metal.vertexColors=false
  const cylinder=(x,y,z,r,h)=>round(new T.CylinderGeometry(r,r,h,24),metal,x,y,z)
  cylinder(sx,.695,.039,.036,.004)
  cylinder(sx,.914,-.225,.032,.017)
  cylinder(sx,1.001,-.225,.023,.17)
  cylinder(sx+.029,1.013,-.225,.017,.046).rotation.z=Math.PI/2
  cylinder(sx+.046,1.064,-.225,.006,.108)
  const arc=[new T.Vector3(0,0,0)]
  for(let i=0;i<=16;i++){
    const theta=Math.PI*i/16
    arc.push(new T.Vector3(0,.118+.116*Math.sin(theta),.116*(1-Math.cos(theta))))
  }
  arc.push(new T.Vector3(0,.056,.232))
  round(new T.TubeGeometry(new T.CatmullRomCurve3(arc),52,.0117,12,false),metal,sx,1.056,-.225)
  cylinder(sx,1.125,.007,.015,.052)
  box(induction,.493,.911,.015,.579,.011,.484)
  const ceramic=tile.clone()
  ceramic.vertexColors=false
  for(const [x,z,r] of [[.351,-.098,.087],[.64,-.09,.098],[.36,.112,.102],[.646,.112,.08]]) {
    round(new T.RingGeometry(r-.0013,r,52),ceramic,x,.917,z).rotation.x=-Math.PI/2
  }
  for(let i=0;i<5;i++)box(tile,.434+.031*i,.917,.234,.011,.001,.002)
  lower.finish()
  // El salpicadero se descubre junto con las puertas cuando el ojo pasa
  // al frente de la encimera o desciende al interior.
  // El perfil queda bajo el mueble y se orienta con el módulo real.
  RectAreaLightUniformsLib.init()
  const strip=new T.RectAreaLight(0xffcf95,21,2.13,.045)
  strip.position.set(-.2175,1.56,-.045)
  strip.rotation.x=-1.27
  kitchen.add(strip)
  const top=new T.Group()
  kitchen.add(top)
  const upper=geometry(T,top)
  const {quad}=upper
  box=upper.box
  // Palmetas verticales: una variación de esmalte por pieza y luz rasante.
  box(grout,-.2175,1.258,-.331,2.165,.715,.028)
  for(let i=0;i<29;i++){
    const w=2.165/29,x=-1.3+(i+.5)*w
    const gloss=1+.099*Math.sin(7.46*i)+.065*Math.cos(3.87*i)
    for(let j=0;j<2;j++){
      const y=.909+.346*j
      const base=gloss*(j===0 ? .68 : 1.05),top=gloss*(j===0 ? 1.05 : 1.84)
      const a=x-w/2+.001,b=x+w/2-.001
      quad(tile,[[a,y,-.315],[b,y,-.315],[b,y+.344,-.315],[a,y+.344,-.315]],[0,0,1],
        [0,0,1,0,1,1,0,1],[base,base,top,top])
    }
  }
  box(quartz,-1.159,1.175,-.304,.127,.083,.017,.98)
  for(const dx of [-.028,.028]){
    box(tile,-1.159+dx,1.175,-.293,.048,.068,.009,.74)
    for(const offset of [-.016,0,.016])box(graphite,-1.159+dx+offset,1.175,-.288,.004,.005,.001)
  }
  box(oak,-.2175,2.011,-.152,2.165,.839,.386,.71)
  box(graphite,-.2175,2.011,.044,2.14,.819,.012)
  for(let i=0;i<4;i++){
    const x=-1.3+(i+.5)*2.165/4
    box(lacquer,x,2.004,.062,2.165/4-.005,.853,.025)
    box(lacquer,x-.267,2.004,.075,.002,.853,.001,1.29)
    box(lacquer,x+.267,2.004,.075,.002,.853,.001,.64)
    const pull=x+(i%2?-1:1)*.233
    box(brass,pull,1.726,.093,.009,.183,.012,1.25)
    for(const y of [1.65,1.802])box(brass,pull,y,.085,.009,.009,.024)
  }
  box(brass,-.2175,1.585,-.045,2.139,.015,.042)
  box(light,-.2175,1.575,-.045,2.13,.005,.03)
  upper.finish()
  kitchen.userData.cut=(camera,inside)=>{
    const {x,y,z}=camera.position
    const facing=(x-kitchen.position.x)*Math.sin(angle)+(z-kitchen.position.z)*Math.cos(angle)
    const rise=inside?1:1-T.MathUtils.smoothstep(y,2.7,4.85)*(1-T.MathUtils.smoothstep(facing,-1.72,.34))
    top.scale.y=Math.max(.001,rise)
    top.position.y=.906*(1-rise)
    top.visible=rise>.015
    strip.intensity=21*rise
  }
  return kitchen
}
