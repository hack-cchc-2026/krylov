import * as T from 'three'
import { buildHomeSteps, interiorReady } from './house.js'
import { buildArchitecture, structureMaps } from './plan-architecture.js'
import { planTour } from './plan-tour.js'
import { createWalk } from './walk-path.js'
import { tabletop } from './studio.js'
import { reflections } from './light.js'

export const layoutReady = Promise.all([...structureMaps,interiorReady])

export function createWorld() {
  const renderer = new T.WebGLRenderer({ antialias: false, alpha: true, powerPreference: 'high-performance' })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  const scene = new T.Scene()
  scene.environment = reflections(renderer)
  scene.environmentIntensity = .155
  return {renderer,scene}
}

// La planta, el recorrido y las tomas del estudio usan la misma geometría.
// En el visor se construye por etapas mientras llegan las imágenes originales.
function* layout(plan) {
  const home = new T.Group()
  const model = plan && buildArchitecture(T,plan)
  if (model) home.add(model.group)
  const tour = model && planTour(plan,model.contains)
  const walk = createWalk(plan,model?.contains)
  const cut = model ? model.update : yield* buildHomeSteps(home)
  yield
  const dining = tabletop(true)
  yield
  const coffee = tabletop(false)
  return {home,tour,walk,cut,decor:{dining,coffee}}
}

// Los consumidores sin interfaz reciben la escena en forma sincrónica una vez
// que scene.js terminó de cargar sus mapas.
export function buildLayout(plan) {
  const steps = layout(plan)
  let step
  do { step = steps.next() } while (!step.done)
  return step.value
}

async function buildInSteps(plan) {
  const steps = layout(plan)
  let start = performance.now()
  for (;;) {
    const step = steps.next()
    if (step.done) return step.value
    if (step.value) await step.value
    if (performance.now()-start >= 12) {
      if (globalThis.scheduler?.yield) await scheduler.yield()
      else await new Promise(resolve=>setTimeout(resolve,0))
      start = performance.now()
    }
  }
}

export async function prepareLayout(plan) {
  const {renderer,scene} = createWorld()
  // Cada mapa estructural pasa una sola vez a la GPU cuando su imagen está
  // lista. Los materiales del recorrido reutilizan esa misma textura.
  let cancelled = false
  const uploads = structureMaps.map(async ready=>{
    const texture = await ready
    await texture.image.decode?.().catch(()=>{})
    if (!cancelled) renderer.initTexture(texture)
  })
  try {
    const [room] = await Promise.all([buildInSteps(plan),...uploads])
    return {...room,renderer,scene}
  } catch (error) {
    cancelled = true
    scene.environment.dispose()
    renderer.dispose()
    throw error
  }
}
