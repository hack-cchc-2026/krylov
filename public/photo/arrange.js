import {Vector3} from 'three'

const ns='http://www.w3.org/2000/svg'
const round=n=>Math.round(n*10)/10
const scaleBy=(t,k)=>({width:round(t.width*k),depth:round(t.depth*k),height:round(t.height*k)})

// Proyectar los límites sobre el piso real. El indicador nunca participa en
// el raycasting ni tapa el mueble, y sigue a la cámara al mirar alrededor.
function indicator(stage) {
  const svg=document.createElementNS(ns,'svg')
  svg.setAttribute('aria-hidden','true')
  svg.setAttribute('class','photo-selection')
  svg.innerHTML='<path class="perimeter"/><path class="front"/><g>'+ '<circle r="4"/>'.repeat(4)+'</g>'
  stage.append(svg)
  const [line,front,points]=svg.children
  function project(t,mode,camera,w,h,hidden) {
    svg.style.display=!t || hidden?'none':''
    if(!t || hidden)return
    const angle=t.angle*Math.PI/180,co=Math.cos(angle),si=Math.sin(angle)
    const a=t.width/200+.045,b=t.depth/200+.045
    const at=(x,z)=>{
      const p=new Vector3(t.x+x*co+z*si,.018,t.z-x*si+z*co).project(camera)
      if(p.z>1 || p.z< -1)svg.style.display='none'
      return [round((p.x+1)*w/2),round((1-p.y)*h/2)]
    }
    const ring=mode==='rotate',radius=Math.hypot(a,b)
    const vertices=ring?Array.from({length:56},(_,i)=>at(radius*Math.sin(i*Math.PI/28),radius*Math.cos(i*Math.PI/28))):
      [at(-a,-b),at(a,-b),at(a,b),at(-a,b)]
    const z=ring?radius:b
    const tip=Math.min(.042,a*.27)
    line.setAttribute('d','M'+vertices.join('L')+'Z')
    front.setAttribute('d','M'+[at(-tip,z),at(0,z+tip*1.32),at(tip,z)].join('L')+'Z')
    points.style.display=ring?'none':''
    if(!ring)vertices.forEach(([x,y],i)=>{
      const dot=points.children[i]
      dot.setAttribute('cx',x)
      dot.setAttribute('cy',y)
    })
  }
  return {project,blocked:value=>svg.classList.toggle('blocked',value),remove:()=>svg.remove()}
}

export function arrangeFurniture({stage,draft,getCamera,floor,hitMesh,interact,onChange,focus,setView,finish}) {
  const mark=indicator(stage)
  let mode='move',dragMode,closed=false
  const shortcut=e=>e.ctrlKey || e.metaKey ? (draft.fixed?'locked':'size') : e.shiftKey?'rotate':null
  function preview(patch) {
    const result=draft.preview(patch)
    interact()
    return result
  }
  function change(result,action) {
    interact()
    onChange(result,{temporary:action})
  }
  function inRoom(index) {
    const result=draft.inRoom(index)
    if(result.ok)focus(true)
    change(result)
  }
  function over(p) {
    if(hitMesh(p))return true
    const hit=floor(p),t=draft.transform()
    if(!t || !hit)return false
    const a=t.angle*Math.PI/180,x=hit.x-t.x,z=hit.z-t.z
    return Math.abs(x*Math.cos(a)-z*Math.sin(a))<=t.width/200+.04 &&
      Math.abs(x*Math.sin(a)+z*Math.cos(a))<=t.depth/200+.04
  }
  function grab(p,event) {
    const t=draft.transform()
    if(!t)return
    const action=shortcut(event) || mode
    if(action==='locked')return {action}
    if(action==='move' && !over(p))return
    // Mantener el punto de agarre aunque se tome la pieza por el respaldo.
    // El desplazamiento de pantalla se aplica al centro de la base y se
    // desproyecta en y=0, sin saltos al cruzar el horizonte de la cámara.
    const rect=stage.getBoundingClientRect()
    const foot=new Vector3(t.x,0,t.z).project(getCamera())
    return {t,p,action,base:{
      x:rect.left+(foot.x+1)*rect.width/2,y:rect.top+(1-foot.y)*rect.height/2,
    }}
  }
  function place(p) {
    const hit=floor(p)
    if(!hit)return {ok:false,reason:'Elige suelo libre dentro de la habitación.'}
    return preview({x:hit.x,z:hit.z})
  }
  function drag(p,g) {
    const {t,base,action}=g
    if(action==='locked')return
    const dx=p.x-g.p.x,dy=p.y-g.p.y
    dragMode=action
    const sensitivity=Math.max(160,Math.min(stage.clientWidth*.52,320))
    let result
    if(action==='rotate') {
      result=preview({x:t.x,z:t.z,angle:round(t.angle+dx*180/sensitivity)})
    } else if(action==='size') {
      g.vertical??=Math.abs(dy)>Math.abs(dx)
      const k=2**((g.vertical?-dy:dx)*1.6/sensitivity)
      result=preview({x:t.x,z:t.z,...scaleBy(t,k)})
    } else result=place({x:base.x+dx,y:base.y+dy})
    change(result,action)
  }
  function release() {
    if(!dragMode)return
    dragMode=null
    change(draft.check())
  }
  function tap(p,e) {
    if(shortcut(e) || mode!=='move' || over(p))return
    change(place(p))
  }
  function nudge(key,event={}) {
    const t=draft.transform()
    if(!t)return
    const action=shortcut(event) || mode
    if(action==='locked')return
    const right=Number(key==='ArrowRight')-Number(key==='ArrowLeft')
    const up=Number(key==='ArrowUp')-Number(key==='ArrowDown')
    const sign=right+up
    let patch
    if(action==='rotate')patch={angle:round(t.angle+sign)}
    else if(action==='size')patch=scaleBy(t,1+sign*.01)
    else {
      const axis=new Vector3().setFromMatrixColumn(getCamera().matrixWorld,0)
      patch={x:t.x+(axis.x*right+axis.z*up)*.02,z:t.z+(axis.z*right-axis.x*up)*.02}
    }
    change(preview(patch))
  }
  function restore() {
    draft.restore()
    focus()
    interact()
  }
  function end(cancel=false) {
    if(closed)return
    closed=true
    mark.remove()
    finish(cancel)
  }
  return {
    project(w,h,hidden,valid) {
      mark.blocked(!valid)
      mark.project(draft.transform(),dragMode || mode,getCamera(),w,h,hidden)
    },
    grab,drag,release,tap,nudge,
    cursor(p,e) {
      const action=shortcut(e) || mode
      if(action==='locked')return 'not-allowed'
      return action==='size'?'nwse-resize':action==='rotate'?'ew-resize':over(p)?'grab':'default'
    },
    controls:{preview,transform:draft.transform,dimensions:draft.dimensions,restore,end,focus,setView,nudge,check:draft.check,
      inRoom,roomIndex:draft.roomIndex,
      setMode(value){mode=value;interact()}},
  }
}
