// Cada tramo se expresa sobre un eje local. La distancia al eje siempre es
// ortogonal, de modo que se conservan los espesores que devuelve el trazado.
function segment(w) {
  const alongZ = Math.abs(w.z1-w.z2)>Math.abs(w.x1-w.x2)
  const [a,b,d] = alongZ ? [w.z1,w.z2,(w.x1+w.x2)/2] : [w.x1,w.x2,(w.z1+w.z2)/2]
  const t = Number.isFinite(w.thickness) ? Math.min(.55,Math.max(.03,w.thickness)) : .12
  return {a:Math.min(a,b), b:Math.max(a,b), d, t, alongZ}
}

export function bounds({alongZ,a,b,d,t}) {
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
export const unique=values=>[...new Set(values.map(x=>Math.round(x*1e4)/1e4))].sort((a,b)=>a-b)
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

// La pared de un baño puede terminar en una T justo en el jambaje. En ese
// caso el vano no está entre dos tramos colineales. También se comprueban
// los límites compartidos de los recintos para reservar esas puertas.
export function thresholds(rooms,edges) {
  const result=[]
  const sides=[new Map(),new Map()]
  for(const room of rooms) for(const [x,z,X,Z] of room.tiles) {
    for(const [i,d,a,b] of [[0,z,x,X],[0,Z,x,X],[1,x,z,Z],[1,X,z,Z]]) {
      if(!sides[i].has(d))sides[i].set(d,new Map())
      const key=a+','+b,side=sides[i].get(d),other=side.get(key)
      if(!other)side.set(key,room)
      else if(other!==room) {
        const alongZ=!!i
        let gaps=[[a,b]]
        for(const edge of edges)if(edge.alongZ===alongZ && Math.abs(edge.d-d)<edge.t) {
          gaps=gaps.flatMap(([u,v])=>[[u,Math.min(v,edge.a)],[Math.max(u,edge.b),v]].filter(([l,r])=>r-l>.15))
        }
        for(const [u,v] of gaps)result.push({a:u,b:v,d,alongZ,t:.12})
      }
    }
  }
  return result
}
