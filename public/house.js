import * as T from 'three'
import { dressHome, roundedPanel } from './studio.js'
import { maps, hangArt, glazing, loadMap } from './envelope.js'
import { mergeStatic } from './mesh-runtime.js'

// El origen está al centro de la losa. La fachada vidriada mira hacia +Z.
const PI = Math.PI
const niches = [[.57, .72], [3.38, .8]]
const artReady = loadMap('natural')
export const interiorReady = Promise.all([artReady,loadMap('oak-normal'),loadMap('andes')])
export function paint(width, height, draw) {
  const canvas = Object.assign(document.createElement('canvas'), { width, height })
  draw(canvas.getContext('2d'), width, height)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 8
  return map
}
function tiles(random) {
  return paint(768, 768, (c, w, h) => {
    c.fillStyle = '#a9a49a'
    c.fillRect(0, 0, w, h)
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 4; j++) {
        c.fillStyle = 'hsl(38 15% ' + (70 + random() * 6) + '%)'
        c.fillRect(i * 192 + 1, j * 192 + 1, 190, 190)
      }
    for (let i = 0; i < 120000; i++) {
      c.fillStyle = random() > 0.52 ? '#fff3' : '#3211'
      c.fillRect(random() * w, random() * h, random() * 4, random() * 2)
    }
  })
}
const material = (color, extra = {}) => new T.MeshStandardMaterial({ color, roughness: 0.78, ...extra })
const flat = (color) => new T.MeshBasicMaterial({ color })

// Cada frente ve su propio tramo del comedor y la terraza. Los tres campos
// de radiancia se guardan juntos, en espacio lineal. La posición del ojo y
// la normal de cada fragmento determinan qué se refleja mientras caminamos.
const nichesAndOven = [[.56,.46],[2.41,.54],[3.38,1.03]]
const probeShader = `
  vec3 ray = inverseTransformDirection(reflect(-normalize(vViewPosition), normal),viewMatrix);
  vec3 pos = cameraPosition - transpose(mat3(viewMatrix)) * vViewPosition;
  if (ray.z > .1 && pos.z < -1.94 && kitchenStrength > .0) {
    // Corregir paralaje contra los planos reales de la habitación.
    vec3 limits = mix(vec3(-.94,0.,-2.8),vec3(3.79,2.58,2.84),step(vec3(0.),ray));
    vec3 distances = abs(limits-pos) / max(abs(ray),vec3(.0001));
    float travel = min(distances.x,min(distances.y,distances.z));
    float slot = step(1.45,pos.x) + step(3.,pos.x);
    vec2 center = probes[int(slot)];
    vec3 hit = pos + ray*travel - vec3(center,-1.99);
    vec2 coord = .5 + vec2(-1.,1.) * hit.xy / max(.01,4.*hit.z);
    vec2 border = abs(coord-.5);
    float fade = 1. - smoothstep(.32,.478,max(border.x,border.y));
    coord.x = (coord.x+slot)/3.;
    // El pulido horizontal dispersa el reflejo, el vidrio lo conserva.
    float level = clamp(roughnessFactor*14.-1.05,.4,4.9);
    vec3 radiance = textureLod(kitchenMap,coord,level).rgb;
    float grazing = pow(1.-saturate(dot(normal,normalize(vViewPosition))),4.);
    vec3 surface = mix(material.specularColor,vec3(1.),grazing);
    vec3 spec = min(radiance,vec3(4.)) * surface;
    outgoingLight += (spec - reflectedLight.indirectSpecular) * fade * kitchenStrength;
  }
`

function kitchenReflection(kitchen, shell) {
  const n = 384
  const target = new T.WebGLRenderTarget(n*3,n,{
    type:T.HalfFloatType, minFilter:T.LinearMipmapLinearFilter,
    generateMipmaps:true,
  })
  target.scissorTest = true
  const view = new T.PerspectiveCamera(2*Math.atan(2)*180/PI,1,.06,52)
  view.rotation.y = PI
  const atlas = { value:null }, strength = { value:0 }
  const probes = { value:nichesAndOven.map(([x,y])=>new T.Vector2(x,y)) }
  const installed = new WeakSet()
  function finish(mat) {
    if (installed.has(mat)) return
    installed.add(mat)
    const compile = mat.onBeforeCompile
    const key = mat.customProgramCacheKey() + '/kitchen'
    mat.customProgramCacheKey = () => key
    mat.onBeforeCompile = function(shader,renderer) {
      compile.call(this,shader,renderer)
      Object.assign(shader.uniforms, { kitchenMap:atlas, kitchenStrength:strength, probes })
      shader.fragmentShader = 'uniform sampler2D kitchenMap; uniform float kitchenStrength; uniform vec2 probes[3];\n' +
        shader.fragmentShader.replace('#include <opaque_fragment>',probeShader+'\n#include <opaque_fragment>')
    }
    mat.needsUpdate = true
  }
  kitchen.traverse(m=>{ if (m.material?.name==='appliance') finish(m.material) })
  const clip = new T.Matrix4(), frustum = new T.Frustum()
  const appliances = new T.Box3(new T.Vector3(.25,.05,-2.35),new T.Vector3(3.74,1.85,-2.055))
  let captured = null, pending = null
  return (renderer,scene,camera,active,sunRevision) => {
    // Preparar los programas al incorporar el producto, sin esperar hasta
    // que el visitante le dé la vuelta al living y vea la cocina.
    for (const piece of scene.children) {
      if (!['washer','fridge'].includes(piece.userData.kind)) continue
      for (const m of piece.children) {
        if (['steel','polish','glass','smoke','enamel'].includes(m.material?.name)) finish(m.material)
      }
    }
    const eye = camera.position
    frustum.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    if (!active || eye.y>2.58 || eye.z<-1.85 || !kitchen.visible || !frustum.intersectsBox(appliances)) {
      strength.value = 0
      return
    }
    const key = sunRevision+':'+scene.children.filter(m=>m.visible && m.userData.kind).map(m=>m.name).join(',')
    if (key !== captured) {
      // La primera pasada dibuja la propuesta y actualiza la sombra solar.
      // Capturamos al cuadro siguiente para no reflejar la versión anterior.
      if (key !== pending) {
        pending = key
        strength.value = 0
        return
      }
      // La captura es independiente de la cámara principal. Desconectar la
      // textura también evita leer del mismo destino que se está dibujando.
      const previous = renderer.getRenderTarget()
      const shadows = renderer.shadowMap.autoUpdate
      const states = shell.map(m=>[m.visible,m.scale.y])
      renderer.shadowMap.autoUpdate = false
      atlas.value = null
      strength.value = 0
      try {
        // La vista de la ficha puede tener la terraza y el techo retirados.
        // El reflejo debe mostrar el recinto cerrado, incluso en ese corte.
        for (const m of shell) {
          m.visible = true
          m.scale.y = 1
        }
        kitchen.visible = false
        for (let i=0;i<3;i++) {
          view.position.set(...nichesAndOven[i],-1.99)
          target.scissor.set(n*i,0,n,n)
          target.viewport.copy(target.scissor)
          target.texture.generateMipmaps = i===2
          renderer.setRenderTarget(target)
          renderer.render(scene,view)
        }
        captured = key
        pending = null
      } finally {
        kitchen.visible = true
        shell.forEach((m,i)=>{ [m.visible,m.scale.y] = states[i] })
        renderer.shadowMap.autoUpdate = shadows
        renderer.setRenderTarget(previous)
        atlas.value = target.texture
      }
    }
    strength.value = .64
  }
}

export function* buildHomeSteps(scene) {
  let seed = 604
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const white = material(0xf4eee3),
    wall = material(0xfff9f2, { map: maps.plaster, normalMap: maps['plaster-normal'], normalScale: new T.Vector2(.28,.28) }),
    stone = material(0xb9ab95),
    ink = material(0x35312b)
  const board = maps.oak
  const finish = { map: board, normalMap: maps['oak-normal'], roughness: .51 }
  const oak = material(0xf8f4fa, finish),
    walnut = material(0x9d897c, finish)
  const pine = material(0x777e68, { roughness:.36, normalMap:maps['plaster-normal'],normalScale:new T.Vector2(.16,.16) }),
    metal = material(0x6f675a, { metalness: 0.36, roughness: 0.32 })
  const ceramic = material(0xe3e1da, { roughness: 0.26 }),
    tile = material(0xffffff, { map: tiles(random) })
  yield
  const bronze = material(0xd1a669,{name:'appliance',metalness:.71,roughness:.23})
  const nickel = material(0xbcbdbb,{name:'appliance',metalness:.79,roughness:.235})
  const vitreous = material(0x131517,{name:'appliance',roughness:.105,metalness:.16})
  const quartz = material(0xeee4d1, {
    map: maps.plaster, roughness: .26, normalMap: maps['plaster-normal'], normalScale: new T.Vector2(.17,.17),
  })
  const glow = flat(0xffedbf),
    glass = material(0xbed7d4, { transparent: true, opacity: 0.18, depthWrite: false, roughness: 0.15 })
  const base = new T.Group(),
    north = new T.Group(),
    west = new T.Group(),
    east = new T.Group(),
    front = new T.Group(),
    divider = new T.Group(),
    bath = new T.Group(),
    kitchen = new T.Group()
  const ceiling = new T.Group()
  const groups = [base, north, west, east, front, divider, bath, kitchen, ceiling]
  scene.add(...groups)
  function mesh(parent, geo, mat, x, y, z, cast = true) {
    const object = new T.Mesh(geo, mat)
    object.position.set(x, y, z)
    object.castShadow = cast && !mat.transparent
    object.receiveShadow = true
    parent.add(object)
    return object
  }
  // Listones, marcos y tiradores se repiten. Copiar primero la plantilla
  // permite dar a cada pieza su propia veta y transformación.
  const profiles = new Map()
  function shape(w,h,d,r) {
    if (!r) return new T.BoxGeometry(w,h,d)
    const key = [w,h,d,r].join(',')
    if (!profiles.has(key)) profiles.set(key,roundedPanel(w,h,d,2,r))
    return new T.BufferGeometry().copy(profiles.get(key))
  }
  function box(parent, mat, x, y, z, w, h, d, r = 0, cast = true) {
    const geo = shape(w,h,d,r)
    if (mat.map === board || mat.map === maps.plaster) {
      const { position, normal, uv } = geo.attributes
      // La veta va en el sentido longitudinal de cada pieza de carpintería.
      for (let i = 0; i < position.count; i++) {
        const side = Math.abs(normal.getX(i)) > .7
        const top = Math.abs(normal.getY(i)) > .7
        const a = side ? position.getZ(i) : position.getX(i)
        const b = top ? position.getZ(i) : position.getY(i)
        const vertical = (side ? d : w) < (top ? d : h)
        if (mat.map === board)
          uv.setXY(i, (vertical ? a : b) / 1.48 + x + z, (vertical ? b : a) / 1.76 + y)
        else uv.setXY(i, (a + (side ? z : x))/2.28, (b + (top ? z : y))/2.28)
      }
    }
    return mesh(parent, geo, mat, x, y, z, cast)
  }
  function round(parent, mat, x, y, z, r, h, top = r) {
    return mesh(parent, new T.CylinderGeometry(top, r, h, 40), mat, x, y, z)
  }
  function pipe(parent, mat, path, radius) {
    const curve = new T.CatmullRomCurve3(path.map((point) => new T.Vector3(...point)))
    return mesh(parent, new T.TubeGeometry(curve, 24, radius, 10, false), mat, 0, 0, 0)
  }
  function door(parent, x, z, angle, width) {
    const frame = new T.Group()
    parent.add(frame)
    frame.position.set(x, 0, z)
    frame.rotation.y = angle
    box(frame, walnut, 0, 1.11, 0, width + 0.08, 2.22, 0.15)
    box(frame, ink, 0, 1.07, 0.073, width, 2.14, 0.018)
    box(frame, oak, 0, 1.065, 0.084, width - 0.024, 2.115, 0.018)
    box(frame, metal, width / 2 - 0.1, 1, 0.115, 0.05, 0.18, 0.04, 0.009)
    box(frame, ink, width / 2 - 0.155, 1.03, 0.143, 0.15, 0.025, 0.028, 0.01)
  }
  // Piso sobre zócalo retranqueado y encuentros de muros.
  box(base, ink, 0, -0.205, 0, 7.64, 0.13, 5.64, 0.025)
  box(base, white, 0, -0.089, 0, 7.89, 0.17, 5.89, 0.012)
  const boards = material(0xfffbf5, {
    map: maps.wood, normalMap: maps['wood-normal'], roughnessMap: maps['wood-rough'],
    normalScale: new T.Vector2(1.56,1.56), roughness: .95,
  })
  // Las bases impermeables de los nichos comparten el plano del pavimento
  // sin solapar caras. Las junturas de las tablas continúan entre tramos.
  function floor(x0, x1, z0, z1, mat) {
    const panel = new T.PlaneGeometry(x1-x0,z1-z0)
    const { uv } = panel.attributes
    for(let i=0;i<uv.count;i++) {
      const x = T.MathUtils.lerp(x0,x1,uv.getX(i))
      const z = T.MathUtils.lerp(z1,z0,uv.getY(i))
      uv.setXY(i,z/2.02,x/2.02)
    }
    mesh(base,panel,mat,(x0+x1)/2,0,(z1+z0)/2,false).rotation.x=-PI/2
  }
  floor(-3.815,3.815,-2.13,2.82,boards)
  let cursor = -3.815
  for (const [x,width] of niches) {
    floor(cursor,x-width/2,-2.82,-2.13,boards)
    floor(x-width/2,x+width/2,-2.82,-2.13,stone)
    cursor = x+width/2
  }
  floor(cursor,3.815,-2.82,-2.13,boards)
  box(base, tile, -2.4, 0.005, -1.64, 2.8, 0.01, 2.32)
  box(north, wall, 0, 1.29, -2.87, 7.88, 2.58, 0.14)
  box(west, wall, -3.87, 1.29, 0, 0.14, 2.58, 5.6)
  box(east, wall, 3.87, 1.29, 0, 0.14, 2.58, 5.6)
  box(bath, white, -2.4, 1.29, -0.48, 2.8, 2.58, 0.115)
  // Puerta corredera abierta al baño. El vano coincide con el paso del recorrido.
  box(divider,white,-1,1.29,-2.38,.115,2.58,.84)
  box(divider,white,-1,1.29,.36,.115,2.58,2.8)
  box(divider,white,-1,2.39,-1.5,.115,.38,.92)
  for(const z of [-1.944,-1.056])box(divider,oak,-1,1.1,z,.157,2.2,.034,.004)
  box(divider,oak,-1,2.18,-1.5,.157,.045,.92,.004)
  box(divider,walnut,-1,1.075,-1.891,.04,2.15,.08,.004)
  box(divider,metal,-.978,1.04,-1.884,.008,.13,.028,.002)
  box(divider, white, -1, 1.29, 2.77, 0.115, 2.58, 0.1)
  box(divider, white, -1, 2.39, 2.24, 0.115, 0.38, 1)
  door(north, -0.37, -2.78, 0, 0.93)
  for (const [group, x, side] of [
    [east, 3.79, 1],
    [west, -3.79, -1],
    [divider, -0.93, 1],
    [divider, -1.07, -1],
  ]) {
    const mid = group === divider
    box(group, white, x, 0.054, mid ? 0.68 : 0, 0.027, 0.108, mid ? 2.15 : 5.59, 0.004)
    if (!mid) box(group, stone, x + side * 0.075, 2.588, 0, 0.14, 0.023, 5.6)
  }
  box(north, stone, 0, 2.588, -2.87, 7.88, 0.023, 0.14)
  box(bath, white, -2.43, 0.05, -0.409, 2.7, 0.1, 0.039)
  box(ceiling, white, 0, 2.63, 0, 7.85, 0.08, 5.82, 0, false)
  // Carpintería ranurada con cabecera integrada y apliques.
  box(west, walnut, -3.781, 0.64, 1.18, 0.04, 1.28, 3.21)
  for (let i = 0; i < 58; i++) box(west, oak, -3.754, 0.635, -0.384 + i * 0.055, 0.025, 1.27, 0.041, 0.003)
  box(west, glow, -3.749, 1.286, 1.18, 0.023, 0.011, 3.21)
  yield
  // Cocina con frentes enchapados, encimera, horno, lavaplatos y cubierta de piedra.
  // Los nichos tienen base impermeable al ras del piso y conexiones empotradas.
  for (const [x] of niches) {
    box(kitchen, ceramic, x, .28, -2.791, .108, .084, .018, .008)
    for (const dx of [-.021, 0, .021])
      round(kitchen, ink, x + dx, .28, -2.777, .005, .012).rotation.x = PI / 2
  }
  round(kitchen, metal, .35, .67, -2.77, .046, .043).rotation.x = PI / 2
  box(kitchen, ink, .35, .67, -2.752, .071, .012, .018, .004)
  box(kitchen, ink, 1.947, 0.08, -2.5, 1.96, 0.16, 0.51)
  box(kitchen, oak, 1.95, 0.491, -2.48, 2.03, 0.74, 0.602)
  // El calado de la cubierta deja ver el desagüe bajo la grifería.
  for (const [x0, x1, z0, z1] of [
    [.187, 1.05, -2.8, -2.122], [1.596, 2.999, -2.8, -2.122],
    [1.05, 1.596, -2.8, -2.6], [1.05, 1.596, -2.24, -2.122],
  ])
    box(kitchen, quartz, (x1+x0)/2, .894, (z1+z0)/2, x1-x0, .058, z1-z0)
  box(kitchen, quartz, 1.593,.894,-2.119,2.812,.058,.006,.0029)
  box(kitchen, quartz, .204, .44, -2.458, .035, .88, .674,.002)
  box(kitchen, stone, 1.59, 1.242, -2.78, 2.814, 0.66, 0.04)
  // Baldosines esmaltados. Variar ligeramente el esmalte por pieza evita
  // repetir el mismo brillo y la misma sombra en todo el salpicadero.
  const glaze = [0xfffaf0,0xe7e2d9,0xf7f2e9,0xebe9dc].map((color,i)=>material(color,{
    name:'appliance',map:maps.plaster,normalMap:maps['plaster-normal'],normalScale:new T.Vector2(.6,.6),roughness:.14+.034*i,
  }))
  for (let x = 0; x < 31; x++)
    for (let y=0; y<2; y++) {
      const tile = glaze[Math.floor(random()*glaze.length)]
      const piece = box(kitchen, tile, .236 + x*.0904, 1.076+y*.306, -2.756, .089, .304, .014,.0026)
      piece.rotation.y = Math.sin(x*27+y*8)*.017
    }
  // Tomas dobles en el tramo de preparación.
  for (const x of [.414,1.91]) {
    box(kitchen, ceramic,x,1.126,-2.741,.103,.081,.015,.006)
    for (const offset of [-.018,.018]) {
      box(kitchen,white,x,1.126+offset,-2.732,.071,.027,.005,.003)
      for(const dx of [-.019,0,.019])
        round(kitchen,ink,x+dx,1.126+offset,-2.729,.0027,.002).rotation.x=PI/2
    }
  }
  for (const [x, w, rows] of [[1.13,.388,1],[1.52,.388,1],[1.907,.38,3],[2.846,.252,1]]) {
    for (let i = 0; i < rows; i++) {
      const h = .72 / rows
      const top = .84 - i * h
      box(kitchen, oak, x, top - h/2, -2.161, w - .004, h - .004, .036, .005)
      const span = w*.5
      round(kitchen, bronze, x,top-.052,-2.113,.007,span).rotation.z=PI/2
      for(const dir of [-1,1]) {
        round(kitchen, bronze, x+dir*span*.39,top-.052,-2.128,.006,.031).rotation.x=PI/2
        round(kitchen, bronze, x+dir*span*.39,top-.052,-2.141,.011,.004).rotation.x=PI/2
      }
    }
  }
  box(kitchen, pine, 1.58, 1.991, -2.6, 2.8, 0.9, 0.39)
  for (let i = 0; i < 6; i++) {
    const x = .414 + i * .467
    box(kitchen, pine, x, 1.994, -2.378, .461, .895, .052, .005)
    const pull = x+(i%2 ? -.181 : .181)
    round(kitchen,bronze,pull,1.668,-2.324,.0065,.162)
    for(const h of [1.601,1.735]) {
      round(kitchen,bronze,pull,h,-2.338,.005,.028).rotation.x=PI/2
      round(kitchen,bronze,pull,h,-2.35,.01,.004).rotation.x=PI/2
    }
  }
  box(kitchen, bronze, 1.58, 1.537, -2.461, 2.776, .011, .053,.002)
  box(kitchen, glow, 1.58, 1.528, -2.461, 2.764, .008, .047,.002)
  for (let i = 0; i < 3; i++) box(kitchen, oak, 3.382, 1.98 + i * 0.224, -2.52, 0.813, 0.033, 0.55)
  // Vitrocerámica biselada, zonas de inducción y mandos táctiles serigrafiados.
  box(kitchen, nickel, 2.415, .926, -2.448, .623,.007,.486,.003)
  box(kitchen, vitreous, 2.415, .933, -2.448, .622,.009,.485,.004)
  for (let i = 0; i < 4; i++) {
    const r = i === 0 || i === 3 ? .096 : .072
    mesh(kitchen, new T.RingGeometry(r - .0016, r, 64), ceramic,
      2.28 + (i % 2) * .27, .939, -2.566 + Math.floor(i / 2) * .231).rotation.x = -PI/2
  }
  for (let i=0;i<6;i++) {
    const x = 2.315 + i*.037
    box(kitchen,ceramic,x,.938,-2.227,.012,.001,.0015)
    if (i%2) box(kitchen,ceramic,x,.938,-2.227,.0015,.001,.012)
  }
  // El cristal oscuro del horno recoge las vetas del piso y la luz entre sillas.
  box(kitchen, ink, 2.41, .48, -2.146, .615, .716, .066, .01)
  box(kitchen, vitreous, 2.41, .43, -2.112, .601, .489, .012, .005)
  box(kitchen, metal, 2.41, .419, -2.105, .515, .331, .007, .003)
  box(kitchen, vitreous, 2.41, .419, -2.1, .508, .325, .006, .002)
  for(let i=0;i<3;i++) box(kitchen,metal,2.41,.172-i*.016,-2.11,.56,.005,.013,.002)
  box(kitchen, nickel, 2.41, .759, -2.104, .604, .142, .02, .003)
  box(kitchen, nickel, 2.41, .646, -2.065, .514, .027, .022, .007)
  box(kitchen, ink, 2.41, .633, -2.065, .455, .003, .014, .001)
  for (const x of [2.183, 2.637]) box(kitchen, nickel, x, .646, -2.09, .027, .024, .044,.004)
  for (let i = 0; i < 3; i++) {
    const x=2.25+i*.16
    round(kitchen, ink, x, .759, -2.088, .031, .013).rotation.x = PI / 2
    round(kitchen, nickel,x,.759,-2.073,.028,.029).rotation.x = PI/2
    round(kitchen, metal,x,.759,-2.057,.024,.004).rotation.x = PI/2
    box(kitchen,white,x,.778,-2.054,.002,.01,.002)
    for(let j=-7;j<=7;j++) {
      const t=j*PI/9
      box(kitchen,ink,x+.04*Math.sin(t),.759+.04*Math.cos(t),-2.093,.002,.005,.003).rotation.z=-t
    }
  }
  // Dos tablas apoyadas sobre la cubierta, con cantos redondeados y mango.
  const boardSet = new T.Group()
  boardSet.position.set(.748,.925,-2.626)
  boardSet.rotation.x = -.245
  kitchen.add(boardSet)
  box(boardSet,walnut,0,.185,0,.231,.375,.027,.013)
  box(boardSet,oak,-.082,.143,.035,.21,.286,.021,.01)
  box(boardSet,oak,-.082,.321,.035,.062,.098,.021,.01)
  round(boardSet,walnut,-.082,.344,.046,.012,.002).rotation.x=PI/2
  for (const s of [-1,1]) {
    box(kitchen, nickel, 1.323 + s * .267, .896, -2.42, .017, .069, .372, .003)
    box(kitchen, nickel, 1.323, .896, -2.42 + s * .174, .521, .069, .018, .003)
  }
  box(kitchen, nickel, 1.323, .864, -2.42, .538, .009, .341)
  round(kitchen, ink, 1.323, .87, -2.476, .037, .005)
  round(kitchen, nickel, 1.323, .875, -2.476, .029, .006)
  for (let i=0;i<10;i++) {
    const t=i*PI/5
    round(kitchen,ink,1.323+.021*Math.cos(t),.878,-2.476+.021*Math.sin(t),.003,.002)
  }
  round(kitchen, bronze, 1.317, .93, -2.68, .033, .013)
  round(kitchen, bronze, 1.317, .978, -2.68, .022, .091)
  round(kitchen, ink, 1.317, 1.024, -2.68, .02, .003)
  pipe(kitchen, bronze, [[1.317,1.024,-2.68],[1.317,1.181,-2.68],[1.318,1.248,-2.661],
    [1.329,1.289,-2.591],[1.342,1.267,-2.519],[1.348,1.216,-2.485],[1.348,1.168,-2.484]], .014)
  round(kitchen, ink, 1.348, 1.185, -2.484, .017, .005)
  round(kitchen, bronze, 1.348, 1.162, -2.484, .018, .043)
  round(kitchen, metal, 1.348, 1.139, -2.484, .015, .004)
  round(kitchen, bronze, 1.35,.992,-2.68,.018,.038).rotation.z=PI/2
  round(kitchen, bronze, 1.363,1.03,-2.68,.0045,.083)
  // Dosificador de gres con bomba metálica en el tramo húmedo.
  const pump = [[.001,0],[.032,0],[.037,.007],[.037,.105],[.035,.116],[.029,.12],[.013,.124],[.013,.13]]
  mesh(kitchen,new T.LatheGeometry(pump.map(p=>new T.Vector2(...p)),36),ceramic,1.574,.923,-2.654)
  round(kitchen,bronze,1.574,1.054,-2.654,.016,.017)
  round(kitchen,nickel,1.574,1.071,-2.654,.006,.018)
  box(kitchen,bronze,1.558,1.082,-2.644,.057,.009,.016,.004).rotation.y=.59
  yield
  // Baño, ducha y vanitorio.
  // El halo del espejo se hornea sobre el porcelanato, en metros.
  // La luz queda fija en el muro durante los desplazamientos de cámara.
  const porcelain=material(0xfff7ed,{map:tile.map,roughness:.44,normalMap:maps['plaster-normal'],normalScale:new T.Vector2(.12,.12)})
  porcelain.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec3 tilePosition=cameraPosition-transpose(mat3(viewMatrix))*vViewPosition;
      vec2 mark=tilePosition.xy-vec2(-1.63,1.637);
      float dist=max(0.,length(mark)-.411);
      vec3 halo=vec3(1.,.586,.245)*(.058*exp(-dist*2.)+.82*exp(-dist*13.)+.72*exp(-dist*68.));
      outgoingLight=outgoingLight*vec3(1.35,1.12,1.01)+halo;
      #include <opaque_fragment>
    `)
  }
  box(north, porcelain, -2.418, 1.275, -2.791, 2.76, 2.55, 0.025)
  box(west, tile, -3.783, 1.275, -1.677, 0.036, 2.55, 2.248)
  box(base, ceramic, -3.282, 0.045, -1.677, 0.987, 0.076, 2.244, 0.028)
  box(base, metal, -3.282, .085, -2.42, .716, .009, .064, .004)
  for (let i = 0; i < 17; i++)
    box(base, ink, -3.602 + i * .04, .09, -2.42, .018, .002, .038)
  box(base, glass, -2.795, 1.039, -1.31, 0.02, 2.024, 1.526)
  box(base, ink, -2.795, 2.06, -1.31, 0.025, 0.028, 1.526)
  box(base, ink, -2.795, 1.068, -2.067, 0.023, 1.96, 0.023)
  box(base, ink, -2.795, .09, -1.31, .03, .021, 1.526)
  box(base, ink, -2.795, 1.068, -.558, .023, 1.96, .023)
  // La columna de ducha va en el paño de fondo para seguir visible en el corte.
  round(north, ink, -3.31, 1.622, -2.685, .014, 1.156)
  box(north, ink, -3.31, 2.19, -2.382, .032, .03, .64, .009)
  round(north, ink, -3.31, 2.158, -2.096, .019, .059)
  round(north, ink, -3.31, 2.125, -2.096, .151, .025, .13)
  round(north, metal, -3.31, 2.113, -2.096, .132, .004)
  for (const y of [1.061,1.982])
    round(north, ink, -3.31, y, -2.736, .026, .102).rotation.x = PI / 2
  round(north, ink, -3.31, 1.061, -2.685, .034, .318).rotation.z = PI / 2
  for (const x of [-3.44,-3.18])
    round(north, metal, x, 1.061, -2.685, .036, .009).rotation.z = PI / 2
  box(north, walnut, -1.63, 0.53, -2.522, 1.015, 0.57, 0.452, 0.018)
  for (const y of [.393, .663]) {
    box(north, oak, -1.63, y, -2.293, .997, .261, .03, .006)
    box(north, metal, -1.63, y + .088, -2.27, .249, .013, .024, .004)
  }
  box(north, ceramic, -1.63, 0.83, -2.513, 1.041, 0.055, 0.501, 0.011)
  const bowl = [[.002,0],[.114,0],[.144,.013],[.168,.041],[.195,.126],[.192,.133],
    [.182,.133],[.158,.059],[.133,.034],[.094,.024],[.002,.02]].map(([x,y]) => new T.Vector2(x,y))
  mesh(north, new T.LatheGeometry(bowl, 48), ceramic, -1.63, .857, -2.478)
  round(north, metal, -1.63, .882, -2.478, .023, .008)
  round(north, metal, -1.63, 1.637, -2.744, 0.415, 0.054).rotation.x = PI / 2
  // Cristal de primera superficie con cámara simétrica al ojo.
  const mirror=material(0xd8d4c8,{name:'vanity',roughness:.11,metalness:.32})
  mesh(north,new T.CircleGeometry(.402,96),mirror,-1.63,1.637,-2.71,false)
  mesh(north,new T.TorusGeometry(.406,.005,8,96),metal,-1.63,1.637,-2.706)
  // Dispensador de ámbar, bandeja de piedra y difusor de varillas.
  const amber=material(0x784721,{roughness:.245})
  box(north,quartz,-1.266,.868,-2.55,.203,.022,.309,.01)
  for (const [z,r,h] of [[-2.614,.055,.105],[-2.474,.037,.137]]) {
    const profile=[[0,0],[r*.91,0],[r,.008],[r,h-.02],[r*.91,h-.012],[.018,h],[.018,h+.016],[.001,h+.016]]
    mesh(north,new T.LatheGeometry(profile.map(p=>new T.Vector2(...p)),40),amber,-1.266,.879,z)
    round(north,metal,-1.266,.899+h,z,.019,.01)
  }
  for(let i=-2;i<=2;i++) {
    const stick=round(north,ink,-1.266+i*.012,1.09,-2.614+.012*Math.cos(i*2),.00166,.2)
    stick.rotation.z=-i*.134
    stick.rotation.x=.12*Math.cos(i*2)
  }
  round(north,ink,-1.266,1.055,-2.474,.007,.055)
  box(north,ink,-1.282,1.079,-2.474,.064,.011,.018,.004).rotation.y=.68
  // Toallas tejidas en el paño opuesto, visibles también en el espejo.
  box(bath,metal,-2.024,1.327,-.654,.861,.019,.025,.006)
  for (const x of [-2.434,-1.615])box(bath,metal,x,1.327,-.597,.026,.024,.136,.004)
  const cotton=material(0xf5e6c9,{normalMap:maps['plaster-normal'],normalScale:new T.Vector2(.65,.65)})
  for(const x of [-2.216,-1.829]){
    const fabric=new T.PlaneGeometry(.338,.635,42,39)
    const {position,uv}=fabric.attributes
    for(let i=0;i<position.count;i++) {
      const u=uv.getX(i),v=uv.getY(i)
      const z=(.014*Math.sin(23*u)+.006*Math.sin(61*u+2*v))*(1-v)
      position.setXYZ(i,position.getX(i),position.getY(i)+.008*Math.sin(12*u)*(1-v),z-.031*Math.exp(-v*115))
      uv.setXY(i,15*u,24*v)
    }
    fabric.computeVertexNormals()
    mesh(bath,fabric.rotateY(PI),cotton,x,1.032,-.678)
  }
  const vanityLight=material(0xfce3b9,{emissive:0xffcf8d,emissiveIntensity:2.2})
  for(const x of [-3.25,-1.69])round(ceiling,vanityLight,x,2.577,-1.92,.065,.016)
  pipe(north, ink, [[-1.843,.857,-2.625],[-1.843,1.079,-2.625],[-1.789,1.121,-2.592],[-1.687,1.089,-2.521]], .014)
  round(north, ink, -1.843, .89, -2.625, .022, .068)
  box(north, ceramic, -2.365, .408, -2.666, .353, .775, .197, .029)
  box(north, ceramic, -2.365, .805, -2.666, .361, .022, .205, .009)
  round(north, metal, -2.365, .816, -2.666, .029, .007)
  round(north, nickel, -2.365, .819, -2.666, .024, .005)
  // Perfil ovalado de la loza con junta entre el asiento y la tapa.
  for(const profile of [
    [[.133,.012],[.137,.022],[.12,.132],[.127,.18],[.172,.253],[.184,.309],[.19,.389],[.187,.399],[0,.40]],
    [[0,.403],[.17,.403],[.182,.407],[.182,.422],[.174,.426],[0,.426]],
    [[0,.429],[.179,.429],[.188,.432],[.19,.449],[.181,.455],[.139,.457],[0,.459]]
  ]){
    const form=new T.LatheGeometry(profile.map(p=>new T.Vector2(...p)),48)
    mesh(north,form.scale(1,1,1.23),ceramic,-2.365,0,-2.344)
  }
  for(const x of [-2.444,-2.286])round(north,nickel,x,.431,-2.543,.014,.049)
  // Fachada. El riel queda a la vista al retirar los paños y cortinas.
  box(base, ink, 0, .014, 2.84, 7.66, .026, .078, 0, false)
  box(base, metal, 0, .029, 2.84, 7.66, .005, .048, 0, false)
  yield
  const exterior = glazing({scene, front, white, ink, metal, mesh, box, material, paint, random})
  yield
  dressHome({base, east, kitchen, ceiling, mesh, round, box, pipe, material, paint, random})
  yield artReady
  const frame = {mesh, box, walnut, ink, material}
  hangArt(frame, east, 3.771,1.585,1.006,-PI/2,1.72,.978)
  hangArt(frame, bath, -2.384,1.46,-.392,0,.758,.916,true)
  // Agrupar los elementos inmóviles reduce el trabajo por fotograma.
  for (const group of [...groups,exterior]) {
    yield
    group.updateWorldMatrix(true, true)
    const sets = new Map()
    group.traverse((obj) => {
      if (!obj.isMesh) return
      const key = obj.material.uuid + obj.castShadow
      if (!sets.has(key)) sets.set(key, { mat: obj.material, cast: obj.castShadow, parts: [] })
      sets.get(key).parts.push(obj.geometry.applyMatrix4(obj.matrixWorld))
    })
    group.clear()
    for (const { mat, cast, parts } of sets.values()) {
      const merged = mergeStatic(parts)
      // Mantener la interpolación original de la transparencia de los visillos.
      const sheer = mat.transparent && mat.vertexColors && merged.index
      mesh(group, sheer ? merged.toNonIndexed() : merged, mat, 0, 0, 0, cast)
    }
  }
  profiles.clear()
  function cut(camera, inside, delta, opening = 0) {
    const { x, z } = camera.position
    exterior.visible = inside || (opening>0 && camera.position.y<3.82)
    // El corte conserva un pretil visible para leer el espesor real de la planta.
    const heights = [1, 0.074, 0.074, 0.074, 0, 0.043, 0.072, 0.043, 0]
    const targets = [true, z > -1, x > -2.8, x < 2.85, z < -1, x > 2, z < -1.5, z > -1.5, false]
    groups.forEach((group, i) => {
      // Al entrar desde arriba la cámara ya pasó la losa. Escalarla desde
      // el suelo taparía la vista durante la transición en ambos sentidos.
      if (group === ceiling) {
        group.visible = inside
        return
      }
      // Las habitaciones permanecen enteras al recorrerlas o inspeccionar
      // una pieza. Los pretiles sólo se usan al salir a la planta.
      if (inside) {
        group.visible = true
        group.scale.y = 1
        for (const child of group.children) {
          child.visible = true
          child.scale.y = 1
        }
        return
      }
      const cutHeight = T.MathUtils.lerp(heights[i], 1, opening)
      const goal = targets[i] ? 1 : cutHeight
      group.scale.y += (goal - group.scale.y) * (1 - Math.exp(-delta * 0.015))
      group.visible = group.scale.y > 0.005
      if (i === 1 || i === 2 || i === 3 || i === 5 || i === 6) {
        for (const child of group.children) {
          const main = [wall, white, stone].includes(child.material)
          child.scale.y = main ? 1 : T.MathUtils.smoothstep(group.scale.y, heights[i], .39)
          child.visible = child.scale.y > .005
        }
      }
    })
  }
  cut.reflect = kitchenReflection(kitchen,[front,exterior,ceiling,east,divider])
  return cut
}
