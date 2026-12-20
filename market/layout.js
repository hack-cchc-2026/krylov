import {extendKitchen} from './kitchen-extension.js'
import {mirrorNorth,mirrorPlan} from '../public/plan-trace.js'
import {groupsFor,pieceId,capacities} from './layout-groups.js'
import {siteFor,round,overlaps,footprint,inside} from './layout-space.js'

export {capacities}
export {fitsPlacement} from './layout-space.js'

// Muestras simétricas del tramo, incluidos ambos extremos y el centro.
// La métrica está en metros y nunca depende del signo de x o de z.
function samples(lo,hi) {
  if(hi<lo-.001)return []
  const count=Math.min(18,Math.ceil((hi-lo)/.27))
  if(count<=0)return [round(lo)]
  const values=Array.from({length:count+1},(_,i)=>round(lo+(hi-lo)*i/count))
  if(count%2)values.push(round((hi+lo)/2))
  return values
}

const rotations=[[0,0,1],[90,1,0],[180,0,-1],[270,-1,0]]
function candidates(group,room,variant,site,roomRank) {
  const {w,d,parts,loss}=variant
  const {anchor,key}=group
  const best=[]
  for(const [angle,s,c] of rotations) {
    if(anchor && angle!==anchor.angle || key==='dining' && angle>=180)continue
    const options=[]
    // u es transversal al conjunto y v apunta hacia delante. En planta
    // irregular también se admite una pieza que cruce dos celdas contiguas.
    const u=(x,z)=>x*c-z*s,v=(x,z)=>x*s+z*c
    const us=[],vs=[]
    for(const [x,z,X,Z] of room.tiles){us.push(u(x,z),u(X,Z));vs.push(v(x,z),v(X,Z))}
    const left=Math.min(...us),right=Math.max(...us),back=Math.min(...vs),end=Math.max(...vs)
    if(right-left<w+.16 || end-back<d+.16)continue
    if(key==='bed' && (right-left<parts[0].w+.72 || end-back<d+.52))continue
    const transverse=samples(left+w/2+.15,right-w/2-.15)
    const center=(left+right)/2
    function tryAt(a,b,score) {
      if(b+d>end-.075 || b<back+.075)return
      const box={x:round(c*a+s*(b+d/2)),z:round(c*(b+d/2)-s*a),w:s?d:w,d:s?w:d}
      if(!inside(room,box))return
      const list=[],boxes=[]
      let kitchen
      for(const part of parts) {
        const {kind}=part
        const x=round(c*(a+part.x)+s*(b+part.z)),z=round(c*(b+part.z)-s*(a+part.x))
        const p={kind,x,z,angle:(angle+part.angle)%360}
        const actual=footprint(p,part.w,part.d)
        if(!site.allows(room,actual))return
        boxes.push(actual)
        if(kind==='kitchen')kitchen={x,z,angle,width:part.w,depth:part.d}
        else list.push({...p,roomId:room.id,id:pieceId(room,kind,list.filter(q=>q.kind===kind).length),
          ...(part.sku?{sku:part.sku}:{})})
      }
      const front=key==='kitchen'?.58:key==='washer'?.45:key==='sofa' && list.length===1?.48:0
      if(front) {
        const area={x:box.x+s*front/2,z:box.z+c*front/2,w:box.w+front*Math.abs(s),d:box.d+front*Math.abs(c)}
        if(!inside(room,area))return
        Object.assign(box,area)
      }
      // El frente de cocina debe quedar apoyado en un tramo macizo. Se
      // prefiere junto al acceso y próximo a las otras instalaciones.
      if(key==='kitchen' && !anchor) {
        const wet=site.rooms.find(r=>r.type==='bathroom')
        for(const near of [site.entry,wet])if(near)score+=Math.hypot(box.x-near.x,box.z-near.z)
      }
      options.push({box,boxes,list,kitchen,score:round(score+roomRank*3),loss,key})
    }
    if(group.wall) {
      for(const edge of site.edges) {
        if(edge.alongZ!==!!s)continue
        const base=edge.d*(s||c)
        if(base<back-.01 || base+d>end-.08)continue
        const b=base+edge.t/2+.06
        const start=Math.min(edge.a*(c||-s),edge.b*(c||-s)),finish=start+edge.b-edge.a
        const solid=key==='kitchen' || key==='washer'
        const min=Math.max(start+.015,left+.15)+w/2,max=Math.min(finish-.015,right-.15)-w/2
        if(solid && max<min)continue
        if(anchor) {
          const coordinate=u(anchor.x,anchor.z)
          if(Math.abs(base-v(anchor.x,anchor.z))>.10 || coordinate<start-.1 || coordinate>finish+.1)continue
          const preferred=coordinate-parts[0].x
          // Muestrear el intervalo real de la cubierta. Cerca de una puerta
          // puede haber pocos centímetros entre el marco y la placa.
          const margin=parts[0].w/2
          const lo=Math.max(min,preferred-margin),hi=Math.min(max,preferred+margin)
          const choices=key==='washer'?[coordinate]:[Math.max(min,Math.min(max,preferred)),...samples(lo,hi)]
          for(const a of choices)if(Math.abs(a-preferred)<=margin+.01)
            tryAt(a,b,Math.abs(a-preferred)*5)
        }else{
          const choices=solid?samples(min,max):transverse.filter(a=>a>=start && a<=finish)
          for(const a of choices)tryAt(a,b,Math.abs(a-center)*.35+Math.abs(a-(start+finish)/2)*.08)
        }
      }
    }else{
      const forwards=samples(back+.15,end-d-.15)
      for(const a of transverse)for(const b of forwards) {
        const side=Math.abs(a-center),depth=Math.abs(b+d/2-(back+end)/2)
        const nearest=Math.min(b-back,end-b-d)
        const score=key==='dining'?Math.hypot(side,depth):nearest*1.2+side*.45
        tryAt(a,b,score)
      }
    }
    // Conservar alternativas en cada orientación y zona. Un único mínimo
    // local puede dejar el comedor fuera de una planta que sí lo admite.
    options.sort((a,b)=>a.score-b.score)
    const kept=[]
    for(const choice of options){
      if(kept.some(other=>Math.hypot(choice.box.x-other.box.x,choice.box.z-other.box.z)<.32))continue
      kept.push(choice)
      if(kept.length===(group.wall?6:key==='dining'?60:20))break
    }
    best.push(...kept)
  }
  return best
}

function conflict(a,b) {
  const gap=a.key==='dining' || b.key==='dining'?.34:.22
  if(!overlaps(a.box,b.box,gap))return false
  // Los veladores no ocupan el largo de la cama. Se conserva el espacio
  // lateral bajo ellos, por ejemplo para una silla de escritorio.
  if(a.key==='desk' && b.key==='bed' || b.key==='desk' && a.key==='bed')
    return a.boxes.some(x=>b.boxes.some(y=>overlaps(x,y,.18)))
  return true
}

// Retroceso con poda por cobertura, prioridad y talla. El límite es de
// intentos, no de reloj, para obtener el mismo resultado al reflejar.
function choose(groups,site) {
  const count=groups.length
  const ordered=groups.map((group,i)=>({i,options:group.rooms.flatMap((room,rank)=>
    group.variants.flatMap(v=>candidates(group,room,v,site,rank)))
    .sort((a,b)=>a.loss-b.loss || a.score-b.score)}))
  // Antes de retirar el refrigerador se prueban todos los anchos de
  // mesón. Un frente confirmado no se traslada para ganar otro mueble.
  for(const {i,options} of ordered)if(groups[i].key==='kitchen' && options[0]?.list.length) {
    const first=options.findIndex(c=>!c.list.length)
    if(first>=0)options.length=first
  }
  const order=group=>group.anchor?0:group.key==='kitchen'?1:group.key==='bed'?2:group.key==='sofa'?3:4
  ordered.sort((a,b)=>order(groups[a.i])-order(groups[b.i]) || a.i-b.i)
  const current=Array(count).fill(null)
  let budget=8000,checks=site.checkLimit,best=current.slice(),placed=0,priority=0,quality=Infinity
  function visit(pending,total,rank,loss) {
    // Se acota la cobertura con las opciones todavía compatibles. Al
    // descartar una talla no se recorren los dormitorios independientes.
    let ceiling=total,score=rank,cost=loss
    for(const {i,options} of pending)if(options.length) {
      ceiling++
      score+=2**(count-i-1)
      cost+=options[0].loss
    }
    if(ceiling<placed || ceiling===placed && (score<priority || score===priority && cost>=quality))return
    if(!pending.length) {
      checks--
      if(!site.clear(current.flatMap(p=>p?.boxes??[])))return
      best=current.slice()
      placed=total;priority=rank;quality=loss
      return
    }
    const [{i,options},...rest]=pending
    for(const choice of options) {
      if(--budget<=0 || checks<=0)return
      if(ceiling===placed && score===priority && cost+choice.loss-options[0].loss>=quality)return
      current[i]=choice
      const next=rest.map(group=>{
        if(!groups[group.i].rooms.some(room=>groups[i].rooms.includes(room)))return group
        return {i:group.i,options:group.options.filter(other=>!conflict(choice,other))}
      })
      visit(next,total+1,rank+2**(count-i-1),loss+choice.loss)
      current[i]=null
    }
    if(!options.length || !groups[i].anchor || groups[i].key!=='kitchen')visit(rest,total,rank,loss)
  }
  visit(ordered,0,0,0)
  return improveAccess(best,ordered,site)
}

// Preferir 60 cm entre conjuntos en la zona social, aunque un paso
// ajustado siga siendo transitable. La alfombra se puede pisar.
function separation(choice,other){
  let gap=.60
  if(other.key==='bed' || other.list[0] && other.list[0].roomId!==choice.list[0].roomId)return gap
  for(const a of choice.boxes)for(const b of other.boxes){
    if(a.kind==='rug' || b.kind==='rug')continue
    const dx=Math.max(0,Math.abs(a.x-b.x)-(a.w+b.w)/2)
    const dz=Math.max(0,Math.abs(a.z-b.z)-(a.d+b.d)/2)
    gap=Math.min(gap,Math.hypot(dx,dz))
  }
  return round(gap)
}

// Segunda pasada local. Conserva conjuntos, tallas, recintos y anclas.
// Sólo se invierte tiempo adicional si el primer recorrido es estrecho.
function improveAccess(best,ordered,site) {
  const blocks=()=>best.flatMap(p=>p?.boxes??[])
  let cost=site.clear(blocks(),.30)?0:1
  let checks=24
  for(const {i,options} of ordered.toReversed()){
    const current=best[i]
    if(!current || !['sofa','dining','desk'].includes(current.key))continue
    const others=best.filter(p=>p && p!==current)
    const margins=c=>others.map(p=>separation(c,p))
    const previous=margins(current)
    let accepted=current,width=Math.min(...previous)
    if(!cost && width>=.60)continue
    // Evitar que una mejora de ancho traslade el problema a otro paso.
    const alternatives=options.filter(c=>c!==current && c.loss===current.loss &&
      c.list[0].roomId===current.list[0].roomId && !others.some(p=>conflict(c,p)))
      .map(choice=>({choice,gaps:margins(choice)}))
      .filter(({gaps})=>gaps.every((g,j)=>g>=previous[j]))
      .map(({choice,gaps})=>({choice,gap:Math.min(...gaps)})).sort((a,b)=>b.gap-a.gap)
    for(const {choice,gap} of alternatives) {
      if(gap<width || !cost && gap===width || --checks<0)break
      best[i]=choice
      const boxes=blocks()
      const penalty=site.clear(boxes,.30)?0:1
      if((penalty<cost || penalty===cost && gap>width) && site.clear(boxes)) {
        accepted=choice
        width=gap
        cost=penalty
      }else best[i]=accepted
    }
  }
  return best
}

function arrange(plan,work,options) {
  const site=siteFor(plan)
  const groups=groupsFor(site,work,options)
  const selected=choose(groups,site)
  const placements=[],missing=[],omitted=[]
  let kitchen
  for(const [i,{label,key,optional}] of groups.entries()) {
    const choice=selected[i]
    if(!choice) {
      (optional?omitted:missing).push(label)
      continue
    }
    placements.push(...choice.list)
    if(choice.kitchen) {
      kitchen=choice.kitchen
      if(!choice.list.length)missing.push('refrigerador')
    }
    if(key==='dining' && choice.loss)omitted.push(choice.loss+' sillas de comedor')
  }
  if(kitchen && ['l','island'].includes(options.kitchenShape)){
    extendKitchen(site,kitchen,selected.flatMap(c=>c?.boxes??[]),options.kitchenShape)
    if(!kitchen.extension)omitted.push(options.kitchenShape==='l'?'retorno de cocina':'isla de cocina')
  }
  if(!site.washer && site.rooms.some(r=>r.type==='laundry'))omitted.push('lavadora sin conexión confirmada')
  if(!site.connected)missing.push('circulación entre recintos')
  return {placements,missing,omitted,...(kitchen?{kitchen}:{})}
}

// El sentido de los tramos se conserva al editar y reflejar una tipología.
// Resolver una sola orientación elimina el sesgo de desempate de los giros
// y permite reutilizar la búsqueda en todas sus unidades espejadas.
const cache=new Map()
export function layout(plan,work,options={}) {
  const reflections=[]
  for(const axis of ['x','z']){
    const direction=w=>w[axis+'2']-w[axis+'1']
    const wall=plan.walls.find(direction)
    if(wall && direction(wall)<0) {
      reflections.push(axis)
      plan=mirrorPlan(plan,axis)
    }
  }
  const dimensions=item=>item && [item.width,item.depth]
  const product=item=>item && [item.sku,...dimensions(item)]
  const key=JSON.stringify([plan.width,plan.depth,plan.walls,plan.program,plan.primary,work,options.seats,options.kitchenShape,options.twins,
    Object.keys(capacities).map(kind=>dimensions(options.items?.[kind])),options.compactBeds?.map(product),
    Object.entries(options.bedChoices??{}).map(([id,item])=>[id,product(item)])])
  if(!cache.has(key)) {
    if(cache.size>=72)cache.delete(cache.keys().next().value)
    cache.set(key,arrange(plan,work,options))
  }
  const result=structuredClone(cache.get(key))
  for(const axis of reflections) {
    for(const p of [...result.placements,result.kitchen,result.kitchen?.extension].filter(Boolean)){
      p[axis]=round(-p[axis])
      p.angle=mirrorNorth(p.angle,axis)
    }
  }
  return result
}
