import {esc,icon} from './ui.js'
import {planDrawing} from './unit-review.js'
import {readPlan} from './unit-plan.js'

// La biblioteca ya recibió los muros. Si falla la consulta del mobiliario,
// podemos levantar la misma unidad vacía sin volver a pedir el portafolio.
const plans=new Map()
export function unitThumbnail(unit,id=unit.id,{interactive=false}={}) {
  plans.set(unit.id,unit.geometry)
  // El visor construye Olivo en house.js, sin un trazado en la ficha.
  // Su planta vacía también sirve de referencia cuando no se adjuntó un plano.
  const fallback=unit.geometry ? planDrawing(unit) :
    '<img src="/atelier/portada/vacant.webp" alt="Olivo 604 sin amoblar · Planta de referencia">'
  return `<figure class="unit-illustration unit-frame">
    <unit-thumbnail aria-busy="true" data-unit="${esc(unit.id)}" data-design="${esc(id)}" data-label="${esc(unit.label)}"${unit.geometry?'':' data-reference'}${interactive?' class="portfolio-model"':''}>
      ${fallback}
    </unit-thumbnail>
    ${interactive?`<figcaption>${unit.geometry?'Planta de la unidad':'El visor usa Olivo 604 como referencia'}</figcaption>`:''}
  </figure>`
}

async function readScene({unit,design},signal) {
  try {
    const response=await fetch('/api/'+design+'/thumbnail',{cache:'no-store',signal})
    if(response.ok)return await response.json()
  } catch {
    // La vista vacía solo usa la información que ya tiene la ficha.
  }
  return {geometry:plans.get(unit),placements:[],items:[]}
}

// La imagen pertenece a la unidad aunque la propuesta de ejemplo tenga otro ID.
// Solo se reemplaza la planta visible después de decodificar el archivo completo.
async function showAttachment(node,signal) {
  const file=await readPlan(node.dataset.unit).catch(()=>null)
  if(!file || signal.aborted)return false
  const image=new Image()
  image.alt='Plano adjunto de '+node.dataset.label+' sin trazado 3D'
  image.src=URL.createObjectURL(file)
  try {
    await image.decode()
    if(signal.aborted)return false
    node.replaceChildren(image)
    node.removeAttribute('data-reference')
    node.dataset.state='attached'
    return true
  } catch {
    return false
  } finally {URL.revokeObjectURL(image.src)}
}

// La biblioteca puede contener muchos proyectos. Cada maqueta se carga solo
// al acercarse a la pantalla y conserva el trazado si WebGL no está disponible.
if(globalThis.customElements) {
  const observer=new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries)if(isIntersecting) {
      observer.unobserve(target)
      target.load()
    }
  },{rootMargin:'140px'})
  customElements.define('unit-thumbnail',class extends HTMLElement {
    connectedCallback(){ observer.observe(this) }
    disconnectedCallback(){
      observer.unobserve(this)
      this.request?.abort()
      this.dispose?.()
    }
    async load() {
      const {label}=this.dataset
      const interactive=this.classList.contains('portfolio-model')
      const request=this.request=new AbortController()
      try {
        if(this.hasAttribute('data-reference') && await showAttachment(this,request.signal))return
        if(request.signal.aborted)return
        const state=await readScene(this.dataset,request.signal)
        if(request.signal.aborted)return
        const furnished=state.items.length>0
        if(!state.geometry && !furnished && !interactive) {
          this.dataset.state='empty'
          return
        }
        const {showModel}=await import('./unit-thumbnail-scene.js')
        if(request.signal.aborted)return
        this.dispose=await showModel(this,state,interactive,request.signal)
        if(request.signal.aborted)return
        const canvas=this.querySelector('canvas')
        const reference=state.geometry?'':' de referencia'
        const description=furnished?'amoblada':'sin amoblar'
        this.toggleAttribute('data-reference',!state.geometry)
        canvas.setAttribute('role','img')
        canvas.setAttribute('aria-label',`Planta 3D${reference} de ${label}, ${description}`)
        this.dataset.state=furnished?'furnished':'empty'
        if(interactive) {
          const text=state.geometry?'Arrastra para girar':'Olivo 604 de referencia · Arrastra para girar'
          this.nextElementSibling.innerHTML=icon('orbit')+text
        }
      } catch {
        // El enlace y la planta siguen disponibles aunque falle el modelo.
      } finally {this.removeAttribute('aria-busy')}
    }
  })
}
