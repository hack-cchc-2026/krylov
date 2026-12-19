import {CatmullRomCurve3,Vector3} from 'three'
import {shot} from './tour.js'

// El ojo y la línea de visión se validan contra los mismos muros en metros
// que usa el modelo. El margen impide que la cámara atraviese los zócalos.
export function planTour(plan,contains) {
  const halfX=plan.width/2,halfZ=plan.depth/2
  const walls=plan.walls.map(w=>({
    x:(w.x1+w.x2)/2,z:(w.z1+w.z2)/2,
    w:(Math.abs(w.x2-w.x1)+w.thickness)/2,d:(Math.abs(w.z2-w.z1)+w.thickness)/2
  }))
  const inside=p=>p.y<plan.height-.045 && contains(p.x,p.z)
  const clear=(x,z,margin=.14)=>Math.abs(x)<halfX-margin && Math.abs(z)<halfZ-margin && contains(x,z) &&
    !walls.some(w=>Math.abs(w.x-x)<w.w+margin && Math.abs(w.z-z)<w.d+margin)
  function canVisit(x,z,pieces) {
    if(!clear(x,z)) return false
    return !pieces.some(({place:p,item:i})=>i.kind!=='rug' &&
      Math.abs(x-p.x)<.11+(p.angle%180?i.depth:i.width)/200 &&
      Math.abs(z-p.z)<.11+(p.angle%180?i.width:i.depth)/200)
  }
  function line(a,b,margin) {
    const length=Math.ceil(Math.hypot(a.x-b.x,a.z-b.z)/.09)
    for(let i=1;i<length;i++){
      if(!clear(a.x+(b.x-a.x)*i/length,a.z+(b.z-a.z)*i/length,margin))return false
    }
    return true
  }
  // Al cambiar de habitación se buscan pasos transitables entre los tabiques.
  function path(a,b) {
    if(line(a,b,.1)) return null
    const stride=Math.max(.18,Math.max(plan.width,plan.depth)/100)
    const visited=new Set(), queue=[{eye:a}]
    for(let i=0;i<queue.length && i<12000;i++) {
      const node=queue[i],p=node.eye
      if(line(p,b,.14)){
        const anchors=[b]
        let point=node
        while(point) {
          while(point.parent && line(anchors[0],point.parent.eye,.14)) point=point.parent
          anchors.unshift(point.eye)
          point=point.parent
        }
        return new CatmullRomCurve3(anchors,false,'catmullrom',.18)
      }
      for(const [dx,dz] of [[1,0],[0,1],[-1,0],[0,-1]]) {
        const x=p.x+dx*stride,z=p.z+dz*stride
        const key=Math.round(x/stride)+','+Math.round(z/stride)
        if(visited.has(key))continue
        visited.add(key)
        if(clear(x,z,.17) && line(p,{x,z},.12)) queue.push({eye:new Vector3(x,1.38,z),parent:node})
      }
    }
    return new CatmullRomCurve3([a,new Vector3(a.x,plan.height+1,a.z),new Vector3(b.x,plan.height+1,b.z),b])
  }
  function cameras(placements,pieces) {
    const room=plan.rooms[0]
    function frame(p,detail=false) {
      const {kind,x,z,angle}=p
      const y=detail?({bed:.67,rug:.13,coffee:.38,night:.51,sofa:.65,washer:.61}[kind]??.82):.97
      const az=angle*Math.PI/180
      const distance=detail?2.05:3.34
      const side=detail?.33:.56
      let best,cost=Infinity
      for(const turn of [side,-side,.18,-.18,.78,-.78,1.15,-1.15,1.55,-1.55,2.35,-2.35,Math.PI]){
        for(let r=distance;r>=.68;r-=.19) {
          const ex=x+Math.sin(az+turn)*r,ez=z+Math.cos(az+turn)*r
          const score=distance-r+Math.abs(Math.abs(turn)-side)*.92+(canVisit(ex,ez,pieces)?0:1.7)
          if(score>=cost || !clear(ex,ez,.24) || !line(p,{x:ex,z:ez},.045)) continue
          best=shot([x,y,z],[ex,detail?1.22:1.37,ez])
          cost=score
        }
      }
      return best
    }
    const inspection={}
    for(const p of placements) inspection[p.kind]??=frame(p,true)
    const center={...room,angle:0}
    const fallback=frame(center) || shot([room.x,1,room.z],[room.x,1.4,room.z+.4])
    const view=(kind,other)=>frame(placements.find(p=>p.kind===kind) || other || center) || fallback
    const bed=plan.rooms[1]
    return {inspection,inside:view('sofa'),bedroom:view('bed',bed && {...bed,angle:0}),
      living:view('dining'),kitchen:view('washer')}
  }
  return {inside,canVisit,path,cameras}
}
