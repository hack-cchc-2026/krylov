import {drawing} from './plan-lines.js'
// Vectorización local de planos ortogonales con fondo claro. Trabaja con
// píxeles RGBA y no consulta servicios externos ni conserva la imagen.
// En la salida x apunta a la derecha y z hacia abajo en el dibujo.
const invalid='No distingo el perímetro. Usa una planta vista desde arriba, con muros rectos oscuros sobre fondo claro.'
function requirePlan(ok,reason=invalid) {
  if(!ok) throw new Error(reason)
}
const round=n=>Math.round(n*1000)/1000

// Separa el trazo principal del papel y de los detalles en tinta clara.
// Al aplastar transparencias sobre blanco se puede leer un PNG sin fondo.
function ink({data,width,height}) {
  const count=width*height
  requirePlan(Number.isInteger(width) && Number.isInteger(height) && Math.min(width,height)>=60 &&
    count<=5000000 && data?.length===4*count,'Usa un plano legible de hasta cinco megapíxeles.')
  const gray=new Uint8Array(count)
  const hist=new Uint32Array(256)
  for(let i=0,p=0;i<count;i++,p+=4) {
    const value=(77*data[p]+150*data[p+1]+29*data[p+2])>>8
    const shade=Math.round(255-(255-value)*data[p+3]/255)
    gray[i]=shade
    hist[shade]++
  }
  function tone(fraction){
    let total=0
    for(let i=0;i<256;i++)if((total+=hist[i])>=fraction*count)return i
    return 255
  }
  const paper=tone(.8)
  let stroke=tone(.008)
  if(paper-stroke<=45)stroke=tone(.0015)
  requirePlan(paper>=175 && paper-stroke>45)
  const threshold=stroke+(paper-stroke)*.35
  let amount=0
  for(let i=0;i<count;i++){
    gray[i]=Number(gray[i]<=threshold)
    amount+=gray[i]
  }
  requirePlan(amount<count*.34 && amount>count*.0015)
  return {mask:gray,amount}
}

// Busca tramos rectos largos. El segundo paso exige tinta en la mayoría
// del espesor, para eliminar remates, interruptores y cruces de cotas.
function scan(mask,width,height,vertical,minRun) {
  const breadth=vertical?height:width
  const rows=vertical?width:height
  const step=vertical?width:1
  const stride=vertical?1:width
  const bands=[]
  const profile=new Uint16Array(breadth)
  const pieces=[]
  for(let y=0;y<rows;y++) {
    let span=0
    for(let x=0,p=y*stride;x<breadth;x++,p+=step) {
      span=mask[p]?span+1:0
      if(span<minRun)continue
      const b=bands.at(-1)
      if(b && b.end===y) b.end++
      else bands.push({start:y,end:y+1})
      break
    }
  }
  for(const {start,end} of bands) {
    const thickness=end-start
    if(thickness>minRun*.92)continue
    profile.fill(0)
    for(let y=start;y<end;y++)for(let x=0,p=y*stride;x<breadth;x++,p+=step)profile[x]+=mask[p]
    let first=-1, last=-1
    const threshold=Math.ceil(thickness*.63)
    for(let x=0;x<=breadth+1;x++){
      if(profile[x]>=threshold) {
        if(first<0)first=x
        last=x
      } else if(first>=0 && (x-last>1 || x>=breadth)){
        // Dentro de un eje ya comprobado interesa recuperar también los
        // tramos cortos que flanquean puertas o ventanas.
        if(last+1-first>=Math.min(minRun,Math.max(thickness*2.4,minRun*.43)))
          pieces.push({vertical,pos:(start+end)/2,from:first,to:last+1,thickness})
        first=-1
      }
    }
  }
  return pieces
}

const length=s=>s.to-s.from
// En dibujos CAD sin relleno, dos líneas largas y muy próximas describen
// las caras del mismo muro. Solo se unen si ese patrón se repite, para no
// convertir una línea auxiliar aislada en el espesor de una fachada.
function pairStrokes(lines,limit) {
  if(lines.length<6 || lines.length>360)return lines
  const used=new Set(),pairs=[]
  for(const a of lines) {
    if(used.has(a))continue
    let partner,spacing=Infinity
    for(const b of lines) {
      if(a===b || used.has(b) || a.vertical!==b.vertical)continue
      const gap=Math.abs(a.pos-b.pos)
      if(gap>limit || gap>=spacing || gap<2.3*Math.max(a.thickness,b.thickness))continue
      if(Math.min(length(a),length(b))<gap*3)continue
      if(Math.max(Math.abs(a.from-b.from),Math.abs(a.to-b.to))>gap*1.6+1)continue
      partner=b
      spacing=gap
    }
    if(!partner)continue
    used.add(a)
    used.add(partner)
    pairs.push({vertical:a.vertical,pos:(a.pos+partner.pos)/2,
      from:(a.from+partner.from)/2,to:(a.to+partner.to)/2,
      thickness:spacing+(a.thickness+partner.thickness)/2})
  }
  if(pairs.length<3 || !pairs.some(p=>p.vertical) || !pairs.some(p=>!p.vertical))return lines
  return [...pairs,...lines.filter(s=>!used.has(s))]
}

function structure(lines,width,height,amount) {
  requirePlan(lines.length>=4 && lines.length<3000)
  const ranked=lines.slice().sort((a,b)=>b.thickness-a.thickness)
  const total=lines.reduce((n,s)=>n+s.thickness*length(s),0)
  let accumulated=0
  const typical=ranked.find(s=>(accumulated+=s.thickness*length(s))>=total*.42).thickness
  // Por debajo de dos píxeles hay que admitir trazos sin relleno.
  const min=typical<=2?1:Math.max(2,typical*.43)
  let walls=lines.filter(s=>s.thickness>=min && s.thickness<=typical*2.5 && length(s)>=s.thickness*2.4)
  requirePlan(walls.length>=4 && walls.length<=180)
  function joined(a,b) {
    const r=(a.thickness+b.thickness)*.75+2
    return a.vertical!==b.vertical && a.from<=b.pos+r && a.to>=b.pos-r && b.from<=a.pos+r && b.to>=a.pos-r
  }
  // Un trazo aislado puede cerrar parte de una fachada con ventanas.
  // Se conserva si comparte eje con otro conectado a los tabiques.
  const connected=walls.filter(a=>walls.some(b=>joined(a,b)))
  requirePlan(connected.length>=4)
  walls=walls.filter(s=>connected.some(b=>s.vertical===b.vertical && Math.abs(s.pos-b.pos)<=typical*.65+1))
  // Evita que un marco del papel agrande el departamento. Si un rectángulo
  // delgado encierra todos los demás muros sin tocarlos, se descarta.
  const positions=v=>walls.filter(s=>s.vertical===v).map(s=>s.pos)
  let left=Math.min(...positions(true)), right=Math.max(...positions(true))
  let top=Math.min(...positions(false)), bottom=Math.max(...positions(false))
  const edge=s=>s.vertical?(s.pos===left || s.pos===right):(s.pos===top || s.pos===bottom)
  const border=walls.filter(edge)
  const inside=walls.filter(s=>!edge(s))
  if(border.length===4 && inside.length>=4 &&
    border.every(s=>length(s)>=(s.vertical?height:width)*.82 && inside.every(t=>!joined(s,t))) &&
    inside.every(s=>s.from>(s.vertical?top:left)+typical && s.to<(s.vertical?bottom:right)-typical))walls=inside
  const xs=positions(true),ys=positions(false)
  left=Math.min(...xs); right=Math.max(...xs)
  top=Math.min(...ys); bottom=Math.max(...ys)
  const w=right-left, h=bottom-top
  requirePlan(w>=width*.21 && h>=height*.21 && Math.min(w,h)>typical*6)
  requirePlan(Math.max(w/h,h/w)<7,'Recorta el plano para mostrar solo el departamento completo.')
  const area=walls.reduce((sum,s)=>sum+length(s)*s.thickness,0)
  requirePlan(area>amount*.26 && area<w*h*.39)
  for(const s of walls) {
    const from=s.vertical?top:left,to=s.vertical?bottom:right
    const crossings=walls.filter(t=>joined(s,t))
    function endAt(p) {
      const crossing=crossings.filter(t=>Math.abs(t.pos-p)<=t.thickness*.8+2)
        .sort((a,b)=>Math.abs(a.pos-p)-Math.abs(b.pos-p))[0]
      return crossing?.pos ?? Math.max(from,Math.min(p,to))
    }
    s.from=endAt(s.from);s.to=endAt(s.to)
  }
  const frame={x:left,y:top,width:w,height:h}
  checkPerimeter(walls,frame)
  return {frame,walls,typical}
}

function checkPerimeter(walls,{x,y,width,height},tolerance=0) {
  for(const [index,pos] of [x,x+width,y,y+height].entries()) {
    const vertical=index<2
    requirePlan(walls.filter(s=>s.vertical===vertical && Math.abs(s.pos-pos)<=tolerance)
      .reduce((sum,s)=>sum+length(s),0)>=(vertical?height:width)*.13)
  }
}

// Rejilla de recintos. Las interrupciones de un mismo eje se usan solo
// para separar ambientes. En la geometría se conservan todos los vanos.
function enclosures(walls,frame,typical,meter,tiles,byRoom) {
  function coordinates(vertical){
    const sorted=[...new Set(walls.filter(s=>s.vertical===vertical).map(s=>s.pos))].sort((a,b)=>a-b)
    const axes=[]
    for(const n of sorted)if(!axes.length || n-axes.at(-1)>typical*.75)axes.push(n)
    axes[axes.length-1]=sorted.at(-1)
    return axes
  }
  const xs=coordinates(true),ys=coordinates(false)
  const nx=xs.length-1,ny=ys.length-1
  requirePlan(nx>0 && ny>0 && nx<=42 && ny<=42)
  function boundary(vertical,pos,a,b){
    const portions=walls.filter(s=>s.vertical===vertical && Math.abs(s.pos-pos)<=typical*.75)
    const covered=portions.reduce((n,s)=>n+Math.max(0,Math.min(b,s.to)-Math.max(a,s.from)),0)
    if(covered>=(b-a)*.36)return true
    const first=Math.min(...portions.map(s=>s.from)),last=Math.max(...portions.map(s=>s.to))
    const outside=vertical?pos===xs[0] || pos===xs[nx]:pos===ys[0] || pos===ys[ny]

    if(first<=a && last>=b && portions.length>1) {
      const previous=Math.max(...portions.filter(s=>s.from<=a).map(s=>s.to))
      const next=Math.min(...portions.filter(s=>s.to>=b).map(s=>s.from))
      if(outside) {
        // Si ambos extremos vuelven al interior, la fachada se retranquea.
        const key=(vertical?xs[0]:ys[0])===pos?'from':'to'
        const returns=p=>walls.some(t=>t.vertical!==vertical && Math.abs(t.pos-p)<.01*typical && Math.abs(t[key]-pos)<.01*typical)
        if((next-previous)*meter>1.28 && returns(previous) && returns(next))return false
        return true
      }
      if((next-previous)*meter<=1.28)return true
      // En una planta escalonada un ventanal exterior puede estar lejos del
      // borde de la caja. No debe inundarse el recinto desde la terraza.
      if((next-previous)*meter<6 && previous<next) {
        const across=walls.filter(s=>s.vertical===vertical && s.from<b && s.to>a)
        if(!across.some(s=>s.pos<pos) || !across.some(s=>s.pos>pos))return true
      }
    }
    return covered>typical && (b-a-covered)*meter<=1.16
  }
  const grid=Array.from({length:nx},(_,i)=>Array.from({length:ny},(_,j)=>({
    i,j,id:-1,
    west:boundary(true,xs[i],ys[j],ys[j+1]),
    east:boundary(true,xs[i+1],ys[j],ys[j+1]),
    north:boundary(false,ys[j],xs[i],xs[i+1]),
    south:boundary(false,ys[j+1],xs[i],xs[i+1])
  })))
  const rooms=[]
  let area=0
  for(const seed of grid.flat()){
    if(seed.id!==-1)continue
    const group=[seed]
    seed.id=0
    let inside=true, size=0
    for(const cell of group) {
      const {i,j}=cell
      size+=(xs[i+1]-xs[i])*(ys[j+1]-ys[j])
      function visit(other,blocked){
        if(blocked)return
        if(!other){inside=false;return}
        if(other.id!==-1)return
        other.id=0
        group.push(other)
      }
      visit(grid[i-1]?.[j],cell.west)
      visit(grid[i+1]?.[j],cell.east)
      visit(grid[i][j-1],cell.north)
      visit(grid[i][j+1],cell.south)
    }
    if(!inside)continue
    area+=size
    if(tiles)for(const {i,j} of group)tiles.push([xs[i],ys[j],xs[i+1],ys[j+1]])
    // En un recinto en L se proporciona el rectángulo útil más grande sin
    // atravesar tabiques. El resto del recinto sí se incluye al escalar.
    const cells=new Set(group)
    let best,maximum=0
    for(const {i,j} of group){
      let limit=ny
      for(let m=i;m<nx;m++){
        for(let n=j;n<limit;n++){
          const c=grid[m][n]
          if(!cells.has(c) || (m!==i && c.west) || (n!==j && c.north)){
            limit=n
            break
          }
        }
        if(limit===j)break
        const width=xs[m+1]-xs[i],depth=ys[limit]-ys[j]
        const score=width*depth
        if(score>maximum) {
          maximum=score
          best={x:xs[i]+width/2,z:ys[j]+depth/2,width,depth}
        }
      }
    }
    if(best && Math.min(best.width,best.depth)*meter>=.85) {
      if(byRoom)best.tiles=group.map(({i,j})=>[xs[i],ys[j],xs[i+1],ys[j+1]])
      rooms.push(best)
    }
  }
  requirePlan(area>frame.width*frame.height*.37 && rooms.length>0)
  rooms.sort((a,b)=>b.width*b.depth-a.width*a.depth || a.z-b.z)
  return {rooms,area}
}

// Reconstrucción en metros para el editor y el servidor. Nunca se confía
// en una lista de recintos enviada por un cliente ni se necesita el raster.
function measurePlan({width,depth,walls}={},tiles,byRoom=false) {
  requirePlan([width,depth].every(n=>Number.isFinite(n) && n>0) &&
    Array.isArray(walls) && walls.length>=4 && walls.length<=240)
  const spans=walls.map(s=>{
    const {x1,z1,x2,z2,thickness}=s || {}
    requirePlan([x1,z1,x2,z2,thickness].every(Number.isFinite) &&
      thickness>0 && (x1===x2)!==(z1===z2) &&
      Math.max(Math.abs(x1),Math.abs(x2))<=width/2+.002 &&
      Math.max(Math.abs(z1),Math.abs(z2))<=depth/2+.002)
    const vertical=x1===x2
    const a=vertical?z1:x1,b=vertical?z2:x2
    return {vertical,pos:vertical?x1:z1,from:Math.min(a,b),to:Math.max(a,b),thickness}
  })
  const frame={x:-width/2,y:-depth/2,width,height:depth}
  checkPerimeter(spans,frame,.002)
  const thickness=spans.map(s=>s.thickness).sort((a,b)=>a-b)[Math.floor(spans.length/2)]
  return enclosures(spans,frame,thickness,1,tiles,byRoom)
}

// El diagrama solar recorta las sombras a los mismos recintos que el trazador.
export function floorTiles(plan) {
  const tiles=[]
  measurePlan(plan,tiles)
  return tiles
}

// Suma todas las celdas interiores, incluso las partes de recintos en L
// que no pertenecen al mayor rectángulo disponible para amoblar.
export function enclosedArea(plan) {
  return round(measurePlan(plan).area)
}

export function retraceRooms(plan,withTiles=false) {
  const {rooms}=measurePlan(plan,null,withTiles)
  return rooms.map(r=>({x:round(r.x),z:round(r.z),width:round(r.width),depth:round(r.depth),
    ...(withTiles?{tiles:r.tiles}:{})}))
}

// Las etiquetas y servicios viajan en metros, como los muros. Las coordenadas
// de un rótulo se mantienen dentro de su recinto aunque cambie el orden por área.
export function transformProgram(program,scale=1,axis) {
  const next={...program}
  const transform=({x,z,...rest})=>({...rest,x:round(x*scale*(axis==='x'?-1:1)) || 0,
    z:round(z*scale*(axis==='z'?-1:1)) || 0})
  if(program.labels)next.labels=program.labels.map(transform)
  for(const key of ['kitchen','washer','entrance'])if(program[key]) {
    const point=transform(program[key])
    if(axis && point.angle!==undefined)point.angle=mirrorNorth(point.angle,axis)
    next[key]=point
  }
  return next
}

// Espeja el plano sobre el eje x (izquierda ↔ derecha) o z (arriba ↔ abajo).
// Conserva grosores y marco, y reconstruye los recintos desde los muros.
// La resta con cero evita el cero negativo en la salida.
export function mirrorPlan(plan,axis='x') {
  requirePlan(['x','z'].includes(axis),'El eje del espejo debe ser x o z.')
  const flip=axis==='x'
  const walls=plan.walls.map(({x1,z1,x2,z2,thickness})=>flip?
    {x1:round(0-x1),z1,x2:round(0-x2),z2,thickness}:
    {x1,z1:round(0-z1),x2,z2:round(0-z2),thickness})
  const next={...plan,walls}
  if(plan.program)next.program=transformProgram(plan.program,1,axis)
  next.rooms=retraceRooms(next)
  if(plan.primary!==undefined) {
    const room=(plan.rooms ?? retraceRooms(plan))[plan.primary]
    const x=flip?-room.x:room.x,z=flip?room.z:-room.z
    next.primary=retraceRooms(next,true).findIndex(r=>r.tiles.some(([l,t,h,b])=>l<=x && x<=h && t<=z && z<=b))
    requirePlan(next.primary>=0)
  }
  return next
}

// El norte se mide en grados horarios desde arriba. Un espejo en x invierte
// el sentido del giro y uno en z lo refleja respecto del eje horizontal.
export function mirrorNorth(north,axis='x') {
  requirePlan(Number.isFinite(north) && north>=0 && north<360,'El norte debe estar entre 0° y 359,99°.')
  requirePlan(['x','z'].includes(axis),'El eje del espejo debe ser x o z.')
  const value=axis==='x'?360-north:180-north+360
  return round(value%360)
}

const validCalibration=c=>!!c && Number.isFinite(c.pixels) && Number.isFinite(c.meters) &&
  c.pixels>=8 && c.meters>=.2 && c.meters<=200
const areaText=n=>String(Math.round(n*100)/100).replace('.',',')

// La escala nace de una cota conocida: dos puntos del dibujo (en píxeles) y la
// distancia real entre ellos (en metros). Sustituye la escala deducida de la
// superficie declarada, por lo que el área resultante pasa a ser una prueba.
export function calibrate(plan,{pixels,meters}={},frame=plan?.frame,declaredArea) {
  requirePlan(validCalibration({pixels,meters}),'Indica una cota de al menos 8 píxeles y 0,2 m.')
  requirePlan(frame && frame.width>0 && plan.width>0,'Falta el marco del plano para calibrar.')
  const factor=(meters/pixels)/(plan.width/frame.width)
  const walls=plan.walls.map(({x1,z1,x2,z2,thickness})=>({
    x1:round(x1*factor),z1:round(z1*factor),x2:round(x2*factor),z2:round(z2*factor),
    thickness:round(Math.max(.04,Math.min(.6,thickness*factor)))}))
  const next={...plan,width:round(plan.width*factor),depth:round(plan.depth*factor),walls}
  next.rooms=retraceRooms(next)
  if(plan.program)next.program=transformProgram(plan.program,factor)
  next.calibration={pixels,meters}
  const area=enclosedArea(next)
  return {plan:next,area,areaDelta:declaredArea>0?round(area-declaredArea):null}
}

// Un plano solo queda verificado con una cota medida y una superficie que
// coincide con la declarada. Lo demás es un borrador pendiente de revisión.
export function verifyPlan(plan,declaredArea) {
  const reasons=[]
  let area=null
  try {area=enclosedArea(plan)} catch {reasons.push('No se pudo medir la superficie del plano.')}
  if(!(declaredArea>0))reasons.push('Falta la superficie declarada de la unidad.')
  if(!validCalibration(plan?.calibration))reasons.push('Falta calibrar el plano con una cota medida.')
  if(area!==null && declaredArea>0 && Math.abs(area-declaredArea)>Math.max(.05,.01*declaredArea))
    reasons.push('La superficie del plano ('+areaText(area)+' m²) no coincide con la declarada ('+areaText(declaredArea)+' m²).')
  return {status:reasons.length?'pending':'verified',reasons}
}

// Recorta un rectángulo de la imagen de una planta de piso, para trazar una
// sola unidad. Devuelve una copia: la imagen original no se modifica.
export function cropImage({data,width,height},rect) {
  const x=Math.round(rect?.x),y=Math.round(rect?.y),w=Math.round(rect?.width),h=Math.round(rect?.height)
  requirePlan([x,y,w,h].every(Number.isFinite) && x>=0 && y>=0 && w>=16 && h>=16 && x+w<=width && y+h<=height,
    'El recorte debe quedar dentro del plano y medir al menos 16 × 16 píxeles.')
  const out=new Uint8ClampedArray(w*h*4)
  for(let row=0;row<h;row++)
    out.set(data.subarray(4*((y+row)*width+x),4*((y+row)*width+x+w)),4*row*w)
  return {data:out,width:w,height:h}
}

// Compatibilidad con consumidores que solo conocen los rectángulos del trazado.
export function bedroomsFor(rooms) {
  return rooms.slice(1).filter(r=>r.width*r.depth>=6.6)
    .sort((a,b)=>b.width*b.depth-a.width*a.depth || b.z-a.z || a.x-b.x)
}

export function tracePlan(imageData,area) {
  requirePlan(Number.isFinite(area) && area>0,'Indica primero la superficie en m² para estimar la escala del plano.')
  const {width,height,data}=imageData || {}
  try {return directTrace(imageData,area)}catch(error){
    if(error.message!==invalid)throw error
    if(!Number.isInteger(width) || !Number.isInteger(height) || Math.min(width,height)<60 ||
      width*height>5000000 || data?.length!==width*height*4)throw error
    const candidate=drawing(imageData,area)
    if(!candidate)throw error
    return {...serialize(candidate,area),estimated:true}
  }
}
function directTrace(imageData,area){
  const {width,height}=imageData || {}
  const {mask,amount}=ink(imageData || {})
  // Si un muro es más ancho que la longitud mínima, al barrerlo en el
  // sentido perpendicular podría parecer una franja continua de tinta.
  // Volver a medir con mayor longitud evita perder planos pequeños.
  for(const fraction of [.036,.07,.106]) {
    const minRun=Math.max(7,Math.round(Math.min(width,height)*fraction))
    const segments=[...scan(mask,width,height,false,minRun),...scan(mask,width,height,true,minRun)]
    if(segments.some(s=>s.vertical) && segments.some(s=>!s.vertical))
      return model(segments,width,height,amount,area)
  }
  throw new Error(invalid)
}

function model(segments,width,height,amount,area) {
  const limit=Math.min(Math.min(width,height)*.04,.26*Math.sqrt(width*height/area))
  return serialize(structure(pairStrokes(segments,limit),width,height,amount),area)
}
function serialize({frame,walls,typical},area){
  const grid=enclosures(walls,frame,typical,Math.sqrt(area/(frame.width*frame.height)))
  const scale=Math.sqrt(area/grid.area)
  const x=n=>round((n-frame.x-frame.width/2)*scale)
  const z=n=>round((n-frame.y-frame.height/2)*scale)
  const distance=n=>round(n*scale)
  const spans=walls.map(s=>{
    const thickness=round(Math.max(.06,Math.min(.4,s.thickness*scale)))
    return s.vertical?
      {x1:x(s.pos),z1:z(s.from),x2:x(s.pos),z2:z(s.to),thickness}:
      {x1:x(s.from),z1:z(s.pos),x2:x(s.to),z2:z(s.pos),thickness}
  }).filter(s=>Math.abs(s.x2-s.x1)+Math.abs(s.z2-s.z1)>.04)
  const plan={width:distance(frame.width),depth:distance(frame.height),frame,walls:spans}
  return {...plan,rooms:retraceRooms(plan)}
}
