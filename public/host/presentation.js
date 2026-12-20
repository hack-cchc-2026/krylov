import {icon} from '../ui.js'

// La escena controla la trayectoria, las paredes y la velocidad. Antes de
// comparar esperamos a que se estabilice la imagen, incluso en rutas largas.
const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve))
export function presentation(scene,stage,align) {
  const canvas=stage.querySelector('canvas')
  const sample=document.createElement('canvas')
  sample.width=48
  sample.height=28
  const context=sample.getContext('2d',{willReadFrequently:true})
  const reduced=()=>scene.reduced || document.hidden
  let travel,overlay,sequence=0,finished
  function moving() {
    travel=reduced()?null:{start:performance.now()}
  }
  async function arrive() {
    const path=travel
    if (path) {
      let last,steady=0,previous
      while (path===travel && !reduced()) {
        const now=await frame()
        if (now-path.start>2950) break
        if (now-path.start<790 || last && now-last<72) continue
        last=now
        try {
          context.drawImage(canvas,0,0,48,28)
          const pixels=context.getImageData(0,0,48,28).data
          if (previous) {
            let delta=0
            for (let i=0;i<pixels.length;i+=4) delta+=Math.abs(pixels[i+1]-previous[i+1])
            steady=delta<48*28*.55?steady+1:0
            if (steady>=2) break
          }
          previous=pixels
        } catch { break }
      }
      if (path===travel) travel=null
    }
    await finished
  }
  function cancel() {
    sequence++
    travel=null
    overlay?.getAnimations({subtree:true}).forEach(animation=>animation.cancel())
    overlay?.remove()
    overlay=null
    finished=null
  }
  // El deslizador de la escena compara con el inmueble vacío. Aquí se
  // recorta solo un fotograma con el modelo anterior, bajo el mismo ángulo.
  async function prepare() {
    if (reduced() || !canvas || !canvas.animate) return
    const key=sequence
    await arrive()
    if (key!==sequence || reduced()) return
    align()
    await frame()
    if (key!==sequence || reduced() || !canvas.width || !canvas.height) return
    const old=document.createElement('canvas')
    old.width=canvas.width
    old.height=canvas.height
    try {
      const ctx=old.getContext('2d')
      ctx.drawImage(canvas,0,0)
      // Un lienzo WebGL ya presentado puede haberse vaciado entre cuadros.
      if (!ctx.getImageData(old.width/2,old.height/2,1,1).data[3]) return
    } catch { return }
    return ()=>{
      if (key!==sequence || reduced()) return
      const layer=document.createElement('div')
      layer.className='model-sweep'
      layer.setAttribute('aria-hidden','true')
      const rect=canvas.getBoundingClientRect()
      Object.assign(layer.style,{left:rect.left+'px',top:rect.top+'px',width:rect.width+'px',height:rect.height+'px'})
      layer.innerHTML='<div class="sweep-line"><span class="handle">'+icon('compare')+'</span></div>'
      layer.prepend(old)
      stage.after(layer)
      overlay=layer
      finished=(async()=>{
        await frame()
        await frame()
        if (key!==sequence) return
        const settings={duration:1120,easing:'cubic-bezier(.3,.12,.58,.94)',fill:'both'}
        const wipe=old.animate([{clipPath:'inset(0 0 0 0)'},{clipPath:'inset(0 0 0 100%)'}],settings)
        layer.lastElementChild.animate([{transform:'translateX(0)'},{transform:'translateX(100%)'}],settings)
        await wipe.finished.catch(()=>{})
        layer.remove()
        if (overlay===layer) overlay=null
      })()
    }
  }
  return {moving,arrive,prepare,cancel}
}
