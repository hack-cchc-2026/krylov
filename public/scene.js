import * as T from 'three'
import { installShadows } from './sunlight.js'
import { rooms, inspection as referenceCameras } from './tour.js'
import { cameraControls } from './camera-controls.js'
import { editView } from './photo/edit-view.js'
import { legacyFurnitureKey } from './photo/furniture.js'
import { buildLayout, createWorld, layoutReady } from './scene-layout.js'
import { builtInKitchen } from './plan-architecture.js'
import { bathroomReserves } from './bath-fixtures.js'
import { spaces,inSpace,kitchenReserves } from './room-space.js'
import { planDecor } from './plan-decor.js'
import { buildBatches } from './batches.js'
import { daylight } from './light.js'
import { furnitureCache } from './furniture-cache.js'
import { photoLayer } from './photo/layer.js'
import { widthGuide } from './measure.js'

await layoutReady

const vector = (x, y, z) => new T.Vector3(x, y, z)
const clamp = T.MathUtils.clamp
const smooth = (t) => t * t * (3 - 2 * t)
const placementKind = kind => kind === 'tv' ? 'console' : kind
function eyeAt([x,y,z,az,el,d]) {
  return vector(x + Math.sin(az)*Math.cos(el)*d, y + Math.sin(el)*d, z + Math.cos(az)*Math.cos(el)*d)
}

// La órbita barría el tabique del dormitorio justo antes de llegar al living.
// Al bajar, alineamos el ojo con el pasillo antes de cruzar el nivel del cielo.
// Al subir invertimos exactamente la trayectoria.
function doorway(pose, flight, t) {
  const { upper, lower, descending } = flight
  const f = descending ? 1 - t : t
  const eye = lower.clone().lerp(upper, f*f)
  eye.y = T.MathUtils.lerp(lower.y, upper.y, f)
  const dir = eye.sub(vector(...pose))
  pose[3] = Math.atan2(dir.x, dir.z)
  pose[4] = Math.atan2(dir.y, Math.hypot(dir.x,dir.z))
  pose[5] = dir.length()
}
const baseViews = {
  home: [0, 0.61, 0, -0.39, 0.72, 16.3],
  ...rooms,
  deliveries: [0, 1.88, 0.3, -0.21, 0.49, 17.5],
}

// Proyectar las ocho esquinas de la envolvente sobre los ejes de la cámara.
// La distancia se adapta al giro, reservando espacio para los controles y
// conservando el mismo encuadre con y sin muebles. El zoom sigue siendo libre.
function fitApartment(az,el,aspect,plan) {
  const ca=Math.cos(az), sa=Math.sin(az), ce=Math.cos(el), se=Math.sin(el)
  const slope=Math.tan(17 * Math.PI / 180)
  const views=baseViews
  let distance=plan?0:views.home[5]
  const w=plan?plan.width/2+.16:3.89,h=plan?plan.depth/2+.16:2.94
  for (const x of [-w,w]) for (const z of [-h,h]) {
    const orthogonal=x*sa+z*ca
    const width=Math.abs(x*ca-z*sa)
    for (const y of [-.27-views.home[1],(plan?plan.height+.05:2.65)-views.home[1]]) {
      const depth=orthogonal*ce+y*se
      const height=Math.abs(y*ce-orthogonal*se)
      distance=Math.max(distance,depth+Math.max(width/(aspect*.914),height/.82)/slope)
    }
  }
  return distance/views.home[5]
}

export function createScene(stage, onSelect, plan=null, studio=null, onWalk=()=>{}, prepared=null) {
  const views={home:[...baseViews.home],...rooms,deliveries:baseViews.deliveries}
  if(plan) {views.home[3]=2.76;views.home[4]=.83}
  let inspection=referenceCameras
  const {renderer,scene} = prepared ?? createWorld()
  const canvas = renderer.domElement
  canvas.setAttribute('role', 'img')
  canvas.setAttribute('aria-label', 'Vista 3D de Olivo 604')
  stage.append(canvas)
  const camera = new T.PerspectiveCamera(34, 1, 0.033, plan?Math.max(90,8*(plan.width+plan.depth)):90)
  const sky = new T.HemisphereLight(0xffecdb, 0xffc991, .49)
  const sun = new T.DirectionalLight(0xffd9ac, 7.97)
  sun.position.set(-7.7, 4.55, 12.65)
  sun.castShadow = true
  Object.assign(sun.shadow.camera, { left: -5, right: 5, bottom: -2.04, top: 4.2, near: 0.3, far: 23 })
  sun.shadow.mapSize.set(3072, 2048)
  sun.shadow.radius = 1.32
  sun.shadow.bias = -0.00009
  sun.shadow.normalBias = 0.004
  const fill = new T.DirectionalLight(0xffe1bf, .14)
  fill.position.set(5, 4, -4)
  scene.add(sun, sky, fill)
  if(plan) {
    const extent=Math.hypot(plan.width,plan.depth)/2+1
    sky.color.set(0xfff5e5)
    sky.groundColor.set(0xf3d8bb)
    sky.intensity=1.44
    sun.position.set(-.86,1.15,1.15).multiplyScalar(extent)
    sun.color.set(0xffdfb6)
    sun.intensity=3.35
    Object.assign(sun.shadow.camera,{left:-extent,right:extent,top:extent,bottom:-extent,far:extent*4})
    sun.shadow.mapSize.set(3072,3072)
    sun.shadow.normalBias=.006
    fill.color.set(0xd4e5ff)
    fill.intensity=.55
  }
  const {home,tour,walk,cut,decor} = prepared ?? buildLayout(plan)
  const barriers=()=>clearances.length ? clearances : pieces
  const interior=()=>Object.hasOwn(rooms,view) || view==='focus'
  const indoors=tour?.inside || (p=>Math.abs(p.x)<3.72 && Math.abs(p.z)<2.62 && p.y<2.48)
  const eyeHeight=Math.min(1.60,(plan?.height ?? 2.48)-.24)
  let edit,selectPhoto,manualZoom=1,steering=false
  let kitchen,accents,layoutSignature
  scene.add(home)
  const batches = buildBatches(scene, stage)
  const guide = widthGuide(stage)
  const photo=photoLayer(scene)
  const lamps = [
    [-3.44, 0.87, 0.03],
    [-3.44, 0.87, 2.36],
    [1.55, 1.45, -2.37],
    [3.57, 1.54, 2.29],
    [1.78, 1.74, -.88],
  ].map(([x, y, z]) => {
    const lamp = new T.PointLight(0xffbe6f, 1.6, 2.5)
    lamp.position.set(x, y, z)
    scene.add(lamp)
    return lamp
  })
  const nightLights=plan?lamps:lamps.slice(0,2)
  // En departamentos grandes solo las lámparas más próximas al ojo
  // necesitan una luz dinámica. Todas conservan su pantalla luminosa.
  function updateLamps(intensity) {
    if(!plan) {
      for(const light of nightLights)light.intensity=intensity
      return
    }
    const nights=pieces.filter(p=>p.item.kind==='night')
    if(nights.length>nightLights.length)nights.sort((a,b)=>
      camera.position.distanceToSquared(a.mesh.position)-camera.position.distanceToSquared(b.mesh.position))
    for(const [i,light] of nightLights.entries()) {
      const p=nights[i]
      light.intensity=p?intensity:0
      if(p)light.position.set(p.place.x,p.item.height/100+.34,p.place.z)
    }
  }
  const shadow = new T.Mesh(
    new T.PlaneGeometry(13, 10),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader:
        'varying vec2 v; void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `varying vec2 v; void main(){
      vec2 d=max(abs(v-.5)*vec2(13.,10.)-vec2(3.61,2.53),0.);
      float k=length(d);
      gl_FragColor=vec4(.19,.115,.051,.25*exp(-k*k*.94)+.42*exp(-k*k*8.));
    }`,
    }),
  )
  shadow.rotation.x = -Math.PI / 2
  shadow.position.set(0.06, -0.281, -0.06)
  if(!plan) scene.add(shadow)
  const render = daylight(renderer, camera, scene, plan)
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let reduce = reduced.matches
  let opening = null, entering = false
  let pose = [...views.home],
    flight = null,
    view = 'home',
    offset = 0,
    desired = 0,
    offsetY = 0,
    desiredY = 0,
    framingZoom = null,
    comparison = null
  // «furnished» distingue la propuesta amoblada de la cantidad de piezas del
  // catálogo: un mueble propio sigue a la vista aunque se quite el último producto.
  let pieces = [],
    furnished = false,
    clearances = [],
    furnishing = null,
    showing = false,
    exploded = false,
    start = 0,
    finish = null
  const {instance,prepareAlternatives} = furnitureCache()
  window.addEventListener('pagehide',()=>prepareAlternatives(),{once:true})
  const ray = new T.Raycaster()
  // Conservar la resolución al tocar el visor y al mantener un desplazamiento.
  let interactingUntil = 0, night = 0, sunRevision = 0, adjustingSun = 0
  function interact() {
    interactingUntil = performance.now()+90
    invalidate()
  }
  let pending,
    last = 0,
    until = 0
  function invalidate(ms = 570) {
    until = Math.max(until, performance.now() + ms)
    if (!pending) pending = requestAnimationFrame(frame)
  }
  // Redimensionar el lienzo borra el cuadro. Solo se hace justo antes
  // de dibujar, nunca en ResizeObserver, que corre después de la animación.
  let width, height, density
  function resize(w, h) {
    if (!w || !h || (w === width && h === height && density === devicePixelRatio)) return
    const turned=edit && w!==width && (width>=height)!==(w>=h)
    width = w
    height = h
    density = devicePixelRatio
    const area = w * h
    const ratio = clamp(density, clamp(Math.sqrt(1600000 / area), 1, 1.56), clamp(Math.sqrt(2400000 / area), 1, 2))
    renderer.setDrawingBufferSize(w, h, ratio)
    camera.aspect = w / h
    if(turned && !edit.plan)edit.controls.focus()
  }
  canvas.style.cssText = 'display:block;width:100%;height:100%'
  new ResizeObserver(() => invalidate()).observe(stage)
  function move(name, target = views[name], ms = 880) {
    controls.reset()
    manualZoom=1
    canvas.style.opacity=''
    opening = null
    view = name
    flight = { at: performance.now(), to: [...target], from: [...pose], duration: reduce ? 0 : ms }
    // Entre dos tomas de interior desplazamos el ojo por el paso libre.
    // Interpolar solo el azimut lo haría salir de la unidad al cambiar de pieza.
    const eye = eyeAt(pose)
    const end = eyeAt(target)
    if (indoors(eye) && indoors(end)) {
      if (flight.duration) {
        const path=walk.path(eye,end,barriers())
        if (path) {
          const length=path.getLength()
          flight.path=path
          flight.length=length
          flight.duration=Math.max(ms,Math.min(2650,410+length*335))
        } else {
          // Si hay dos recintos aislados, cambiar la toma bajo un fundido
          // corto en vez de atravesar el muro o salir sobre el techo.
          flight.fade=true
          flight.duration=340
        }
      }
    }
    else if (indoors(end) && eye.y > 4) Object.assign(flight, { upper: eye, lower: end, descending: true })
    else if (indoors(eye) && end.y > 4) Object.assign(flight, { upper: end, lower: eye, descending: false })
    if(edit && flight.duration>1100)flight.duration=1100
    flight.turn = Math.atan2(Math.sin(target[3] - pose[3]), Math.cos(target[3] - pose[3]))
    invalidate(flight.duration + 540)
  }
  let focusZoom = 1
  function focus(kind) {
    kind = placementKind(kind)
    focusZoom = ({sofa:1.18, coffee:1.72, dining:1.375, chair:1.51, console:1.375, night:1.5,
      washer:1.46, fridge:1.105, office:1.37, desk:1.26, rug:1.08})[kind] || 1
    if (inspection[kind]) move('focus', inspection[kind])
    else if(plan) move('home')
  }
  function warm(state) {
    const skus=state.quote?.lines?.map(line=>line.sku) ?? Object.values(state.settings.choices)
    const chosen = skus.map(sku=>state.catalog.find(p=>p.sku===sku))
    const tv = chosen.find(item => item?.kind==='tv')
    const list = chosen.filter(item => item && item.kind!=='tv')
    const prepared = new T.Group()
    const build = () => {
      if (pieces.length || !list.length) return
      const item = list.shift()
      prepared.add(instance(item,item.kind==='console' ? tv : null,state.settings.style))
      if (list.length) requestAnimationFrame(build)
      else {
        // Usar el mismo espacio de color lineal del pase de luz incluso al precalentar.
        const target = new T.WebGLRenderTarget(16, 16, { type: T.HalfFloatType })
        renderer.setRenderTarget(target)
        installShadows(prepared)
        const ready = renderer.compileAsync(prepared, camera, scene)
        renderer.setRenderTarget(null)
        ready.then(() => {
          if (!pieces.length) {
            renderer.setRenderTarget(target)
            scene.add(prepared)
            renderer.render(scene, camera)
            scene.remove(prepared)
            renderer.setRenderTarget(null)
          }
          target.dispose()
        })
      }
    }
    requestAnimationFrame(build)
  }
  function describe() {
    const names=pieces.flatMap(({ item, screen }) => screen ? [item,screen] : [item])
      .map(item => item.name + ' (' + item.sku + ')')
    for(const own of photo.entries())if(own)names.push(own.item.name+' (Mi mueble)')
    canvas.setAttribute('aria-description',names.join(', '))
  }
  function display(state, visible, preview = null, conflict = null) {
    furnishing = null
    furnished = !!visible
    const find=sku=>state.catalog.find(i=>i.sku===sku)
    const chosen=place=>place.sku ?? state.settings.choices?.[place.kind] ?? state.quote.lines.find(line=>line.kind===place.kind)?.sku
    const replacement=place=>preview?.[place.id] ?? (place.sku ? null : preview?.[place.kind])
    // En planos propios las reservas siguen la huella real de cada ejemplar.
    // El piloto fijo conserva los máximos de las familias para la comparación.
    const reserves=places=>places.flatMap(place=>state.catalog
      .filter(item=>item.kind===place.kind).map(item=>({place,item})))
    clearances=!state.market ? [] : !tour ? reserves(state.placements) :
      state.placements.map(place=>({place,item:find(replacement(place)) ?? find(chosen(place))})).filter(p=>p.item)
    guide.clear()
    if (tour) {
      const base=state.basePlacements ?? state.placements
      const signature=JSON.stringify([state.kitchen,base])
      if(layoutSignature!==signature) {
        layoutSignature=signature
        for(const group of [kitchen,accents]) {
          group?.removeFromParent()
          group?.traverse(node=>{
            node.geometry?.dispose()
            node.material?.dispose()
          })
        }
        kitchen=builtInKitchen(T,base,state.kitchen,plan.height)
        accents=planDecor(T,plan,base,reserves(base),state.kitchen)
        home.add(kitchen,accents)
      }
      clearances.push(...kitchenReserves(state.kitchen),...bathroomReserves(plan))
      if(accents.userData.reserve)clearances.push(accents.userData.reserve)
    }
    photo.display(state,clearances,accents?.userData.reserve)
    if (tour) {
      const cameras=tour.cameras(state.placements,clearances,state.kitchen)
      Object.assign(views,cameras)
      inspection=cameras.inspection
    }
    // Al volver a la planta, cada instancia parte de su posición en la bandeja.
    const previous = pieces
    pieces = []
    if (!visible) {
      for(const p of previous)scene.remove(p.mesh)
      canvas.setAttribute('aria-description', 'Unidad sin amoblar')
      invalidate()
      return
    }
    const queue = state.quote.schedule
    const originalTV = find(state.quote.lines.find(l=>l.kind==='tv')?.sku)
    const tv = find(preview?.tv) ?? originalTV
    // La mesa de centro solo se eleva sobre una alfombra presente bajo su centro.
    const rugs = state.placements.filter(place=>place.kind==='rug').map(place=>({place,
      item:find(replacement(place)) ?? find(chosen(place))})).filter(rug=>rug.item)
    const support = ({x,z}) => rugs.find(({place,item})=>{
      const a = place.angle*Math.PI/180, dx = x-place.x, dz = z-place.z
      return Math.abs(dx*Math.cos(a)-dz*Math.sin(a))<=item.width/200 &&
        Math.abs(dx*Math.sin(a)+dz*Math.cos(a))<=item.depth/200
    })?.item
    state.placements.forEach((place, i) => {
      const original=find(chosen(place))
      if(!original)return
      const item=find(replacement(place)) ?? original
      const screen = item.kind==='console' ? tv : null
      const old = previous[pieces.length]
      const mesh = instance(item,screen,state.settings.style,old?.mesh)
      if (!plan && item.kind==='night' && item.url) lamps[0].position.y = lamps[1].position.y = item.height/100+.34
      if (decor[item.kind]) {
        const detail = decor[item.kind]
        detail.position.y = item.height / 100 + .0005
        if(detail.parent!==mesh)mesh.add(detail)
      }
      mesh.rotation.y = (place.angle * Math.PI) / 180
      mesh.position.set(place.x, 0, place.z)
      if(mesh.parent!==scene)scene.add(mesh)
      pieces.push({
        mesh,
        place,
        index:i,
        slot:place.slot ?? legacyFurnitureKey(state.placements,i),
        item,
        screen,
        floor: item.kind==='coffee' ? (support(place)?.height ?? 0) / 100 : 0,
        delay: (place.x < -1 ? 0 : place.z < -0.45 ? 380 : 870) + i * 40,
        target: old?.target ?? vector(place.x, 0, place.z),
      })
      if (placementKind(conflict) === place.kind && (!place.sku || replacement(place)) && !guide.active) {
        const tvGuide = conflict==='tv' && screen && originalTV
        if (tvGuide) guide.set(screen,item.width,mesh.children.find(child=>child.userData.kind==='tv'),
          originalTV,(original.height-item.height)/100)
        else guide.set(item, state.limits[place.kind][0], mesh, original)
      }
    })
    for (const [i,p] of previous.entries())if(p.mesh!==pieces[i]?.mesh)scene.remove(p.mesh)
    // Misma lista de instancias que se incorporó al mundo 3D, incluidos pares.
    describe()
    if (exploded) {
      batches.layout(queue, pieces)
      move('deliveries', [...views.deliveries.slice(0, 5), batches.distance], 960)
    }
    invalidate()
  }
  function furnish(state,visible) {
    if (reduce) return display(state,visible)
    const from = furnishing?.amount ?? Number(furnished)
    if (visible) display(state,true)
    else canvas.setAttribute('aria-description','Unidad sin amoblar')
    furnishing = { from, amount:from, to:Number(visible), start:null }
    invalidate()
  }
  const angles = new Map()
  function navigate(name) {
    // Una visita al living conserva el giro y el zoom de la planta anterior.
    // Volver a tocar la vista seleccionada recupera su encuadre inicial.
    if (name === view) angles.delete(name)
    else if (!flight && (Object.hasOwn(rooms,view) || view === 'home')) {
      const room = view==='piloto' || view==='ventana' ? 'inside' : view
      angles.set(room,{pose:[...pose],zoom:manualZoom})
    }
    const saved=angles.get(name)
    move(name, saved?.pose ?? views[name], 1460)
    if (saved) manualZoom=saved.zoom
  }
  let separation = 0,
    supplier = null,
    shift = null
  function updateMotion(now,dt,elapsed) {
    if (furnishing) {
      const change=furnishing
      change.start ??= now
      const t=reduce ? 1 : clamp((now-change.start)/360,0,1)
      change.amount=T.MathUtils.lerp(change.from,change.to,smooth(t))
      if (t===1) {
        if (!change.to) {
          for (const p of pieces) scene.remove(p.mesh)
          pieces=[]
          furnished=false
        }
        furnishing=null
      }
    }
    if (showing && elapsed > 2530 && !entering) {
      entering = true
      move('inside', views.inside, 1840)
    }
    if (flight) {
      const progress = flight.duration ? clamp((now - flight.at) / flight.duration, 0, 1) : 1
      if (progress === 1) {
        // Conservar el ángulo elegido sin acumular redondeos al volver.
        pose = flight.to
        if(flight.fade)canvas.style.opacity=''
        flight = null
      } else if (flight.fade) {
        const opacity=Math.abs(1-2*progress)
        canvas.style.opacity=smooth(opacity)
        pose=progress<.5?flight.from:flight.to
      } else {
        const t = smooth(progress)
        pose = flight.from.map((v, i) => i===3 ? v + flight.turn*t : T.MathUtils.lerp(v, flight.to[i], t))
        if (flight.upper) doorway(pose, flight, t)
        if (flight.path) {
          // Velocidad de crucero uniforme, con aceleración y frenado breves.
          const edge=Math.min(.36,210/flight.duration)
          const ramp=u=>u*u/(2*edge*(1-edge))
          const travel=progress<edge?ramp(progress):progress>1-edge?1-ramp(1-progress):(progress-edge/2)/(1-edge)
          const eye=flight.path.getPointAt(travel)
          if(flight.length>2) {
            const next=flight.path.getPointAt(Math.min(1,travel+1/flight.length))
            const direction=Math.atan2(eye.x-next.x,eye.z-next.z)
            pose[3]+=Math.sin(direction-pose[3])*Math.sin(Math.PI*t)*.78
          }
          aim(eye)
        }
      }
    }
    steering=controls.update(dt)
  }
  function positionCamera(w,h,dt) {
    const [x, y, z, az, el, d] = pose
    offset += ((edit?0:desired) - offset) * (reduce ? 1 : 1 - Math.exp(-dt * 0.012))
    const aspect = (w - Math.abs(offset) * 2) / h
    // El estudio fija el encuadre antes de proyectar para evitar que el borde
    // del lienzo recorte la maqueta durante la entrada y la salida.
    const scale = framingZoom===null && (plan || clearances.length) && d>5 && !exploded && !showing
      ? fitApartment(az,el,Math.max(aspect,.32),plan) : Math.max(1, 1.075 / Math.max(aspect, .32))
    const distance = d * (1 + (scale - 1) * smooth(clamp((d - 5) / 6, 0, 1)))
    camera.position.set(
      x + Math.sin(az) * Math.cos(el) * distance,
      y + Math.sin(el) * distance,
      z + Math.cos(az) * Math.cos(el) * distance,
    )
    // Descentrar el objetivo como en fotografía de arquitectura. La cámara
    // se nivela sin mover el ojo ni cambiar el punto de interés. La
    // corrección cede al mirar arriba, abajo o al salir hacia la planta.
    const tilt = el * .974 * smooth(clamp((5.9-d)/1.9,0,1)) * smooth(clamp((.69-Math.abs(el))/.425,0,1))
    const axisY = tilt ? camera.position.y - distance*Math.cos(el)*Math.tan(el-tilt) : y
    camera.lookAt(x, axisY, z)
    offsetY += ((edit?0:desiredY) - offsetY) * (reduce ? 1 : 1 - Math.exp(-dt * 0.012))
    camera.setViewOffset(w, h, -offset, -offsetY, w, h)
    const roomView = Object.hasOwn(rooms,view) || view === 'focus'
    const inside = (roomView || !!flight?.upper) && (tour?tour.inside(camera.position):
      camera.position.y < 2.48 && camera.position.z < 2.62 && camera.position.z > -2.6 && Math.abs(camera.position.x) < 3.72)
    camera.fov = plan?34+smooth(clamp((7-d)/3.6,0,1))*30:34 + Math.max(0, (4.6 - d) * 12)
    if (roomView || flight?.upper) {
      const factor = clamp(1.11 / Math.max(aspect, .42), 1, 2.08)
      const target = 2 * Math.atan(Math.tan(camera.fov * Math.PI / 360) * factor) * 180 / Math.PI
      camera.fov += (target-camera.fov) * smooth(clamp((7.1-d)/2.35, 0, 1))
    }
    const zoomTarget = view==='focus' ? 1 + (focusZoom-1)*smooth(clamp((aspect-.75)/.64,0,1))
      : view==='inside' ? .923+.145*smooth(clamp((aspect-1.02)/.5,0,1)) : 1
    const targetZoom=zoomTarget*manualZoom
    const lensChange = Math.abs(targetZoom-camera.zoom)
    if(!edit && framingZoom!==null)camera.zoom=framingZoom
    else camera.zoom += (targetZoom-camera.zoom) * (reduce || steering || lensChange<.0005 ? 1 : 1-Math.exp(-dt*.012))
    camera.focus=inside ? distance*Math.cos(tilt) : 0
    camera.updateProjectionMatrix()
    if (tilt) {
      const projection = camera.projectionMatrix.elements
      projection[9] -= projection[5]*Math.tan(tilt)
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
    }
    return inside
  }
  function frame(now) {
    pending = null
    const w = stage.clientWidth, h = stage.clientHeight
    // La primera llamada a display vuelve a pedir el cuadro con los muebles listos.
    if (!w || !h || (!last && getComputedStyle(stage).visibility==='hidden')) return
    resize(w, h)
    const dt = last ? clamp(now - last, 0, 60) : 1000
    last = now
    const elapsed = now - start
    updateMotion(now,dt,elapsed)
    if(edit?.plan) {
      edit.project(w,h,false)
      if(steering || now<until)invalidate(0)
      return
    }
    // El estudio puede fijar la cámara por fotograma sin interpolar dos veces.
    const inside = studio ? studio.position(camera) : positionCamera(w,h,dt)
    const walls = opening === null ? 0 : 1 - smooth(clamp((now - opening - 120) / 1010, 0, 1))
    // Recuperar las ventanas y los muros antes de entrar bajo la losa.
    const enteringRoom = (studio || flight?.upper) && clearances.length ? smooth(clamp((4.8-camera.position.y)/1.85,0,1)) : 0
    // Muros, muebles altos y cuadros crecen juntos y piden cuadros mientras cambian.
    const step = reduce ? 1000 : dt, raised = Math.max(walls,enteringRoom)
    const growing = [cut(camera, inside, step, raised), kitchen?.userData.cut?.(camera,inside,step,raised)].some(Boolean)
    accents?.userData.cut?.(camera,inside,cut.level)
    if (shift) {
      const t = reduce ? 1 : clamp((now - shift.start) / shift.duration, 0, 1)
      separation = T.MathUtils.lerp(shift.from, shift.to, smooth(t))
      if (t === 1) shift = null
    }
    home.visible = separation < 0.94
    home.position.y = -separation * 4
    home.scale.setScalar(Math.max(0.01, 1 - separation * separation))
    shadow.scale.setScalar(home.scale.x)
    shadow.visible = separation < 0.88
    shadow.position.y = -0.281 - separation * 4
    camera.updateMatrixWorld()
    photo.visible(!!edit || furnished && !supplier && !exploded && separation<.04 && !showing)
    batches.update(separation, camera, supplier, exploded)
    let count = 0,
      subtotal = 0
    for (const p of pieces) {
      const { mesh, delay, place, item, target } = p
      // Si se repite durante el regreso, retirar los muebles junto con sus bandejas.
      const returning = showing && elapsed < 0
      const t = returning ? clamp(-elapsed / 460, 0, 1) : showing ? clamp((elapsed - delay) / 970, 0, 1) : 1
      const arrival = smooth(t)
      mesh.visible = t > 0 && (!supplier || supplier === item.supplier)
      mesh.position.set(place.x, p.floor, place.z)
      mesh.position.lerp(target, separation)
      mesh.position.y += Math.sin(separation * Math.PI) * 1.34
      if (showing && !returning && t > 0.42) {
        count++
        subtotal += item.price + (p.screen?.price ?? 0)
      }
      const appliance = item.kind === 'fridge' || item.kind === 'washer'
      const lift = appliance ? 0.04 : item.kind === 'rug' ? 0.58 : 1.68
      mesh.position.y += (1 - arrival) * lift
      mesh.position.x += (1 - arrival) * place.x * (appliance ? 0 : 0.15)
      if (appliance) mesh.position.z += (1 - arrival) * 0.71
      mesh.rotation.y =
        ((place.angle * Math.PI) / 180) * (1 - separation) + (appliance ? 0 : (1 - arrival) * 0.22)
      mesh.scale.setScalar(0.02 + 0.98 * smooth(Math.min(1, t * (appliance ? 1.02 : 1.46))))
      mesh.scale.multiplyScalar(1 - 0.34 * Math.sin(separation * Math.PI))
      mesh.scale.y *= 1 - 0.037 * Math.sin(Math.PI * t) * Math.cos(t * 12)
      if (decor[item.kind]) {
        const detail = decor[item.kind]
        detail.visible = separation < .04 && t > .85
        detail.scale.setScalar(smooth(clamp((t-.85)/.15, 0, 1)))
      }
      for (const child of mesh.children)
        if (child.material?.name === 'contact')
          child.visible = t > 0.88 && (separation < 0.025 || separation > 0.995)
    }
    edit?.project(w,h,!!flight)
    const dimmer = showing ? smooth(clamp((elapsed - 650) / 700, 0, 1)) : 1
    updateLamps(pieces.length ? (.35+.23*night) * dimmer : 0)
    if(!plan){
      lamps[2].intensity = (.29+.31*night) * (1-separation)
      lamps[3].intensity = (.39+.25*night) * (1-separation)
      lamps[4].intensity = (.46+1.19*night) * (1-separation)
    }
    cut.reflect?.(renderer, scene, camera, !showing && !shift && !exploded && !furnishing && comparison === null, sunRevision)
    const moving = !!studio || now<adjustingSun || (!reduce && !!(flight || showing || shift || steering || furnishing || now<interactingUntil ||
      Math.abs(offset-(edit?0:desired))>.65 || Math.abs(offsetY-(edit?0:desiredY))>.65))
    const draw=(from=0,to=1,apartment=1,mix=1,layer=-1)=>render(scene,from,to,apartment,mix,moving,layer)
    // Vacío y propuesta comparten óptica, posición del sol y profundidad de corte.
    // Las sombras se vuelven a calcular sin piezas para que no queden rastros.
    let settling = false
    if(accents)accents.visible=!!pieces.length && !exploded && !supplier && separation<.04
    if (furnishing) {
      const amount=furnishing.amount
      if (amount>0) draw(0,1,1,1,0)
      if (amount<1) {
        photo.visible(false)
        pieces.forEach(p=>{ p.mesh.visible=false })
        if(accents)accents.visible=false
        updateLamps(0)
        draw(0,1,1,1-amount,1)
        pieces.forEach(p=>{ p.mesh.visible=true })
      }
      settling=true
    } else if (comparison === null || !pieces.length || shift || exploded || showing) {
      settling = draw(0, 1, 1-separation)
    } else {
      if (comparison < 1) settling = draw(comparison, 1, 1, 1, 0)
      if (comparison > 0) {
        const visible = pieces.map(p => p.mesh.visible)
        photo.visible(false)
        pieces.forEach(p => { p.mesh.visible = false })
        if(accents)accents.visible=false
        updateLamps(0)
        settling = draw(0, comparison, 1, 1, 1)
        pieces.forEach((p,i) => { p.mesh.visible = visible[i] })
      }
    }
    guide.project(camera, !edit && !shift && !flight, comparison)
    if (showing) onArrival(count, subtotal)
    if (showing && entering && !flight) endShow(true)
    // Completar el muestreo también tras una compilación inicial lenta.
    if (!pending && (settling || moving || growing || steering || now < until || flight || showing || shift)) pending = requestAnimationFrame(frame)
  }
  function endShow(interior = false) {
    showing = false
    if (finish) {
      const fn = finish
      finish = null
      fn(interior)
    }
    invalidate()
  }
  let onArrival
  function reveal(done, onProgress) {
    onArrival = onProgress
    finish = done
    if (reduce) {
      move('inside', views.inside, 0)
      endShow(true)
      return
    }
    start = shift && !shift.to ? Math.max(performance.now(), shift.start + shift.duration) : performance.now()
    if (pose[5] < 8 && !shift) pose = [...views.home]
    showing = true
    exploded = false
    entering = false
    // Una órbita breve permite leer los tres ambientes antes de bajar al estar.
    move('home', [0.31, 0.63, 0, -0.57, 0.79, 15.5], 2500)
  }
  function interrupt() {
    if(!flight && !showing)return
    // Si se interrumpe una entrada sobre el tejado, conservar la órbita.
    if (flight?.upper) view=indoors(camera.position)?'inside':'home'
    flight=null
    canvas.style.opacity=''
    opening=null
    if(showing)endShow()
  }
  function aim(eye) {
    const [, , , az, el, d] = pose
    pose[0] = eye.x - Math.sin(az) * Math.cos(el) * d
    pose[1] = eye.y - Math.sin(el) * d
    pose[2] = eye.z - Math.cos(az) * Math.cos(el) * d
  }
  function cast({x,y}) {
    const r=canvas.getBoundingClientRect()
    if(!r.width || !r.height || comparison!==null && (x-r.left)/r.width<comparison)return false
    ray.setFromCamera({x:2*(x-r.left)/r.width-1,y:1-2*(y-r.top)/r.height},edit?.plan?.camera ?? camera)
    return true
  }
  const ground=new T.Plane(vector(0,1,0),0)
  function floor(p) {
    return cast(p) && ray.ray.intersectPlane(ground,new T.Vector3())
  }
  function obstructed(distance) {
    if(!home.visible || exploded)return false
    const blockers=[]
    home.traverseVisible(o=>{if(o.isMesh && !o.material.transparent)blockers.push(o)})
    ray.far=distance
    const blocked=ray.intersectObjects(blockers,false).length>0
    ray.far=Infinity
    return blocked
  }
  function pick(e) {
    if(!cast({x:e.clientX,y:e.clientY}))return
    const targets=pieces.filter(p=>p.mesh.visible).map(p=>p.mesh)
    for(const mesh of photo.meshes())if(mesh.visible)targets.push(mesh)
    const hit=ray.intersectObjects(targets,true).find(h=>h.object.visible && h.object.material.name!=='contact')
    if(!hit)return
    if(e.type==='pointerup' && obstructed(hit.distance-.002))return
    let object=hit.object
    while(object && object.userData.photoIndex==null && !object.userData.kind)object=object.parent
    if(object?.userData.photoIndex!=null)return {photo:true,photoIndex:object.userData.photoIndex}
    const kind=object?.userData.kind
    if(kind)return {kind,slot:pieces.find(p=>p.mesh===object)?.slot}
  }

  function pointFeedback(p,ok) {
    const ring=document.createElement('span')
    const bounds=stage.getBoundingClientRect()
    ring.className='walk-point'+(ok?'':' blocked')
    ring.style.left=p.x-bounds.left+'px'
    ring.style.top=p.y-bounds.top+'px'
    stage.append(ring)
    ring.animate([{opacity:1},{opacity:0}],{duration:reduce?130:360,fill:'forwards'}).onfinish=()=>ring.remove()
  }
  function walkTo(p) {
    if(exploded || comparison!==null || studio || view==='deliveries')return
    const hit=floor(p)
    if(!hit || !walk.canStand(hit.x,hit.z,barriers()) ||
      obstructed(hit.distanceTo(camera.position)-.085))return pointFeedback(p,false)
    const start=eyeAt(pose),enter=!interior()
    const eye=hit.clone().setY(eyeHeight)
    let az=pose[3],elevation=.18
    if (enter) {
      // Al entrar desde arriba se mira hacia el espacio libre de la pieza.
      const room=plan && spaces(plan).rooms.find(r=>inSpace(r,hit.x,hit.z))
      const contained=p=>room && inSpace(room,p.x,p.z)
      const distance=p=>Math.hypot(hit.x-p.x,hit.z-p.z)
      // En una pieza compartida, mirar al conjunto principal. Evitar
      // encuadrar la pared cuando el usuario toca junto a un escritorio.
      const targets=barriers().map(piece=>piece.place).filter(p=>contained(p) &&
        ['bed','desk','dining','sofa','washer','counter'].includes(p.kind) && distance(p)>.62)
      const score=p=>distance(p)+(p.kind==='desk' && room.type==='bedroom' ? 2 : 0)
      const nearest=targets.sort((a,b)=>score(a)-score(b))[0]
      const center=nearest || room || (plan ? {x:0,z:0} : {x:hit.x<-.8?-2.3:1.65,z:hit.z<-.6?-1.28:1.05})
      if(distance(center)>.08)az=Math.atan2(hit.x-center.x,hit.z-center.z)
      else az=0
      elevation=clamp(Math.atan2(eyeHeight-.8,distance(center)),.18,.51)
    } else {
      const toward=Math.atan2(start.x-hit.x,start.z-hit.z)
      az+=Math.atan2(Math.sin(toward-az),Math.cos(toward-az))*.65
    }
    const d=2.8
    const destination=[eye.x-Math.sin(az)*Math.cos(elevation)*d,eye.y-Math.sin(elevation)*d,
      eye.z-Math.cos(az)*Math.cos(elevation)*d,az,elevation,d]
    if(onWalk(eye.x,eye.z,true)===false)return
    pointFeedback(p,true)
    move('inside',destination,enter?960:clamp(start.distanceTo(eye)*445,340,1900))
  }
  function walkBy(forward,side,turn) {
    if(!interior())return
    const eye=eyeAt(pose)
    pose[3]+=turn
    if(!forward && !side)return aim(eye)
    const sa=Math.sin(pose[3]),ca=Math.cos(pose[3])
    const next=walk.slide(eye,side*ca-forward*sa,-side*sa-forward*ca,barriers())
    const travel=next.distanceTo(eye)
    if(travel) {
      next.y=T.MathUtils.lerp(eye.y,eyeHeight,1-Math.exp(-travel*3))
      if(!edit)onWalk(next.x,next.z,false)
    }
    aim(next)
  }
  function rotate(dx,dy) {
    if(edit?.plan)return edit.plan.pan(dx,dy)
    const rads=clamp(2.8/Math.min(width,height),.0025,.0075)/Math.max(1,camera.zoom)
    if(interior()) {
      const eye=eyeAt(pose)
      pose[3]+=dx*rads
      pose[4]=clamp(pose[4]-dy*rads,-1.04,1.3)
      aim(eye)
    } else {
      pose[3]-=dx*rads*1.32
      pose[4]=clamp(pose[4]+dy*rads,.17,1.51)
    }
  }
  function translate(dx,dz) {
    const w=plan?.width || 7.7,h=plan?.depth || 5.6
    pose[0]=clamp(pose[0]+dx,-w/2,w/2)
    pose[2]=clamp(pose[2]+dz,-h/2,h/2)
  }
  function pan(dx,dy,p) {
    if(edit?.plan)return edit.plan.pan(dx,dy)
    const before=floor({x:p.x-dx,y:p.y-dy}),after=floor(p)
    if(before && after)translate(before.x-after.x,before.z-after.z)
  }
  function magnify(factor,p) {
    if(edit?.plan)return edit.plan.zoom(factor,p)
    const next=clamp(manualZoom/factor,interior() ? .75 : .8,interior()?2.45:5)
    if(p && view==='home') {
      // Conservar bajo el puntero el mismo punto del suelo al acercarse.
      const hit=floor(p),fraction=1-manualZoom/next
      const bounds=canvas.getBoundingClientRect()
      const center=floor({x:bounds.left+bounds.width/2+offset,y:bounds.top+bounds.height/2+offsetY})
      if(hit && center)translate((hit.x-center.x)*fraction,(hit.z-center.z)*fraction)
    }
    manualZoom=next
  }
  function zoom(factor) {
    interrupt()
    controls.zoom(Math.log(factor))
  }
  const controls=cameraControls(canvas,{
    reduced:()=>reduce,interact,interrupt,rotate,pan,walk:walkBy,zoom:magnify,edit:()=>edit,
    locked:()=>!!studio || !!(edit && flight?.upper) || document.body.hasAttribute('data-photo-applying'),
    canPan:()=>!!edit?.plan || !edit && view==='home',
    canWalk:()=>!edit?.plan && interior() && !flight?.upper && !exploded && !showing && comparison===null,
    cursor(e) {
      if(edit)return edit.cursor({x:e.clientX,y:e.clientY},e)
      return !flight && !steering && pick(e)?'pointer':'grab'
    },
    tap(e) {
      const p={x:e.clientX,y:e.clientY}
      if(edit)return edit.tap(p,e)
      const hit=pick(e)
      if(hit?.photo)selectPhoto?.(null,hit.photoIndex)
      else if(hit)onSelect(hit.kind,hit.slot)
      else walkTo(p)
    }
  })
  resize(stage.clientWidth, stage.clientHeight)
  invalidate()
  return {
    display,
    prepareAlternatives,
    photoModel:photo.current,
    photoEntries:photo.entries,
    plantReserve:()=>accents?.userData.reserve,
    showPhotoRoom(p=photo.current()?.place) {
      if(p)onWalk(p.x,p.z,true)
    },
    onPhotoSelect(callback) {
      selectPhoto=callback
      return ()=>{if(selectPhoto===callback)selectPhoto=null}
    },
    beginFurnitureEdit(state,index,onChange,frameAsset,photoIndex=0) {
      const piece=index==null?null:pieces.find(p=>p.index===index)
      if(edit || (index==null ? !photo.dimensions(photoIndex) : !piece))return
      const previous={view,pose:[...pose],zoom:manualZoom}
      const resetCamera=()=>{controls.reset();interrupt()}
      resetCamera()
      // Durante la edición el puntero intersecta el suelo infinito. Al caminar
      // se mantienen las comprobaciones de muros y obstáculos de la visita.
      edit=editView({stage,scene,state,camera,index,piece,photo,photoIndex,reserve:accents?.userData.reserve,
        frameAsset,resetCamera,floor,interact,onChange,reduced:()=>reduce,
        hitMesh(p,mesh) {
          return cast(p) && ray.intersectObject(mesh,true).some(hit=>
            hit.object.visible && hit.object.material.name!=='contact')
        },
        behindWall(t) {
          const center=vector(t.x,t.height/200,t.z)
          ray.set(camera.position,center.clone().sub(camera.position).normalize())
          return obstructed(center.distanceTo(camera.position)-.01)
        },
        finish(cancel) {
          edit=null
          controls.reset()
          stage.dispatchEvent(new Event('photoeditend'))
          if(cancel){
            move(previous.view,previous.pose,420)
            manualZoom=previous.zoom
          }
          invalidate()
        }
      })
      edit.controls.focus()
      return edit.controls
    },
    solar(point) {
      night = render.solar(point)
      sunRevision++
      adjustingSun = performance.now()+110
      invalidate()
    },
    furnish,
    navigate,
    warm,
    open() {
      offset = desired
      offsetY = desiredY
      if (reduce) return
      pose = [0, 0.8, 0, views.home[3]-.24, 0.62, 17.6]
      move('home', views.home, 1570)
      opening = performance.now()
    },
    move,
    focus,
    resume(kind) {
      // Mantener el encuadre al confirmar un cambio. Se retiran la cota
      // y la ficha mientras el comprador puede seguir caminando.
      kind = placementKind(kind)
      view = ['bed','night'].includes(kind) ? 'bedroom' : ['fridge','washer'].includes(kind) ? 'kitchen'
        : ['chair','dining'].includes(kind) ? 'living' : 'inside'
      invalidate(1150)
      return view
    },
    reveal,
    zoom,
    skip() {
      const wasShowing = showing
      controls.reset()
      interrupt()
      if (wasShowing) move('home', views.home, 0)
    },
    highlight(name) {
      supplier = name === supplier ? null : name
      invalidate()
    },
    split(value) {
      supplier = null
      if (exploded !== value) {
        shift = {
          from: separation,
          to: value ? 1 : 0,
          start: performance.now() + (value ? 270 : 0),
          duration: value ? 820 : 690,
        }
      }
      exploded = value
      move(value ? 'deliveries' : 'home')
    },
    compare(ratio) {
      comparison = ratio == null ? null : clamp(ratio, 0, 1)
      invalidate(75)
    },
    align(px, py = 0, zoom = null) {
      desired = px
      desiredY = py
      framingZoom = zoom
      invalidate()
    },
    motion(value) {
      reduce = value
      if (value) {
        if(flight) {
          pose=flight.to
          flight=null
          canvas.style.opacity=''
        }
        controls.reset()
        interrupt()
        invalidate()
      }
    },
    get reduced() {
      return reduce
    },
  }
}
