import {roomProgram,roomAt,serviceSegments,pointOnSegment,validService} from './room-program.js'
import {floorShape,thresholds} from './floor-shape.js'

// Las señales se miden en metros usando la misma transformación que los
// muros. La imagen y los contornos de símbolos solo viven durante el análisis.
const between=(v,a,b)=>v>=a && v<=b
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)

function readDrawing(image,plan) {
  const {frame}=plan,{width:w,height:h,data}=image??{}
  if(!frame || ![frame.x,frame.y].every(Number.isFinite) || !Number.isInteger(w) ||
    !Number.isInteger(h) || w<1 || h<1 || w*h>5e6 || data?.length!==4*w*h)return
  const sx=frame.width/plan.width,sz=frame.height/plan.depth
  if(!between(sx,10,2000) || !between(sz,10,2000))return
  const cx=frame.x+frame.width/2,cz=frame.y+frame.height/2
  const gray=new Uint8Array(w*h)
  for(let i=0,p=0;i<gray.length;i++,p+=4) {
    const value=(77*data[p]+150*data[p+1]+29*data[p+2])>>8
    gray[i]=255-(255-value)*data[p+3]/255
  }
  function light(x,z) {
    const u=Math.round(cx+x*sx),v=Math.round(cz+z*sz)
    return between(u,0,w-1)&&between(v,0,h-1)?gray[v*w+u]:255
  }
  const parts=[]
  // Islas conexas en tinta y en papel. Los planos lineales dejan huecos
  // claros entre las líneas. Las láminas amobladas también tienen placas
  // oscuras con hornillas y artefactos blancos sobre otros pavimentos.
  const mask=new Uint8Array(w*h),queue=new Uint32Array(w*h)
  for(const threshold of [-60,155,213,239]) {
    for(let i=0;i<gray.length;i++)mask[i]=threshold<0 ? gray[i]<-threshold : gray[i]>threshold
    for(let i=0;i<mask.length;i++)if(mask[i]) {
      let l=w,r=0,t=h,b=0,end=1
      queue[0]=i
      mask[i]=0
      for(let j=0;j<end;j++){
        const k=queue[j],x=k%w,y=(k/w)|0
        if(x<l)l=x
        if(x>r)r=x
        if(y<t)t=y
        if(y>b)b=y
        if(x && mask[k-1]){mask[k-1]=0;queue[end++]=k-1}
        if(x+1<w && mask[k+1]){mask[k+1]=0;queue[end++]=k+1}
        if(mask[k-w]){mask[k-w]=0;queue[end++]=k-w}
        if(mask[k+w]){mask[k+w]=0;queue[end++]=k+w}
      }
      const a=(r-l+1)/sx,d=(b-t+1)/sz,low=Math.min(a,d),high=Math.max(a,d),fill=end/((r-l+1)*(b-t+1))
      if(low<.07 || high>2.35 || fill<.16 || parts.length>=6000)continue
      const p={x:((l+r)/2-cx)/sx,z:((t+b)/2-cz)/sz}
      if(threshold===-60 && between(low,.25,.73) && between(high,.37,.86) && fill>.68){
        let marks=0,red=0
        for(let y=t+1;y<b;y++)for(let x=l+1;x<r;x++){
          const k=y*w+x
          if(gray[k]>24 && gray[k]<150)marks++
          if(data[k*4]>data[k*4+1]+55)red++
        }
        // Ponderaciones relativas de los indicios, no un conteo de fuegos.
        if(red>end*.025 || marks>end*.085)p.hobScore=red>end*.025?5:3
      }
      if(high<.26 && low/high>.62 && fill<.97)p.circle=high
      else if(!p.hobScore && threshold>0 && fill>.59 && ((between(low,.52,.96)&&between(high,1.17,1.87)) ||
        (between(low,.28,.5)&&between(high,.45,.8))))p.fixtures=high>1?2:1
      if(threshold>0 && fill>.7 && between(low,.84,2.08) && between(high,1.78,2.26))p.beds=1
      if(p.hobScore || p.beds || p.circle || p.fixtures)parts.push(p)
    }
  }
  // Una letra redonda aislada no es una hornilla. Buscar varios anillos
  // de escala parecida en una matriz y comprobar después si hay mesón.
  const circles=parts.filter(p=>p.circle)
  if(circles.length<700)for(const p of circles){
    const near=circles.filter(q=>distance(p,q)<.49 && Math.abs(p.circle-q.circle)<.13)
    const across=near.find(q=>Math.abs(q.z-p.z)<.065 && between(q.x-p.x,.09,.36))
    const down=near.find(q=>Math.abs(q.x-p.x)<.065 && between(q.z-p.z,.09,.36))
    if(!across && !down)continue
    const x=across?.x??p.x,z=down?.z??p.z
    const square=across && down && near.some(q=>distance(q,{x,z})<.065)
    parts.push({x:(p.x+x)/2,z:(p.z+z)/2,hobScore:square?4:across&&down?2:1})
  }
  return {parts:parts.filter(p=>!p.circle),light}
}

const area=r=>r.tiles.reduce((v,[x,z,X,Z])=>v+(X-x)*(Z-z),0)
const direction=s=>s.angle===0 || s.angle===90?1:-1
const at=(s,u,v)=>s.alongZ?{x:s.d+v,z:u}:{x:u,z:s.d+v}
const inside=(rooms,s,v)=>{
  const {x,z}=at(s,(s.a+s.b)/2,v)
  return roomAt(rooms,x,z)
}

// Perfil perpendicular al muro. Un frente de cocina deja un borde
// paralelo continuo a unos 60 cm de la pared, además de la placa.
function inspectWall(s,marks,light) {
  const {a,b,d,alongZ}=s,sign=direction(s)
  if(b-a<1.26)return
  const read=alongZ?(u,v)=>light(d+v*sign,u):(u,v)=>light(u,d+v*sign)
  let run=0,middle=0
  for(let v=.49;v<=.86;v+=.02) {
    let length=0
    for(let u=a+.06;u<b-.04;u+=.04){
      const inner=read(u,v-.05),outer=read(u,v+.05),line=read(u,v)
      const edge=Math.max(Math.abs(inner-outer),Math.min(inner,outer)-line)
      length=edge>28?length+.04:Math.max(0,length-.09)
      if(length>run){run=length;middle=u-length/2}
    }
  }
  const hot=marks.filter(p=>{
    const u=alongZ?p.z:p.x,v=sign*((alongZ?p.x:p.z)-d)
    return p.hobScore && between(u,a-.12,b+.12) && between(v,.12,.65)
  }).sort((p,q)=>q.hobScore-p.hobScore)
  const stove=hot[0]
  const support=hot.some(p=>distance(p,stove)>.08 && distance(p,stove)<.42)
  const score=(stove?.hobScore??0)+(support ? .6 : 0)+Math.min(2,Math.max(0,run-.7))
  // La placa puede terminar al borde de la cubierta. Mantener el punto
  // de apoyo dentro del tramo para no apuntar al tabique perpendicular.
  const u=stove?Math.max(a+.24,Math.min(b-.24,alongZ?stove.z:stove.x)):middle
  return {score,run,stove,support,point:pointOnSegment(s,u)}
}

// Los puestos de cama se distinguen de un mesón por dos bordes largos
// perpendiculares al muro y un tercer borde en el pie del colchón.
function mattress(s,light) {
  const {a,b,d,alongZ}=s,sign=direction(s)
  if(b-a<.92)return false
  const read=alongZ?(u,v)=>light(d+v*sign,u):(u,v)=>light(u,d+v*sign)
  const edges=[]
  for(let u=a+.05;u<b-.04;u+=.04){
    let hits=0
    for(let v=.26;v<1.88;v+=.09){
      if(Math.abs(read(u-.05,v)-read(u+.05,v))>28)hits++
    }
    if(hits>=13 && (!edges.length || u-edges.at(-1)>.10))edges.push(u)
  }
  for(const l of edges)for(const r of edges)if(between(r-l,.81,2.05)){
    for(let v=1.85;v<=2.28;v+=.04){
      let hits=0
      for(let u=l+.03;u<r;u+=.07)if(Math.abs(read(u,v-.045)-read(u,v+.045))>28)hits++
      if(hits*.07>(r-l)*.74)return true
    }
  }
  return false
}

// Las puertas interiores crean un grafo de accesos. Un distribuidor con
// varias salidas se distingue de un baño aunque sus superficies coincidan.
function observe(plan,rooms,image) {
  const {edges,spans}=floorShape(plan)
  const walls=serviceSegments(plan,rooms)
  const doors=thresholds(rooms,edges)
  const neighbors=new Map(rooms.map(r=>[r,new Set()]))
  for(const door of doors)if(door.b-door.a>.43) {
    const l=inside(rooms,door,-.06),r=inside(rooms,door,.06)
    if(l && r && l!==r){neighbors.get(l).add(r);neighbors.get(r).add(l)}
  }
  const symbols=new Map(rooms.map(r=>[r,[]]))
  for(const mark of image?.parts??[])symbols.get(roomAt(rooms,mark.x,mark.z))?.push(mark)
  return rooms.map(room=>{
    const {width,depth}=room,short=Math.min(width,depth),long=Math.max(width,depth)
    const marks=symbols.get(room)
    const faces=walls.filter(s=>s.room===room)
    const outside=spans.filter(s=>s.out && inside(rooms,s,-s.out*.14)===room)
    const window=outside.some(s=>s.b-s.a>1.1)
    const exposed=new Set(edges.filter(s=>s.out && inside(rooms,s,-s.out*.14)===room)
      .map(s=>s.alongZ?2*s.out:s.out)).size
    const balcony=exposed>=3 && !outside.some(s=>between(s.b-s.a,.52,1.1))
    const services=image?faces.map(s=>inspectWall(s,marks,image.light)).filter(Boolean):[]
    const counter=services.sort((a,b)=>b.score-a.score)[0]
    const bed=!!(image && short>1.6 && long>2 && (marks.some(p=>p.beds) || faces.some(s=>mattress(s,image.light))))
    const sanitary=marks.filter(p=>p.fixtures).reduce((set,p)=>{
      if(!set.some(q=>distance(p,q)<.22))set.push(p)
      return set
    },[]).reduce((n,p)=>n+p.fixtures,0)
    return {room,short,long,area:area(room),window,balcony,bed,
      sanitary,links:neighbors.get(room).size,counter,score:counter?.score??0}
  })
}

// Un arco de puerta conserva el radio y contrasta con el suelo a ambos
// lados. Probar las dos bisagras y permitir pequeñas diferencias entre
// el ancho libre del vano y el centro del trazo de la hoja.
function doorSwing(s,light) {
  let best=0
  const length=s.b-s.a
  for(const sign of [-1,1]){
    const jamb=sign===1?s.a:s.b
    for(const offset of [-.06,0,.06])for(let r=length-.14;r<=length+.24;r+=.025){
      let hits=0
      for(let i=1;i<16;i++){
        const angle=i*Math.PI/32
        const cos=sign*Math.cos(angle),sin=-s.out*Math.sin(angle)
        const shade=v=>{
          const q=at(s,jamb+offset+v*cos,v*sin)
          return light(q.x,q.z)
        }
        const low=shade(r-.068),high=shade(r+.068)
        const dark=Math.min(shade(r-.012),shade(r),shade(r+.012))
        const bright=Math.max(shade(r-.012),shade(r),shade(r+.012))
        if(Math.min(low,high)-dark>27 || bright-Math.max(low,high)>27)hits++
      }
      best=Math.max(best,hits/15)
    }
  }
  return best
}

function access(plan,rooms,image) {
  const candidates=[]
  for(const s of serviceSegments(plan,rooms,'entrance')){
    const room=inside(rooms,s,-s.out*.16)
    if(!room || !['hall','living','studio','kitchen'].includes(room.type))continue
    const length=s.b-s.a
    const swing=image?doorSwing(s,image.light):0
    // El vestíbulo puede formar parte del estar. Si las dos jambas
    // siguen como paredes laterales, la abertura conduce a un acceso.
    const sheltered=[s.a,s.b].every(u=>plan.walls.some(w=>{
      const {x,z}=at(s,u,-s.out*.48)
      const error=(a,b,v)=>Math.max(0,Math.min(a,b)-v,v-Math.max(a,b))
      return error(w.x1,w.x2,x)<.23 && error(w.z1,w.z2,z)<.23
    }))
    // En una cocina de paso la puerta también puede ser el acceso a
    // la vivienda. Dar prioridad al hall si se distingue otro vano allí.
    const preference=room.type==='hall'?1.65:room.type==='kitchen' ? .85 : 1
    const score=preference+swing*2+(sheltered ? .9 : 0)-Math.abs(length-.89)*3
    candidates.push({score,point:pointOnSegment(s)})
  }
  candidates.sort((p,q)=>q.score-p.score)
  const [best,next]=candidates
  if(best && best.score>.24 && (!next || best.score-next.score>.36))return best
}

const habitable=p=>p.short>=1.7 && p.area>=4
const compact=p=>p.short>=1.03 && between(p.area,1.4,8.8)
// En suites, el baño y el vestidor pueden aparecer unidos. Varias
// instalaciones próximas pesan más que la superficie de la zona anexa.
const suite=p=>p.sanitary>=3 && between(p.short,1.25,2.6) && p.area<=11
const corridor=p=>p.short<1.38 || (p.short<2.15 && p.links>=3 && p.area<11)
const terrace=p=>(p.window || p.balcony) && p.long>p.short*2.1 && p.short<1.9 && p.links<=1
function evidence({counter}) {
  if(!counter?.stove)return false
  const {run,stove,support}=counter
  return stove.hobScore>=4 || run>=1.05 && (support || stove.hobScore>=2)
}
const bathScore=p=>Math.min(3,p.sanitary)*1.4-Math.abs((suite(p)?p.short*p.long:p.area)-3.85)*.8-
  (p.window?1.3:0)-Math.max(0,p.links-1)*(suite(p)?1:2.5)-(p.bed?2:0)
const bedScore=p=>Math.min(p.area,16)*.45+Math.min(3.4,p.short)+(p.bed?3:0)+
  (p.window ? .8 : 0)-Math.max(0,p.links-1)*1.3-(p.score>2?p.score:0)
const livingScore=p=>p.short*p.long*.8+p.area*.2+Math.min(3.5,p.short)*2+Math.min(3,p.links)*.9-(p.bed?2:0)
const kitchenScore=p=>p.score+Math.min(2,p.long/p.short)-Math.abs(p.area-6)*.14-
  (p.bed?2:0)-Math.max(0,p.links-1)*1.2

// Los datos introducidos por la persona se fijan antes de repartir las
// plazas declaradas. Solo se incorporan sugerencias a los recintos libres.
export function inferProgram(imageData,plan,counts={}) {
  const program={...plan.program}
  for(const k of ['bedrooms','bathrooms'])if(Number.isInteger(counts[k]))program[k]=counts[k]
  const {rooms}=roomProgram({...plan,program})
  // La confianza describe la calidad del indicio. No se almacena en
  // el programa ni se interpreta como una probabilidad calibrada.
  const warnings=[],confidence={labels:{}}
  const image=readDrawing(imageData,plan)
  const profiles=observe(plan,rooms,image)
  const explicit=new Map()
  for(const label of program.labels??[]){
    const r=roomAt(rooms,label.x,label.z)
    if(r)explicit.set(r,label)
  }
  const set=(p,type,level)=>{
    p.type=type
    confidence.labels[p.room.id]=level
  }
  const total=type=>profiles.filter(p=>p.type===type).length
  const wanted=(field,type)=>program[field]??rooms.filter(r=>r.type===type).length
  const beds=wanted('bedrooms','bedroom'),baths=wanted('bathrooms','bathroom')
  const main=profiles[plan.primary]
  for(const p of profiles){
    if(explicit.has(p.room))set(p,explicit.get(p.room).type,'alta')
    else if(p===main)set(p,'bedroom','alta')
  }
  const ranked=(score,where=()=>true)=>profiles.filter(p=>!p.type && where(p)).sort((p,q)=>
    score(q)-score(p) || p.room.id.localeCompare(q.room.id))
  const anchored=program.kitchen && serviceSegments(plan,rooms).find(s=>
    validService(program.kitchen,[s]))?.room
  const dedicated=total('kitchen')>0
  const best=profiles.filter(p=>{
    if(anchored)return p.room===anchored
    if(dedicated && p.type!=='kitchen')return false
    return ['living','studio','kitchen',undefined].includes(p.type) &&
      p.short>=1.32 && p.area>=2.6 && evidence(p)
  })
  best.sort((a,b)=>b.score-a.score)
  const kitchen=best[0]
  const common=ranked(livingScore,p=>habitable(p) && !corridor(p))[0]
  if(kitchen && !kitchen.type && !total('kitchen') && (kitchen!==common || total('living') || total('studio')))
    set(kitchen,'kitchen',anchored || kitchen.score>=4?'alta':'media')
  if(common && !common.type && !total('living') && !total('studio'))
    set(common,beds?'living':'studio','media')
  for(const p of ranked(bathScore,p=>(compact(p) && !corridor(p) || suite(p)) && !terrace(p))){
    if(total('bathroom')>=baths)break
    set(p,'bathroom',p.sanitary>=2?'alta':p.sanitary || p.area<5.5?'media':'baja')
  }
  for(const p of ranked(bedScore,p=>habitable(p) && !corridor(p) && !terrace(p))){
    if(total('bedroom')>=beds)break
    set(p,'bedroom',p.bed?'alta':p.short>2.1 && p.area>=6?'media':'baja')
  }
  if(total('bedroom')<beds)for(const p of ranked(bedScore,p=>p.short>=1.45 && p.long>2.25 &&
    p.area>=4 && !corridor(p) && !terrace(p) && p.sanitary<2)){
    if(total('bedroom')>=beds)break
    set(p,'bedroom','baja')
  }
  if(!total('kitchen') && !kitchen && !program.kitchen) {
    const candidate=ranked(kitchenScore,p=>!terrace(p) && !corridor(p) &&
      p.short>=1.4 && between(p.area,3.5,18))[0]
    if(candidate)set(candidate,'kitchen',candidate.score>=1.8?'media':'baja')
  }
  for(const p of profiles)if(!p.type)set(p,terrace(p)?'terrace':'hall',corridor(p)?'media':'baja')
  program.labels=profiles.map(({room,type})=>{
    room.type=type
    const {id,x,z}=room
    return explicit.get(room)??{id,x,z,type}
  })
  if(!program.kitchen && kitchen && ['kitchen','living','studio'].includes(kitchen.type)) {
    const counter=kitchen.counter
    if(counter && (!best[1] || kitchen.score-best[1].score>.45)) {
      program.kitchen=counter.point
      confidence.kitchen=kitchen.score>=4?'alta':'media'
    }
  }
  if(!program.entrance) {
    const entry=access(plan,rooms,image)
    if(entry){
      program.entrance=entry.point
      confidence.entrance=entry.score>=2?'alta':'media'
    }
  }
  // Limitar el peso de pasillos anexos al elegir el dormitorio principal.
  const capacity=p=>Math.min(p.area,p.short*p.long*1.35)+p.short*.4+Number(p.bed)*.25
  const primary=main?.type==='bedroom'?main:profiles.filter(p=>p.type==='bedroom')
    .sort((p,q)=>capacity(q)-capacity(p) || p.room.id.localeCompare(q.room.id))[0]
  for(const [type,n,name] of [['bedroom',beds,'dormitorios'],['bathroom',baths,'baños']]){
    if(total(type)!==n)warnings.push('Revisa los '+name+'. La ficha indica '+n+' y el plano muestra '+total(type)+'.')
  }
  if(Object.values(confidence.labels).includes('baja'))warnings.push('Hay recintos de uso incierto. Revisa las etiquetas sugeridas.')
  if(!total('living') && !total('studio'))warnings.push('Revisa dónde está el estar en el plano.')
  if(!program.kitchen)warnings.push('Confirma el frente de cocina sobre el muro del mesón.')
  if(!program.entrance)warnings.push('Marca la puerta principal para comprobar la circulación.')
  return {program,...(primary?{primary:profiles.indexOf(primary)}:{}),warnings,confidence}
}
