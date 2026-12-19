import * as T from 'three'

// El lino escaneado describe la trama. Encima variamos los pequeños nudos
// de la fibra y las marcas que quedan al tensar una funda. El mapa es común
// a todas las piezas y permanece en coordenadas locales al mover la cámara.
function slubMap() {
  const size = 512
  const count = size * size
  let seed = 728
  const next = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  const mask = size-1
  const index = (x,y) => (y & mask)*size + (x & mask)
  const fibers = new Float32Array(count)
  const color = new Float32Array(count)
  for (let i=0; i<count; i++) {
    fibers[i] = .31*(next()-.5)
    color[i] = next()-.5
  }
  // Mechones, hebras gruesas y pequeñas arrugas con dos labios de distinta
  // altura. La huella se cierra sobre sí misma en los bordes del mapa.
  for (let i=0; i<14600; i++) {
    const long = i<192
    const length = long ? 6+21*next() : 1+4*next()
    const width = long ? 1.1+next()*2.2 : 1+next()*.75
    const x = next()*size, y = next()*size
    const amp = (next()-.47)*(long ? 1.34 : .56)
    const bend = (next()-.5)*(long ? 4.8 : .72)
    const angle = .5*Math.PI*(i%2) + (next()-.5)*(long ? 1.18 : 2.43)
    const a=Math.cos(angle), b=Math.sin(angle)
    for(let u=-length; u<length; u++) {
      const t = u/length, falloff = 1-t*t
      for(let v=-width*2; v<width*2; v++) {
        const s=v/width, p=v+falloff*bend
        const key=index(Math.round(x+u*a-p*b),Math.round(y+u*b+p*a))
        const weight=amp*falloff*Math.exp(-s*s)
        fibers[key] += weight*(long ? 1-1.82*s : 1)
        color[key] += weight*(long ? .30 : 1.8)
      }
    }
  }
  const bytes = new Uint8ClampedArray(count*4)
  for (let y=0; y<size; y++) for (let x=0; x<size; x++) {
    const i=index(x,y)
    bytes[i*4] = 128+208*(fibers[index(x-1,y)]-fibers[index(x+1,y)])
    bytes[i*4+1] = 128+208*(fibers[index(x,y-1)]-fibers[index(x,y+1)])
    bytes[i*4+2] = 128+208*color[i]
    bytes[i*4+3] = 255
  }
  const map = new T.DataTexture(new Uint8Array(bytes.buffer),size,size)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.generateMipmaps = true
  map.minFilter = T.LinearMipmapLinearFilter
  map.magFilter = T.LinearFilter
  map.anisotropy = 4
  map.needsUpdate = true
  return map
}

let fiberMap
export function dressFabric(material) {
  fiberMap ??= slubMap()
  material.onBeforeCompile = shader => {
    shader.uniforms.slubs = { value: fiberMap }
    shader.fragmentShader = 'uniform sampler2D slubs;\n' + shader.fragmentShader
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_fragment>', `
        vec3 yarn = texture2D(map,vMapUv).rgb;
        vec3 tuft = texture2D(slubs,1.33*vMapUv).rgb - .5;
        vec3 flock = texture2D(slubs,mat2(.43,-.63,.63,.43)*vMapUv).rgb - .5;
        float fiber = dot(yarn,vec3(.24,.59,.17));
        diffuseColor.rgb *= clamp(.77+2.16*(fiber-.418)+tuft.b*.34+flock.b*.118,.19,1.54);
      `)
      .replace('#include <normal_fragment_maps>', `
        #include <normal_fragment_maps>
        #ifdef USE_NORMALMAP_TANGENTSPACE
          vec2 slant = .31*tuft.rg + .12*mat2(.51,.86,-.86,.51)*flock.rg;
          normal = normalize(normal + tbn[0]*slant.x + tbn[1]*slant.y);
        #endif
      `)
      .replace('#include <opaque_fragment>', `
        float fuzz = 1. - abs(dot(nonPerturbedNormal, normalize(vViewPosition)));
        outgoingLight += .16*fuzz*fuzz*sqrt(max(outgoingLight,vec3(0.)))*vec3(1.,.87,.72);
        #include <opaque_fragment>
      `)
  }
}

// El pelo de la alfombra rompe el reflejo y conserva su escala aunque
// la planta se vea desde arriba. Cada muestra usa el nivel de mip indicado
// por la huella del píxel al acercarse a la altura del suelo.
export function dressCarpet(material) {
  fiberMap ??= slubMap()
  material.onBeforeCompile = shader => {
    shader.uniforms.slubs = { value: fiberMap }
    shader.fragmentShader = 'uniform mat3 normalMatrix; uniform sampler2D slubs;\n' + shader.fragmentShader
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_fragment>', `
        #include <map_fragment>
        vec3 knot = texture2D(slubs,.57*vMapUv).rgb - .5;
        vec3 tuft = texture2D(slubs,mat2(1.22,-.37,.37,1.22)*vMapUv).rgb - .5;
        diffuseColor.rgb *= clamp(1.+.27*knot.b+.52*tuft.b,.26,1.39);
      `)
      .replace('#include <normal_fragment_maps>', `
        #include <normal_fragment_maps>
        vec2 fiber = .28*knot.rg + .34*tuft.rg;
        normal = normalize(normal + normalize(normalMatrix[0])*fiber.x + normalize(normalMatrix[2])*fiber.y);
      `)
  }
}
