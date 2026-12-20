// Un gesto pertenece al lienzo desde que empieza hasta que se levanta el
// último dedo. Un pellizco nunca termina en una selección accidental.
const point=e=>({x:e.clientX,y:e.clientY})
const middle=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2})
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)
const bindings={w:'forward',s:'back',a:'left',d:'right',ArrowUp:'forward',ArrowDown:'back',
  ArrowLeft:'turnLeft',ArrowRight:'turnRight'}

// Los deltas de arrastre se consumen completos, incluso si cambia la
// frecuencia de cuadros. Al soltar, desacelera sin seguir girando de más.
export function cameraControls(canvas,api) {
  const points=new Map(),held=new Set(),taps=new Set()
  let gesture,hover,zoomAt,panAt
  let dx=0,dy=0,scale=0,px=0,py=0,forward=0,side=0,turn=0
  function stop() {
    held.clear()
    taps.clear()
    dx=dy=px=py=scale=forward=side=turn=0
  }
  function reset() {
    if(gesture?.drag)api.edit()?.release()
    stop()
    points.clear()
    gesture=null
    canvas.style.cursor='grab'
  }
  function zoom(log,at) {
    scale+=log
    zoomAt=at
    api.interact()
  }
  function pan(x,y,at) {
    px+=x
    py+=y
    panAt=at
    api.interact()
  }
  function update(dt) {
    const reduced=api.reduced()
    const mix=reduced?1:1-Math.exp(-Math.min(dt,50)/39)
    if(dx || dy) {
      api.rotate(dx*mix,dy*mix)
      dx*=1-mix
      dy*=1-mix
      if(Math.abs(dx)+Math.abs(dy)<.015)dx=dy=0
    }
    if(px || py) {
      api.pan(px*mix,py*mix,panAt)
      px*=1-mix
      py*=1-mix
      if(Math.abs(px)+Math.abs(py)<.015)px=py=0
    }
    if(scale) {
      api.zoom(Math.exp(scale*mix),zoomAt)
      scale*=1-mix
      if(Math.abs(scale)<.0001)scale=0
    }
    if(held.size || taps.size || forward || side || turn) {
      // Registrar pulsaciones más breves que el intervalo entre dos cuadros.
      const active=new Set([...held,...taps].map(k=>bindings[k]))
      const key=action=>Number(active.has(action))
      const tapped=taps.size>0
      taps.clear()
      const speed=reduced?1:1-Math.exp(-dt/65)
      const approach=(v,t)=>Math.abs(t-v)<.003?t:v+(t-v)*speed
      forward=approach(forward,key('forward')-key('back'))
      side=approach(side,key('right')-key('left'))
      turn=approach(turn,key('turnLeft')-key('turnRight'))
      const seconds=Math.min(60,tapped?Math.max(24,dt):dt)/1000
      const stride=1.64*seconds/Math.max(1,Math.hypot(forward,side))
      api.walk(forward*stride,side*stride,turn*seconds*1.52)
    }
    return !!(held.size || forward || side || turn || dx || dy || px || py || scale)
  }

  canvas.oncontextmenu=e=>e.preventDefault()
  canvas.onpointerdown=e=>{
    if(api.locked() || points.size>=2)return
    const p=point(e)
    if(!points.size) {
      api.interrupt()
      const editor=api.edit()
      // En macOS Ctrl + clic también puede generar el botón secundario.
      const pan=e.button===1 || e.button===2 && !e.ctrlKey || !editor && e.shiftKey
      const drag=!pan && editor?.grab(p,e)
      if(drag)stop()
      gesture={origin:p,pan,moved:false,threshold:e.pointerType==='touch'?7:4,drag}
    } else {
      gesture.multi=gesture.moved=true
      if(gesture.drag)api.edit()?.release()
      gesture.drag=null
      stop()
    }
    points.set(e.pointerId,p)
    canvas.setPointerCapture(e.pointerId)
  }
  canvas.onpointermove=e=>{
    if(api.locked())return
    if(!points.has(e.pointerId)) {
      if(points.size || e.pointerType==='touch')return
      if(!hover)requestAnimationFrame(()=>{
        const event=hover
        hover=null
        if(!points.size && event)canvas.style.cursor=api.cursor(event)
      })
      hover=e
      return
    }
    const before=points.get(e.pointerId),next=point(e)
    points.set(e.pointerId,next)
    if(points.size===2) {
      const other=Array.from(points.values()).find(p=>p!==next)
      const start=middle(before,other),end=middle(next,other)
      const a=distance(before,other),b=distance(next,other)
      if(api.canPan())pan(end.x-start.x,end.y-start.y,end)
      if(Math.min(a,b)>8)zoom(Math.log(a/b),end)
      return
    }
    if(gesture.multi)return
    if(!gesture.moved && distance(gesture.origin,next)<gesture.threshold)return
    const previous=gesture.moved?before:gesture.origin
    gesture.moved=true
    canvas.style.cursor='grabbing'
    if(gesture.drag) {
      api.edit()?.drag(next,gesture.drag)
    } else if(gesture.pan && api.canPan()) {
      pan(next.x-previous.x,next.y-previous.y,next)
    } else {
      dx+=next.x-previous.x
      dy+=next.y-previous.y
    }
    api.interact()
  }
  function up(e) {
    if(!points.delete(e.pointerId) || points.size)return
    const current=gesture
    gesture=null
    canvas.style.cursor='grab'
    const valid=!api.locked() && e.type==='pointerup' && !current.multi
    if(current.drag && current.moved) {
      if(valid)api.edit()?.drag(point(e),current.drag)
      api.edit()?.release()
    } else if(valid && !current.moved && !current.pan)api.tap(e)
  }
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=up
  canvas.onwheel=e=>{
    e.preventDefault()
    if(api.locked())return
    api.interrupt()
    const unit=e.deltaMode===1?16:e.deltaMode===2?canvas.clientHeight:1
    zoom(Math.max(-.5,Math.min(.5,e.deltaY*unit*(e.ctrlKey ? .008 : .00145))),point(e))
  }
  const name=e=>e.key.length===1?e.key.toLowerCase():e.key
  function typing(e) {
    return e.composedPath()[0]?.closest?.('input, textarea, select, [contenteditable], dialog[open]') ||
      document.querySelector('dialog[open]') || api.locked()
  }
  document.addEventListener('keydown',e=>{
    const key=name(e)
    if(e.defaultPrevented || e.altKey || !Object.hasOwn(bindings,key) || typing(e))return
    if(api.edit() && key.startsWith('Arrow')) {
      e.preventDefault()
      api.edit().nudge(key,e)
      return
    }
    if(e.metaKey || e.ctrlKey || gesture?.drag || !api.canWalk())return
    e.preventDefault()
    if(held.has(key))return
    api.interrupt()
    held.add(key)
    taps.add(key)
    api.interact()
  })
  document.addEventListener('keyup',e=>held.delete(name(e)))
  document.addEventListener('focusin',e=>{if(typing(e))stop()})
  window.addEventListener('blur',reset)
  document.addEventListener('visibilitychange',()=>{if(document.hidden)reset()})
  return {update,reset,stop,zoom}
}
