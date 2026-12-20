// Segunda lectura para láminas amobladas. La tinta estructural se reconoce
// por el tono que se repite en trazos largos y planos en los dos ejes.
const median=xs=>xs.sort((a,b)=>a-b)[xs.length>>1]
const length=s=>s.to-s.from
function pigment({width:w,height:h,data},limit) {
  const shade=new Uint8Array(w*h),hits=[new Float64Array(256),new Float64Array(256)]
  let white=0
  for(let i=0;i<shade.length;i++){
    const [r,g,b,a]=[data[4*i],data[4*i+1],data[4*i+2],data[4*i+3]]
    const tone=255-Math.round((255-((77*r+150*g+29*b)>>8))*a/255)
    if(tone>=238)white++
    shade[i]=Math.max(r,g,b)-Math.min(r,g,b)>32?255:tone
  }
  if(white<.12*w*h)return null
  for(const v of [0,1]) {
    const stride=v?w:1
    for(let y=0;y<(v?w:h);y++){
      let n=0,sum=0
      for(let x=0,p=v?y:y*w;x<=(v?h:w);x++,p+=stride){
        const t=x===(v?h:w)?255:shade[p]
        if(t>162 || n && Math.abs(t-sum/n)>11){
          if(n>=limit)hits[v][Math.round(sum/n)]+=n*n
          n=sum=0
        }
        if(t<=162){n++;sum+=t}
      }
    }
  }
  let tone=0,best=0
  for(let i=0;i<163;i++){
    let x=0,y=0
    for(let j=Math.max(0,i-6);j<=i+6;j++){
      x+=hits[0][j]*(7-Math.abs(i-j))
      y+=hits[1][j]*(7-Math.abs(i-j))
    }
    if(x*y>best){best=x*y;tone=i}
  }
  if(!best)return null
  return {tone,shade}
}

// Separar bandas por intervalo evita perder una pared delgada aunque
// coincida en la misma fila con el borde de un armario o una mesa.
function scan(mask,w,h,vertical,min) {
  const stride=vertical?w:1
  const lines=[]
  let previous=[]
  for(let y=0;y<(vertical?w:h);y++){
    let start=-1,end=-1
    const current=[]
    for(let x=0,p=vertical?y:y*w;x<=(vertical?h:w)+2;x++,p+=stride) {
      if(x<(vertical?h:w)&&mask[p]) {
        if(start===-1)start=x
        end=x+1
      }else if(start>=0 && x-end>=1) {
        if(end-start>=min) {
          let match,score=.45
          for(const b of previous) {
            const value=(Math.min(end,b.to)-Math.max(start,b.from))/Math.max(end-start,b.to-b.from)
            if(value>score&&!current.includes(b)){match=b;score=value}
          }
          if(!match) {
            match={vertical,y,starts:[],ends:[]}
            lines.push(match)
          }
          match.starts.push(start)
          match.ends.push(end)
          match.from=start;match.to=end
          current.push(match)
        }
        start=-1
      }
    }
    previous=current
  }
  return lines.map(b=>({vertical,pos:b.y+b.starts.length/2,from:-median(b.starts.map(x=>-x)),to:median(b.ends),thickness:b.starts.length}))
}
function strokes(image,area) {
  const {width:w,height:h}=image
  const unit=Math.sqrt(w*h/area)
  const p=pigment(image,Math.max(12,unit*.38))
  if(!p)return null
  const {tone,shade}=p
  const threshold=tone<30?63:12
  const mask=shade.map(n=>Number(Math.abs(n-tone)<=threshold))
  const all=[false,true].flatMap(v=>scan(mask,w,h,v,Math.max(8,unit*.18)))
  if(all.length>3500)return null
  const lines=all.filter(s=>length(s)>=s.thickness*1.8 && s.thickness<unit*.44)
  return {lines,tone,blocks:all.filter(s=>length(s)>=s.thickness*.7 && s.thickness<unit*.36)}
}

const clamp=(x,a,b)=>Math.max(a,Math.min(x,b))
function cluster(lines,gap) {
  const groups=[]
  const weight=s=>length(s)*Math.sqrt(s.thickness)
  for(const s of lines.sort((a,b)=>weight(b)-weight(a))) {
    let best,dist=gap
    for(const group of groups){
      const d=Math.abs(group[0].pos-s.pos)
      const fits=()=>group.every(t=>Math.abs(t.pos-s.pos)<=gap)
      if(d<=dist && fits()){dist=d;best=group}
    }
    if(best)best.push(s)
    else groups.push([s])
  }
  groups.sort((a,b)=>a[0].pos-b[0].pos)
  return groups
}
function skeleton(image,area){
  const read=strokes(image,area)
  if(!read)return
  const {lines,tone,blocks}=read
  const wide=lines.filter(s=>length(s)>=Math.min(image.width,image.height)*.087)
  if(wide.length<4)return
  const extent=v=>{
    const edges=wide.flatMap(s=>s.vertical===v?[s.pos]:[s.from,s.to])
    return Math.max(...edges)-Math.min(...edges)
  }
  const meter=Math.sqrt(extent(true)*extent(false)/area)
  if(!(meter>5))return
  const pen=median(wide.map(s=>s.thickness))
  const fine=pen<.035*meter
  const min=fine?1:Math.max(1,Math.min(.045*meter,pen*.5))
  const selected=lines.filter(s=>s.thickness>=min && length(s)>meter*(s.thickness>=.1*meter?.46:.83) && s.thickness<.38*meter)
  if(selected.length>600)return
  const axes=[false,true].map(vertical=>{
    const set=selected.filter(s=>s.vertical===vertical)
    return cluster(set,.23*meter).map(group=>{
      const main=group.sort((a,b)=>length(b)*Math.sqrt(b.thickness)-length(a)*Math.sqrt(a.thickness) || Math.abs(a.pos-(vertical?image.width:image.height)/2)-Math.abs(b.pos-(vertical?image.width:image.height)/2))[0]
      const low=Math.min(...group.map(s=>s.pos-s.thickness/2)),high=Math.max(...group.map(s=>s.pos+s.thickness/2))
      const pos=fine?(low+high)/2:main.pos
      const thickness=clamp(fine?high-low:main.thickness,.09*meter,.24*meter)
      const ranges=[]
      for(const {from,to} of group.sort((a,b)=>a.from-b.from)){
        if(ranges.length && from-ranges.at(-1)[1]<meter*.40)ranges.at(-1)[1]=Math.max(to,ranges.at(-1)[1])
        else ranges.push([from,to])
      }
      return {pos,vertical,thickness,ranges,total:ranges.reduce((n,[a,b])=>n+b-a,0)}
    })
  })
  return {tone,fine,min,meter,axes,lines,blocks}
}

// Extremos de la planta. Se pide una fachada con trazos observados
// y apoyo perpendicular. Los rieles de las terrazas suelen quedar aislados.
function limits(axes,m) {
  const span=a=>a.at(-1).pos-a[0].pos
  if(axes.some(a=>a.length<2 || a.length>70))return
  const bounds=axes.map((set,i)=>{
    const cross=axes[1-i]
    const good=set.filter(s=>{
      const matches=cross.filter(t=>t.ranges.some(([a,b])=>a<=s.pos+.27*m && b>=s.pos-.27*m))
      const share=s.total/span(cross)
      return share>.115 && (matches.length>=2 || matches.length===1 &&
        (share>.5 || matches[0].total>=span(set)*.38 && ([cross[0],cross.at(-1)].includes(matches[0]) || s.thickness>.16*m)))
    })
    return [good[0],good.at(-1)]
  })
  if(bounds.some(([a,b])=>!a || !b || b.pos-a.pos<2*m))return
  return bounds
}
function merge(ranges,tol) {
  const out=[]
  for(const [a,b] of ranges.sort((a,b)=>a[0]-b[0])){
    if(out.length && a-out.at(-1)[1]<=tol)out.at(-1)[1]=Math.max(b,out.at(-1)[1])
    else out.push([a,b])
  }
  return out
}

export function drawing(image,area) {
  const read=skeleton(image,area)
  if(!read)return
  const {axes,meter:m,lines,fine,min,blocks}=read
  // En CAD los dos bordes de un tabique corto pueden quedar separados
  // por el arco de una puerta.
  if(fine){
    for(const i of [0,1]){
      const groups=cluster(lines.filter(s=>+s.vertical===i && length(s)>.42*m),.21*m)
      for(const group of groups) {
        const pos=(Math.min(...group.map(s=>s.pos))+Math.max(...group.map(s=>s.pos)))/2
        if(group.length<2 || axes[i].some(s=>Math.abs(s.pos-pos)<.24*m))continue
        const ranges=merge(group.map(s=>[s.from,s.to]),.22*m)
        if(ranges.length>=2 || !i && group.some(l=>Math.abs(pos-l.pos)>.024*m))axes[i].push({vertical:!!i,pos,ranges,thickness:m*.1,total:ranges.reduce((n,[a,b])=>n+b-a,0)})
      }
      axes[i].sort((a,b)=>a.pos-b.pos)
    }
  }
  for(const set of axes)for(const s of set){
    const extra=lines.filter(l=>l.vertical===s.vertical && Math.abs(l.pos-s.pos)<(read.tone<30?.14:.1)*m &&
      length(l)>.39*m && l.thickness>=Math.min(min,.033*m) && (s.thickness<.16*m || l.thickness>m*.05))
    s.ranges=merge([...s.ranges,...extra.map(l=>[l.from,l.to])],.30*m)
    s.total=s.ranges.reduce((n,[a,b])=>n+b-a,0)
  }
  const sides=limits(axes,m)
  if(!sides)return
  const [[top,bottom],[left,right]]=sides
  const frame={x:left.pos,y:top.pos,width:right.pos-left.pos,height:bottom.pos-top.pos}
  const walls=[]
  const add=(vertical,pos,from,to,thickness=.12*m)=>{
    if(to-from>m*.055)walls.push({vertical:!!vertical,pos,from,to,thickness})
  }
  const span=s=>{
    const ends=axes[1-Number(s.vertical)].filter(t=>t.ranges.some(r=>r.some(n=>Math.abs(n-s.pos)<.27*m))).map(t=>t.pos)
    for(const l of blocks)if(l.vertical===s.vertical && Math.abs(l.pos-s.pos)<.1*m && l.thickness>m*.08 &&
      length(l)>.24*m)ends.push(l.from,l.to)
    return [Math.min(s.ranges[0][0],...ends),Math.max(s.ranges.at(-1)[1],...ends)]
  }
  const at=(s,j)=>span(s)[j]
  const intervals=new Map()
  for(const i of [0,1])for(const edge of sides[i])intervals.set(edge,sides[1-i].map(s=>s.pos))
  // Escalones de la envolvente: ambos frentes deben terminar antes de la
  // esquina. Buscar los retornos observados junto al vértice interior.
  for(const j of [0,1])for(const k of [0,1]){
    const h=sides[0][j],v=sides[1][k],dx=k?-1:1,dy=j?-1:1
    const x=at(h,k),y=at(v,j)
    const a=(x-v.pos)*dx,b=(y-h.pos)*dy
    if(a<.35*m)continue
    const upright=axes[1].filter(s=>Math.abs(s.pos-x)<.31*m && Math.abs(s.ranges[j? s.ranges.length-1:0][j]-h.pos)<.31*m)
      .sort((u,t)=>Math.abs(x-u.pos)-Math.abs(x-t.pos))[0]
    let reach=y
    if(b<.34*m) {
      if(!upright || b>-.34*m || a<2*m)continue
      const other=axes[0].filter(s=>(s.pos-h.pos)*dy>.45*m && (s.pos-h.pos)*dy<1.5*m && Math.abs(at(s,k)-v.pos)<.3*m)
      if(other.length<2)continue
      reach=other.reduce((a,b)=>Math.abs(a.pos-h.pos)<Math.abs(b.pos-h.pos)?a:b).pos
    }
    const end=axes[0].filter(s=>Math.abs(s.pos-reach)<.32*m && s!==h)
      .sort((u,t)=>Math.abs(reach-u.pos)-Math.abs(reach-t.pos))[0]
    const aligned=axes[1].find(s=>Math.abs(s.pos-x)<.24*m && s.ranges.some(([l,r])=>l<=reach+.24*m && r>=reach-.24*m))
    const px=upright?.pos??aligned?.pos??x,py=end?.pos??reach
    if((py-h.pos)*dy<.32*m || (px-v.pos)*dx<.32*m)continue
    if(!upright && (!end || a>2.3*m))continue
    intervals.get(h)[k]=px;intervals.get(v)[j]=py
    add(true,px,Math.min(h.pos,py),Math.max(h.pos,py),upright?.thickness)
    // Un tramo sin tinta entre los dos remates queda abierto.
    const lo=Math.min(px,v.pos),hi=Math.max(px,v.pos)
    const covered=end?.ranges.filter(([a,b])=>b>lo && a<hi)??[]
    pierced(false,py,lo,hi,end?.thickness,covered,true)
  }
  function pierced(vertical,pos,start,end,t=.14*m,solid=[],returning=false){
    const jamb=returning?(end-start)*.19:Math.min(.19*m,(end-start)*.16)
    const ranges=[[start,start+jamb],[end-jamb,end]]
    for(const [a,b] of solid)if(b>start && a<end)ranges.push([Math.max(a,start),Math.min(b,end)])
    // Los tabiques que llegan hasta un paño vidriado lo dividen en vanos.
    for(const s of axes[1-Number(vertical)])if(s.pos>start && s.pos<end &&
      s.ranges.some(r=>r.some(p=>Math.abs(p-pos)<.23*m))){
      ranges.push([Math.max(start,s.pos-jamb/2),Math.min(end,s.pos+jamb/2)])
    }
    for(const l of blocks)if(+l.vertical===+vertical && Math.abs(l.pos-pos)<.08*m && l.thickness>.08*m &&
      l.to>start && l.from<end && length(l)>.22*m)ranges.push([Math.max(start,l.from),Math.min(end,l.to)])
    const merged=merge(ranges,.35*m)
    for(const [a,b] of merged)add(vertical,pos,a,b,t)
  }
  for(const [edge,[a,b]] of intervals) {
    pierced(edge.vertical,edge.pos,a,b,edge.thickness,edge.ranges)
  }
  // Tabiques con un apoyo comprobable. Recuperar piezas cortas solo en
  // un eje ya confirmado para conservar las jambas de puertas.
  for(const i of [0,1]){
    const [low,high]=sides[i].map(s=>s.pos)
    const [a,b]=sides[1-i].map(s=>s.pos)
    const across=axes[1-i]
    const keep=axes[i].filter(s=>s.pos>low+.38*m && s.pos<high-.38*m)
      .sort((s,t)=>t.total-s.total)
    const done=[]
    for(const s of keep){
      const {pos,thickness}=s
      let ranges=s.ranges
      if(fine) {
        // Un mueble suele tener solo un canto. En dibujos de doble trazo,
        // exigir dos caras paralelas y usar su longitud común.
        const close=lines.filter(l=>+l.vertical===i && Math.abs(l.pos-pos)<.16*m)
        const overlap=[]
        for(const l of close)for(const r of close)if(r.pos-l.pos>.045*m && r.pos-l.pos<.23*m) {
          const start=Math.max(l.from,r.from),end=Math.min(l.to,r.to)
          if(end-start>.45*m)overlap.push([start,end])
        }
        ranges=merge(overlap,.29*m)
      }
      for(let [from,to] of ranges){
        from=Math.max(a,from);to=Math.min(b,to)
        if(to-from<m*.31 || !fine && to-from<.58*m && Math.min(Math.abs(from-a),Math.abs(to-b))<.2*m)continue
        for(const w of walls)if(+w.vertical===i && Math.abs(pos-w.pos)<.29*m && w.to>from && w.from<to){
          if(w.from<=from+.26*m)from=w.to
          else to=w.from
        }
        if(to-from<.28*m)continue
        if(!across.some(t=>t.pos>=from-.18*m && t.pos<=to+.18*m && t.ranges.some(r=>r.some(p=>Math.abs(p-pos)<.27*m))) && done.some(w=>Math.abs(w.pos-pos)<.86*m && Math.min(w.to,to)-Math.max(w.from,from)>.68*(to-from) &&
          Math.abs(w.pos-pos)>.01 && (w.to-w.from)>.85*(to-from)))continue
        if(done.some(w=>Math.abs(pos-w.pos)<.47*m && w.to>from && w.from<to && Math.abs(pos-w.pos)>.01))continue
        const supports=across.filter(t=>t.ranges.some(([l,r])=>l<=pos+.27*m && r>=pos-.27*m)||sides[1-i].includes(t))
        const near=p=>supports.filter(t=>Math.abs(p-t.pos)<.26*m && (sides[1-i].includes(t) || t.pos>a+.38*m && t.pos<b-.38*m))
          .sort((u,t)=>Math.abs(u.pos-p)-Math.abs(t.pos-p))[0]?.pos
        const start=near(from),end=near(to)
        if(start===undefined && end===undefined && !(ranges.length>1 && to-from>.71*m && supports.some(t=>t.pos>=from && t.pos<=to)) && (to-from<2.15*m || !walls.some(w=>+w.vertical!==i &&
          w.pos>=from-.25*m && w.pos<=to+.25*m && w.from<=pos+.2*m && w.to>=pos-.2*m)))continue
        if(s.total<m*.93 && start===undefined && end===undefined)continue
        if(!fine && s.total<m*.88 && ranges.length===1 && (start===undefined||end===undefined))continue
        from=start??from;to=end??to
        if(fine && i && s.ranges.length===1 && to-from>.95*m && s.ranges[0][1]-s.ranges[0][0]<2.75*m) {
          const returns=walls.filter(l=>!l.vertical && l.from<=pos && l.to>=pos)
          if(s.ranges[0][0]<a+.18*m){
            from=a
            for(const l of returns)if(l.pos>to && l.pos-to<.45*m)to=l.pos
          }
          if(s.ranges[0][1]>b-.18*m){
            to=b
            for(const l of returns)if(l.pos<from && from-l.pos<.45*m)from=l.pos
          }
        }
        if(to-from<.24*m || fine && i && to-from<.8*m && ranges.length<2)continue
        add(i,pos,from,to,thickness)
        done.push({pos,from,to})
      }
    }
  }
  // Una terraza remetida tiene un retorno en la fachada y un poste
  // interior alineado con el extremo de un tabique del estar. Con los tres
  // indicios se sigue la línea del ventanal, sin contar la terraza como sala.
  for(const side of sides[1]) {
    const face=walls.filter(w=>w.vertical && w.pos===side.pos).sort((u,v)=>u.from-v.from)
    for(let j=1;j<face.length;j++) {
      const lo=face[j-1],hi=face[j],sign=side===left?1:-1
      if(hi.from-lo.to<2.55*m || hi.from-lo.to>5.5*m)continue
      const returns=walls.filter(w=>!w.vertical && (sign===1?w.from:w.to)===side.pos)
      for(const [edge,dir] of [[lo.to,1],[hi.from,-1]]){
        const opposite=dir===1?hi.from:lo.to
        const cross=returns.find(w=>Math.abs(w.pos-opposite)<.22*m)
        if(!cross)continue
        const posts=axes[1].filter(t=>(t.pos-side.pos)*sign>1*m && (t.pos-side.pos)*sign<2.4*m &&
          t.ranges.some(r=>Math.abs(r[dir===1?1:0]-edge)<.18*m))
        const post=posts.find(t=>walls.some(w=>!w.vertical && (w.pos-edge)*dir>.28*m &&
          (w.pos-edge)*dir<1.1*m && Math.abs((sign===1?w.from:w.to)-t.pos)<.2*m))
        if(!post || cross.from>post.pos+.18*m || cross.to<post.pos-.18*m)continue
        const x=post.pos,y=cross.pos
        if(dir===1)hi.from=y
        else lo.to=y
        if(Math.abs(cross.from-x)<.18*m)cross.from=x
        if(Math.abs(cross.to-x)<.18*m)cross.to=x
        add(false,edge,Math.min(x,side.pos),Math.max(x,side.pos))
        pierced(true,x,Math.min(edge,y),Math.max(edge,y),post.thickness)
        break
      }
    }
  }
  // Una puerta interrumpe el tabique antes del encuentro en T. Conservar
  // una jamba en el encuentro separa los usos sin cortar la circulación.
  for(const w of walls.slice()){
    const [low,high]=sides[+w.vertical].map(s=>s.pos)
    if(w.pos===low || w.pos===high || length(w)<.75*m)continue
    for(const dir of [-1,1]){
      const end=dir<0?w.from:w.to
      const gap=t=>(t.pos-end)*dir
      const other=walls.filter(t=>t.vertical!==w.vertical && t.from<=w.pos+.09*m && t.to>=w.pos-.09*m &&
        gap(t)>(w.vertical && length(w)>1.6*m && length(w)<2.45*m?.22:-.18)*m).sort((a,b)=>gap(a)-gap(b))[0]
      if(!other || gap(other)<.65*m || gap(other)>1.52*m)continue
      const lo=Math.min(end,other.pos),hi=Math.max(end,other.pos)
      if(walls.some(t=>t.vertical===w.vertical && t!==w && t.pos===w.pos && t.from<=hi && t.to>=lo))continue
      const size=Math.max(.1*m,gap(other)-1.04*m)
      if(dir===1)add(w.vertical,w.pos,hi-size,hi,w.thickness)
      else add(w.vertical,w.pos,lo,lo+size,w.thickness)
    }
  }
  if(walls.length<7 || walls.length>130)return
  return {frame,walls,typical:median(walls.map(s=>s.thickness))}
}
