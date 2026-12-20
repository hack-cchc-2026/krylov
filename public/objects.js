import { T as THREE, background, mergeParts } from './mesh-runtime.js'
import { footprint, contactMaterial } from './contact.js'
import { rosenBed, recliner, cabinet, catalogChair, catalogTable, writingDesk, panelFinish } from './catalog-shapes.js'
import { marketStyles } from './styles.js'
const textiles = background ? {} : import('./yarn.js')

const { PI, sin, cos, abs, pow, max, min } = Math
const axis = [-1, 1]
const linen = 0xf1e6d8, ivory = 0xfffbf3, bronze = 0x594334, ink = 0x292724
const clay = 0x8c491e, olive = 0x66643b, sand = 0xd0b89c, brass = 0xc6955a
const oak = 0xb78950, walnut = 0x885a37, ash = 0x42342a
const cache = new Map()

// El hilo y la veta mantienen escala física en toda la familia. La cubierta
// del comedor toma una porción distinta de la misma tabla que el velador.
const maps = {}
if (typeof document !== 'undefined') {
  const loader = new THREE.TextureLoader()
  const wood = import('./envelope.js').then(async ({maps,loadMap})=>{
    await Promise.all([loadMap('oak'),loadMap('oak-normal')])
    return maps
  })
  await Promise.all(['linen','linen-normal'].map(async id => {
    try {
      const map = await loader.loadAsync('/finishes/'+id+'.webp')
      map.wrapS = map.wrapT = THREE.RepeatWrapping
      map.anisotropy = 8
      if (!id.endsWith('-normal')) map.colorSpace = THREE.SRGBColorSpace
      maps[id] = map
    } catch {
      // Un recurso ausente no debe impedir la selección y la cotización.
    }
  }))
  // El roble se comparte con la cocina, incluida su copia residente en GPU.
  const finishes = await wood
  if (finishes.oak.image.width > 1) maps.oak = finishes.oak
  if (finishes['oak-normal'].image.width > 1) maps['oak-normal'] = finishes['oak-normal']
}

const { dressFabric, dressCarpet } = await textiles

// El pelo se acumula en pequeños mechones. Hay hilos de distinto grosor y
// color, y el tinte pierde intensidad hacia los bordes del dibujo.
function texture(kind) {
  const n = kind === 'stone' ? 256 : 512
  const bytes = new Uint8Array(n*n*4)
  let seed = 97
  const random = () => ((seed = Math.imul(seed, 16807) >>> 0) / 4294967296) - .5
  const grain = Array.from({length:n}, () => random()*42)
  const loop = t => abs(t - Math.round(t))
  for (let i=0, p=0; i<n*n; i++, p+=4) {
    const x = i%n, y = Math.floor(i/n)
    const a = x*2*PI/n, b = y*2*PI/n
    let c
    if (kind === 'steel') {
      c = 221 + grain[x]*.62 + 8*cos(5*a+sin(b)) + random()*24
    } else if (kind==='flat' || kind==='jute') {
      // Las MORUM son lisas y LOHALS conserva un trenzado más grueso.
      c=211+grain[y]*.53+random()*52+(kind==='jute' ? 25*cos(a*67+sin(43*b)*2) : 12*cos(b*118))
    } else if (kind === 'pile' || kind === 'felt') {
      const l = (x + 2*sin(b*2)+3*random())/n
      const r = (y + 1.4*sin(a*3)+3*random())/n
      const knot = min(loop(l+r+.5),loop(l-r+.5))
      const thread = ((x^y)&2) ? x : y
      const shade = 14*cos(b*93+sin(a*5)) + 10*cos(b*6+a*2) + grain[y]*.47 + grain[x]*.41
      const fleck = random()*161 + sin(thread*PI/2)*23 + 20*cos(27*a+9*b+sin(a*23))
      const dye = knot<.010 ? 82 : knot>.021 && knot<.028 ? 41 : 0
      c = kind==='felt' ? 92 + fleck*.72 + shade + dye*1.62 : 223 + fleck + shade - dye*(1+random())
    } else {
      const vein = 12*b + 3*cos(a-b) + 1.4*sin(3*a+b) + .36*sin(a*11+2*b)
      c = 224 + 8*sin(vein) - 22*pow(abs(cos(vein*.5)),16) + random()*23 + min(0, random()+.46)*1800
    }
    bytes[p] = bytes[p+1] = bytes[p+2] = THREE.MathUtils.clamp(c,0,255)
    bytes[p+3] = 255
  }
  return {data:bytes,width:n,height:n}
}

function pattern({data,width,height}) {
  const map = new THREE.DataTexture(data,width,height)
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.generateMipmaps = true
  map.minFilter = THREE.LinearMipmapLinearFilter
  map.magFilter = THREE.LinearFilter
  map.anisotropy = 4
  map.needsUpdate = true
  return map
}

function surface(type,prepared) {
  if (!cache.has(type)) {
    const options = { vertexColors:true, roughness:.7 }
    const textile = type === 'weave' || type === 'cloth'
    if (type === 'timber' || textile) {
      const name = textile ? 'linen' : 'oak'
      // El color base se neutraliza antes de teñir cada variante del catálogo.
      if (maps[name]) {
        options.map = maps[name]
        if (!textile) options.color = new THREE.Color(2.14,4.08,7.04)
      }
      if (maps[name+'-normal']) {
        options.normalMap = maps[name+'-normal']
        options.normalScale = new THREE.Vector2().setScalar(textile ? 2.21 : 2.18)
      }
      options.roughness = textile ? .94 : .49
    }
    const carpet=['pile','felt','flat','jute'].includes(type)
    if (carpet || type === 'stone') {
      options.map = pattern(prepared || texture(type))
      options.bumpMap = options.map
      options.bumpScale = type === 'stone' ? .00037 : .00178
      options.roughness = type === 'stone' ? .51 : .96
    }
    if (type === 'graphite') Object.assign(options,{metalness:.52,roughness:.39})
    if (type === 'metal') Object.assign(options,{metalness:.67,roughness:.28})
    if (type === 'polish') Object.assign(options,{metalness:.92,roughness:.17})
    if (type === 'steel') {
      const brush = pattern(prepared || texture(type))
      Object.assign(options,{metalness:.83,roughness:.308,map:brush,roughnessMap:brush})
    }
    if (type === 'smoke') Object.assign(options,{
      metalness:.12, roughness:.093, transparent:true, opacity:.53, depthWrite:false,
    })
    if (type === 'hide') options.roughness=.43
    if (type === 'enamel') Object.assign(options,{ metalness:.13, roughness:.245 })
    if (type.startsWith('panel:') && typeof document !== 'undefined') {
      options.map = appliancePanel(type.slice(6))
      options.roughness = .32
    }
    if (type === 'glass' || type === 'screen') Object.assign(options,{metalness:.43,roughness:.15})
    if (type === 'pleat') {
      // El brillo interior de la pantalla recoge el gradiente de la ampolleta.
      Object.assign(options,{side:THREE.DoubleSide,emissive:0xffbb5c,emissiveIntensity:.47,roughness:.89})
      if(maps.linen){
        options.map=maps.linen
        options.normalMap=maps['linen-normal'] || null
      }
    }
    if (type === 'light') Object.assign(options,{emissive:0xffb85a,emissiveIntensity:.74})
    if (type === 'cloth') options.side = THREE.DoubleSide
    const mat = new THREE.MeshStandardMaterial(options)
    if (!background && textile && options.map) dressFabric(mat)
    if (!background && carpet) dressCarpet(mat)
    mat.name = type
    cache.set(type,mat)
  }
  return cache.get(type)
}

// El radio no cambia al alargar el mueble. Las caras conservan las normales de la arista.
function rounded(w,h,d,r,soft,tufted=false) {
  const n = tufted ? 22 : soft ? 14 : (min(w,h,d)<.028 ? 3 : 5)
  const g = new THREE.BoxGeometry(2,2,2,n,n,n)
  const {position:p,normal,uv} = g.attributes
  g.userData.metric = true
  const v = new THREE.Vector3(), t = new THREE.Vector3()
  const half = new THREE.Vector3(w,h,d).multiplyScalar(.5)
  r = min(r, w*.49,h*.49,d*.49)
  for (let i=0; i<p.count; i++) {
    v.fromBufferAttribute(p,i)
    const decay = soft ? .55 : n===3 ? .34 : .21
    t.set(Math.sign(v.x)*max(0,abs(v.x)-decay),Math.sign(v.y)*max(0,abs(v.y)-decay),Math.sign(v.z)*max(0,abs(v.z)-decay)).normalize()
    const side = normal.getX(i)!==0, top = normal.getY(i)!==0
    const crown = soft ? r*(.17*(1-abs(v.x*v.y*v.z)) + .025*sin(8*v.x+3*v.z+v.y)*cos(v.y*8-v.z*4)) : 0
    for (const k of ['x','y','z']) {
      v[k] = THREE.MathUtils.clamp(v[k]/decay,-1,1) * (half[k]-r) + t[k]*(r+crown)
    }
    if (soft) {
      const nx=v.x/half.x, ny=v.y/half.y, nz=v.z/half.z
      const roll = .018 * sin(nx*11 + ny*5 + nz*6) * sin(nz*9+ny*7)
      const pinch = pow(abs(nx),5) * .11 * sin(ny*15+nz*10)
      t.x += .13*nx + roll + pinch
      t.y += .16*ny + sin(nx*8 + nz*11)*.016 + pinch
      t.z += .13*nz + roll
      t.normalize()
    }
    if (tufted && v.z>0) {
      // La tensión del botón deforma la tela y su normal a la vez.
      const pitch=w/Number(tufted)
      const dx = v.x-pitch*(Math.floor(v.x/pitch+Number(tufted)/2)+.5-Number(tufted)/2)
      const fall = .036*Math.exp(-(dx*dx + v.y*v.y)/.0042)
      v.z -= fall
      t.x -= 2*dx*fall/.0042
      t.y -= 2*v.y*fall/.0042
      t.normalize()
    }
    const a = side ? v.z : v.x, b = top ? v.z : v.y
    const vertical = (side ? d : w) < (top ? d : h)
    uv.setXY(i,vertical ? b : a,vertical ? a : b)
    normal.setXYZ(i,t.x,t.y,t.z)
    p.setXYZ(i,v.x,v.y,v.z)
  }
  return g
}

// Registrar el origen del tinte permite cambiar los acentos de la funda,
// el pie de cama y los flecos sin reconstruir la tapicería ni sus pliegues.
// El cero conserva el tono del SKU. Las tres primeras posiciones siguen
// la paleta del estilo. Las restantes corresponden a sombras y ribetes.
const dyeSlot={cover:1,blanket:2,accent:3,fringeDark:4,fringeLight:5,runner:6}
function accent(value,slot) {
  const color=new THREE.Color(value)
  color.slot=slot
  return color
}

// En una comparación manda la paleta de la visita, nunca la variante de la cama.
function accentPalette(style,kind) {
  if (kind==='bed' && style==='clay') return [ivory,sand,clay]
  if (kind==='bed' && style==='olive') return [ivory,sand,olive]
  return !['natural','clay','olive'].includes(style) && marketStyles[style]?.palette
}

export function setTextiles(group,style) {
  const palette=accentPalette(style,group.userData.kind)
  const colors=palette && palette.map(value=>new THREE.Color(value))
  if(colors)colors.push(
    colors[1].clone().multiplyScalar(.55),
    colors[1].clone().lerp(new THREE.Color(ivory),.17),
    colors[2].clone().multiplyScalar(.53),
  )
  group.traverse(object=>{
    const geometry=object.geometry, data=geometry?.userData
    if(!data?.accents || (data.style || null)===(colors ? style : null))return
    const attr=geometry.attributes.color
    data.style=colors ? style : null
    for(const part of data.accents) {
      const offset=part.vertex*3
      part.original??=attr.array.slice(offset,offset+part.dye.length/2*3)
      if(!colors) attr.array.set(part.original,offset)
      else for(let i=0;i<part.dye.length;i+=2) {
        const key=part.dye[i]
        if (!key) continue
        const color=colors[key-1], light=part.dye[i+1]
        attr.setXYZ(part.vertex+i/2,color.r*light,color.g*light,color.b*light)
      }
    }
    attr.needsUpdate=true
  })
}

function workshop() {
  const batches = new Map()
  // Se reúnen las piezas por acabado. Un modelo suele requerir 3 a 5 envíos a la GPU.
  function add(g, color, type, x,y,z, rx=0,ry=0,rz=0) {
    const {position:p, normal:n, uv} = g.attributes
    const tint = typeof color==='function' ? color : null
    const base = tint ? null : color.isColor ? color : new THREE.Color(color)
    const colors = new Float32Array(p.count*3)
    for (let i=0; i<p.count; i++) {
      const px = p.getX(i), py = p.getY(i), pz = p.getZ(i)
      const side = abs(n.getX(i)) > .7, top = abs(n.getY(i)) > .7
      const relief = g.userData.shade
      const c = tint ? tint(i) : base
      const shade = (1 + min(0,n.getY(i))*.45) * (relief ? relief[i] : 1)
      if(c.slot) {
        const dye=g.userData.dye??=new Float32Array(p.count*2)
        dye[i*2]=c.slot
        dye[i*2+1]=shade
      }
      colors[i*3] = c.r*shade
      colors[i*3+1] = c.g*shade
      colors[i*3+2] = c.b*shade
      const u = g.userData.metric ? uv.getX(i) : side ? pz : px
      const v = g.userData.metric ? uv.getY(i) : top ? pz : py
      if (type === 'pile' || type === 'felt') uv.setXY(i,u*1.13+.5,v*.95+.5)
      else if (type === 'timber') uv.setXY(i,v*.69+x+sin(y*9)*.08,u*.57+z)
      else if (type === 'stone') uv.setXY(i,u*.87+x,v*1.45+z)
      else if (type === 'steel') uv.setXY(i,py*1.37,(side ? pz : px)*.68)
      else {
        const repeat = g.userData.repeat || (type==='cloth' ? 1.42 : 1.58)
        uv.setXY(i,u*repeat+x,v*repeat+z)
      }
    }
    g.setAttribute('color',new THREE.BufferAttribute(colors,3))
    g.rotateZ(rz).rotateX(rx).rotateY(ry).translate(x,y,z)
    if (!batches.has(type)) batches.set(type,[])
    batches.get(type).push(g)
  }
  function box(x,y,z,w,h,d,r,color,type=panelFinish(color),rx,ry,rz,tufted=false) {
    add(rounded(w,h,d,r,(type==='weave' || type==='hide') && min(w,h,d)>.012,tufted),color,type,x,y,z,rx,ry,rz)
  }
  function turned(x,y,z,top,bottom,h,color,type='timber',scale=1,rx=0,rz=0) {
    const g = new THREE.CylinderGeometry(top,bottom,h,top+bottom>.56 ? 80 : top+bottom>.25 ? 48 : 18)
    g.scale(1,1,scale)
    const {position:p,normal,uv} = g.attributes
    g.userData.metric = true
    for (let i=0; i<p.count; i++) {
      const u = uv.getX(i)*PI*(top+bottom), v = p.getY(i)
      if (abs(normal.getY(i))>.99) uv.setXY(i,p.getX(i),p.getZ(i))
      else uv.setXY(i,h>top+bottom ? v : u,h>top+bottom ? u : v)
    }
    add(g,color,type,x,y,z,rx,0,rz)
  }
  function rail(points,r,color,type='timber') {
    const curve = new THREE.CatmullRomCurve3(points.map(pt=>new THREE.Vector3(...pt)))
    const tube = new THREE.TubeGeometry(curve,points.length*3,r,8,false)
    const uv = tube.attributes.uv
    tube.userData.metric = true
    const span = curve.getLength()
    for (let i=0; i<uv.count; i++) uv.setXY(i,uv.getX(i)*span,uv.getY(i)*2*PI*r)
    add(tube,color,type,0,0,0)
    for (const pt of [points.at(0),points.at(-1)]) add(new THREE.SphereGeometry(r,8,5),color,type,...pt)
  }
  function pillow(x,y,z,w,h,d,color,rx,ry,rz,trim=false) {
    // Las dos telas se juntan en el ribete. Las arrugas se atenúan al centro del cojín.
    const tuck = (a,b,drift) => {
      const edge = abs(b)
      const line = (a - drift + .22*(1-edge))*(14+edge*10)
      return (1-line*line)*Math.exp(-line*line*.58)*edge**3
    }
    const phase = x*32
    const point = (u,v,side=0) => {
      const fill = pow(max(0,(1-u*u)*(1-v*v)),.36)
      const indent = .024*tuck(u,v,.419+.1*cos(phase)) + .017*tuck(u,v,-.24+.07*cos(phase))
        + .023*tuck(v,-u,-.62+.12*sin(phase)) + .014*tuck(v,u,.31)
      const pinch = .0065*pow(abs(v),3)*cos(21*u+v*3+phase)*cos(17*u+2*v)
        + .0054*pow(abs(u),3)*sin(25*v-u*9)*sin(14*v+u)
      const crinkle = .011*sin(13*u+4*v)*v**4 + .009*sin(12*v-3*u)*u**4
      return new THREE.Vector3(
        u*w*.5*(.969+.032*v**4+.027*sin(v*6+phase))-.012*v,
        v*h*.5*(.939+.078*u**4) + .018*sin(4*u+phase)*v + .006*cos(5*u),
        .011*sin(u*3+v*2) + crinkle + pinch*.84 + side*(d*.57-indent)*fill + .013*cos(5*u+v*2)*v**4
      )
    }
    const borderU = [0,.066,.13,.19,.254,.306,.312,.368,.374,.427,.434,.537,.543,.569,.574]
    for (const side of axis) {
      // Acercar los vértices en el cambio de hilo deja franjas nítidas,
      // incluso en una ficha de producto vista desde pocos centímetros.
      const g = new THREE.PlaneGeometry(2,2,48,34)
      const {position:p,uv} = g.attributes
      g.userData.metric = true
      const main = color.isColor ? color : new THREE.Color(color), thread = new THREE.Color(0xbca578)
      const stripe = new THREE.Color(0xab9363), border = new THREE.Color(0x615030)
      const shade = g.userData.shade = new Float32Array(p.count)
      g.userData.repeat = 1.18
      for (let i=0; i<p.count; i++) {
        const pos = i%49-24
        const band = borderU[abs(pos)] ?? (.574 + .426*sin((abs(pos)-14)*PI/20))
        const u = trim ? Math.sign(pos)*band : sin(p.getX(i)*PI/2)
        const t = point(side*u,sin(p.getY(i)*PI/2),side)
        shade[i] = 1 - .55*max(0,-t.y*2/h)**3 - .07*(abs(t.x)*2/w)**4
        p.setXYZ(i,t.x,t.y,t.z)
        uv.setXY(i,t.x,t.y)
      }
      g.computeVertexNormals()
      const jacquard = i => {
        const band = abs((i%49)-24)
        if (band===6 || band===7 || band===10 || band===11) return thread
        if (band===8 || band===9 || band===14) return border
        return band===12 || band===13 ? stripe : main
      }
      add(g,trim ? jacquard : color,'weave',x,y,z,rx,ry,rz)
    }
    const edge = []
    for (const side of axis) {
      for (let i=0; i<20; i++) edge.push(point(side*(1-i/10),side))
      for (let i=0; i<20; i++) edge.push(point(-side,side*(1-i/10)))
    }
    const curve = new THREE.CatmullRomCurve3(edge,true)
    add(new THREE.TubeGeometry(curve,96,.0024,5,true),color,'weave',x,y,z,rx,ry,rz)
  }
  function finish(w,h,d,contact) {
    const group = new THREE.Group()
    for (const [type, geometries] of batches) {
      const geometry = mergeParts(geometries)
      const mesh = new THREE.Mesh(geometry,surface(type))
      mesh.castShadow = mesh.receiveShadow = true
      group.add(mesh)
      for (const g of geometries) g.dispose()
    }
    // Los adornos se colocan sobre la pieza ya escalada. No deben acortar
    // la base de la cama ni el velador para hacer sitio a una lámpara.
    if (w == null) return group
    // La envolvente final corresponde exactamente a la ficha, incluso con textiles abombados.
    const bounds = new THREE.Box3().setFromObject(group,true)
    const center = bounds.getCenter(new THREE.Vector3())
    const size = bounds.getSize(new THREE.Vector3())
    for (const mesh of group.children) {
      mesh.geometry.translate(-center.x,-bounds.min.y,-center.z)
      mesh.geometry.scale(w/size.x,h/size.y,d/size.z)
    }
    if (contact && batches.size) {
      group.add(footprint(w,d,contact.sku,group.children,contact.kind==='sofa' ? .013 : .002))
    }
    return group
  }
  return {box,turned,rail,pillow,add,finish}
}

function throwCloth(add,w,d,tint) {
  const cols = 78, rows = 56
  const g = new THREE.PlaneGeometry(1,1,cols,rows)
  const {position:p,uv} = g.attributes
  // El paño recoge holgura al caer. Hay un pliegue alto que nace junto al
  // almohadón, otro bajo al borde del asiento y una esquina doblada sobre sí.
  const path = new THREE.CatmullRomCurve3([
    [0,.455,-.047],[0,.462,.042],[0,.466,.15],[0,.464,.26],
    [0,.464,d/2-.063],[0,.448,d/2-.012],[0,.42,d/2+.008],
    [0,.366,d/2+.014],[0,.262,d/2+.017]
  ].map(v=>new THREE.Vector3(...v)))
  const center = new THREE.Vector3(), tangent = new THREE.Vector3()
  const point = new THREE.Vector3()
  function drape(u,v) {
    path.getPoint(v,center)
    path.getTangent(v,tangent)
    const bend = (v-.59)**2
    const a = (u+.276+.047*v-.23*bend)/(.122-.056*v)
    const b = (u-.056-.031*v+.26*bend)/(.062+.031*v)
    const c = (u-.331+.035*v*v-.11*bend)/(.103-.067*v)
    const loop = (u-.443+v*.037)/.062
    const curl = .016*Math.exp(-loop*loop)
    const crest = (.018+.014*v)*Math.exp(-a*a) + (.027-.01*v)*Math.exp(-b*b)
      + .014*Math.exp(-c*c) + curl
    const gather = .014*Math.exp(-((u+.49)**2)/.005)
    const dart = (u+.106-.11*bend+.021*cos(6*v))/.035
    const crease = .0029*cos(57*u+6*v)*sin(17*v-8*u) + .005*sin(16*u-7*v)
      + .014*Math.exp(-dart*dart)*min(1,v*1.72)
    const loft = .012 + crest*1.19 + gather + crease
    const bias = -.084*u + .015*sin(4*u+1)+.012*cos(22*u-2*v)
    point.set(w*.205+u*(.45+.072*v)+.031*sin(v*3+u)+.056*v-.55*curl,
      center.y+loft*tangent.z+bias*v**3,
      center.z-loft*tangent.y+.012*cos(u*4+v)+.021*u+.012*v*v)
    return .98-.37*Math.exp(-crest/.014)-.23*abs(u*2)**16
  }
  const body = tint ? new THREE.Color(tint) : accent(0xb38b27,dyeSlot.blanket)
  const light = tint ? body.clone().lerp(new THREE.Color(ivory),.17) : accent(0xe2bb65,dyeSlot.fringeLight)
  const dark = tint ? body.clone().multiplyScalar(.55) : accent(0x956118,dyeSlot.fringeDark)
  const shade = new Float32Array(p.count)
  for (let i=0;i<p.count;i++) {
    const u = p.getX(i), v = .5-p.getY(i)
    shade[i] = drape(u,v)
    p.setXYZ(i,point.x,point.y,point.z)
    uv.setXY(i,u*.62,v*.862)
  }
  g.userData = {metric:true, shade, repeat:.78}
  g.computeVertexNormals()
  // El pelo largo suaviza la transición entre sol y sombra. Conservamos
  // el volumen de cada doblez y abrimos el haz en el sentido de la trama.
  const {normal} = g.attributes
  for (let i=0; i<normal.count; i++) normal.setX(i,normal.getX(i)*.815)
  g.normalizeNormals()
  add(g,i=>Math.floor(i/(cols+1))===rows-1 ? dark : body,'cloth',0,0,0)
  for (const edge of [0,cols]) {
    const rim = Array.from({length:rows+1},(_,i)=>new THREE.Vector3().fromBufferAttribute(p,i*(cols+1)+edge))
    const seam = new THREE.CatmullRomCurve3(rim)
    add(new THREE.TubeGeometry(seam,rows,.0032,6),body,'weave',0,0,0)
  }
  for (let j=0; j<64; j++) {
    drape(j/63-.5,1)
    const start = point.clone()
    const length = .087+.017*sin(j*2.4)+.005*cos(j)
    const dx = .011*sin(j*3.8)+.009*cos(.46*j)
    const dz = .011*cos(j*6.1)
    const end = start.clone().add(new THREE.Vector3(dx,-length,dz))
    const mid = start.clone().lerp(end,.48)
    mid.z += .007*cos(2.13*j)
    mid.x += .005*sin(j)
    const strand = new THREE.CatmullRomCurve3([start,mid,end])
    const color = j%5===1 ? dark : j%3===0 ? light : body
    add(new THREE.TubeGeometry(strand,5,.00325,5),color,'weave',0,0,0)
    add(new THREE.SphereGeometry(.0045,5,3),color,'weave',end.x,end.y,end.z)
  }
}

// Tapizado tensado sobre espuma. El abombado, las pequeñas arrugas de
// compresión y la hendidura del vivo se modelan antes de calcular las normales.
function upholstery(add,x,y,z,w,h,d,r,color,mode,tilt=0,variant=0) {
  const back = mode==='back', seat = mode==='seat', arm = mode==='arm' || mode==='curve'
  const g = new THREE.BoxGeometry(2,2,2,arm ? 12 : 42,seat ? 12 : 24,back ? 12 : 32)
  const {position:p,normal,uv} = g.attributes
  const shade = new Float32Array(p.count)
  const seed = x*73, half = [w*.5,h*.5,d*.5]
  r = min(r,.47*w,.47*h,.47*d)
  const point = new THREE.Vector3(), corner = new THREE.Vector3()
  for(let i=0; i<p.count; i++) {
    point.fromBufferAttribute(p,i)
    corner.copy(point).clampScalar(-.68,.68)
    point.sub(corner).normalize()
    corner.set(corner.x*(half[0]-r)/.68,corner.y*(half[1]-r)/.68,corner.z*(half[2]-r)/.68)
    corner.addScaledVector(point,r)
    const u = corner.x/half[0], v = corner.y/half[1], q = corner.z/half[2]
    const edge = back ? q : seat ? v : u
    const a = arm ? q : u, b = seat ? q : v
    // El relleno empuja el centro, pero una puntada frena la expansión
    // perpendicular al vivo. La dirección cambia al pasar de un panel al otro.
    const spring = a*21+seed+3*b+5*edge
    const tuck = max(0,cos(spring+1.5*cos(11*a+seed)+.8*b))**4
    const wrinkle = .7*sin(spring)*cos(12*b-3*a) + .41*cos(39*a+seed-b*6) - 2*tuck*b**6
    const compression = .0039*wrinkle*(.15+.51*b**6+.52*a**6)
    const loft = (back ? .032 : .015)*(1-a*a)*(1-b*b)
    const dip = (seat ? .0048 : .007)*sin(seed+2*a+4*b)*(1-a*a)
    const dart = (a+.11*b+.41*sin(seed+4*b)+.18)*17
    const pinch = (back || seat) ? .009*(1-dart*dart)*Math.exp(-dart*dart)*b**4*edge**2 : 0
    const seam = seat ? abs(abs(corner.y)-h*.276) : abs(abs(corner.z)-d*.212)
    const piping = (seat || back) ? max(0,1-seam/.013) : 0
    corner.addScaledVector(point,loft+compression+dip-.002*piping-pinch)
    if (mode==='curve') {
      corner.y += (.097-.081*q-.028*q*q)*max(0,.5+.5*v)**2
      corner.x -= Math.sign(x)*.048*max(0,-q)**2
    }
    if (back) corner.y += (.012*sin(4*u+seed)+.0045*sin(18*u+seed))*v
    if (seat) corner.y += .004*sin(u*3.15)*cos(q*5)
    const front = abs(normal.getZ(i))>.5, top = abs(normal.getY(i))>.5
    uv.setXY(i,front || top ? corner.x : corner.z, top ? corner.z : corner.y)
    p.setXYZ(i,corner.x,corner.y,corner.z)
    // La tela en las uniones y el borde inferior recibe menos luz rebotada.
    let warmth = (1-.21*piping)*(1-.24*tuck*b**8)
    if(seat || back) warmth *= 1-.46*u**12-.37*max(0,-v)**6
    if(seat) {
      const lateral = abs(x+corner.x)
      const pillowSide = variant===2 ? 1 : -1
      const cushion = max(0,1-abs(lateral-.56)/.36)*max(0,1-abs(corner.z+.043)/.271)
      const frontPillow = max(0,1-abs(lateral-.48)/.25)*max(0,1-abs(corner.z-.063)/.145)
      warmth *= (1-.53*max(0,.19-q))*(1-.7*cushion)
      if (Math.sign(x+corner.x)===pillowSide) warmth *= 1-.79*frontPillow
      if (variant===0) {
        const cover = Math.exp(-(((x+corner.x-.48)/.27)**8))
        warmth *= 1-.62*cover*THREE.MathUtils.smoothstep(q,-.5,.14)*max(0,v+.18)
      }
    }
    if(back) warmth *= (1-.52*max(0,-v)**3)*(1-.54*max(0,1-abs(abs(x+corner.x)-.59)*3.64))
    if(arm) {
      warmth *= (1-.34*max(0,-Math.sign(x)*u)**3)*(1-.22*max(0,-v)**3)
      // La tela gira en torno al canto frontal. El hundimiento del vivo
      // se conserva aunque se mire a contraluz o desaparezca la luz solar.
      const stitch=Math.exp(-(((corner.z-d*.5+r*.37)/.005)**2))
      warmth *= 1-.32*stitch*max(abs(u),v)**6
    }
    shade[i] = warmth
  }
  g.userData = {metric:true,shade,repeat:.94}
  g.computeVertexNormals()
  add(g,color,'weave',x,y,z,tilt)
}

// Los tonos aproximan la descripción de cada tapiz. Los cambios de estilo
// siguen afectando los cojines y la manta, sin teñir el mueble elegido.
const upholsteryTones = {
  148354664:0x305b50,133461994:0xb6ab97,132851667:0x994327,132817846:0x994327,
  // Mira y Manet
  3026:0x918f8b,3027:0xd9baa7,3025:0x526675,3019:0x505055,2949:0x6d5547,2950:0x2e4053,
  // Dalí
  2970:0xe7e3dd,2969:0x53312a,2971:0x252324,3023:0xb07748,
  121179:0xb8805f,
  // Zagreb y Onis
  2005127:0x514e4e,2005126:0xb0afaf,
}
const threeSeats = new Set(['132851667','2005126'])
function sofa({box,turned,rail,pillow,add},w,h,d,v,wood,sku,textiles) {
  if (recliner({box,turned},w,h,d,sku)) return
  const dali = ['2970','2969','2971','3023'].includes(sku)
  const mira = ['3026','3027','3025'].includes(sku)
  const rosen = mira || dali || ['3019','2949','2950'].includes(sku)
  const galicia = sku==='132851667' || sku==='132817846'
  const anita = sku==='133461994', green = sku==='148354664'
  const slim = sku==='2005127' || sku==='121179'
  const cover = dali ? 'hide' : 'weave'
  const kivik = sku==='194.828.19' || sku==='094.405.99'
  const ektorp = sku==='395.090.16', ekholma = sku==='595.355.90'
  const fabric = ektorp ? 0xa2aa91 : ekholma ? 0x813c42 : upholsteryTones[sku] ?? [linen,clay,olive,0x94958f][v]
  const leg = galicia || rosen || ektorp ? .045 : slim ? .152 : green ? .118 : kivik ? .045 : v===1 ? .15 : v===2 ? .025 : .065
  const side = slim ? .09 : rosen ? .176 : galicia ? .161 : kivik ? .25 : ektorp ? .24 : v===2 ? .194 : v===1 ? .116 : .15
  const count = green || anita ? 1 : sku ? (threeSeats.has(sku) ? 3 : 2) : v===2 ? 1 : v===1 ? 3 : 2
  const span = w-2*side, unit = span/count
  for (const i of axis) for (const j of axis) {
    const x = i*(w*.5-.12), z = j*(d*.5-.115)
    turned(x,leg/2,z,slim ? .015 : .042,slim ? .011 : v===1 ? .021 : .029,leg,slim || rosen ? ink : wood)
    if (v===1 && !sku) turned(x,.022,z,.027,.022,.044,brass,'metal')
  }
  box(0,leg+.014,0,w-.137,.038,d-.13,.014,wood)
  box(0,(leg+.282)/2,0,span+.063,.286-leg,d-.047,.037,fabric,cover)
  box(0,.50,-d*.5+.089,w-.035,v===2 ? .63 : .49,.162,.077,fabric,cover,-.075)
  for (const i of axis) {
    const arm = green ? .595 : rosen || slim ? .635 : kivik ? .545 : v===2 ? .69 : v===1 ? .537 : .59
    if (galicia || ektorp) {
      box(i*(w-side)/2,.295,0,side,.50,d-.016,.044,fabric,cover)
      turned(i*(w-side)/2,.536,0,.099,.099,d-.023,fabric,cover,1,PI/2)
    } else if (dali) box(i*(w-side)/2,(leg+arm)/2,0,side,arm-leg,d-.016,.045,fabric,cover)
    else upholstery(add,i*(w-side)/2,(leg+arm)/2,0,side,arm-leg,d-.016,v===2 ? .095 : .053,fabric,v===2 ? 'curve' : 'arm')
  }
  for (let i=0; i<count; i++) {
    const x = (i-(count-1)/2)*unit
    if (dali) box(x,.369,.076,unit-.002,.16,d-.153,.039,fabric,cover)
    else upholstery(add,x,.369,.076,unit+.008,.16,d-.153,.04,fabric,'seat',0,v)
    for (const sign of axis) {
      const points = []
      for (let j=0; j<=32; j++) {
        const u = j/16-1
        points.push([x+u*(unit*.5-.044),.369+sign*.044+.004*sin(u*3.15)*cos(5),d*.5+.001])
      }
      rail(points,.0017,new THREE.Color(fabric).multiplyScalar(.62),'weave')
    }
  }
  const panels = anita ? 2 : !sku && v===2 ? 11 : count
  for (let i=0; i<panels; i++) {
    const x = (i-(panels-1)/2)*span/panels
    const y = (h+.388)/2, z = -d*.5+.237, width = span/panels-.003
    if (dali || mira || green) {
      box(x,y,z,width,h-.38,.196,.057,fabric,cover,-.16,0,0,green ? 5 : 2)
      if (green) for (let j=-2;j<=2;j++) turned(j*width*.166,y,z+.096,.014,.014,.012,0x173d35,cover,1,PI/2)
    } else if (v===0 || rosen || slim || galicia || v===3 || ektorp || ekholma) upholstery(add,x,y+.016,z,width+.006,h-.421,.196,.054,fabric,'back',-.195+.032*x)
    else if (v===2) box(x,y,z+abs(x)**4*.24,width+.018,h-.373,.196,.037,fabric,cover,-.16,-x*.13)
    else box(x,y,z,width,h-.38,.196,.043,fabric,cover,-.19,0,0,true)
    if (v===1 && !sku) turned(x,y+.083*sin(.19),z+.088*cos(.19),.018,.019,.023,0x864127,'weave',1,PI/2-.19)
  }
  if (ektorp) box(0,.151,0,w,.285,d,.029,fabric,'weave')
  if(rosen || slim || sku==='2005126') return
  if(v===0 && !anita) throwCloth(add,w,d,textiles?.[1])
  const small = textiles?.[2] ?? accent(v===2 || v===1 ? linen : clay,dyeSlot.accent)
  for (const i of axis) {
    const compact = i===1 && v!==0
    const gap = v===1 ? .164 : .208
    const height = compact ? .616 : v===2 ? .6 : .631
    pillow(i*(span/2-gap),height,-.006,compact ? .39 : .433,compact ? .396 : .415,
      .20,i===1 ? small : textiles?.[0] ?? accent(ivory,dyeSlot.cover),-.345,-i*.204,compact ? -.12 : i===1 ? -.103 : v===2 ? .06 : .12)
  }
  const sign = v===2 ? -1 : 1
  pillow((-span/2+(v===1 ? .273 : .317))*sign,.571,.134,.454,.23,.156,textiles?.[2] ?? accent(v===2 ? clay : olive,dyeSlot.accent),-.29,.208*sign,.089*sign,true)
}

// Los estilos cambian el color, pero comparten la caída del tejido cuando
// el colchón conserva sus medidas. La plantilla no se sube a la GPU.
const bedLayers = new Map()
function bedding({add},w,d,blanket) {
  const drop = .178
  const span = w/2-.09
  // Cada pliegue tiene dos pendientes de distinta inclinación y un origen
  // distinto. Las pinzas cortas se abren en abanico junto a las almohadas.
  function crease(longitudinal,lateral,span,width) {
    const a = longitudinal/span
    const b = (lateral+.004*cos(19*longitudinal))/(width*max(.51,1+.38*a))
    return Math.exp(-a*a-b*b)*(1-1.32*b)
  }
  // Los frunces parten de los apoyos de las almohadas, los dos cantos
  // del colchón y el peso del cubrecama. El extremo de cada pliegue se
  // ensancha antes de perderse en la tela. Las alturas están en metros.
  const wrinkles=[
    [-.42,-.38,.19,.16,.024,.021],[-.41,-.375,.32,-.22,.017,.009],
    [-.42,-.32,-.096,.272,.034,.019],[.17,-.34,-.13,.31,.029,.022],
    [.46,-.34,.142,.19,.023,.015],[.33,-.32,.33,.08,.029,.018],
    [.61,.092,-.28,.08,.018,.008],[-.57,.14,.37,-.26,.024,.011],
    [.052,.36,-.216,-.19,.025,.014],[-.046,.34,-.132,-.23,.019,.01],
    [.37,.75,-.071,.19,.018,.013],[-.24,.73,.016,.23,.042,.011]
  ].map(([x,z,dx,dz,width,height])=>({x,z,dx,dz,width,height,sq:dx*dx+dz*dz}))
  function folds(x,z){
    let rise=0
    for(const f of wrinkles){
      const a=x-f.x,b=z-f.z
      const t=(a*f.dx+b*f.dz)/f.sq
      if(t<=-.25 || t>=1.12)continue
      const d=a*f.dz-b*f.dx
      if(d*d>f.sq*f.width*f.width*9)continue
      const side=(d/Math.sqrt(f.sq)+.005*sin(5*t+f.x*9))/(f.width*(.68+t*.66))
      const fall=1-(t-.435)**2/.47
      rise+=f.height*fall*fall*Math.exp(-side*side)*(1-1.73*side)
    }
    return rise
  }
  function height(x,z) {
    const a = .017*crease(z+.23,x+.25+.49*z,.42,.042)
    const b = .015*crease(z-.29,x-.11-.41*z,.52,.053)
    const c = .013*crease(x-.38,z+.13-.1*x,.29,.028)
    const pinches = .009*crease(x+.48,z-.18-.42*x,.22,.021)
      + .011*crease(z+.25,x-.12+.22*z,.24,.029)
    const batting = .006*sin(11*x+3*z+.47*sin(16*x)) + .005*cos(14*z-2*x)
    const dent = Math.exp(-(((z+.386)/.128)**2))
    const quilting=.0041*sin(23*x-9*z+sin(22*z))*cos(17*z-7*x) +
      .0016*sin(41*x+11*z)*cos(27*z-2*x+.86*sin(24*x))
    return .607 + 1.3*batting + quilting + a + b + c + pinches + folds(x,z) - .056*dent*(1-x*x) - .064*x**4
  }
  const cols = 144
  function weave(start,end,extra,rows) {
    const main = extra===0, runner = extra>.014
    const g = new THREE.PlaneGeometry(2,2,cols,rows)
    const {position:p,uv} = g.attributes
    const shade = new Float32Array(p.count)
    g.userData = {metric:true,shade,repeat:runner ? 1.04 : 2.11}
    for (let i=0; i<p.count; i++) {
      const u = p.getX(i), v = (1-p.getY(i))/2
      const side = max(0,(abs(u)-.75)/.25)
      const foot = main ? max(0,(v-.79)/.21) : 0
      const edge = max(side,foot)
      const x = Math.sign(u)*min(1,abs(u)/.75)*span
      const across = runner ? .079*x+.013*cos(6*x+v*2) : main ? 0 : .024*sin(4*x)+.015*cos(7*x+v)
      const z = start+(end-start)*min(1,v/(main ? .79 : 1))+across
      const fall = 1-cos(edge*PI/2)
      // La holgura de la esquina se abre en diagonal y se cierra bajo el
      // borde del colchón en una tabla invertida.
      const corner = side*foot
      const tuck = Math.exp(-(((side-.65*foot)/.14)**2))*corner
      const ripples = .012*sin(37*z+side*2+sin(9*z))+.014*cos(15*z+side)
        + .037*crease(side-.62,z-.44-.073*side,.34,.028)
        + .024*crease(side-.4,z+.18-.04*side,.36,.042)
      const fan = .021*sin(19*x+foot)+.009*cos(47*x-foot+2*sin(9*x))
        + .022*crease(foot-.57,x+.37-.069*foot,.35,.034)
      const ripple = runner ? .016*crease(x+.28,v-.26+.21*x,.54,.09)
        + .022*crease(x-.27,v-.41-.12*x,.44,.081)
        + .014*crease(x+.28,v-.75+.14*x,.34,.14)
        : .018*crease(x,v-.51+.19*x,.67,.3)
      const fold = main ? 0 : ripple*(1-side) + .015*sin(PI*v)
        + .008*cos(8*v+14*x+.42*sin(19*x))*sin(v*PI)
      const width = .085+extra
      const cuff = runner ? .049*side*(.79+.21*x+.27*v) : 0
      const drape = drop+extra+.011*sin(z*14+x*5)+.011*cos(z*5-x*8)+cuff
      const loft = height(x,z) + extra + fold - (runner ? .009*abs(2*v-1)**6*(1-side) : 0)
      uv.setXY(i, x + Math.sign(u)*side*drop,z + foot*drop)
      p.setXYZ(i,
        x+Math.sign(u)*(width*sin(side*PI/2)+ripples*side+.026*corner-.029*tuck),
        loft-fall*drape-.042*corner-.014*tuck,
        z+(.068+extra)*sin(foot*PI/2)+fan*foot+.024*corner-.026*tuck
      )
      const nearPillow = Math.exp(-(((z+.528+.12*x*x)/.196)**2))
      const bolster=Math.exp(-(((z+.394)/.135)**2+(x/.29)**4))
      const overlap = Math.exp(-(((z-.55-.079*x)/.3)**6))
      const pleatShade=.14*Math.min(1,Math.abs(fan/.03))*foot
      const stitch=runner ? Math.max(0,1-Math.abs(Math.abs(2*v-1)-.908)*19) : 0
      shade[i] = (1-.33*fall-.60*tuck-pleatShade)*(main ? (1-.58*nearPillow)*(1-.45*overlap)
        : (1-.27*abs(2*v-1)**16)*(1-.57*nearPillow)*(1-.66*bolster)*(1-stitch*.28))
    }
    g.computeVertexNormals()
    return g
  }
  function layer(start,end,extra,color) {
    const main = extra===0, runner = extra>.014
    const rows = main ? 126 : runner ? 54 : 38
    const key = [w,d,start,end,extra].join('/')
    if (!bedLayers.has(key)) {
      if (bedLayers.size >= 12) bedLayers.delete(bedLayers.keys().next().value)
      bedLayers.set(key,weave(start,end,extra,rows))
    }
    // El taller ajusta las UV y añade el color sólo a la copia.
    const g = bedLayers.get(key).clone()
    const p = g.attributes.position
    const body = color.isColor ? color : new THREE.Color(color), light = new THREE.Color(linen), dark = body.clone().multiplyScalar(.53)
    if(body.slot)dark.slot=dyeSlot.runner
    const border = i => {
      const row = abs(Math.floor(i/(cols+1))-27)
      if (row===21 || row===20 || row===16) return light
      return row===19 || row===17 || row===23 ? dark : body
    }
    add(g,runner ? border : color,'cloth',0,0,0)
    // El dobladillo se cierra siguiendo la talla del paño, incluso en los extremos.
    for (const end of [0,rows]) {
      if (main && !end) continue
      const points = []
      for(let i=0; i<=cols; i++) points.push(new THREE.Vector3().fromBufferAttribute(p,end*(cols+1)+i))
      const hem = new THREE.CatmullRomCurve3(points)
      add(new THREE.TubeGeometry(hem,cols,main ? .003 : .005,6),color,'weave',0,0,0)
    }
  }
  layer(-d/2+.38,d/2-.064,0,ivory)
  layer(-d/2+.486,-d/2+.758,.012,linen)
  layer(d/2-.684,d/2-.157,.016,blanket)
}

function bed(m,w,h,d,v,wood,sku) {
  if (rosenBed(m,w,h,d,sku)) return
  const {box,turned} = m
  const frame = v<2 ? wood : v===2 ? clay : 0x6a777d
  const finish = v<2 ? 'timber' : 'weave'
  for (const i of axis) for (const j of axis) {
    turned(i*(w*.5-.135),.07,j*(d*.5-.14),.045,.034,.14,wood)
  }
  box(0,.206,0,w-.066,.192,d-.047,.042,frame,finish)
  box(0,h/2,-d*.5+.045,w,h,.09,.042,frame,finish)
  const slats = v===0 ? 22 : v===1 ? 3 : 8
  for (let i=0; i<slats; i++) {
    const span = (w-.064)/slats
    box((i-(slats-1)/2)*span,(h+.35)/2,-d*.5+.094,span-.006,h-.395,.026,.012,frame,finish)
  }
  box(0,.41,.013,w-.095,.237,d-.168,.057,ivory,'weave')
  box(0,.498,.141,w-.132,.091,d-.475,.06,linen,'weave')
  bedLinen(m,w,d,v)
}

function bedLinen(m,w,d,v,textiles) {
  bedding(m,w,d,textiles?.[2] ?? accent([0xaa7b4e,olive,clay,0x6a777d][v],dyeSlot.accent))
  if(w<1.3) {
    m.pillow(0,.686,-d*.5+.234,.689,.427,.212,ivory,-.54,.024,.015)
    m.pillow(-.03,.673,-d*.5+.403,.55,.342,.174,linen,-.53,-.036,.029)
  } else for (const i of axis) {
    m.pillow(i*w*.231,.688,-d*.5+.243,w*.455,.448,.229,ivory,-.574+.091*i,-i*.071,.029*i)
    m.pillow(i*w*.208,.698+i*.009,-d*.5+.414,w*.407,.376,.186,linen,-.593-.048*i,-i*.092,-i*.082)
  }
  m.pillow(-.033,.686,-d*.5+.582,w*.345,.256,.153,textiles?.[1] ?? accent(v===0 ? clay : sand,dyeSlot.blanket),-.33,.039,-.012,true)
}

function table(m,w,h,d,v,wood,coffee,item) {
  const {turned,box,add}=m
  if (item?.url && catalogTable(m,w,h,d,item.sku,wood)) return
  if (item?.url && item.finish?.includes('Rectangular')) {
    const edge=coffee ? .05 : .028
    box(0,h-edge*.5,0,w,edge,d,coffee ? .004 : .013,wood)
    for (const i of axis) for (const j of axis) {
      const x = (w/2-.04)*i, z = (d/2-.04)*j
      if (coffee) box(x,(h-edge)/2,z,.05,h-edge,.05,.003,wood)
      else turned(x*.90,(h-edge)/2,z*.90,.027,.016,h-edge,wood,'timber',1,-j*.08,i*.08)
    }
    if (coffee) box(0,.125,0,w-.13,.018,d-.03,.004,wood)
    return
  }
  const top = v===2 && !coffee ? 0xe4d5c0 : wood
  const type = v===2 && !coffee ? 'stone' : 'timber'
  const scale = d/w, r = w*.5
  // El canto de la cubierta continúa por debajo con un pequeño bisel.
  // El origen del perfil queda hacia la cara menos visible de la mesa.
  const thickness = coffee ? .037 : .033
  const profile = [[0,-thickness],[r-.052,-thickness],[r-.038,-thickness],
    [r-.029,-thickness+.001],[r-.005,-.022],[r-.002,-.02],[r,-.016],
    [r,-.005],[r-.0009,-.002],[r-.003,-.0003],[r-.006,0],[r-.012,0],[0,0]]
  const lathe = new THREE.LatheGeometry(profile.map(row=>new THREE.Vector2(...row)),96,PI)
  lathe.scale(1,1,scale)
  const { position,uv } = lathe.attributes
  lathe.userData.metric = true
  const shade = lathe.userData.shade = new Float32Array(position.count)
  for (let i=0; i<position.count; i++) {
    const p = i % profile.length
    if(p>=10 || p<=2) uv.setXY(i,position.getX(i),position.getZ(i))
    else uv.setXY(i,uv.getX(i)*PI*r*(1+scale),position.getY(i))
    shade[i] = p>=8 ? 1 : .86
  }
  add(lathe,top,type,0,h,0)
  if (v===1 || v===3 || item?.sku==='306.378.34') {
    const base = item?.sku==='306.378.34' ? 0xdad2bd : wood
    for (const i of axis) {
      box(i*w*.217,h-.069,0,.023,.067,d*.39,.006,base)
      box(0,h-.069,i*d*.207,w*.433,.067,.023,.006,base)
    }
    for (const i of axis) for (const j of axis) {
      if (coffee) turned(i*w*.286,h*.475,j*d*.243,.027,.016,h*.94,wood,'timber',1,-j*.19,i*.21)
      else box(i*w*.25,h*.49,j*d*.24,.05,h*.98,.05,.014,base,'timber',-j*.08,0,i*.09)
    }
  } else {
    const base = min(w,d)*.225
    turned(0,(h-thickness)*.5,0,base*.76,base,h-thickness,wood)
    for (let i=0; i<32; i++) {
      const a = i*PI/16
      const radius = base*.88
      box(radius*cos(a),h*.471,radius*sin(a),.02,h*.903,radius*.164,.008,wood,'timber',0,-a,base*.24/h)
    }
    turned(0,.018,0,base*1.07,base*1.07,.028,wood)
    turned(0,.0035,0,base*1.061,base*1.022,.007,bronze)
  }
}

function chair(m,w,h,d,v,wood,sku) {
  if(sku) return catalogChair(m,w,h,d,sku)
  const {box,turned,rail,add}=m
  const seat = h*.548
  const fabric = v===1 ? olive : linen
  for (const i of axis) for (const j of axis) {
    turned(w*.366*i,seat*.5,j*d*.35,.021,.013,seat,wood,'timber',1,j*-.13,i*.105)
    turned((w*.366+seat*.052)*i,.004,j*(d*.35+seat*.064),.013,.012,.008,bronze,'metal')
  }
  box(0,seat-.03,0,w*.93,.044,d*.863,.021,wood)
  box(0,seat+.015,0,w*.955,.071,d*.86,.033,fabric,'weave')
  // Una sola pieza curvada une los montantes y redondea los extremos.
  // La veta sigue la curva sin cambiar de escala al pasar al canto.
  const rear = v===1 ? .126 : .067
  const length = v===1 ? 1.25 : 1.35
  const radius = .454*w/sin(length)
  const px = a => radius*sin(a)
  const pz = a => -.464*d+.387*d*(1-cos(a))
  const py = a => h-rear*.5-.018*(1-cos(a))
  const band = new THREE.BoxGeometry(2,2,2,48,10,8)
  const {position:p,uv} = band.attributes
  band.userData.metric = true
  const direction = new THREE.Vector3(), edge = new THREE.Vector3()
  for (let i=0; i<p.count; i++) {
    direction.fromBufferAttribute(p,i)
    edge.set(THREE.MathUtils.clamp(direction.x,-.9,.9),
      THREE.MathUtils.clamp(direction.y,-.6,.6),THREE.MathUtils.clamp(direction.z,-.5,.5))
    direction.sub(edge)
    direction.x *= 6
    direction.normalize()
    const a = edge.x*length/.9+direction.x*.012/radius
    const dy = edge.y*(rear*.5-.013)/.6+direction.y*.013
    const dz = edge.z*.014+direction.z*.013
    p.setXYZ(i,px(a)-sin(a)*dz,py(a)+dy,pz(a)+cos(a)*dz)
    uv.setXY(i,a*radius,dy+dz*.35)
  }
  band.computeVertexNormals()
  add(band,wood,'timber',0,0,0)
  for (const i of axis) {
    const a = i*.865
    rail([[i*w*.366,.19,-d*.359],[i*w*.366,.202,d*.359]],.011,wood)
    rail([[i*w*.31,seat-.06,-d*.31],[i*w*.343,seat+.115,-d*.366],[px(a),py(a),pz(a)]],.017,wood)
  }
  if (v!==1) {
    for (let i=-2;i<=2;i++) {
      const a = i*.168
      rail([[i*w*.067,seat,-d*.31],[px(a),py(a),pz(a)]],.009,wood)
    }
  }
}

function rug({box,add},w,h,d,v,wood,sku) {
  const kentucky = sku==='51340' || sku==='70033'
  const color = ({'502.773.93':0xb08d66,'206.231.25':0xc2602c,'202.035.63':0xe3d3bd,
    51340:0x235543,70033:0xa21425})[sku] ?? [0xe7d5c1,0xc68865,olive,0x97948e][v]
  const accent = sku ? new THREE.Color(color).multiplyScalar(.79) : v===0 ? 0xb3946e : 0xaf7953
  const weave = sku==='502.773.93' ? 'jute' : sku ? 'flat' : v===1 ? 'felt' : 'pile'
  box(0,h*.434,0,w,h*.868,d,h*.39,color,weave)
  if (kentucky) {
    // Cenefa y motivos florales aproximados, sin incorporar fotos del comercio.
    const panel=new THREE.PlaneGeometry(w-.02,d-.02,164,128)
    const p=panel.attributes.position
    const dyes=[color,0xeee0bf,0x82202a,0xc78b5d].map(t=>new THREE.Color(t))
    add(panel,i=>{
      const x=p.getX(i),y=p.getY(i),edge=min(w/2-abs(x),d/2-abs(y))
      const petals=cos(51*x)*cos(51*y)
      if(edge<.035 || edge>.147 && edge<.166) return dyes[2]
      if(edge<.15) return petals>.34 ? dyes[2] : dyes[1]
      if(sku==='51340' && Math.hypot(x,y)<.215+.025*cos(10*Math.atan2(y,x)))
        return petals>0 ? dyes[3] : dyes[2]
      return petals>.64 ? dyes[1] : dyes[0]
    },'flat',0,h*.95,0,-PI/2)
  }
  // Sobrehilado de lana a lo largo de los bordes cortos.
  const edge = new THREE.PlaneGeometry(1,1,180,4)
  const {position,uv} = edge.attributes
  edge.userData.metric = true
  edge.userData.shade = new Float32Array(position.count)
  for(let i=0;i<position.count;i++) {
    const a = position.getX(i), b = position.getY(i)
    const height = h*(.927+.038*cos(184*a+.4)*cos(44*a) - .11*b*b)
    position.setXYZ(i,a*(w-.02),height,-b*.024)
    uv.setXY(i,a*w,b*.024)
    edge.userData.shade[i] = .86+.14*sin(491*a)
  }
  edge.computeVertexNormals()
  for (const i of axis) {
    add(i<0 ? edge.clone() : edge,color,'weave',0,0,i*(d/2-.013))
    // El ribete tejido sigue los bordes y rodea el espacio de la mesa.
    for (const k of sku ? [.018] : [.052,.08]) {
      box(i*(w/2-k),h*.894,0,.009,h*.143,d-.10,.001,accent,'weave')
      box(0,h*.894,i*(d/2-k),w-.10,h*.143,.009,.001,accent,'weave')
    }
  }
}

function storage({box,turned},w,h,d,v,wood,night,item) {
  const sku = item?.url && item.sku
  const base = sku ? h : night ? h-.34 : h-.63, leg = v===1 ? .06 : .115
  if (sku && cabinet({box,turned},w,h,d,sku,wood)) return
  if (sku==='204.989.37') {
    box(0,h-.024,0,w,.048,d,.003,ink)
    box(0,.095,0,w-.055,.026,d-.03,.003,ink)
    for (const i of axis) for (const j of axis)
      box(i*(w/2-.026),(h-.048)/2,j*(d/2-.026),.051,h-.048,.051,.003,ink)
    return
  }
  if (sku==='702.945.13') {
    const tint=0xd7bd9e, thickness=.02
    for (const i of axis) {
      box(0,h/2+i*(h-thickness)/2,0,w,thickness,d,.003,tint)
      box(i*(w-thickness)/2,h/2,0,thickness,h-2*thickness,d,.003,tint)
    }
    box(0,h/2,0,.02,h-2*thickness,d-.012,.003,tint)
    for(const i of axis) {
      const x=i*w/4
      box(x,h/2+.04,-d/2+.004,w/2-.022,h-.12,.008,.002,0xc5a481)
      for(const j of axis) box(x+j*.167,.06,-d/2+.004,.244,.08,.008,.002,0xc5a481)
    }
    return
  }
  if (sku==='604.476.77' || sku==='146410479') {
    const bamboo = sku==='604.476.77'
    const tint = bamboo ? 0xdab07b : 0xb09a86
    for (const i of axis) for (const j of axis)
      box(i*(w-.025)/2,(h-.02)/2,j*(d-.025)/2,.025,h-.02,.025,.004,bamboo ? tint : ink,bamboo ? 'timber' : 'metal')
    box(0,h-.01,0,w,.02,d,.004,tint)
    if(bamboo) box(0,.118,0,w-.05,.02,d-.009,.004,tint)
    else for(const i of axis) box(i*(w-.025)/2,.011,0,.025,.022,d,.003,ink,'metal')
    const y=bamboo ? h-.277 : h-.112
    if (bamboo) box(0,y-.098,0,w-.05,.016,d-.02,.003,tint)
    box(0,y,-.017,w-.051,.172,d-.05,.005,tint)
    box(0,y,d/2-.021,w-.052,.17,.006,.002,bronze,'metal')
    box(0,y,d/2-.009,w-.058,.166,.016,.004,tint)
    if(bamboo) box(0,y+.066,d/2,.047,.02,.009,.003,ink,'matte')
    else for(let j=-8;j<=8;j++) box(j*.018,y,d/2,.011,.161,.006,.003,0xb98f68)
    return
  }
  const top = v===1 ? 0xe4d5c0 : wood
  const count = night ? 1 : v===1 ? 2 : 3
  for (const i of axis) for (const j of axis) {
    turned(i*(w*.5-.043),leg/2,j*(d*.5-.048),.025,.017,leg,v===1 ? bronze : wood)
  }
  box(0,(base+leg)/2,-.013,w-.012,base-leg,d-.032,.009,wood)
  box(0,base-.012,0,w,.026,d,.008,sku ? wood : top,v===1 && !sku ? 'stone' : 'timber')
  const rows = night ? 2 : 1
  const panel = (base-leg-.04)/rows
  for (let i=0; i<count; i++) {
    const x = (i-(count-1)/2)*w/count
    for (let j=0; j<rows; j++) {
      const y = leg+.009+(j+.5)*panel
      box(x,y,d/2-.016,w/count-.012,panel-.007,.025,.006,wood)
      if (v===0 && !night && i!==1) {
        for (let k=-7; k<=7; k++) {
          box(x+k*w/48,y,d/2-.001,.017,panel-.009,.012,.005,wood)
        }
      } else if (!sku || !night) {
        turned(x,y,d/2+.01,.012,.012,.022,brass,'metal',1,PI/2)
      }
    }
  }
  if (sku) return
  if (night) lamp({turned},base)
  else {
    const width = min(w*.89,1.023), height = width*9/16
    const y = h-height
    for (const i of axis) for (const j of axis) {
      box(i*width*.34,(base+y)/2,-.039+j*.053,.016,y-base+.09,.017,.006,ink,'metal',-j*1.11)
    }
    box(0,h-height/2,-.041,width,height,.037,.012,ink,'metal')
    box(0,h-height/2,-.021,width-.018,height-.019,.005,.002,0x1e2527,'screen')
    box(0,y+.004,-.017,.032,.003,.002,.0008,0xab9c8b,'metal')
  }
}

function lamp({turned,add},y) {
  turned(0,y+.009,0,.072,.074,.018,bronze,'metal')
  turned(0,y+.023,0,.067,.071,.012,brass,'metal')
  turned(0,y+.104,0,.009,.011,.201,brass,'metal')
  turned(0,y+.039,0,.015,.025,.022,bronze,'metal')
  turned(0,y+.179,0,.019,.014,.022,brass,'metal')
  if(add) {
    // Pantalla de lino tableada y aro de latón. El borde tiene
    // espesor real y la luz se atenúa en el fondo de cada pliegue.
    const turns=60, rows=8
    const screen=new THREE.CylinderGeometry(.091,.127,.154,turns*4,rows,true)
    const {position:p,uv}=screen.attributes
    const shade=screen.userData.shade=new Float32Array(p.count)
    screen.userData.metric=true
    for(let i=0;i<p.count;i++){
      const t=uv.getY(i)
      const depth=cos(uv.getX(i)*turns*2*PI)
      const scale=1+depth*.023
      p.setXYZ(i,p.getX(i)*scale,p.getY(i),p.getZ(i)*scale)
      uv.setXY(i,.69*uv.getX(i),.16*t)
      shade[i]=(.71+.25*depth)*(1.4+2.6*Math.exp(-((t-.49)**2)/.085))
    }
    screen.computeVertexNormals()
    add(screen,0xf5b55d,'pleat',0,y+.261,0)
    for(const [r,h] of [[.129,.184],[.093,.338]]){
      add(new THREE.TorusGeometry(r,.0026,6,70),brass,'metal',0,y+h,0,PI/2)
    }
    turned(0,y+.335,0,.091,.091,.002,ivory,'light')
    turned(0,y+.184,0,.126,.126,.001,ivory,'light')
    // Una pequeña bandeja vacía junto al pie deja leer su escala.
    const tray=[[0,0],[.036,0],[.036,.002],[.047,.006],[.05,.01],[.049,.012],[.047,.011],[.042,.008],[.03,.003],[0,.003]]
    add(new THREE.LatheGeometry(tray.map(q=>new THREE.Vector2(...q)),28),0xc6ad88,'enamel',.118,y,.097)
  } else {
    turned(0,y+.261,0,.09,.126,.158,linen,'light')
    turned(0,y+.184,0,.126,.126,.006,brass,'metal')
    turned(0,y+.339,0,.09,.09,.005,brass,'metal')
    turned(0,y+.341,0,.087,.087,.003,ivory,'light')
  }
}

// La altura publicada incluye los pies. Se dimensiona el panel a partir
// de su proporción, reservando la diferencia para el soporte en V.
function television({box,rail},w,h,d) {
  const height = min(w*9/16+.01,h-.035), base = h-height
  for (const i of axis) for (const j of axis) {
    const x = i*w*.358
    rail([[x,base+.012,-.022],[x,base*.64,-.018+j*.024],
      [x+i*.025,.007,j*(d/2-.007)]],.007,ink,'metal')
  }
  box(0,base+height*.38,-.042,w*.72,height*.56,.047,.014,ink,'metal')
  box(0,h-height/2,-.012,w,height,.024,.006,ink,'metal')
  box(0,h-height/2,.002,w-.012,height-.016,.005,.002,0x1e2527,'screen')
  box(0,base+.004,.002,.032,.003,.002,.0008,0xab9c8b,'metal')
}

// Serigrafía sobre las placas de los equipos a escala real. Las leyendas
// quedan en la textura de la pieza y siguen el escorzo de cada cámara.
function appliancePanel(name) {
  const controls = name==='Marea' || name==='Lago' || name==='controls'
  const panel = Object.assign(document.createElement('canvas'),{width:512,height:controls?192:96})
  const c = panel.getContext('2d')
  c.fillStyle = controls ? '#111419' : '#969998'
  c.fillRect(0,0,panel.width,panel.height)
  c.textAlign = 'center'
  c.fillStyle = controls ? '#d9e7f3' : '#383c3d'
  if (!controls) {
    c.font = 'bold 62px sans-serif'
    c.fillText(name.toUpperCase(),256,70)
  } else {
    c.font = 'bold 22px sans-serif'
    if (name!=='controls') c.fillText(name.toUpperCase(),79,42)
    c.font = '16px sans-serif'
    c.fillText('Eco   •   Algodón   •   Delicado',264,88)
    for (const [i,label] of ['Temp.','Centrif.','Tiempo','Inicio'].entries()) {
      c.fillText(label,72+i*122,145)
      c.fillRect(40+i*122,163,64,2)
    }
    c.fillStyle = '#8698a4'
    c.font = 'bold 48px monospace'
    c.fillText('1:25',410,52)
  }
  const decal = new THREE.CanvasTexture(panel)
  decal.colorSpace = THREE.SRGBColorSpace
  decal.anisotropy = 4
  return decal
}

function plate(add,name,x,y,z,w,h) {
  const face = new THREE.PlaneGeometry(w,h)
  face.userData.metric = true
  face.userData.repeat = 1
  const uv = face.attributes.uv
  for (let i=0;i<uv.count;i++) uv.setXY(i,uv.getX(i)-x,uv.getY(i)-z)
  add(face,ivory,'panel:'+name,x,y,z)
}

// Las divisiones responden a la familia comercial, independientemente del
// color. Dentro de la envolvente publicada, los frentes son aproximados.
const silverBottom = new Set(['64','69','242','68','856901245'])
const darkFridges = new Set(['145583390','15264','239','856904167','856902496','856900882'])
function fridge({box,turned,rail,add},w,h,d,v,wood,sku) {
  const altusSilver = sku==='856904421'
  const altus = altusSilver || sku==='856904418' || sku==='856904420'
  const single = sku==='15273' || sku==='15264'
  const multidoor = sku==='856900684' || sku==='242'
  const dark = darkFridges.has(sku)
  const inox = dark ? 0x343538 : altusSilver ? 0xb8b7b4 : altus ? 0x39393a : [0xc5c4bf,0x585957,ivory,0xc1bebb][v]
  const finish = dark || (altus && !altusSilver) ? 'graphite' : v===2 ? 'enamel' : 'steel'
  const split = altus ? h*(sku==='856904418' ? .673 : .633) : (v===1 || silverBottom.has(sku)) ? h*.31 : h*.693
  const front = d/2-.046
  box(0,.035,-.035,w-.044,.07,d-.093,.015,ink,'metal')
  box(0,h/2+.025,-.047,w,h-.05,d-.094,.019,inox,finish)
  for (let i=-9; i<=9; i++) box(i*.026,.038,front-.041,.013,.035,.005,.002,0x514f49,'metal')
  box(0,h/2+.031,front-.05,w-.018,h-.075,.009,.004,ink,'metal')
  const plinth = altus ? .018 : .068
  const fronts = single ? [[plinth,h]] : multidoor ?
    sku==='242' ? [[plinth,h*.41-.006],[h*.41+.006,h*.56-.006],[h*.56+.006,h]] :
    [[plinth,h*.29-.009],[h*.29+.009,h*.5-.009],[h*.5+.009,h]] :
    [[plinth,split-.009],[split+.009,h]]
  for (const [lo,hi] of fronts) {
    const y = (lo+hi)/2
    // La chapa estampada de la puerta tiene una flecha de cuatro milímetros.
    // El normal curvo desplaza el brillo respecto del canto en cada giro.
    const door = rounded(w-.008,hi-lo,.05,.009,false)
    const {position,normal} = door.attributes
    const n = new THREE.Vector3()
    for (let i=0;i<position.count;i++) {
      const z = position.getZ(i)
      if (z<=0) continue
      const x = position.getX(i)/(w*.5)
      position.setZ(i,z+.004*(1-x*x))
      n.fromBufferAttribute(normal,i)
      n.x += x*.016/w
      n.normalize()
      normal.setXYZ(i,n.x,n.y,n.z)
    }
    if (altus) {
      // Chapa ligeramente cepillada hacia los bordes de la embutición.
      door.userData.shade=Float32Array.from({length:position.count},(_,i)=>{
        const u=position.getX(i)/w, v=(y+position.getY(i))/h
        return .68+.68*v+.39*u-.45*u*u
      })
    }
    add(door,inox,finish,0,y,front-.025)
    box(0,y,front-.053,w-.021,hi-lo-.016,.012,.005,0x332f2a,'metal')
    box(0,lo+.004,front-.013,w-.03,.003,.013,.001,0x888680,'polish')
    if (altus) continue
    if (sku && !single && !multidoor) {
      box(0,lo===plinth ? hi-.009 : lo+.009,front+.003,w-.017,.015,.008,.002,ink,'matte')
    } else if (multidoor) {
      box(0,hi===h ? lo+.013 : hi-.013,front,w-.029,.019,.009,.004,ink,'metal')
    } else if (v===1 && !single) {
      box(-w*.22,lo===.068 ? hi-.014 : lo+.014,front,w*.48,.018,.008,.004,ink,'metal')
    } else {
      const cy = single ? h*.54 : lo===.068 ? hi-.244 : lo+.182
      const x = (sku==='15264' ? 1 : -1)*w*.433, reach = single ? sku==='15273' ? .161 : .256 : lo===.068 ? .195 : .137
      rail([[x,cy-reach,front+.013],[x,cy-reach+.012,front+.032],[x,cy,front+.036],
        [x,cy+reach-.012,front+.032],[x,cy+reach,front+.013]],.011,0xe4e2db,'polish')
      for (const j of axis) {
        box(x,cy+j*reach,front+.006,.021,.022,.022,.005,0x99958c,'metal')
        box(x,cy+j*reach,front+.002,.028,.031,.004,.001,ink,'metal')
      }
    }
  }
  if (altus) {
    // El congelador Altus va arriba. El tirador corre de lado a lado
    // en ambas puertas y el dispensador solo equipa al modelo 1300INW.
    const dark=0x16171a
    box(0,split-.014,front+.004,w-.006,.032,.012,.004,dark,'graphite')
    box(0,split+.041,front+.004,w-.006,.066,.009,.003,0x29282a,'metal')
    box(.299*w,split+.04,front+.01,.393*w,.058,.006,.003,0x515153,'graphite')
    box(.299*w,split+.013,front+.013,.391*w,.003,.002,.001,0xb59772,'polish')
    box(0,h-.139,front+.005,.066,.006,.004,.001,0xe3e2dd,'polish')
    turned(0,h-.122,front+.005,.01,.01,.003,0xc6c5c1,'polish',1,PI/2)
    box(w*.441,h+.002,front-.063,.046,.009,.026,.002,ink,'metal')
    if(sku==='856904420'){
      const y=h*.424
      box(0,y,front+.009,.166,.233,.012,.006,dark,'graphite')
      box(0,y,front+.016,.144,.212,.005,.002,0x0f1115,'graphite')
      for(const i of axis)box(i*.076,y,front+.023,.009,.222,.019,.003,0x33373a,'metal')
      box(0,y+.091,front+.026,.151,.032,.024,.006,dark,'metal')
      box(0,y+.024,front+.025,.042,.095,.008,.004,0x69696b,'polish')
      turned(0,y+.07,front+.031,.012,.009,.022,0x1a1a1b,'metal')
      box(0,y-.102,front+.027,.154,.014,.024,.003,0x1a1c1e,'metal')
    }
  } else if (sku==='68') {
    // Dispensador integrado en la puerta principal del MDRB380FGE50.
    const y=h*.61
    box(0,y,front+.004,.17,.217,.015,.007,ink,'metal')
    box(0,y,front+.012,.146,.189,.006,.002,0x16181a,'graphite')
    turned(0,y+.072,front+.018,.01,.01,.027,ink,'metal')
    box(0,y-.091,front+.019,.15,.011,.024,.004,0x414448,'metal')
  } else if (['69','242','856900684'].includes(sku)) {
    box(sku==='856900684' ? w*.236 : 0,h*.867,front+.006,.058,.208,.008,.003,ink,'glass')
    if(sku==='856900684') box(0,h*.751,front+.005,.009,h*.497,.008,.002,ink,'metal')
  } else if (v===1 && (!dark || single)) {
    box(0,h*.726,front+.005,.09,.239,.008,.004,ink,'glass')
    for (const i of axis) turned(i*.014,h*.75,front+.01,.003,.003,.002,ivory,'light',1,PI/2)
  }
  if (!sku) {
    box(w*.29,h-.081,front+.003,.099,.02,.004,.002,0xccccce,'polish')
    plate(add,['Austral','Laja','Hielo'][v],w*.29,h-.081,front+.0053,.097,.018)
  }
}

function washer({box,turned,add},w,h,d,v,wood,sku) {
  const electrolux=['856904276','856904274','856904273','856904275'].includes(sku)
  const midea=['201','151','153','116','117','159'].includes(sku)
  const blackDoor=electrolux || midea || sku==='154880370' || sku==='153854635' || sku==='856900045'
  const shell = v===1 ? electrolux ? 0x323236 : sku==='153854635' ? 0x868689 : 0x525255 : 0xf8f8f5
  const panel = electrolux || sku==='201' || sku==='153' ? ink : shell
  const paint = v===0 ? 'enamel' : 'graphite'
  const front = d*.5-.06
  for (const i of axis) for (const j of axis) {
    turned(i*(w*.5-.06),.014,j*(d*.5-.09),.034,.035,.028,ink,'metal')
  }
  box(0,h*.486,-.03,w,h-.068,d-.06,.018,shell,paint)
  box(0,.064,front,w-.046,.002,.002,.0008,0x74726c,'metal')
  box(0,h-.021,-.025,w,.041,d-.05,.008,panel,paint)
  box(0,h-.098,front,w-.007,.106,.018,.007,panel,paint)
  box(-w*.318,h-.098,front+.009,w*.323,.084,.009,.004,panel,paint)
  box(-w*.322,h-.11,front+.014,w*.254,.022,.006,.003,0x292827,'metal')
  box(-w*.322,h-.106,front+.017,w*.251,.011,.004,.002,0xb1b4b5,'polish')
  box(w*.281,h-.098,front+.009,w*.352,.081,.009,.004,ink,'glass')
  plate(add,sku ? 'controls' : v ? 'Lago':'Marea',w*.281,h-.098,front+.0137,.202,.074)
  const disk = (y,z,r,thick,color,type='metal') => turned(0,y,front+z,r,r,thick,color,type,1,PI/2)
  if (!electrolux) {
    disk(h-.098,.014,.042,.018,ink)
    disk(h-.098,.028,.038,.022,0xbcbdbd,'polish')
    disk(h-.098,.041,.035,.005,0xa9aaaa)
    box(0,h-.074,front+.044,.003,.016,.002,.0007,ink,'metal')
    for(let j=-5; j<=5; j++) {
      const a = j*.418
      turned(.048*sin(a),h-.098+.048*cos(a),front+.011,.0018,.0018,.002,ink,'metal',1,PI/2)
    }
  } else {
    for(const i of [-2,-1,0,1,2]) turned(i*.019,h-.098,front+.012,.002,.002,.002,ivory,'matte',1,PI/2)
  }
  // El perfil pulido del aro y el vidrio curvado reflejan el ventanal.
  const door = h*(blackDoor ? .502 : .462)
  const outline = [[.19,.042],[.2,.048],[.207,.056],[.214,.058],
    [.22,.056],[.225,.05],[.227,.046],[.229,.038],[.229,.021],[.224,.013]]
  const rim = new THREE.LatheGeometry(outline.toReversed().map(p=>new THREE.Vector2(...p)),78)
  add(rim,blackDoor ? 0x17171a : sku ? shell : 0xdfdeda,blackDoor ? 'glass' : sku ? paint : 'polish',0,door,front,PI/2)
  if(blackDoor) disk(door,.009,electrolux ? .266 : .25,.018,0x111216,'glass')
  disk(door,.005,.221,.009,0x222124)
  // El tambor y la junta son visibles tras el vidrio ahumado. La diferencia
  // de profundidad da paralaje entre los aros al acercarse oblicuamente.
  const section = [[.001,.011],[.078,.011],[.095,.012],[.108,.018],
    [.124,.026],[.136,.027],[.142,.018],[.161,.012],[.167,.027],[.179,.034],[.214,.041]]
  const drum = new THREE.LatheGeometry(section.toReversed().map(p=>new THREE.Vector2(...p)),80)
  add(drum,0x606367,'metal',0,door,front,PI/2)
  for (const radius of [.095,.136,.162])
    add(new THREE.TorusGeometry(radius,.0035,6,72),0x66686b,'polish',0,door,front+.024)
  for (let i=0;i<48;i++) {
    const a = i*PI/24
    turned(.119*sin(a),door+.119*cos(a),front+.026,.0026,.0026,.002,ink,'metal',1,PI/2)
  }
  add(new THREE.TorusGeometry(.188,.012,12,72),0x323132,'metal',0,door,front+.046)
  add(new THREE.TorusGeometry(.173,.003,8,72),0x787573,'polish',0,door,front+.05)
  const glass = new THREE.SphereGeometry(.173,64,32,0,PI).scale(1,1,.096)
  add(glass,0x1b242a,'smoke',0,door,front+.0435)
  box(.191,door,front+.055,.024,.078,.011,.004,0x3f3f3e,'metal')
  turned(w*.35,.103,front,.046,.047,.006,ink,'metal',1,PI/2)
  turned(w*.35,.103,front+.003,.044,.045,.006,shell,'metal',1,PI/2)
}

function desk(m,w,h,d,v,wood,sku) {
  if(sku) return writingDesk(m,w,h,d,sku,wood)
  const {box}=m
  box(0,h-.021,0,w,.042,d,.014,wood)
  for (const i of axis) {
    const x = i*(w/2-.065)
    for (const j of axis) box(x,(h-.04)/2,j*(d/2-.061),.047,h-.04,.043,.011,v ? ink : wood,v ? 'metal' : 'timber')
    box(x,.16,0,.029,.036,d-.117,.008,v ? ink : wood,v ? 'metal' : 'timber')
  }
  box(0,h-.103,-d*.43,w-.152,.147,.029,.008,wood)
  box(0,h-.076,0,w-.206,.069,d-.047,.008,wood)
  box(0,h-.074,d/2-.017,.159,.013,.024,.005,brass,'metal')
}

function office({box,turned},w,h,d,v) {
  const fabric = v ? walnut : sand
  for (let i=0;i<5;i++) {
    const a=i*PI*.4
    const x=w*.41*sin(a), z=d*.41*cos(a)
    turned(x,.029,z,.028,.028,.034,ink,'metal',1,PI/2)
    box(x/2,.071,z/2,.027,.032,d*.418,.011,ink,'metal',.153,a)
  }
  turned(0,.242,0,.029,.036,.335,ink,'metal')
  box(0,.404,.012,w*.891,.053,d*.81,.023,ink,'metal')
  box(0,.452,.012,w,.089,d*.801,.044,fabric,'weave')
  box(0,.59,-d*.402,.073,.347,.043,.019,ink,'metal',-.095)
  box(0,(h+.494)/2,-d*.36,w*.944,h-.494,.088,.044,fabric,'weave',-.15)
}

// Acabados de los tableros de las nuevas referencias. Se conserva la veta
// física compartida y el color cambia por vértice, sin nuevos materiales.
const boardTones = {
  '401.042.94':ink, '405.637.76':0xe3c59d, '306.378.34':0xe0bd93,
  '206.314.13':0xc6a57d,'606.314.11':0x513322,146557308:0xc4996b,
  4512:0x6f5040,2924:0x593727,2009302:0xbe955e,2009306:0x724528,
  96207:0x936543,2008181:0xe1bd83,2008116:0xc7965c,2829:0xa77847,
  65941:ivory,65944:ivory,65937:0x89613e,65936:0x94603e,2008182:ivory,
  2009253:0xc29769,2009257:0xc29769,2008186:0x7f5946,
  49642:0xf1e9dd,49643:0xb45e40,49628:ivory,50846:0xf3eee6,3945:0xa3764d,
  96208:0x975637,96210:0x995639,96209:0x995639,3951:0x484442,3944:0x98b8a6,
  123429:0x404341,123428:0xc48d51,2899:0xba7645,2900:0x434443,2926:0x564944,
  2913:0x573827,2912:0x434443,555222219:0xc29769,
  121003243:ink,121003175:ivory,121002044:ivory,121002042:ivory,
}
export function furniture(item,textiles) {
  const m = workshop(), v = item.variant ?? 0
  const w = item.width/100, h = item.height/100, d = item.depth/100
  const sku = item.url ? item.sku : null
  const wood = boardTones[sku] ?? [oak,walnut,ash,oak][v]
  const models = {sofa,bed,chair,rug,fridge,washer,desk,office:sku ? chair : office,tv:television}
  if (item.kind==='coffee' || item.kind==='dining') table(m,w,h,d,v,wood,item.kind==='coffee',item)
  else if (item.kind==='night' || item.kind==='console') storage(m,w,h,d,v,wood,item.kind==='night',item)
  else models[item.kind](m,w,h,d,v,wood,sku,textiles)
  return m.finish(w,h,d,['rug','tv'].includes(item.kind) ? null : item)
}

// Las dimensiones comerciales son las del modelo principal. Agregar la
// decoración de la escena después del escalado evita deformar cada SKU.
export function furnished(item,tv,style) {
  // En las nuevas colecciones los tonos solo cambian en la ambientación.
  // La tapicería, la madera y los colores del producto dependen de su SKU.
  const textiles = item.url && accentPalette(style,item.kind) || undefined
  const group = furniture(item,textiles)
  group.userData.kind=item.kind
  if (!item.url) return group
  if (item.kind==='console' && tv) {
    const screen = furniture(tv)
    screen.name = tv.sku
    screen.userData.kind = 'tv'
    screen.position.y = item.height/100
    group.add(screen)
  }
  if (item.kind==='night' || item.kind==='bed') {
    const decor = workshop()
    if (item.kind==='night') {
      lamp(decor,0)
      if (item.sku==='604.476.77') {
        // Dos libros en la repisa abierta. Se retiran con la ambientación.
        let level=.128-item.height/100
        for(const [width,depth,color,h,x,angle] of [[.224,.175,olive,.037,-.024,-.073],[.203,.157,bronze,.025,-.032,.062]]) {
          const {box}=decor
          box(x,level+h/2,.032,width-.005,h-.004,depth-.005,0.0012,0xe4d5b4,'matte',0,angle)
          for(const edge of [level+.001,level+h-.001])
            box(x,edge,.032,width,.002,depth,.0005,color,'matte',0,angle)
          box(x+.5*depth*sin(angle),level+h*.5,.032+.5*depth*cos(angle),width,h,.005,.002,color,'matte',0,angle)
          level+=h
        }
      }
    }
    else bedLinen(decor,item.width/100+.134,item.depth/100+.052,0,textiles)
    const detail = decor.finish()
    detail.position.y = item.height/100-(item.kind==='bed' ? .53 : 0)
    group.add(detail)
  }
  return group
}

// Acabados compartidos entre la malla recién llegada y las otras piezas
// del mismo visor. Las imágenes del mobiliario se conservan en la ventana.
export function finishSurface(name,sku,pixels) {
  return name==='contact' ? contactMaterial(sku,pixels) : surface(name,pixels)
}
