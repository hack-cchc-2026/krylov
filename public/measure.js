import { Vector3 } from 'three'

const number=new Intl.NumberFormat('es-CL')
const svgNS='http://www.w3.org/2000/svg'

// Proyectar las doce aristas de la pieza de referencia junto a la cota.
// El trazo conserva su grosor al acercarse y no se incorpora al espejo,
// a las sombras ni al cálculo de luz indirecta del departamento.
function outline(stage){
  const overlay=document.createElementNS(svgNS,'svg')
  overlay.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none;display:none'
  overlay.setAttribute('aria-hidden','true')
  const path=document.createElementNS(svgNS,'path')
  path.setAttribute('stroke','#9d4b2a')
  path.setAttribute('opacity','.78')
  path.setAttribute('fill','none')
  path.setAttribute('stroke-dasharray','6 4')
  path.setAttribute('stroke-width','1.25')
  overlay.append(path)
  stage.append(overlay)
  const corners=Array.from({length:8},()=>new Vector3())
  const view=new Vector3()
  const positions=[]
  function hide(){overlay.style.display='none'}
  return {
    hide,
    set(item,base){
      corners.forEach((v,i)=>v.set(
        (i&1 ? 1 : -1)*item.width/200,
        base+(i&2 ? item.height/100 : 0),
        (i&4 ? 1 : -1)*item.depth/200,
      ))
    },
    draw(matrix,camera,w,h,comparison){
      if(comparison===1)return hide()
      for(let i=0;i<8;i++){
        view.copy(corners[i]).applyMatrix4(matrix).project(camera)
        if(Math.abs(view.z)>1)return hide()
        positions[i]=((view.x+1)*w/2).toFixed(2)+' '+((1-view.y)*h/2).toFixed(2)
      }
      let shape=''
      for(let i=0;i<8;i++)for(let axis=1;axis<=4;axis*=2){
        if(!(i&axis))shape+='M'+positions[i]+'L'+positions[i+axis]
      }
      if(path.getAttribute('d')!==shape)path.setAttribute('d',shape)
      overlay.style.clipPath=comparison ? 'inset(0 0 0 '+comparison*100+'%)' : ''
      overlay.style.display='block'
    },
  }
}

// Los extremos siguen el eje local de la pieza, incluso después de orbitar.
export function widthGuide(stage) {
  const reference=outline(stage)
  const line = document.createElement('div')
  line.className = 'ruler'
  const label = document.createElement('div')
  label.className = 'measurement'
  stage.append(line, label)
  let selected, half, height, depth
  const a = new Vector3(), b = new Vector3()
  function clear() {
    reference.hide()
    selected = null
    label.hidden = line.hidden = true
  }
  clear()
  return {
    clear,
    get active(){return !!selected},
    set(item, limit, mesh, original, base=0) {
      reference.set(original,base)
      selected = mesh
      half = item.width / 200
      height = item.height / 100 + 0.16
      depth = item.kind === 'bed' ? -item.depth / 240 : 0
      const gap = Math.round((limit - item.width) * 100) / 100
      label.classList.toggle('over', gap < 0)
      label.textContent = number.format(item.width) + ' cm · ' + (gap === 0 ? 'ajuste exacto' :
        gap < 0 ? 'excede por ' + number.format(-gap) + ' cm' : number.format(gap) + ' cm libres')
    },
    project(camera, ready, comparison) {
      if (!selected) return
      const w = stage.clientWidth, h = stage.clientHeight
      reference.draw(selected.matrixWorld,camera,w,h,comparison)
      function projectPoint(v, x) {
        v.set(x, height, depth).applyMatrix4(selected.matrixWorld).project(camera)
        v.x = (v.x + 1) * w / 2
        v.y = (1 - v.y) * h / 2
      }
      projectPoint(a, -half)
      projectPoint(b, half)
      const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2
      const length = Math.hypot(b.y - a.y, b.x - a.x)
      const mobile = w < 760
      label.hidden = line.hidden = !ready || x < comparison*w || Math.abs(a.z) > 1 || Math.abs(b.z) > 1 ||
        x < (mobile ? 90 : Math.min(466, Math.max(365, w * .30)) + 110) ||
        x > w - 90 || y < (mobile ? 23 : 92) || y > h - 130 || length < 52
      if (label.hidden) return
      line.style.width = length + 'px'
      line.style.transform = 'translate(' + a.x + 'px,' + a.y + 'px) rotate(' +
        Math.atan2(b.y - a.y, b.x - a.x) + 'rad)'
      label.style.transform = 'translate(' + x + 'px,' + y + 'px) translate(-50%, -50%)'
    },
  }
}
