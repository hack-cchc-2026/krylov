// Plano secuencia de cada comprador. La dirección horizontal del interior
// queda fijada antes de cruzar la losa y se conserva al volver a la planta.
export function proposalCamera(rooms,work,n) {
  const {sin,cos,tan,atan,PI}=Math
  const mix=(a,b,t)=>a+(b-a)*t
  const ease=t=>t*t*t*(10+t*(6*t-15))
  const clamp=t=>Math.max(0,Math.min(1,t))
  const [x,y,z,az,el,d]=work ? rooms.ventana : rooms.piloto
  const drift=ease(clamp((n-309)/348)**2)
  // El cambio de orientación entre propuestas ocurre sobre la planta vacía
  // y durante el armado, cuando todavía se ve la unidad completa.
  const change=work ? 1 : ease(clamp(n/135))
  const yaw=mix(rooms.ventana[3],az,change)
  // Aceleración y frenado con velocidad constante en la parte central.
  const q=clamp(Math.min(n-135,831-n)/174)
  const ramp=.32
  const t=Math.min(q,1-q)
  const u=Math.min(t/ramp,1)
  const travel=(ramp*u**3*(1-u/2)+Math.max(0,t-ramp))/(1-ramp)
  const progress=q<.5 ? travel : 1-travel
  const eye=[
    mix(-.5,x+sin(az)*cos(el)*d,change)+drift*(work ? .105 : .14)*progress,
    mix(1.15,y+sin(el)*d,change),
    mix(-1.65,z+cos(az)*cos(el)*d,change)+drift*.065*progress
  ]
  // Frenar al acercarse. El desplazamiento en profundidad se completa antes
  // que el vertical para pasar por encima de los muros de cocina y baño.
  const altitude=(5**(1-progress)-1)/4
  const run=9*altitude**1.8
  const tilt=.974*el
  const pitch=mix(el-tilt,.86,atan(4.15*altitude)/atan(4.15))
  const wide=tan(17*PI/180)/.67
  const lens=work ? 2.46 : d
  const close=tan((34+12*(4.6-lens))*PI/360)*1.11/((1-2*.218)*16/9)
  const slope=mix(wide,close,progress)
  return {
    position:[eye[0]+sin(yaw)*run,eye[1]+12*altitude,eye[2]+cos(yaw)*run],
    yaw,pitch,fov:360*atan(slope)/PI,
    offsetX:mix(.202,.218,progress),offsetY:mix(-.098,-tan(tilt)/(2*close),progress),
    focus:lens*cos(tilt)
  }
}

// Código del estudio de render. Los visitantes solo descargan la película.
export async function installFilm({stage,v,canvas,tick,drafts,rooms,studio}) {
  const w=3840,h=2160
  const exterior=new Image()
  exterior.src='/atelier/portada/olivo.webp'
  await exterior.decode()
  const face=new FontFace('Instrument Sans','url(/type/display/instrument-sans-latin-standard-normal.woff2)')
  document.fonts.add(await face.load())
  stage.style.width=w+'px'
  stage.style.height=h+'px'
  const surface=()=>{
    const el=document.createElement('canvas')
    el.width=w
    el.height=h
    return el.getContext('2d',{alpha:false})
  }
  const board=surface(), frame=surface(), empty=surface(), first=surface(), end=surface()
  first.imageSmoothingQuality='high'
  first.drawImage(exterior,0,0,w,h)
  const shade=board.createRadialGradient(w*.7,h*.38,0,w*.7,h*.38,w*.72)
  shade.addColorStop(0,'#486359')
  shade.addColorStop(.46,'#203d37')
  shade.addColorStop(1,'#0d211e')
  board.fillStyle=shade
  board.fillRect(0,0,w,h)
  // Cuadrícula de la vista de planta.
  board.strokeStyle='#d8f1de13'
  board.lineWidth=1
  board.beginPath()
  for(const slope of [.34,-.56])for(let i=-22;i<53;i++) {
    board.moveTo(0,i*106)
    board.lineTo(w,i*106+w*slope)
  }
  board.stroke()
  const ease=value=>{
    const t=Math.max(0,Math.min(1,value))
    return t*t*(3-2*t)
  }
  const save=()=>frame.canvas.toDataURL('image/jpeg',.985).split(',')[1]
  function draw(ctx,source,alpha=1) {
    ctx.globalAlpha=alpha
    ctx.drawImage(source,0,0)
    ctx.globalAlpha=1
  }
  let shot,camera,ceiling=false
  studio.position=view=>{
    camera=view
    const {position,yaw,pitch,fov,offsetX,offsetY,focus}=shot
    camera.position.set(...position)
    camera.rotation.set(-pitch,yaw,0,'YXZ')
    camera.fov=fov
    camera.focus=ceiling ? focus : 0
    camera.setViewOffset(w,h,-offsetX*w,-offsetY*h,w,h)
    return ceiling
  }
  // Recortar el panorama por el borde superior de los muros mientras
  // la cámara atraviesa la losa. Evita ver el paisaje sobre la maqueta.
  function drawApartment(){
    if(ceiling || camera.position.y>=3.82)return draw(frame,canvas)
    function edge(x,z){
      const p=camera.position.clone().set(x,2.58,z).project(camera)
      return [(1+p.x)*w/2,(1-p.y)*h/2]
    }
    const [cx,cy]=edge(3.8,2.8)
    const extend=([x,y],border)=>cy+(y-cy)*(border-cx)/(x-cx)
    frame.save()
    frame.beginPath()
    frame.moveTo(0,extend(edge(3.8,1.8),0))
    frame.lineTo(cx,cy)
    frame.lineTo(w,extend(edge(2.8,2.8),w))
    frame.lineTo(w,h)
    frame.lineTo(0,h)
    frame.clip()
    draw(frame,canvas)
    frame.restore()
  }
  // Planta de Olivo. Las cotas y vanos siguen los muros de public/house.js.
  function plan(ctx,t) {
    ctx.translate(1120,392)
    // El plano se orienta hacia la misma esquina que la maqueta.
    const angle=ease((t-1.05)/1.9)
    ctx.transform(1-.15*angle,.4*angle,-.53*angle,1-.36*angle,0,0)
    ctx.rotate(Math.PI)
    const unit=69+5*ease(t/1.6)
    ctx.scale(unit,unit)
    const stroke=(d,weight,color)=>{
      ctx.strokeStyle=color
      ctx.lineWidth=weight
      ctx.stroke(new Path2D(d))
    }
    ctx.globalAlpha=ease(t/.45)
    ctx.fillStyle='#0d231e99'
    ctx.fillRect(-3.8,-2.8,7.6,5.6)
    ctx.setLineDash([26*ease(t/.97),26])
    stroke('M-.84 -2.8H-3.8V2.8H3.8V-2.8H.1',.087,'#fff4d9')
    ctx.setLineDash([])
    ctx.globalAlpha=ease((t-.32)/.75)
    stroke('M-1 -2.8V-1.96 M-1 -1.04V1.76 M-1 2.72V2.8 M-3.8 -.48H-1',.064,'#fff4d9')
    stroke('M-3.8 2.8H3.8M-3.8 2.72H3.8M.19 -2.8V-2.12H3.76M1.05 -2.65h.55v.44h-.55ZM-3.16 -2.8v2.32M-.84 -2.8v.94A.94 .94 0 0 0 .1 -2.8M-1 1.76h.96A.96 .96 0 0 1 -1 2.72',.023,'#cfe6df')
    ctx.globalAlpha=ease((t-.8)/.55)
    stroke('M-3.8 -3v-.65 M3.8 -3v-.65 M-3.8 -3.35H-.7 M.7 -3.35H3.8M4 -2.8H4.65 M4 2.8H4.65 M4.35 -2.8V-.7 M4.35 .7V2.8',.018,'#f6d9a3')
    ctx.fillStyle='#f6d9a3'
    ctx.font='500 .31px sans-serif'
    ctx.textAlign='center'
    ctx.textBaseline='middle'
    ctx.rotate(Math.PI)
    ctx.fillText('7,60 m',0,3.35)
    ctx.fillText('42,6 m²',-1.4,.28)
    ctx.fillStyle='#fff9e9'
    ctx.font='600 .59px sans-serif'
    ctx.fillText('604',-1.4,-.3)
    ctx.rotate(-Math.PI/2)
    ctx.fillStyle='#f6d9a3'
    ctx.font='500 .31px sans-serif'
    ctx.fillText('5,60 m',0,-4.35)
  }
  const home=()=>{
    v.motion(true)
    ceiling=false
    shot=proposalCamera(rooms,true,0)
    v.display(drafts.natural,false)
    v.move('home',undefined,0)
    for(let n=0;n<30;n++)tick(60)
    if(canvas.width!==w || canvas.height!==h)throw Error('La escena no se renderizó en 4K')
    draw(empty,board.canvas)
    draw(empty,canvas)
  }
  let previous=0
  function advance(time){
    tick(time-previous)
    previous=time
  }
  window.proposalFrame=i=>{
    if(!i)home()
    const t=i/60
    if(i<366){
      if(t<4){
        draw(frame,first.canvas)
        frame.save()
        frame.scale(w/exterior.width,h/exterior.height)
        drawInventory(frame,t)
        frame.restore()
        draw(frame,board.canvas,ease((t-2.55)/1.45))
      } else draw(frame,board.canvas)
      if(t>=3.15){
        frame.save()
        frame.translate(w*.7-1120*h/1000,0)
        frame.scale(h/1000,h/1000)
        plan(frame,t-3.15)
        frame.restore()
        draw(frame,empty.canvas,ease((t-5.04)/1.06))
      }
      return save()
    }
    const work=i<1236
    const n=i-(work?366:1236)
    if(!n){
      if(!work)home()
      v.motion(false)
      v.display(work?drafts['natural-desk']:drafts.clay,true)
      v.reveal(()=>{},()=>{})
      previous=0
    }
    if(n<=831){
      shot=proposalCamera(rooms,work,n)
      // Fundir la losa y la lámpara con dos exposiciones desde el mismo
      // ojo. El interior se hace visible solo al pasar bajo el cielo.
      const roof=ease((2.54-shot.position[1])/.82)
      ceiling=roof===1
      if(n<=135){
        advance(2529*n/135)
        if(n===135){
          // El estudio toma el control antes del vuelo automático del visor.
          v.motion(true)
          v.motion(false)
        }
      } else tick(1000/60)
      draw(frame,board.canvas)
      drawApartment()
      if(roof>0 && roof<1){
        ceiling=true
        tick(0)
        draw(frame,canvas,roof)
      }
      if(n===831)draw(end,frame.canvas)
    } else {
      // Mezclar dos fuentes fijas, sin acumular alfa sobre el cuadro anterior.
      draw(frame,end.canvas)
      draw(frame,work?empty.canvas:first.canvas,ease((n-831)/(work?39:62)))
    }
    return save()
  }
}
