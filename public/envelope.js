import * as T from 'three'

// El mismo objeto de textura acompaña al material desde la construcción de
// la geometría hasta el último cuadro. El visor espera la imagen antes de dibujar.
const loader = typeof document === 'undefined' ? null : new T.ImageLoader()
const fallback = {
  plaster: [238,234,224], wood: [181,145,109], 'wood-rough': [120,120,120],
  oak: [161,126,87], andes: [176,191,205], natural: [168,137,114],
}
export const maps = {}
const pending = new Map()
async function load(key) {
  const color = fallback[key] || [128,128,255]
  const texture = loader ? new T.Texture() : new T.DataTexture(new Uint8Array([...color,255]),1,1)
  if (!key.includes('-')) texture.colorSpace = T.SRGBColorSpace
  if (key !== 'natural') texture.wrapS = texture.wrapT = T.RepeatWrapping
  texture.anisotropy = key === 'andes' ? 2 : 8
  maps[key] = texture
  if (loader) {
    const path = key === 'natural' ? '/atelier/' : '/finishes/'
    try {
      texture.image = await loader.loadAsync(path + key + '.webp')
    } catch {
      // Un archivo ausente conserva el color de respaldo y la escala del resto.
      const pixel = Object.assign(document.createElement('canvas'), {width:1,height:1})
      const context = pixel.getContext('2d')
      context.fillStyle = 'rgb('+color.join(',')+')'
      context.fillRect(0,0,1,1)
      texture.image = pixel
    }
  }
  texture.needsUpdate = true
  return texture
}
export function loadMap(key) {
  if (!pending.has(key)) pending.set(key,load(key))
  return pending.get(key)
}

// El mismo lienzo de la referencia Natural. Localizamos el interior del marco
// en las coordenadas originales de 1536 × 1024 y compensamos la perspectiva.
// Al recorrer el departamento, el marco y la sombra sí son geometría real.
export function hangArt({ mesh, box, walnut, ink, material }, parent, x, y, z, angle, w, h, portrait = false) {
  if (maps.natural.image.width === 1) return
  const panel = new T.Group()
  parent.add(panel)
  panel.position.set(x, y, z)
  panel.rotation.y = angle
  box(panel, walnut, 0, 0, 0, w + .03, h + .03, .043, .0025)
  box(panel, ink, 0, 0, .021, w + .009, h + .009, .004)
  const canvas = new T.PlaneGeometry(w, h, 12, 2)
  const { uv } = canvas.attributes
  for (let i = 0; i < uv.count; i++) {
    const u = portrait ? .98 - uv.getX(i)*.48 : uv.getX(i)
    const t = u / (1.1-.1*u)
    const v = uv.getY(i)
    uv.setXY(i, (426+495*t)/1536, 1-(468-3*t-v*(291-31*t))/1024)
  }
  mesh(panel, canvas, material(new T.Color(1.09,1.45,1.79), {
    map: maps.natural, bumpMap: maps.natural, bumpScale: .0013, roughness: .91,
  }), 0,0,.024)
}

function sheer(index) {
  // El pliegue alterna fases, profundidades y tensión. La luz transmitida
  // disminuye hacia el dobladillo y donde se superponen dos capas de lino.
  const cloth = new T.PlaneGeometry(1, 1, index===3 ? 136 : 92, 46)
  const { position, uv } = cloth.attributes
  const colors = []
  const { sin, cos, PI, exp, abs } = Math
  const right = index === 1 || index === 3
  const span = [.36, .382, .367, .702][index]
  const folds = [3.45, 3.3, 3.8, 5.91][index]
  for (let i = 0; i < position.count; i++) {
    const u = uv.getX(i), v = uv.getY(i)
    // Frunce más estrecho en los ganchos. Una leve torsión desvía el pie.
    const gathers = exp((v-1)*18)
    const phase = u*folds*2*PI + .91*sin(u*10-v*3+index)
      + .54*sin(6*v+index+17*u)*(1-v) + .23*sin(44*u-5*v)
    const wave = cos(phase) + .11*sin(2*phase+v*4+index) + .044*sin(3.1*phase+v*6)
    const fold = (.042 - v*.012 + .007*sin(u*12+v*2)) * wave
    const drift = .012*sin(v*5+u*8+index) + .003*sin(phase*2+v*3)
    const tuck = sin(phase*2.1 + v*5)
    position.setXYZ(i,
      (u-.5)*(span - .052*v) + .004*sin(phase-.79) + drift + (index===3 ? .026*sin(6*v+u*7+index) : 0),
      v*2.528 + .017 + .007*wave + .005*sin(15*u+v*4),
      fold + .006*sin(4*v+u+index) + gathers*.009*tuck,
    )
    const seam = (v<.029 || v>.964 || u>.984 || u<.016) ? .56 : 1
    const facing = sin(phase+1.25+.11*sin(11*v+u*8))
    const foldsLight = 1.87 + 1.16*facing - .34*cos(phase*2+.37) + .15*sin(phase*3.14-v)
    const edge = right ? u : 1-u
    const backlight = (1.38 - .681*edge) * (1-.75*gathers) * (1-.4*exp(-v*13))
    const light = foldsLight * backlight * seam * (1+gathers*.61*tuck)
    const transmission = index===3 ? .57 : .37
    const opacity = 1 - (.045+transmission*(1-edge)**4) * seam * (.42+.58*abs(cos(phase)))
    colors.push(light, light, light, opacity)
    uv.setXY(i, span*3.7*u, 6.9*v)
  }
  cloth.setAttribute('color',new T.Float32BufferAttribute(colors,4))
  cloth.computeVertexNormals()
  return cloth
}

export function glazing({ scene, front, white, ink, metal, mesh, box, material, paint, random }) {
  const frame = material(0x463b2b, { metalness: .56, roughness: .28 })
  const glazing = material(0xb6c1d1, {
    transparent: true, opacity: .049, emissive: 0x9ab7c1, emissiveIntensity: .55,
    depthWrite: false, roughness: .3,
  })
  glazing.name = 'window'
  box(front, glazing, 0, 1.27, 2.861, 7.6, 2.54, .018, 0, false)
  for (let i = 0; i <= 8; i++) {
    const x=-3.8+.95*i
    box(front, frame, x, 1.29, 2.84, .037, 2.58, .074, .0025, false)
    box(front, ink, x, 1.29, 2.802, .011, 2.54, .004, .0015, false)
    box(front, frame, x+.017, 1.29, 2.812, .006, 2.54, .028, .001, false)
    if (i%2 === 1) {
      box(front, frame, x, 1.055, 2.79, .023, .193, .027, .004, false)
      box(front, metal, x, 1.133, 2.768, .011, .019, .021, .003, false)
      box(front, frame, x, 1.064, 2.756, .015, .156, .016, .007, false)
    }
  }
  for (const y of [0, 2.55]) box(front, frame, 0, y, 2.84, 7.66, .048, .074, 0, false)
  for (const y of [.014,2.531]) {
    box(front, frame, 0,y,2.796,7.6,.022,.012,.002,false)
    box(front, metal, 0,y+.012,2.795,7.6,.005,.005,.001,false)
  }
  box(front, white, 0, 2.555, 2.725, 7.58, .047, .111, .009, false)
  box(front, metal, 0, 2.531, 2.725, 7.58, .006, .022, 0, false)
  const weave = paint(256,256, (c,w,h) => {
    c.fillStyle='#f7f3e7'
    c.fillRect(0,0,w,h)
    for(let i=0;i<w;i+=2) {
      c.fillStyle=random()<.5?'#9b76512d':'#9b765110'
      c.fillRect(i,0,1,h)
      c.fillRect(0,i,w,1)
    }
    c.fillStyle='#7257372c'
    for(let i=0;i<5700;i++) c.fillRect(random()*w, random()*h, .94, random()*13)
  })
  weave.wrapS = weave.wrapT = T.RepeatWrapping
  // La tela es una sola hoja. Dibujarla en dos pasadas cambia la versión
  // del material en cada cuadro e impide acumular la exposición en reposo.
  const linen = new T.MeshBasicMaterial({
    side: T.DoubleSide, color: 0xffdfb6, vertexColors: true, map: weave, transparent: true, forceSinglePass: true,
  })
  for (const [index, x] of [-3.60, -1.274, -.744, 3.382].entries()) {
    mesh(front, sheer(index), linen, x, 0, 2.708, false)
  }
  // El vierteaguas y la baranda de protección quedan fuera de la superficie
  // amoblable. Al retirar el ventanal se retiran también estos dos elementos.
  const exterior = new T.Group()
  scene.add(exterior)
  const paving = material(0xc8bcb0,{map:maps.plaster, normalMap:maps['plaster-normal'],normalScale:new T.Vector2(.4,.4)})
  for (let i=0; i<12; i++) {
    box(exterior, paving, -3.575+i*.65,-.094,3.227,.647,.12,.69,.004,false)
  }
  for (let i=0; i<=8; i++)
    box(exterior, frame, -3.80+i*.95,.498,3.53,.022,1.068,.024,.002,false)
  for (const h of [0,1.03]) box(exterior, frame, 0,h,3.53,7.62,.025,.033,.002,false)
  const balustrade = new T.MeshBasicMaterial({
    color: 0xb2c2d3, transparent: true, opacity: .066, depthWrite: false,
  })
  box(exterior, balustrade, 0,.515,3.53,7.60,1.021,.01,0,false)
  for(const x of [-3.8,3.8]) {
    for(const h of [0,1.03]) box(exterior,frame,x,h,3.205,.025,.025,.634,.002,false)
    box(exterior,balustrade,x,.515,3.205,.01,1.021,.634,0,false)
  }
  // La vista del valle es una panorámica de ambientación, no una vista real
  // de una propiedad.
  maps.andes.wrapS = T.ClampToEdgeWrapping
  maps.andes.wrapT = T.ClampToEdgeWrapping
  // La fachada concentra el detalle en el campo visible. Los extremos
  // de la imagen quedan junto a los muros al mirar en dirección al valle.
  // Curvar los extremos de la panorámica hasta cerrar ambos polos evita ver
  // el borde del fondo al mirar desde la base de la corredera hacia el cielo.
  const dome = new T.CylinderGeometry(54,54,48,128,64,true)
  const { position, uv } = dome.attributes
  for (let i=0; i<position.count; i++) {
    const angle = (uv.getY(i)-.5)*Math.PI
    // Mantener verticales los edificios hasta el pie de la baranda.
    // La compresión mayor se concentra bajo el balcón y sobre el dintel.
    const arc = Math.abs(angle)
    const middle = .11
    const edge = .495
    const slope = .664
    const end = middle + (edge-middle)*slope
    const tail = 24/54-end
    const elevation = arc < middle ? arc : arc < edge ? middle + (arc-middle)*slope
      : end + tail*(1-Math.exp((edge-arc)*slope/tail))
    const azimuth = (uv.getX(i)-.5)*2*Math.PI
    const arcX = Math.abs(azimuth)
    const longitude = arcX < .906 ? arcX : .906 + .284*(1-Math.exp((.906-arcX)/.284))
    uv.setXY(i, .5+Math.sign(azimuth)*longitude*.42, .5 + Math.sign(angle)*elevation*54/48)
    position.setXYZ(i,
      position.getX(i)*Math.cos(angle),
      54*Math.sin(angle),
      position.getZ(i)*Math.cos(angle),
    )
  }
  const valley = new T.MeshBasicMaterial({
    map: maps.andes, color: new T.Color(1.51,1.44,1.34), side: T.BackSide,
  })
  // Contraste local de la panorámica antes de aplicar la exposición interior.
  // El filtro se limita al cielo visible, nunca afecta a los muebles ni al vidrio.
  valley.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
      vec2 pitch = 1. / vec2(textureSize(map,0));
      vec3 c = texture2D(map,vMapUv).rgb;
      vec3 blurred = (
        texture2D(map,vMapUv+vec2( pitch.x, pitch.y)).rgb +
        texture2D(map,vMapUv+vec2(-pitch.x, pitch.y)).rgb +
        texture2D(map,vMapUv+vec2(-pitch.x,-pitch.y)).rgb +
        texture2D(map,vMapUv+vec2( pitch.x,-pitch.y)).rgb
      )*.25;
      vec3 warm = vec3(1.04,.959,.889);
      vec3 sky = vec3(1.02,1.13,1.22);
      vec3 hue = mix(warm,sky,smoothstep(.43,.7,vMapUv.y));
      // Fundir las últimas nubes con el azul cenital en ángulos muy altos.
      vec3 detail = max(vec3(.0),c+.47*(c-blurred));
      vec3 zenith = vec3(.295,.473,.735);
      diffuseColor.rgb *= hue*mix(detail,zenith,smoothstep(.862,.989,vMapUv.y));
    `)
  }
  const horizon = mesh(exterior, dome, valley, 0,6.9,0,false)
  horizon.rotation.y = Math.PI
  return exterior
}
