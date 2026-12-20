import { footprint } from './contact.js'
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeStatic } from './mesh-runtime.js'

// RoundedBoxGeometry expande los triángulos de BoxGeometry antes de redondear
// sus aristas. Recuperamos los índices por cara, sin soldar costuras de normales
// o de textura ni redondear las coordenadas para comparar vértices.
const panels = new Map()
export function roundedPanel(w,h,d,segments,radius) {
  if (!panels.has(segments)) {
    const n=segments*2+1
    const {index,attributes}=new T.BoxGeometry(1,1,1,n,n,n)
    const source=new Uint32Array(attributes.position.count)
    for(let i=0;i<index.count;i++)source[index.getX(i)]=i
    panels.set(segments,{index,source})
  }
  const {index,source}=panels.get(segments)
  const box=new RoundedBoxGeometry(w,h,d,segments,radius)
  const compact=new T.BufferGeometry().setIndex(index)
  for (const [name,attr] of Object.entries(box.attributes)) {
    const data=new T.BufferAttribute(new Float32Array(source.length*attr.itemSize),attr.itemSize)
    for(let i=0;i<source.length;i++)data.copyAt(i,attr,source[i])
    compact.setAttribute(name,data)
  }
  return compact
}

// El olivo comparte modelado en la unidad piloto y en planos importados.
export function oliveTree({ base, mesh, round, material, paint, random }) {
  const { PI, sin, cos } = Math
  const tau = PI * 2
  const umber = material(0x58432d)
  const coal = material(0x2c2925, { roughness: .54 })
  const surface = paint(512, 512, (c, w, h) => {
    c.fillStyle = '#faf7ef'
    c.fillRect(0, 0, w, h)
    for (let i = 0; i < 34000; i++) {
      c.fillStyle = i % 12 ? '#8a704142' : '#4b3220bd'
      const size = i%83 ? 1 : 2.3
      c.fillRect(random() * w, random() * h, size*(1 + random()), size*(.7 + random()))
    }
  })
  const pale = material(0xdbcbb8, { map: surface, bumpMap: surface, bumpScale: .0025 })
  function vessel(group, mat, x, y, z, scale, points) {
    const section = points.map(([r, h]) => new T.Vector2(scale * r, scale * h))
    const geometry=new T.LatheGeometry(section,54)
    mesh(group,geometry,mat,x,y,z)
    return geometry
  }
  // Cuatro ramas desde una horquilla común. Las puntas se
  // abren hacia la ventana, sin entrar en el espacio amoblable ni en el muro.
  const treeX = 3.335, treeZ = -.547
  const geometry=vessel(base, pale, treeX, 0, treeZ, 1.09, [
    [.008,0],[.109,0],[.12,.007],[.13,.015],[.157,.045],[.185,.093],[.202,.15],
    [.211,.205],[.215,.245],[.212,.293],[.197,.337],[.177,.371],[.16,.387],
    [.158,.394],[.16,.403],[.156,.409],[.14,.409],[.138,.406],[.14,.388],[.168,.357],[.17,.33],
  ])
  const support=footprint(.48,.48,'olive',[{geometry}])
  mesh(base,support.geometry.rotateX(-PI/2),support.material,treeX,.002,treeZ,false)
  round(base, umber, treeX, .38, treeZ, .183, .035)
  for(let i=0;i<69;i++) {
    const angle = i*2.4
    const r=.156*Math.sqrt(i/69)
    const pebble = new T.IcosahedronGeometry(.005+random()*.012)
    mesh(base, pebble, i%4===1?coal:umber, treeX+r*cos(angle),.396,treeZ+r*sin(angle))
  }
  const greens = [0x485026,0x666a39,0x7d793b,0x888347,0x53572d,0x6c6d3d]
  const foliage = material(0xffffff, {
    vertexColors: true, side: T.DoubleSide, roughness: .62, emissive: 0x281e0c, emissiveIntensity: .26,
  })
  // El limbo es delgado. La luz del ventanal atraviesa el envés y
  // revela los brotes a contraluz en vez de dejar siluetas negras.
  foliage.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      vec3 windowRay = mat3(viewMatrix)*normalize(vec3(-.48,.26,1.));
      float through = max(0.,-dot(normal,windowRay));
      float edge = 1.-abs(dot(normal,normalize(vViewPosition)));
      outgoingLight += diffuseColor.rgb*vec3(1.21,1.,.61)*(.42*through+.18*edge+.061);
      #include <opaque_fragment>
    `)
  }
  const leaves = [], colors = []
  function leaf(origin, azimuth, tilt, length) {
    const along = new T.Vector3(cos(azimuth)*cos(tilt), sin(tilt), sin(azimuth)*cos(tilt))
    const side = new T.Vector3(-sin(azimuth), random()*1.4-.7, cos(azimuth))
    const color = new T.Color(greens[Math.floor(random()*greens.length)])
    const bend = .14 + random()*.17
    const row = (f) => {
      const spine = origin.clone().addScaledVector(along, length*f)
      spine.y -= length*f*f*bend
      const half = f===1 ? 0 : sin(PI * f) ** .86 * length * .145
      return [-1, 0, 1].map(a => {
        const v = spine.clone().addScaledVector(side, a * half)
        v.y += Math.abs(a) * half * .29
        return v
      })
    }
    let prev = row(0)
    for (let i=1; i<=3; i++) {
      const next = row(i/3)
      // Una sola cara por lado en los dos extremos del limbo.
      for (let side=0; side<2; side++) {
        const shade = (side ? 1.29 : .85) * (.60 + i * .2)
        const emit = (v) => {
          leaves.push(v.x, v.y, v.z)
          colors.push(color.r * shade, color.g * shade, color.b * shade)
        }
        if (i<3) {
          emit(prev[side])
          emit(next[side])
          emit(next[side+1])
        }
        if (i>1) {
          emit(prev[side])
          emit(next[side+1])
          emit(prev[side+1])
        }
      }
      prev = next
    }
  }
  const fibers = paint(256,512,(c,w,h)=>{
    c.fillStyle='#837460'
    c.fillRect(0,0,w,h)
    // Las hendiduras de la corteza crecen en el sentido de la fibra.
    const tones = ['#c6b79a93','#e5d2ae87','#3c3123a6','#352519ca','#8c7f6c96']
    for (let i=0; i<4700; i++) {
      const x = random()*w, y = random()*h
      c.strokeStyle = tones[i%tones.length]
      c.lineWidth = .8+random()*3
      c.beginPath()
      c.moveTo(x,y)
      c.lineTo(x+random()*7-3,y+random()*43+3)
      c.stroke()
    }
    for(let i=0;i<19000;i++) {
      c.fillStyle=tones[i%tones.length]
      c.fillRect(random()*w,random()*h,1+random()*2,1+random()*6)
    }
  })
  const bark = material(0xd4cfbe,{map:fibers,bumpMap:fibers,bumpScale:.0024,roughness:.91})
  function branch(curve,radius,sections,segments) {
    const wood = new T.TubeGeometry(curve,sections,radius,segments)
    const {position,uv} = wood.attributes
    const p = new T.Vector3()
    for(let j=0;j<position.count;j++) {
      const v=uv.getX(j)
      const angle=uv.getY(j)*tau
      p.fromBufferAttribute(position,j)
      const groove = .14*sin(5*angle+v*6) + .11*sin(7*angle-v*10) + .08*sin(3*angle+v*38)
      p.lerp(curve.getPointAt(v), 1-(1-.79*v)*(1+groove))
      position.setXYZ(j,p.x,p.y,p.z)
      uv.setXY(j,uv.getY(j),v)
    }
    wood.computeVertexNormals()
    mesh(base,wood,bark,0,0,0)
  }
  const fork = new T.Vector3(treeX-.004,.695,treeZ+.003)
  branch(new T.CatmullRomCurve3([
    new T.Vector3(treeX,.376,treeZ), new T.Vector3(treeX+.004,.476,treeZ-.003),
    new T.Vector3(treeX+.003,.566,treeZ+.004), new T.Vector3(treeX-.014,.61,treeZ-.002),
    fork,new T.Vector3(treeX,.782,treeZ+.049),
  ]),.037,27,28)
  const axes = [[.088,-.175,1.771],[-.025,.12,1.669],[-.162,.036,1.635],[.222,.317,1.32]]
  for(const [dx,dz,height] of axes) {
    const stem = new T.CatmullRomCurve3([
      fork, new T.Vector3(treeX+dx*.36,.79+dx*.21,treeZ+dz*.16),
      new T.Vector3(treeX+dx*.67,.946-.28*dx,treeZ+dz*.48),
      new T.Vector3(treeX+dx*.55,1.105+dx*.32,treeZ+dz*.6+dx*.15),
      new T.Vector3(treeX+dx,height,treeZ+dz),
    ])
    branch(stem,.014,25,16)
    for (let i=0; i<8; i++) {
      const start = stem.getPointAt(.103+i*.122)
      const a = 2.37*i+dz*8
      const r = .19 + random()*.22
      const rise = .025+random()*.29+i*.01
      const elbow = start.clone().add(new T.Vector3(cos(a-.44)*r*.21,rise*.55,sin(a)*r*.51))
      const tip = start.clone().add(new T.Vector3(cos(a)*r*.50,rise,sin(a)*r))
      tip.x = Math.min(tip.x,3.568)
      tip.z = T.MathUtils.clamp(tip.z,-1.10,-.067)
      if (i === 1 && dz > .3) {
        elbow.set(3.501,.874,-.268)
        tip.set(3.603,.96,-.081)
      }
      if (i === 0 && dz > .3) {
        elbow.set(3.481,.826,-.331)
        tip.set(3.594,.857,-.111)
      }
      const shoot = new T.CatmullRomCurve3([start,elbow,tip])
      branch(shoot,.006,8,5)
      // Las hojas se alternan a lo largo de cada brote y crecen más cortas
      // en el extremo. Dos caras con ángulos distintos dibujan la nervadura.
      for(let j=0; j<7; j++) {
        const root = shoot.getPointAt(.26+.122*j)
        const az = a+(1.17+random()*.31)*(j%2?-1:1)
        const end = root.clone().add(new T.Vector3(cos(az)*.104,.042+random()*.112,sin(az)*.151))
        end.x = Math.min(end.x,3.673)
        if (end.y < 1.08) end.z = Math.min(end.z,-.106)
        const twig = new T.LineCurve3(root, end)
        mesh(base,new T.TubeGeometry(twig,1,.00136,4),umber,0,0,0)
        for(let k=0; k<11; k++) {
          const length = (.055+random()*.047)*(1-.025*k)
          leaf(twig.getPoint(.115+k*.088), az + (k%2?-1:1)*(1.1+random()*.65),
            -.14 + random()*1.52, length)
        }
        leaf(end,az,.62,.064)
      }
    }
  }
  const branches = new T.BufferGeometry()
  branches.setAttribute('position', new T.Float32BufferAttribute(leaves,3))
  branches.setAttribute('color', new T.Float32BufferAttribute(colors,3))
  branches.computeVertexNormals()
  mesh(base, branches, foliage, 0,0,0)
  return {treeX,treeZ,vessel,surface,pale,coal}
}

// Ambientación fija de la unidad modelo. Las piezas comprables se crean por
// separado en objects.js. Estos elementos siguen visibles al vaciar la unidad.
export function dressHome(options) {
  const { east, kitchen, ceiling, mesh, round, box, pipe, material }=options
  const { PI, sin, cos } = Math
  const tau = PI * 2
  const {vessel,surface,pale,coal}=oliveTree(options)
  const brass = material(0xc69f49, { metalness: .79, roughness: .38 })
  const clay = material(0xab5232, { map: surface, bumpMap: surface, bumpScale: .00033 })
  const celadon = material(0x939885, { roughness: .29, map:surface, bumpMap:surface, bumpScale:.00047 })
  // Cerámica del nicho. Pie, torno y labios se construyen en una sola sección.
  const vase = [[0,0],[.32,0],[.34,.09],[.39,.14],[.46,.33],[.47,.48],[.41,.63],
    [.27,.75],[.175,.8],[.156,.92],[.163,.98],[.146,1],[.126,.99],[.117,.82]]
  const plate = [[0,0],[.41,0],[.43,.03],[.74,.09],[.94,.245],[1,.4],[.96,.42],[.84,.28],[.63,.16],[0,.08]]
  for (let i=0; i<3; i++) {
    vessel(kitchen, pale, 3.2, 1.997+i*.027, -2.451, .125, plate)
    vessel(kitchen, celadon, 3.534, 2.221+i*.024, -2.51, .102, plate)
  }
  vessel(kitchen, clay, 3.522, 1.997, -2.453, .183, vase)
  vessel(kitchen, pale, 3.65, 1.997, -2.432, .112, vase)
  vessel(kitchen, coal, 3.168, 2.221, -2.513, .158, vase)
  vessel(kitchen, celadon, .513, .924, -2.525, .268, vase)
  vessel(kitchen, pale, .698, .924, -2.465, .143, vase)
  // El paño vuelve por detrás del tirador. Quedan libres los anclajes
  // y el tejido se ensancha al soltar la tensión del pliegue superior.
  const teaTowel=new T.PlaneGeometry(1,1,52,36)
  const {position,uv}=teaTowel.attributes
  const threads=[]
  const bands=[0xcabb9e,0x977658,0x655d46]
  for(let i=0;i<position.count;i++){
    const u=uv.getX(i),v=uv.getY(i)
    const back=v>.78, fold=v>.72 && !back
    const hang=back ? (v-.78)/.22 : Math.max(0,1-v/.72)
    const a=fold ? (v-.72)*PI/.06 : back ? PI : 0
    const t=sin(22*u-2.4*hang)+.52*cos(39*u+hang)
    const y=fold ? .009*sin(a) : -(back ? .187 : .294)*hang+.008*hang*t
    position.setXYZ(i,(u-.5)*(.127+.069*hang)+.013*hang,y,
      .01*cos(a)+hang*(.007+.011*t)+.0015*sin(40*u))
    uv.setXY(i,.14*u,.42*v)
    const j=Math.min(i%53,52-i%53)
    const tint=new T.Color(bands[[3,6,7].includes(j)?2:j===10?1:0])
    tint.multiplyScalar((.795+.087*t)*(1-.19*hang+.09*cos(31*u+v*5)))
    threads.push(tint.r,tint.g,tint.b)
  }
  teaTowel.setAttribute('color',new T.Float32BufferAttribute(threads,3))
  teaTowel.computeVertexNormals()
  mesh(kitchen,teaTowel,material(0xffffff,{vertexColors:true,side:T.DoubleSide,
    map:surface,bumpMap:surface,bumpScale:.00084,roughness:.91}),1.13,.788,-2.113)
  // Un perfil de madera curva y costillas de ratán sobre la mesa.
  const x = 1.78, z = -.88
  const bulb = material(0xfff4d7, {emissive:0xffc077, emissiveIntensity: 2.3})
  round(ceiling, coal, x, 2.558,z,.082,.066)
  round(ceiling, coal, x, 2.265,z,.006,.564)
  round(ceiling, brass, x, 2.023,z,.046,.104)
  mesh(ceiling, new T.SphereGeometry(.098,32,16), bulb, x,1.84,z,false)
  const reed = material(0x936748, { map: surface, bumpMap: surface, bumpScale: .0007 })
  const shade = material(0xc29a6c, {map:surface, emissive:0xe9b775, emissiveIntensity:.47, side:T.DoubleSide})
  const path = [[.05,2.017],[.14,2.004],[.208,1.98],[.25,1.941],[.28,1.886],[.29,1.809],[.277,1.743]]
  vessel(ceiling,shade,x,0,z,1,path.toReversed())
  for (let j=0; j<78; j++) {
    const a = tau*j/78
    pipe(ceiling,reed,path.map(([r,y])=>[x+r*cos(a),y,z+r*sin(a)]),.0033)
  }
  for (const [r,y] of [path[0],path[3],path.at(-1)])
    mesh(ceiling, new T.TorusGeometry(r,.0055,7,72),reed,x,y,z).rotation.x = PI/2
  for (let j=1; j<14; j++) {
    const t = j/14
    const section = path.length-1
    const i = Math.floor(section*t)
    const [r,h] = path[i].map((v,k)=>T.MathUtils.lerp(v,path[i+1][k],section*t-i))
    mesh(ceiling,new T.TorusGeometry(r+.0012,.001,4,64),reed,x,h,z).rotation.x=PI/2
  }
  // Aplique fijo de latón y vidrio opal en el extremo del estar.
  round(east, brass, 3.784,1.365,2.288,.071,.028).rotation.z=PI/2
  box(east,brass,3.708,1.365,2.288,.144,.016,.012,.003)
  box(east,brass,3.645,1.408,2.288,.016,.094,.016,.003)
  round(east,brass,3.645,1.438,2.288,.024,.022)
  round(east,brass,3.645,1.445,2.288,.034,.007)
  for (const z of [2.236,2.34]) round(east,coal,3.768,1.365,z,.003,.002).rotation.z=PI/2
  const opal = material(0xe4cc99, {emissive:0xffcb52, emissiveIntensity:1.7, roughness:.24})
  mesh(east,new T.SphereGeometry(.091,36,20),opal,3.645,1.532,2.288)
}

// Ambientación sobre las cubiertas. Es un grupo independiente de la geometría
// comercial. No cambia cotas ni entra en los despachos de los proveedores.
export function tabletop(dining) {
  const { PI, sin, cos } = Math
  const group = new T.Group()
  const bodies = []
  function add(geometry, color, x, y, z, angle = 0) {
    const tint = new T.Color(color)
    const position = geometry.getAttribute('position')
    const values = new Float32Array(position.count * 3)
    for (let i=0; i<position.count; i++) {
      const scale = (.78 + .22 * geometry.attributes.normal.getY(i)) * (geometry.attributes.tint?.getX(i) ?? 1)
      values[3*i]=tint.r*scale
      values[3*i+1]=tint.g*scale
      values[3*i+2]=tint.b*scale
    }
    geometry.deleteAttribute('tint')
    geometry.setAttribute('color',new T.BufferAttribute(values,3))
    geometry.rotateY(angle).translate(x,y,z)
    bodies.push(geometry)
  }
  function pottery(points, color, x, y, z) {
    // Surcos del torno y pequeñas variaciones en el esmalte.
    const section=[]
    for(let j=1;j<points.length;j++){
      const [a,b]=points[j-1], [r,h]=points[j]
      const count=Math.max(1,Math.ceil(Math.abs(h-b)/.0029))
      for(let k=0;k<count;k++){
        const height=b+(h-b)*k/count
        const ripple=.00022*sin(692*height)+.000056*cos(1491*height)
        section.push(new T.Vector2(a+(r-a)*k/count+ripple,height))
      }
    }
    section.push(new T.Vector2(...points.at(-1)))
    const body=new T.LatheGeometry(section,80)
    const pos=body.attributes.position
    const tint=Float32Array.from({length:pos.count},(_,i)=>{
      const h=pos.getY(i)
      return (.97+.017*cos(h*601)+.003*cos(i*346.1))*(1-.48*Math.exp(-h*120))
    })
    body.setAttribute('tint',new T.Float32BufferAttribute(tint,1))
    add(body,color,x,y,z)
  }
  if (dining) {
    pottery([[0,0],[.052,0],[.053,.005],[.065,.009],[.078,.023],[.088,.041],[.093,.069],
      [.092,.095],[.087,.116],[.078,.135],[.068,.149],[.049,.163],[.035,.17],
      [.03,.177],[.028,.184],[.028,.207],[.029,.21],[.025,.212],[.02,.209],[.019,.16]],
      0xb69f7c,0,0,0)
    for (const y of [.192,.20,.204]) {
      add(new T.TorusGeometry(.028,.001,5,36).rotateX(Math.PI/2),0xa59174,0,y,0)
    }
    // Taza de gres, plato y café. Todo queda agrupado con la mesa
    // para que no sobrevivan adornos al cambiar o quitar el comedor.
    const x=-.196, z=.134, glaze=0x526455
    pottery([[0,0],[.047,0],[.048,.003],[.075,.008],[.081,.015],[.079,.017],
      [.066,.011],[.047,.007],[0,.006]],0xd9cfbc,x,0,z)
    pottery([[0,0],[.028,0],[.03,.004],[.038,.009],[.041,.025],[.044,.071],
      [.043,.074],[.04,.074],[.039,.071],[.038,.054]],glaze,x,.006,z)
    const ear=new T.CubicBezierCurve3(new T.Vector3(-.04,.069,0),
      new T.Vector3(-.076,.082,0),new T.Vector3(-.075,.029,0),new T.Vector3(-.038,.027,0))
    add(new T.TubeGeometry(ear,19,.0049,9),glaze,x,0,z,.24)
    add(new T.CylinderGeometry(.039,.039,.002,48),0x432712,x,.066,z)
    add(new T.TorusGeometry(.037,.0014,5,44).rotateX(PI/2),0xb48957,x,.067,z)
    for (let j=0; j<5; j++) {
      const a = j*2.5
      const path = new T.QuadraticBezierCurve3(new T.Vector3(0,.155,0),new T.Vector3(.006,.333,.003),
        new T.Vector3(.143*Math.cos(a),.43+Math.sin(3.5*j)*.073,.132*Math.sin(a)))
      add(new T.TubeGeometry(path,12,.0018,5),0x5a512b,0,0,0)
      for (let k=0; k<12; k++) {
        const p = path.getPoint(.31+k*.061)
        const b = k*2.743+a
        const radius = .028 - .00105*k
        const leaf = new T.SphereGeometry(1,10,6).scale(radius*.69,.0009,radius)
        const angle = .61 + .49*Math.cos(k*3.19+j*1.27)
        leaf.rotateX(-angle)
        add(leaf,[0x637454,0x839168,0x9a9e77][k%3],p.x+radius*Math.sin(b)*Math.cos(angle),p.y+radius*Math.sin(angle),p.z+radius*Math.cos(b)*Math.cos(angle),b)
      }
    }
  } else {
    // Lomo curvo, guardas y cantos de papel separados de la tapa.
    const books = [
      [-.117,.031,0,.248,.164,-.129,0x454f37],
      [-.113,.044,.035,.224,.158,-.041,0x995f42],
    ]
    for (const [x,z,y,w,d,a,color] of books) {
      const cover = (width,height,depth,tint,dy,dz=0) => {
        const shape = roundedPanel(width,height,depth,1,.0014)
        add(shape,tint,x+dz*Math.sin(a),y+dy,z+dz*Math.cos(a),a)
      }
      for(const dy of [.0015,.0335]) cover(w,.003,d,color,dy)
      cover(w-.006,.029,d-.008,0xe7dbbe,.0175)
      cover(w,.034,.008,color,.0175,d*.5-.004)
      cover(w*.28,.002,.0016,0xb39c6a,.0175,d*.5)
      // Nervios estampados en el lomo y un motivo de arcos en
      // bajorrelieve. El dibujo conserva la inclinación de la tapa.
      for(const dx of [-.435,-.404,.415]) {
        const spine=new T.BoxGeometry(.0017,.024,.0007)
        add(spine,0xc7aa76,x+dx*w*cos(a)+(d*.5+.0001)*sin(a),y+.0175,z-dx*w*sin(a)+(d*.5+.0001)*cos(a),a)
      }
      if(y>0){
        for(let i=0;i<8;i++){
          const arc=new T.TorusGeometry(.016+.004*i,.00058,4,28,PI).rotateX(-PI/2)
          add(arc,0xdab16f,x-.024*cos(a)+.012*sin(a),y+.03546,z+.024*sin(a)+.012*cos(a),a)
        }
      }
    }
    pottery([[0,0],[.046,0],[.049,.005],[.050,.011],[.071,.019],[.093,.034],
      [.103,.046],[.109,.061],[.111,.071],[.11,.073],[.107,.073],[.1,.053],
      [.084,.037],[.062,.025],[.043,.021],[0,.02]], 0x5b492f,.151,0,-.022)
    // Relieve de la cáscara y depresión en torno al pedúnculo.
    for(let k=0; k<5; k++) {
      const a = k*Math.PI*.5+.28, r = k===4 ? 0 : .056
      const x = .151+r*Math.cos(a), z = -.022+r*Math.sin(a)
      const y = k===4 ? .099 : .071
      const fruit = new T.SphereGeometry(.0365,40,28)
      const {position,uv} = fruit.attributes
      const tint = []
      for (let i=0; i<position.count; i++) {
        const polar = uv.getY(i), theta = uv.getX(i)*2*Math.PI
        const swell = .923 + polar*.132 + .024*Math.sin(theta*5)*(2*polar-1)**2
        const top = polar**36
        const height = position.getY(i)*.96 - .01*top + .006*(1-polar)**20
        position.setXYZ(i,position.getX(i)*swell,height,position.getZ(i)*swell)
        tint.push(.93-.45*top+.14*Math.cos(theta+polar*6)+.087*Math.sin(i*23.71))
      }
      fruit.setAttribute('tint',new T.Float32BufferAttribute(tint,1))
      fruit.computeVertexNormals()
      // Unir las normales de la costura UV que delata la esfera al acercarse.
      const normal=fruit.attributes.normal
      for(let row=0;row<=28;row++){
        const i=row*41,j=i+40
        const n=new T.Vector3().fromBufferAttribute(normal,i).add(new T.Vector3().fromBufferAttribute(normal,j)).normalize()
        normal.setXYZ(i,n.x,n.y,n.z)
        normal.setXYZ(j,n.x,n.y,n.z)
      }
      add(fruit,[0x798629,0x919e42,0x718035,0x8a9135,0x9ca034][k],x,y,z,k)
      add(new T.CylinderGeometry(.0011,.0016,.012,6).rotateZ(.25),0x4d371e,x,y+.032,z,k)
    }
  }
  const mesh = new T.Mesh(mergeStatic(bodies),new T.MeshStandardMaterial({vertexColors:true,roughness:.56}))
  // Mismo acabado del plano de detalle. Al alejar la cámara el filtro
  // reduce las frecuencias menores que un píxel para evitar parpadeos.
  if (!dining) mesh.material.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec3 macroPos; \n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex> \n macroPos=position;')
    shader.fragmentShader='varying vec3 macroPos; \n'+shader.fragmentShader.replace('#include <color_fragment>',[
      '#include <color_fragment>',
      'vec3 pos=macroPos;',
      'vec3 h=fract(floor(pos*1700.)*.1031);',
      'h+=dot(h,h.yxz+33.33);',
      'float grain=fract((h.x+h.y)*h.z)-.5;',
      'vec3 h2=fract(floor(pos*355.)*.1031);',
      'h2+=dot(h2,h2.yxz+33.33);',
      'float broad=fract((h2.x+h2.y)*h2.z)-.5;',
      'float apple=step(.029,pos.x)*step(.045,pos.y)*step(diffuseColor.r*.72,diffuseColor.g);',
      'float paper=step(pos.x,.022);',
      'float skin=cos(350.*pos.x+102.*pos.y+1.4*sin(pos.z*226.))*cos(87.*pos.z-239.*pos.y);',
      'float textureScale=min(1.,.001/max(.0002,length(fwidth(pos))));',
      'float weave=sin(5367.*pos.x)*sin(4957.*(pos.y+pos.z));',
      'diffuseColor.rgb*=1.+(grain*.127+.058*broad+paper*weave*.07)*textureScale;',
      'diffuseColor.rgb*=1.+apple*textureScale*(skin*.077+smoothstep(.458,.487,broad)*.35+grain*.16);',
      'diffuseColor.rgb*=vec3(1.)+vec3(.21,.12,.065)*clamp((.04-pos.y)*29.,0.,1.)*step(.05,pos.x);',
      'diffuseColor.rgb*=vec3(1.)+vec3(.08,.16,.05)*apple;'
    ].join('\n')).replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment> \n roughnessFactor=clamp(.48+.22*grain+.13*paper-.12*apple,.29,.84);')
  }
  else mesh.material.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec3 macroPos; \n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex> \n macroPos=position;')
    shader.fragmentShader=`
      varying vec3 macroPos;
      float grainNoise(vec3 p){
        vec3 h=fract(p*.1031);
        h+=dot(h,h.yxz+33.3);
        return fract((h.x+h.z)*h.y);
      }
      float grainMap(vec3 p){
        vec3 o=floor(p);
        vec3 f=smoothstep(vec3(0.),vec3(1.),fract(p));
        return mix(mix(mix(grainNoise(o),grainNoise(o+vec3(1.,0.,0.)),f.x),mix(grainNoise(o+vec3(0.,1.,0.)),grainNoise(o+vec3(1.,1.,0.)),f.x),f.y), mix(mix(grainNoise(o+vec3(0.,0.,1.)),grainNoise(o+vec3(1.,0.,1.)),f.x),mix(grainNoise(o+vec3(0.,1.,1.)),grainNoise(o+vec3(1.,1.,1.)),f.x),f.y), f.z);
      }
      `+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      vec3 pos=macroPos;
      float fleck=grainMap(pos*1340.);
      float grit=grainMap(pos*2830.);
      float roll=grainMap(pos*313.);
      float w=grainMap(pos*124.);
      vec2 around=pos.xz-vec2(-.196,.134);
      float r=length(around);
      float cup=step(.019,pos.y)*step(pos.x,-.099);
      float liquid=step(r,.03842)*step(abs(pos.y-.067),.00162);
      float angle2=atan(around.y,around.x+.000001);
      float foam=smoothstep(.033,.039,r+.00091*roll+.0022*w*sin(9.*angle2+1.36*sin(6.*angle2)));
      float flow=sin(pos.y*1221.+.4*w+.43*roll);
      float edge=smoothstep(.072,.074,pos.y)*cup;
      float ratio=min(1.,.00042/max(.0001,length(fwidth(pos))));
      float mottled=1.+(fleck-.5)*.32*ratio+(grit-.5)*.18*ratio+(roll-.5)*.10+flow*.041*ratio+(w-.5)*.091-.5*smoothstep(.81,.92,fleck)*ratio;
      diffuseColor.rgb*=mottled;
      diffuseColor.rgb*=mix(vec3(1.),vec3(.79,1.05,1.14),cup);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.26,.152,.08)*mottled,edge*.75);
      vec3 drink=mix(vec3(.042,.016,.005),vec3(.36,.142,.048),clamp(foam*.77+(.19*roll+.25*fleck)*smoothstep(.028,.048,r),0.,1.));
      diffuseColor.rgb=mix(diffuseColor.rgb,drink,liquid);
      `).replace('#include <roughnessmap_fragment>',`
      #include <roughnessmap_fragment>
      roughnessFactor=clamp(.51+.17*(fleck-.5)+.12*(roll-.5)-.24*cup,.156,.78);
      roughnessFactor=mix(roughnessFactor,.063,liquid);
      `)
  }
  mesh.castShadow = mesh.receiveShadow = true
  group.add(mesh)
  return group
}
