import {floorShape, bounds, unique} from './floor-shape.js'
export {floorShape}
import { maps, loadMap } from './envelope.js'
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { bathrooms } from './bath-fixtures.js'

// La maqueta del editor solo utiliza los acabados del piso y los muros.
export const structureMaps = ['plaster','plaster-normal','wood','wood-normal','wood-rough','oak'].map(loadMap)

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
  loadMap('andes')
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

// Revestimiento y artefactos del baño. Son parte fija del departamento:
// se ven con y sin muebles y no son piezas seleccionables ni cotizables.
// Los paños de muro y los elementos altos siguen la altura del muro que
// los sostiene; los artefactos bajos permanecen enteros en la planta.
function bathroomFittings(T,plan,shape,height) {
  const group=new T.Group()
  group.name='bathroom'
  const followers=[]
  const rooms=bathrooms(plan)
  if(!rooms.length)return {group,followers,dispose:()=>{}}
  const standard=(color,params={})=>{
    const m=new T.MeshStandardMaterial({color,roughness:.5,...params})
    m.userData.cast=true
    return m
  }
  const mats={
    wall:standard(0xf1ece4,{roughness:.27,vertexColors:true}),
    floor:standard(0xdcd5ca,{roughness:.38,vertexColors:true}),
    joint:standard(0xc9bfb1,{roughness:.86,vertexColors:true}),
    ceramic:standard(0xfbfaf6,{roughness:.13}),
    chrome:standard(0xdcdcd8,{roughness:.16,metalness:.86}),
    wood:standard(0xc9a27c,{roughness:.55}),
    mirror:standard(0xc6cdcd,{roughness:.05,metalness:.92}),
    drain:standard(0x6d6a64,{roughness:.4,metalness:.6}),
    glass:new T.MeshStandardMaterial({color:0xd6e6e6,roughness:.06,transparent:true,opacity:.26,depthWrite:false}),
  }
  const mesh=(parent,geo,mat,x,y,z,cast=true)=>{
    const m=new T.Mesh(geo,mat)
    m.position.set(x,y,z)
    m.castShadow=cast && !mat.transparent
    m.receiveShadow=true
    parent.add(m)
    return m
  }
  const rounded=(w,h,d,r)=>new RoundedBoxGeometry(w,h,d,2,r)
  // Un paño plano en el plano vertical. La tangente se elige para que la cara mire al recinto.
  function panel(part,mat,[x,z],[tx,tz],length,y0,y1,[nx,nz],offset=0) {
    const px=x+nx*offset,pz=z+nz*offset
    const a=[px,y0,pz],b=[px+tx*length,y0,pz+tz*length]
    part.quad(mat,[a,b,[b[0],y1,b[2]],[a[0],y1,a[2]]],[nx,0,nz],[0,y0,length,y0,length,y1,0,y1])
  }
  for(const {box,fixtures} of rooms) {
    // Porcelanato de piso solo dentro del baño, con juntas a 60 cm.
    const ground=geometry(T,group)
    const y=.004
    ground.quad(mats.floor,[[box.x0,y,box.z1],[box.x1,y,box.z1],[box.x1,y,box.z0],[box.x0,y,box.z0]],[0,1,0],
      [box.x0,box.z1,box.x1,box.z1,box.x1,box.z0,box.x0,box.z0])
    for(let x=box.x0+.6;x<box.x1-.05;x+=.6)ground.box(mats.joint,x,y+.0006,(box.z0+box.z1)/2,.004,.001,box.z1-box.z0,1,true)
    for(let z=box.z0+.6;z<box.z1-.05;z+=.6)ground.box(mats.joint,(box.x0+box.x1)/2,y+.0006,z,box.x1-box.x0,.001,.004,1,true)
    ground.finish()
    // Revestimiento de muros: un paño por tramo, que se pliega con ese tramo.
    const {lines}=box
    const sides=[
      {alongZ:false,d:lines.z0,n:[0,1],range:[box.x0,box.x1]},
      {alongZ:false,d:lines.z1,n:[0,-1],range:[box.x0,box.x1]},
      {alongZ:true,d:lines.x0,n:[1,0],range:[box.z0,box.z1]},
      {alongZ:true,d:lines.x1,n:[-1,0],range:[box.z0,box.z1]},
    ]
    for(const side of sides) for(const edge of shape.edges) {
      if(edge.alongZ!==side.alongZ || Math.abs(edge.d-side.d)>Math.max(.02,edge.t*.6))continue
      const u0=Math.max(edge.a,side.range[0]),u1=Math.min(edge.b,side.range[1])
      if(u1-u0<.05)continue
      const [nx,nz]=side.alongZ?[side.n[0],0]:[0,side.n[1]]
      const face=edge.d+(side.alongZ?nx:nz)*(edge.t/2+.003)
      // cross(tangente, arriba) = normal para que el paño mire al baño.
      const tangent=side.alongZ?[0,-nx]:[nz,0]
      const start=side.alongZ?(nx>0?[face,u1]:[face,u0]):(nz>0?[u0,face]:[u1,face])
      const length=u1-u0
      const tiles=new T.Group()
      const part=geometry(T,tiles)
      const top=height-.012
      panel(part,mats.wall,start,tangent,length,0,top,[nx,nz])
      for(let u=.3;u<length-.04;u+=.3)
        panel(part,mats.joint,[start[0]+tangent[0]*(u-.002),start[1]+tangent[1]*(u-.002)],tangent,.004,0,top,[nx,nz],.0008)
      for(let v=.6;v<top-.05;v+=.6)
        panel(part,mats.joint,start,tangent,length,v-.002,v+.002,[nx,nz],.0008)
      part.finish()
      followers.push({object:tiles,edge})
    }
    // El muro que sostiene un elemento alto es el más cercano a su apoyo.
    const wallAt=(x,z)=>shape.edges.reduce((best,edge)=>{
      const normal=edge.alongZ?x:z,along=edge.alongZ?z:x
      const distance=Math.abs(normal-edge.d)+Math.max(0,edge.a-along,along-edge.b)
      return !best || distance<best.distance?{edge,distance}:best
    },null)?.edge
    const follow=(object,x,z)=>followers.push({object,edge:wallAt(x,z)})
    for(const fixture of fixtures) {
      const {kind,x,z,angle,width,depth}=fixture
      const piece=new T.Group()
      piece.name=kind
      piece.position.set(x,0,z)
      piece.rotation.y=angle*Math.PI/180
      group.add(piece)
      if(kind==='toilet') {
        // WC de pie con estanque: la base, la taza ovalada con tapa y el estanque contra el muro.
        mesh(piece,rounded(.25,.3,.32,.05),mats.ceramic,0,.15,-.03)
        const bowl=mesh(piece,new T.CylinderGeometry(.18,.135,.13,40),mats.ceramic,0,.36,.07)
        bowl.scale.z=1.3
        const seat=mesh(piece,new T.CylinderGeometry(.182,.182,.024,40),mats.ceramic,0,.438,.07)
        seat.scale.z=1.3
        const lid=mesh(piece,new T.CylinderGeometry(.172,.176,.018,40),mats.ceramic,0,.459,.07)
        lid.scale.z=1.3
        mesh(piece,rounded(.37,.36,.16,.03),mats.ceramic,0,.62,-depth/2+.08)
        mesh(piece,rounded(.39,.03,.18,.012),mats.ceramic,0,.815,-depth/2+.085)
        mesh(piece,new T.CylinderGeometry(.024,.024,.012,24),mats.chrome,0,.834,-depth/2+.085)
      } else if(kind==='basin') {
        // Mueble suspendido de madera, cubierta cerámica con lavatorio y espejo en el muro.
        mesh(piece,rounded(width,.44,depth-.02,.012),mats.wood,0,.61,-.01)
        mesh(piece,new T.BoxGeometry(width-.04,.006,.004),mats.drain,0,.6,depth/2-.019)
        mesh(piece,rounded(width+.01,.035,depth,.008),mats.ceramic,0,.85,0)
        const bowl=[[.002,0],[.15,0],[.175,.015],[.19,.06],[.195,.12],[.185,.125],[.17,.065],[.14,.03],[.002,.025]]
          .map(([r,h])=>new T.Vector2(r,h))
        const sink=mesh(piece,new T.LatheGeometry(bowl,48),mats.ceramic,0,.867,.03)
        sink.scale.z=.82
        mesh(piece,new T.CylinderGeometry(.016,.018,.2,20),mats.chrome,0,.967,-depth/2+.07)
        const spout=mesh(piece,new T.CylinderGeometry(.011,.011,.13,16),mats.chrome,0,1.06,-depth/2+.13)
        spout.rotation.x=Math.PI/2
        mesh(piece,new T.CylinderGeometry(.012,.012,.05,16),mats.chrome,0,1.08,-depth/2+.04).rotation.z=Math.PI/2
        const glassWall=new T.Group()
        glassWall.position.copy(piece.position)
        glassWall.rotation.copy(piece.rotation)
        mesh(glassWall,rounded(Math.min(.62,width-.06),.78,.02,.008),mats.mirror,0,1.58,-depth/2+.012,false)
        follow(glassWall,x-Math.sin(angle*Math.PI/180)*depth/2,z-Math.cos(angle*Math.PI/180)*depth/2)
      } else if(kind==='shower') {
        // Receptor a ras, desagüe, columna en el muro y mampara fija con un acceso libre.
        const {corner,ep,eq}=fixture
        const s=width
        mesh(piece,rounded(s,.04,s,.01),mats.ceramic,0,.02,0)
        mesh(piece,new T.CylinderGeometry(.045,.045,.004,24),mats.drain,0,.042,0)
        // Coordenadas del recinto: «u» recorre el muro del fondo y «v» avanza hacia la puerta.
        const toWorld=(u,v)=>[corner.x+u*ep.x+v*eq.x,corner.z+u*ep.z+v*eq.z]
        const tall=(build,u,v)=>{
          const holder=new T.Group()
          build(holder)
          follow(holder,...toWorld(u,v))
        }
        // Columna de ducha en el muro del fondo.
        tall(holder=>{
          const [cx,cz]=toWorld(s/2,.035),[hx,hz]=toWorld(s/2,.21)
          mesh(holder,new T.CylinderGeometry(.013,.013,1.15,16),mats.chrome,cx,1.55,cz)
          mesh(holder,new T.CylinderGeometry(.11,.11,.012,40),mats.chrome,hx,2.12,hz)
          const arm=mesh(holder,new T.BoxGeometry(.018,.018,.18),mats.chrome,(cx+hx)/2,2.13,(cz+hz)/2)
          arm.rotation.y=Math.atan2(hx-cx,hz-cz)
          const valve=mesh(holder,rounded(.16,.06,.05,.01),mats.chrome,cx,1.05,cz)
          valve.rotation.y=arm.rotation.y
        },s/2,0)
        // Mampara fija: un paño completo hacia el WC y medio paño hacia el
        // lavamanos, que deja libre el acceso a la ducha.
        const screen=(u0,v0,u1,v1,wallU,wallV)=>tall(holder=>{
          const [ax,az]=toWorld(u0,v0),[bx,bz]=toWorld(u1,v1)
          const length=Math.hypot(bx-ax,bz-az),turn=Math.atan2(-(bz-az),bx-ax)
          mesh(holder,new T.BoxGeometry(length,1.92,.008),mats.glass,(ax+bx)/2,1,(az+bz)/2,false).rotation.y=turn
          mesh(holder,new T.BoxGeometry(length,.02,.02),mats.chrome,(ax+bx)/2,1.97,(az+bz)/2).rotation.y=turn
          mesh(holder,new T.BoxGeometry(.02,1.94,.02),mats.chrome,bx,1,bz).rotation.y=turn
        },wallU,wallV)
        screen(s,.02,s,s*.55,s,0)
        screen(.02,s,s,s,0,s)
      }
    }
  }
  for(const {object} of followers)group.add(object)
  // La geometría la libera el recorrido del grupo de arquitectura.
  const dispose=()=>{for(const m of Object.values(mats))m.dispose()}
  return {group,followers,dispose}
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

export function buildArchitecture(T,plan,{preview=false}={}) {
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
  const horizon=preview ? null : sky(T)
  ceiling.visible=false
  group.add(floor,ceiling)
  if(horizon){
    horizon.visible=false
    group.add(horizon)
  }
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
  const bath=bathroomFittings(T,plan,shape,height)
  group.add(bath.group)
  // Cada tramo se acerca a su altura objetivo como en Olivo: parte desde la
  // altura actual, también al invertir el sentido, y se detiene al llegar.
  // «delta» son milisegundos; con 1000 (Reducir movimiento) llega de una vez.
  // «opening» levanta los muros al bajar hacia el interior. Devuelve si
  // algún tramo sigue cambiando, para pedir el cuadro siguiente.
  function update(camera,interior=false,delta=1000,opening=0) {
    const {x,z}=camera.position
    ceiling.visible=Boolean(interior)
    if(horizon){
      horizon.visible=ceiling.visible
      horizon.position.set(x,2.67,z)
    }
    shadow.visible=!interior
    const approach=1-Math.exp(-Math.max(0,delta)*.015)
    let changing=false
    for(const layer of layers){
      const {body,edge,opening:gap}=layer
      const goal=T.MathUtils.lerp(wallRise(T,edge,camera,interior,height),1,T.MathUtils.clamp(opening,0,1))
      // Al recorrer el interior los muros quedan enteros, igual que en Olivo.
      if(interior || layer.rise===undefined)layer.rise=goal
      else layer.rise+=(goal-layer.rise)*approach
      if(Math.abs(goal-layer.rise)<.0015)layer.rise=goal
      else changing=true
      const rise=layer.rise
      // Los marcos se pliegan hasta el umbral antes de salir del recorrido.
      const scale=gap ? T.MathUtils.smoothstep(rise,edge.out ? .063 : .43,1) : rise
      body.scale.y=Math.max(.001,scale)
      body.visible=scale>.007
    }
    // Revestimientos, espejo y mampara bajan con el muro que los sostiene.
    for(const {object,edge} of bath.followers){
      const layer=layers.find(l=>l.edge===edge)
      const scale=layer ? layer.body.scale.y : 1
      object.scale.y=scale
      object.visible=!layer || layer.body.visible
    }
    return changing
  }
  // Altura actual de un tramo para los elementos que cuelgan de él. Se
  // compara por posición porque la decoración calcula su propia planta.
  update.level=edge=>{
    const layer=layers.find(({edge:e,opening:gap})=>!gap && e.alongZ===edge.alongZ &&
      Math.abs(e.d-edge.d)<.02 && Math.min(e.b,edge.b)-Math.max(e.a,edge.a)>.01)
    return layer?.rise
  }
  function dispose(){
    group.traverse(m=>m.geometry?.dispose())
    for(const m of [...Object.values(materials),shadow.material])m.dispose()
    bath.dispose()
    horizon?.material.dispose()
    halo.dispose()
    ao.dispose()
    group.removeFromParent()
  }
  return {group,update,dispose,contains:shape.contains}
}

// La cubierta es parte del inmueble. El estado guarda su centro en metros
// y su orientación en grados, igual que las piezas del catálogo.
export function kitchenSite(placements,counter) {
  if(counter)return {...counter,angle:counter.angle*Math.PI/180}
  // Compatibilidad con propuestas guardadas antes de definir el frente.
  const washer=placements?.find(p=>p.kind==='washer')
  const fridge=placements?.find(p=>p.kind==='fridge')
  if(!washer || !fridge || washer.id || fridge.id)return null
  const dx=fridge.x-washer.x,dz=fridge.z-washer.z
  if(Math.abs(Math.hypot(dx,dz)-2.13)>.002)return null
  const angle=washer.angle===undefined?Math.atan2(-dz,dx):washer.angle*Math.PI/180
  return {angle,x:washer.x+.94*Math.cos(angle),z:washer.z-.94*Math.sin(angle),
    width:3.04,depth:.76,legacy:true}
}

export function builtInKitchen(T,placements,counter,height=2.55) {
  const root=new T.Group()
  const site=kitchenSite(placements,counter)
  if(!site)return root
  const {x,z,angle,legacy}=site
  root.rotation.y=angle
  root.position.set(x,0,z)
  // El módulo completo agrega una puerta bajo la superficie de trabajo.
  // El compacto conserva lavaplatos, encimera, cajonera y muebles altos.
  const extended=legacy || site.width>=2
  const left=extended?-1.3:-.615
  const width=.865-left,center=(left+.865)/2
  const kitchen=new T.Group()
  root.add(kitchen)
  if(!legacy){
    kitchen.scale.set(site.width/width,1,site.depth/.69)
    kitchen.position.x=-center*kitchen.scale.x
  }
  const lower=geometry(T,kitchen)
  let {box}=lower
  function finishMaterial(color,roughness,extra={}) {
    const m=new T.MeshStandardMaterial({color,roughness,vertexColors:true,...extra})
    m.userData.cast=true
    return m
  }
  const oak=finishMaterial(0xeadfcf,.49,{
    map:maps.oak,normalMap:maps['oak-normal'] ?? null,normalScale:new T.Vector2(.24,.24)})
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
  // El retorno y la isla usan la misma carpintería sin repetir la pileta,
  // la encimera ni los muebles altos. Se modelan en su huella real.
  if(site.extension) {
    const extra=site.extension
    const dx=extra.x-x,dz=extra.z-z
    const unit=new T.Group()
    unit.name=extra.kind
    unit.position.set(dx*Math.cos(angle)-dz*Math.sin(angle),0,dx*Math.sin(angle)+dz*Math.cos(angle))
    unit.rotation.y=extra.angle*Math.PI/180-angle
    root.add(unit)
    const {box,finish}=geometry(T,unit)
    const w=extra.width,d=extra.depth
    box(quartz,0,.884,0,w,.044,d)
    box(graphite,0,.053,0,w-.14,.106,d-.18)
    box(graphite,0,.483,0,w-.066,.758,d-.146)
    for(const side of [-1,1])box(oak,side*(w/2-.03),.483,0,.027,.758,d-.054)
    box(oak,0,.483,-d/2+.061,w-.082,.758,.036,.74)
    const ribs=Math.floor((w-.1)/.034)
    for(let i=0;i<ribs;i++)box(oak,(i-(ribs-1)/2)*.034,.483,-d/2+.035,.024,.758,.018)
    const count=Math.max(2,Math.round(w/.6)),panel=(w-.09)/count
    for(let i=0;i<count;i++){
      const u=(i-(count-1)/2)*panel
      const blind=extra.kind==='return' && (Math.sin(unit.rotation.y)>0?i===count-1:i===0)
      box(lacquer,u,.481,d/2-.057,panel-.006,.744,.036)
      if(!blind){
        box(brass,u,.807,d/2-.017,.195,.009,.009,1.18)
        for(const s of [-1,1])box(brass,u+s*.084,.807,d/2-.029,.009,.009,.026)
      }
    }
    finish()
  }
  // Un quiebre oscuro bajo los cajones distingue el retranqueo del zócalo.
  box(graphite,.125,.052,-.023,1.48,.104,.488)
  box(graphite,.125,.484,-.021,1.48,.759,.579)
  box(oak,.125,.484,-.302,1.48,.759,.038,.72)
  box(oak,.853,.43,-.01,.024,.86,.627)
  box(oak,-.603,.43,-.01,.024,.86,.627)
  if(extended)box(oak,-1.288,.433,-.004,.024,.866,.653)
  if(extended && !legacy){
    box(graphite,-.947,.052,-.023,.659,.104,.488)
    box(graphite,-.947,.484,-.021,.659,.759,.579)
    box(oak,-.947,.478,.291,.653,.729,.034,.88)
    box(brass,-.947,.809,.327,.218,.009,.009,1.19)
    for(const s of [-1,1])box(brass,-.947+s*.094,.809,.318,.009,.009,.022)
  }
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
  for(const [a,b,c,d] of [[left,sx-.266,-.342,.341],[sx+.266,.865,-.342,.341],
    [sx-.266,sx+.266,-.342,-.146],[sx-.266,sx+.266,.224,.341]]){
    box(quartz,(a+b)/2,.884,(c+d)/2,b-a,.044,d-c)
  }
  box(quartz,center,.884,.342,width,.044,.004)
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
  const strip=new T.RectAreaLight(0xffcf95,21,width-.035,.045)
  strip.position.set(center,1.56,-.045)
  strip.rotation.x=-1.27
  kitchen.add(strip)
  const top=new T.Group()
  kitchen.add(top)
  const upper=geometry(T,top)
  const {quad}=upper
  box=upper.box
  // Palmetas verticales: una variación de esmalte por pieza y luz rasante.
  box(grout,center,1.258,-.331,width,.715,.028)
  const tiles=Math.round(width/.075)
  for(let i=0;i<tiles;i++){
    const w=width/tiles,x=left+(i+.5)*w
    const gloss=1+.099*Math.sin(7.46*i)+.065*Math.cos(3.87*i)
    for(let j=0;j<2;j++){
      const y=.909+.346*j
      const base=gloss*(j===0 ? .68 : 1.05),top=gloss*(j===0 ? 1.05 : 1.84)
      const a=x-w/2+.001,b=x+w/2-.001
      quad(tile,[[a,y,-.315],[b,y,-.315],[b,y+.344,-.315],[a,y+.344,-.315]],[0,0,1],
        [0,0,1,0,1,1,0,1],[base,base,top,top])
    }
  }
  box(quartz,left+.141,1.175,-.304,.127,.083,.017,.98)
  for(const dx of [-.028,.028]){
    box(tile,left+.141+dx,1.175,-.293,.048,.068,.009,.74)
    for(const offset of [-.016,0,.016])box(graphite,left+.141+dx+offset,1.175,-.288,.004,.005,.001)
  }
  box(oak,center,2.011,-.152,width,.839,.386,.71)
  box(graphite,center,2.011,.044,width-.025,.819,.012)
  const doors=extended?4:3,panel=width/doors
  for(let i=0;i<doors;i++){
    const x=left+(i+.5)*panel
    box(lacquer,x,2.004,.062,panel-.005,.853,.025)
    box(lacquer,x-panel/2+.004,2.004,.075,.002,.853,.001,1.29)
    box(lacquer,x+panel/2-.004,2.004,.075,.002,.853,.001,.64)
    const pull=x+(i%2?-1:1)*(panel/2-.038)
    box(brass,pull,1.726,.093,.009,.183,.012,1.25)
    for(const y of [1.65,1.802])box(brass,pull,y,.085,.009,.009,.024)
  }
  box(brass,center,1.585,-.045,width-.026,.015,.042)
  box(light,center,1.575,-.045,width-.035,.005,.03)
  upper.finish()
  // Reducir solo los altos y el revestimiento cuando el cielo es bajo.
  const scale=Math.min(1,(height-.95)/(2.431-.906))
  // Los muebles altos acompañan a los muros con el mismo ritmo y devuelven
  // si todavía se mueven.
  let level
  root.userData.cut=(camera,inside,delta=1000,opening=0)=>{
    const {x,y,z}=camera.position
    const facing=(x-root.position.x)*Math.sin(angle)+(z-root.position.z)*Math.cos(angle)
    const goal=inside?1:T.MathUtils.lerp(1-T.MathUtils.smoothstep(y,2.7,4.85)*(1-T.MathUtils.smoothstep(facing,-1.72,.34)),1,opening)
    if(inside || level===undefined)level=goal
    else level+=(goal-level)*(1-Math.exp(-Math.max(0,delta)*.015))
    const changing=Math.abs(goal-level)>=.0015
    if(!changing)level=goal
    const rise=level
    top.scale.y=Math.max(.001,rise)*scale
    top.position.y=.906*(1-top.scale.y)
    strip.position.y=.906+.654*scale
    top.visible=rise>.015
    strip.intensity=21*rise
    return changing
  }
  return root
}
