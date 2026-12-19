import * as T from 'three'
import { installShadows } from './sunlight.js'
import { rooms, inspection as referenceCameras, interiorPath, canVisit as walkReference } from './tour.js'
import { planTour } from './plan-tour.js'
import * as architecture from './plan-architecture.js'
import { planDecor } from './plan-decor.js'
import { buildBatches } from './batches.js'
import { daylight, reflections } from './light.js'
import { buildHome } from './house.js'
import { furnitureCache } from './furniture-cache.js'
import { tabletop } from './studio.js'
import { widthGuide } from './measure.js'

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

export function createScene(stage, onSelect, plan=null) {
  const views={home:[...baseViews.home],...rooms,deliveries:baseViews.deliveries}
  if(plan) {views.home[3]=2.76;views.home[4]=.83}
  let inspection=referenceCameras
  const renderer = new T.WebGLRenderer({ antialias: false, alpha: true, powerPreference: 'high-performance' })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  const canvas = renderer.domElement
  canvas.setAttribute('role', 'img')
  canvas.setAttribute('aria-label', 'Vista 3D de Olivo 604')
  stage.append(canvas)
  const scene = new T.Scene()
  scene.environment = reflections(renderer)
  scene.environmentIntensity = .155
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
  const home = new T.Group()
  const model=plan && architecture.buildArchitecture(T,plan)
  if(model) home.add(model.group)
  const tour=model && planTour(plan,model.contains)
  const canVisit=tour?.canVisit || walkReference
  const cut = model ? model.update : buildHome(home)
  let kitchen,accents
  scene.add(home)
  const batches = buildBatches(scene, stage)
  const guide = widthGuide(stage)
  const decor = { dining: tabletop(true), coffee: tabletop(false) }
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
    comparison = null
  let pieces = [],
    clearances = [],
    furnishing = null,
    showing = false,
    exploded = false,
    start = 0,
    selected = null,
    finish = null
  const {instance,prepare} = furnitureCache()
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
    width = w
    height = h
    density = devicePixelRatio
    const area = w * h
    const ratio = clamp(density, clamp(Math.sqrt(1600000 / area), 1, 1.56), clamp(Math.sqrt(2400000 / area), 1, 2))
    renderer.setDrawingBufferSize(w, h, ratio)
    camera.aspect = w / h
  }
  canvas.style.cssText = 'display:block;width:100%;height:100%'
  new ResizeObserver(() => invalidate()).observe(stage)
  const held = new Set()
  function move(name, target = views[name], ms = 880) {
    held.clear()
    opening = null
    view = name
    flight = { at: performance.now(), to: [...target], from: [...pose], duration: reduce ? 0 : ms }
    // Entre dos tomas de interior desplazamos el ojo por el paso libre.
    // Interpolar solo el azimut lo haría salir de la unidad al cambiar de pieza.
    const eye = eyeAt(pose)
    const end = eyeAt(target)
    const indoors = tour?.inside || (p => Math.abs(p.x) < 3.72 && Math.abs(p.z) < 2.62 && p.y < 2.48)
    if (indoors(eye) && indoors(end)) {
      flight.eyes = [eye, end]
      flight.path = flight.duration && (tour?tour.path(eye,end):interiorPath(eye,end))
      if (flight.path) flight.duration = Math.max(ms,1280,Math.min(2050, flight.path.getLength()*243))
    }
    else if (indoors(end) && eye.y > 4) Object.assign(flight, { upper: eye, lower: end, descending: true })
    else if (indoors(eye) && end.y > 4) Object.assign(flight, { upper: end, lower: eye, descending: false })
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
    const chosen = Object.values(state.settings.choices).map((sku) => state.catalog.find((p) => p.sku === sku))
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
    canvas.setAttribute('aria-description', pieces.flatMap(({ item, screen }) => screen ? [item,screen] : [item])
      .map(item => item.name + ' (' + item.sku + ')').join(', '))
  }
  function display(state, visible, preview = null, conflict = null) {
    furnishing = null
    // Al recorrer la unidad vacía se reservan las huellas de las variantes.
    // Así, al mostrar los muebles el visitante no aparece dentro de un sofá.
    clearances = state.market ? state.placements.flatMap(place=>state.catalog
      .filter(item=>item.kind===place.kind).map(item=>({place,item}))) : []
    guide.clear()
    if (tour) {
      if(!kitchen) {
        kitchen=architecture.builtInKitchen(T,state.placements)
        accents=planDecor(T,plan,state.placements,clearances)
        home.add(kitchen,accents)
      }
      if(accents.userData.reserve)clearances.push(accents.userData.reserve)
      const cameras=tour.cameras(state.placements,clearances)
      Object.assign(views,cameras)
      inspection=cameras.inspection
      state.placements.filter(p=>p.kind==='night').forEach((p,i)=>lamps[i].position.set(p.x,.84,p.z))
      lamps[0].visible=lamps[1].visible=!!cameras.inspection.night
      for(const light of lamps.slice(2)) light.visible=false
    }
    // Al volver a la planta, cada instancia parte de su posición en la bandeja.
    const previous = pieces
    pieces = []
    if (!visible) {
      for(const p of previous)scene.remove(p.mesh)
      if(state.market)prepare(state)
      canvas.setAttribute('aria-description', 'Unidad sin amoblar')
      invalidate()
      return
    }
    const find = (sku) => state.catalog.find((i) => i.sku === sku)
    const queue = state.quote.schedule
    const originalTV = find(state.quote.lines.find(l=>l.kind==='tv')?.sku)
    const tv = find(preview?.tv) ?? originalTV
    const carpet = find(preview?.rug ?? state.quote.lines.find(l=>l.kind==='rug')?.sku)
    state.placements.forEach((place, i) => {
      const line = state.quote.lines.find((l) => l.kind === place.kind)
      if (!line) return
      const original = find(line.sku)
      const item = preview?.[place.kind] ? find(preview[place.kind]) : original
      const screen = item.kind==='console' ? tv : null
      const old = previous[pieces.length]
      const mesh = instance(item,screen,state.settings.style,old?.mesh)
      if (item.kind==='night' && item.url) lamps[0].position.y = lamps[1].position.y = item.height/100+.34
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
        item,
        screen,
        floor: item.kind==='coffee' ? (carpet?.height ?? 0) / 100 : 0,
        delay: (place.x < -1 ? 0 : place.z < -0.45 ? 380 : 870) + i * 40,
        target: old?.target ?? vector(place.x, 0, place.z),
      })
      if (placementKind(conflict) === place.kind && !guide.active) {
        const tvGuide = conflict==='tv' && screen && originalTV
        if (tvGuide) guide.set(screen,item.width,mesh.children.find(child=>child.userData.kind==='tv'),
          originalTV,(original.height-item.height)/100)
        else guide.set(item, state.limits[place.kind][0], mesh, original)
      }
    })
    for (const [i,p] of previous.entries())if(p.mesh!==pieces[i]?.mesh)scene.remove(p.mesh)
    if(state.market)prepare(state)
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
    const from = furnishing?.amount ?? Number(!!pieces.length)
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
      angles.set(room,[...pose])
    }
    move(name, angles.get(name) || views[name], 1460)
  }
  let separation = 0,
    supplier = null,
    shift = null
  function frame(now) {
    pending = null
    const w = stage.clientWidth, h = stage.clientHeight
    if (!w || !h) return
    resize(w, h)
    const dt = last ? clamp(now - last, 0, 60) : 1000
    last = now
    const elapsed = now - start
    if (furnishing) {
      const change=furnishing
      change.start ??= now
      const t=reduce ? 1 : clamp((now-change.start)/360,0,1)
      change.amount=T.MathUtils.lerp(change.from,change.to,smooth(t))
      if (t===1) {
        if (!change.to) {
          for (const p of pieces) scene.remove(p.mesh)
          pieces=[]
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
        flight = null
      } else {
        const t = smooth(progress)
        pose = flight.from.map((v, i) => i===3 ? v + flight.turn*t : T.MathUtils.lerp(v, flight.to[i], t))
        if (flight.upper) doorway(pose, flight, t)
        if (flight.path) aim(flight.path.getPointAt(t))
        else if (flight.eyes) aim(flight.eyes[0].clone().lerp(flight.eyes[1], t))
      }
    }
    if (held.size) {
      const elapsed = Math.min(40,dt)
      const turn = Number(held.has('ArrowLeft')) - Number(held.has('ArrowRight'))
      const walk = Number(held.has('ArrowUp')) - Number(held.has('ArrowDown'))
      if (turn) rotate(turn*elapsed*.00143)
      if (walk) step(walk*elapsed*.00129)
      until = now + 520
    }
    const [x, y, z, az, el, d] = pose
    offset += (desired - offset) * (reduce ? 1 : 1 - Math.exp(-dt * 0.012))
    const aspect = (w - Math.abs(offset) * 2) / h
    const scale = (plan || clearances.length) && d>5 && !exploded && !showing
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
    offsetY += (desiredY - offsetY) * (reduce ? 1 : 1 - Math.exp(-dt * 0.012))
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
    const lensChange = Math.abs(zoomTarget-camera.zoom)
    camera.zoom += (zoomTarget-camera.zoom) * (reduce || lensChange<.0005 ? 1 : 1-Math.exp(-dt*.012))
    camera.focus=inside ? distance*Math.cos(tilt) : 0
    camera.updateProjectionMatrix()
    if (tilt) {
      const projection = camera.projectionMatrix.elements
      projection[9] -= projection[5]*Math.tan(tilt)
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
    }
    const walls = opening === null ? 0 : 1 - smooth(clamp((now - opening - 120) / 1010, 0, 1))
    // Recuperar las ventanas y los muros antes de entrar bajo la losa.
    const enteringRoom = flight?.upper && clearances.length ? smooth(clamp((4.8-camera.position.y)/1.85,0,1)) : 0
    cut(camera, inside, reduce ? 1000 : dt, Math.max(walls,enteringRoom))
    kitchen?.userData.cut?.(camera,inside)
    accents?.userData.cut?.(camera,inside)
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
    const dimmer = showing ? smooth(clamp((elapsed - 650) / 700, 0, 1)) : 1
    lamps[0].intensity = lamps[1].intensity = pieces.length ? (.35+.23*night) * dimmer : 0
    lamps[2].intensity = (.29+.31*night) * (1-separation)
    lamps[3].intensity = (.39+.25*night) * (1-separation)
    lamps[4].intensity = (.46+1.19*night) * (1-separation)
    cut.reflect?.(renderer, scene, camera, !showing && !shift && !exploded && !furnishing && comparison === null, sunRevision)
    const moving = now<adjustingSun || (!reduce && !!(flight || showing || shift || held.size || furnishing || now<interactingUntil ||
      Math.abs(offset-desired)>.65 || Math.abs(offsetY-desiredY)>.65))
    const draw=(from=0,to=1,apartment=1,mix=1,layer=-1)=>render(scene,from,to,apartment,mix,moving,layer)
    // Vacío y propuesta comparten óptica, posición del sol y profundidad de corte.
    // Las sombras se vuelven a calcular sin piezas para que no queden rastros.
    let settling = false
    if(accents)accents.visible=!!pieces.length && !exploded && !supplier && separation<.04
    if (furnishing) {
      const amount=furnishing.amount
      if (amount>0) draw(0,1,1,1,0)
      if (amount<1) {
        pieces.forEach(p=>{ p.mesh.visible=false })
        if(accents)accents.visible=false
        lamps[0].intensity=lamps[1].intensity=0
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
        pieces.forEach(p => { p.mesh.visible = false })
        if(accents)accents.visible=false
        lamps[0].intensity = lamps[1].intensity = 0
        settling = draw(0, comparison, 1, 1, 1)
        pieces.forEach((p,i) => { p.mesh.visible = visible[i] })
      }
    }
    guide.project(camera, !shift && !flight, comparison)
    if (showing) onArrival(count, subtotal)
    if (showing && entering && !flight) endShow(true)
    // Completar el muestreo también tras una compilación inicial lenta.
    if (!pending && (settling || moving || held.size || now < until || flight || showing || shift)) pending = requestAnimationFrame(frame)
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
  let pointer = null
  function interrupt() {
    held.clear()
    // Si el usuario detiene el vuelo antes de cruzar el techo, queda en
    // planta y no intenta caminar desde una posición exterior.
    if (flight?.upper && camera.position.y>=2.48) view='home'
    flight = null
    opening = null
    if (showing) endShow()
  }
  function pick(e) {
    const { left, top, width, height } = canvas.getBoundingClientRect()
    if (comparison !== null && (e.clientX - left) / width < comparison) return
    ray.setFromCamera(
      { x: (2 * (e.clientX - left)) / width - 1, y: 1 - (2 * (e.clientY - top)) / height },
      camera,
    )
    const hit = ray
      .intersectObjects(
        pieces.filter((p) => p.mesh.visible).map((p) => p.mesh),
        true,
      )
      .find((h) => h.object.visible && h.object.material.name !== 'contact')
    // Tampoco se puede elegir una pieza al otro lado de un muro opaco.
    if (hit && e.type==='pointerup' && home.visible && !exploded) {
      const blockers = []
      home.traverseVisible(o=>{ if (o.isMesh && !o.material.transparent) blockers.push(o) })
      ray.far = hit.distance-.002
      const blocked = ray.intersectObjects(blockers,false).length > 0
      ray.far = Infinity
      if (blocked) return
    }
    let object = hit?.object
    while (object && !object.userData.kind) object = object.parent
    return object?.userData.kind
  }
  canvas.onpointerdown = (e) => {
    interrupt()
    pointer = { x: e.clientX, y: e.clientY, a: pose[3], b: pose[4], eye: camera.position.clone() }
    canvas.setPointerCapture(e.pointerId)
  }
  let hover
  canvas.onpointermove = (e) => {
    if (!pointer) {
      // Evitar varios recorridos de triángulos entre dos cuadros consecutivos.
      const scheduled=hover
      hover=e
      if (!scheduled) requestAnimationFrame(()=>{
        const event=hover
        hover=null
        if (!pointer && !flight && !held.size) canvas.style.cursor = pick(event) ? 'pointer' : 'grab'
      })
      return
    }
    const dx = e.clientX - pointer.x,
      dy = e.clientY - pointer.y
    if (Math.hypot(dx, dy) > 4) pointer.moved = true
    if (pointer.moved) {
      canvas.style.cursor = 'grabbing'
      if ((Object.hasOwn(rooms,view) || view==='focus') && pose[5] < 5) {
        pose[3] = pointer.a + dx * 0.005
        pose[4] = clamp(pointer.b - dy * 0.004, -0.56, 0.85)
        aim(pointer.eye)
      } else {
        pose[3] = pointer.a - dx * 0.006
        pose[4] = clamp(pointer.b + dy * 0.006, 0.09, 1.51)
      }
      interact()
    }
  }
  canvas.onpointerup = (e) => {
    if (pointer && !pointer.moved) {
      selected = pick(e)
      if (selected) onSelect(selected)
    }
    pointer = null
    canvas.style.cursor = 'grab'
  }
  canvas.onpointercancel = () => (pointer = null)
  function aim(eye) {
    const [, , , az, el, d] = pose
    pose[0] = eye.x - Math.sin(az) * Math.cos(el) * d
    pose[1] = eye.y - Math.sin(el) * d
    pose[2] = eye.z - Math.cos(az) * Math.cos(el) * d
  }
  function step(amount) {
    const eye = eyeAt(pose)
    const x = eye.x - Math.sin(pose[3])*amount
    const z = eye.z - Math.cos(pose[3])*amount
    const barriers=clearances.length ? clearances : pieces
    if (canVisit(x,z,barriers)) eye.set(x,eye.y,z)
    else if (canVisit(x,eye.z,barriers)) eye.x=x
    else if (canVisit(eye.x,z,barriers)) eye.z=z
    aim(eye)
  }
  function rotate(angle) {
    const eye = eyeAt(pose)
    pose[3] += angle
    aim(eye)
  }
  // La repetición del teclado varía por sistema operativo. Al mantener
  // pulsada una flecha avanzamos en metros por segundo según el reloj 3D.
  document.addEventListener('keydown', (e) => {
    if (e.target.closest?.('input, textarea, select, [contenteditable]')) return
    if (!Object.hasOwn(rooms,view) || flight || !e.key.startsWith('Arrow')) return
    e.preventDefault()
    if (!reduce && held.has(e.key)) return
    if (!reduce) held.add(e.key)
    const increment = reduce ? .105 : .038
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') step(e.key === 'ArrowUp' ? increment : -increment)
    else rotate((e.key === 'ArrowLeft' ? 1 : -1) * (reduce ? .058 : .026))
    invalidate()
  })
  document.addEventListener('keyup', e => held.delete(e.key))
  window.addEventListener('blur', () => held.clear())
  function zoom(factor) {
    interrupt()
    if (view==='focus') {
      const eye = eyeAt(pose)
      pose[5] = clamp(pose[5] / factor,1.15,4.9)
      aim(eye)
    } else if (Object.hasOwn(rooms,view)) step(-clamp(Math.log(factor)*1.19,-.16,.16))
    else pose[5] = clamp(pose[5] * factor, 1.34, 23)
    interact()
  }
  canvas.onwheel = (e) => {
    e.preventDefault()
    zoom(Math.exp(e.deltaY * 0.00085))
  }
  resize(stage.clientWidth, stage.clientHeight)
  invalidate()
  return {
    display,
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
    align(px, py = 0) {
      desired = px
      desiredY = py
      invalidate()
    },
    motion(value) {
      reduce = value
      if (value) interrupt()
    },
    get reduced() {
      return reduce
    },
  }
}
