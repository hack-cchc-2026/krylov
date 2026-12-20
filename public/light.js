import { lightBuffers, motionQuality } from './motion-quality.js'
import { captureLens, lensSamples } from './optics.js'
import * as T from 'three'
import { mirrors } from './mirrors.js'
import { solarLighting } from './solar-light.js'
import { apertures } from './apertures.js'
import { lookup, radianceVolume } from './radiance.js'
import { installShadows, sunExposure } from './sunlight.js'
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'

// Entorno HDR original. El ventanal y las luminarias de la cocina se reflejan
// de acuerdo con la rugosidad y el ángulo de observación de cada acabado.
export function reflections(renderer) {
  const width = 512, height = 256
  const data = new Uint16Array(width * height * 4)
  const half = T.DataUtils.toHalfFloat
  for (let j = 0; j < height; j++) {
    const polar = (j / height - .5) * Math.PI
    for (let i = 0; i < width; i++) {
      const az = (i / width - .5) * 2 * Math.PI
      const x = Math.cos(az) * Math.cos(polar), y = Math.sin(polar)
      const z = Math.sin(az) * Math.cos(polar)
      const index = (j * width + i) * 4
      const glazing = z > .62 && Math.abs(y / z) < .39 && Math.abs(Math.sin(9.9 * x / z)) > .27
      const strip = z < -.8 && Math.abs(y - .12) < .028
      const sun = glazing && x < -.32 && y > .18
      // Alternancia de follaje, cielo y cielo filtrado por los visillos.
      const sky = glazing ? (sun ? 12 : y < -.15 ? 1.9 : 5.8) : .1
      const warm = strip ? 6.5 : y < 0 ? .37 : .22
      data[index] = half(.94 * sky + warm)
      data[index + 1] = half(sky + .72 * warm)
      data[index + 2] = half(1.08 * sky + .45 * warm)
      data[index + 3] = half(1)
    }
  }
  const source = new T.DataTexture(data, width, height, T.RGBAFormat, T.HalfFloatType)
  source.mapping = T.EquirectangularReflectionMapping
  source.needsUpdate = true
  const generator = new T.PMREMGenerator(renderer)
  const map = generator.fromEquirectangular(source)
  source.dispose()
  generator.dispose()
  return map.texture
}

// El cielo y el perfil LED tienen superficie real. La reflexión es más ancha
// en una puerta satinada que en un canto pulido. La fachada proyecta sombra
// aun cuando se retiren techo y correderas para cortar la planta.
function roomLights(scene) {
  RectAreaLightUniformsLib.init()
  const daylightPower = 1.56, stripPower = 21
  const windowLight = new T.RectAreaLight(0xe1efff, daylightPower, 7.55, 2.55)
  windowLight.position.set(0, 1.36, 2.93)
  const led = new T.RectAreaLight(0xffca89, stripPower, 2.72, .056)
  led.position.set(1.58, 1.525, -2.46)
  led.rotation.x = -1.31
  const frame = new T.Group()
  const mask = new T.MeshBasicMaterial({colorWrite: false, depthWrite: false, side: T.DoubleSide})
  function blind(x, y, w, h, z = 2.84) {
    const box = new T.Mesh(new T.PlaneGeometry(w, h), mask)
    box.castShadow = true
    box.position.set(x, y, z)
    frame.add(box)
    return box
  }
  blind(0, 7.52, 26, 10)
  // El vuelo lateral del balcón filtra la luz alta sobre el estar.
  blind(0, 4.5, 8.8, 4, 3.53)
  blind(0, 1.03, 7.62, .037, 3.53)
  for (let i=-3; i<=3; i++) blind(.95*i, .494, .028, 1.09, 3.53)
  blind(-6.7, 1.26, 6.6, 2.52)
  blind(6.7, 1.26, 6.26, 2.52)
  blind(-1, 1.26, .81, 2.52)
  for (let i=-3; i<=3; i++) blind(.95*i, 1.26, .036, 2.52)
  // La cubierta y los tabiques no dejan de proyectar sombra cuando
  // el corte de la planta los retira. El balcón se prolonga hasta el pretil.
  const shell = new T.Group()
  function wall(x,y,z,w,h,d) {
    const m = new T.Mesh(new T.BoxGeometry(w,h,d),mask)
    m.castShadow = true
    m.position.set(x,y,z)
    m.raycast = ()=>{}
    shell.add(m)
  }
  wall(0,2.64,.35,7.86,.09,6.42)
  for (const side of [-3.87,3.87]) wall(side,1.29,0,.14,2.58,5.68)
  wall(-1,1.29,-2.38,.115,2.58,.84)
  wall(-1,1.29,.36,.115,2.58,2.8)
  wall(-1,2.39,-1.5,.115,.38,.92)
  wall(-1,2.39,2.24,.115,.38,1)
  wall(-2.4,1.29,-.48,2.8,2.58,.115)
  scene.add(windowLight, led, frame, shell)
  const warm = new T.Color(0xffc49b), cool = new T.Color(0xcfe7ff)
  return (fraction, phase) => {
    frame.visible = fraction > .50
    shell.visible = frame.visible && phase.x>=0
    led.intensity = stripPower * fraction
    if(phase.x<0) {
      windowLight.color.set(0xe1efff)
      windowLight.intensity = daylightPower * fraction
    }else{
      windowLight.color.copy(cool).lerp(warm,.75*phase.y*phase.z)
      windowLight.intensity = fraction * (.115 + phase.x*2.13)
    }
  }
}

const vertex = `varying vec2 uv0;
void main(){uv0=uv;gl_Position=vec4(position.xy,0.,1.);}`
const common = `
  varying vec2 uv0;
  uniform sampler2D colorMap, depthMap;
  uniform mat4 inverseProjection, world;
  uniform vec2 resolution;
  uniform float sampleIndex;
  uniform vec3 sunRay, skyPhase;
  vec3 calc(vec2 uv,float depth){
    vec4 p=inverseProjection*vec4(uv*2.-1.,depth*2.-1.,1.);
    return p.xyz/p.w;
  }
  vec2 center(vec2 uv){return (floor(uv*resolution)+.5)/resolution;}
  vec3 read(vec2 uv){return calc(uv,textureLod(depthMap,uv,0.).r);}
  float noise(vec2 at){return fract(52.982 * fract(dot(at, vec2(.06711, .00584))));}
`

// Una semiesfera de muestras a dos escalas. Los vecinos próximos oscurecen
// el encuentro de dos superficies y aportan parte de su color a la otra.
// La distancia se comprueba en metros incluso al alejarse a ver la planta.
const ambient = common + `
  void main(){
    vec2 origin=center(uv0);
    float depth=texture2D(depthMap,origin).r;
    vec3 v=calc(origin,depth);
    if(depth>=1.){gl_FragColor=vec4(vec3(1.),v.z);return;}
    vec2 pixel=1./resolution;
    vec3 l=v-read(origin-vec2(pixel.x,0.));
    vec3 r=read(origin+vec2(pixel.x,0.))-v;
    vec3 b=v-read(origin-vec2(0.,pixel.y));
    vec3 t=read(origin+vec2(0.,pixel.y))-v;
    vec3 dx=abs(l.z)<abs(r.z)?l:r;
    vec3 dy=abs(b.z)<abs(t.z)?b:t;
    vec3 n=normalize(cross(dx,dy));
    float radius=min(.23,.33/(-v.z*inverseProjection[1][1]));
    vec3 occ=vec3(0.);
    float jitter=fract(noise(gl_FragCoord.xy)+.381966*sampleIndex);
    float angle=jitter*6.283185;
    vec2 axis=vec2(cos(angle),sin(angle));
    vec3 light=normalize(mat3(transpose(world))*sunRay);
    int count = sampleIndex > 0. ? 24 : 12;
    for(int i=0;i<count;i++){
      float stepSize=(float(i)+.5+.45*jitter)/float(count);
      vec2 offset=axis*vec2(resolution.y/resolution.x,1.)*max(radius*stepSize*stepSize,1.42*pixel.y);
      vec2 uv=center(origin+offset);
      vec3 d=read(uv)-v;
      float dist=max(.0001,length(d));
      float tangent=max(0.,(dot(n,d)-.0012)/dist-.06);
      float weight=tangent*(1.-smoothstep(.05,.47,dist));
      vec3 bounce=textureLod(colorMap,uv,0.).rgb;
      float toward=max(0.,dot(light,d)/dist);
      float shade=weight*(.73+.91*toward);
      occ+=shade*(vec3(1.)-.26*min(bounce,vec3(1.75)));
      axis=mat2(-.73737,.67549,-.67549,-.73737)*axis;
    }
    gl_FragColor=vec4(exp(-occ*(7.68/float(count))),v.z);
  }
`

// Filtro bilateral antes de combinar la luz de contacto con la directa.
// Ponderar por profundidad conserva las siluetas de las patas y las hojas.
const finish = common + lookup + `
  uniform sampler2D ambientMap, history;
  uniform float apartment;
  uniform bool fromPlan;
  uniform vec3 roomSize;
  vec3 occlusion(vec3 v){
    vec3 sum=vec3(0.);
    float total=0.;
    float threshold=1./(.014-.006*v.z);
    vec2 halfSize=vec2(textureSize(ambientMap,0));
    vec2 grid=uv0*halfSize-.5;
    vec2 start=floor(grid);
    // En movimiento basta el vecindario inmediato. Al parar se integran
    // las 16 muestras con sus pesos de profundidad en cada exposición.
    int border=sampleIndex>0.?1:0;
    for (int y=-border;y<=1+border;y++){
      for (int x=-border;x<=1+border;x++){
        vec2 q=start+vec2(float(x),float(y));
        vec4 sampleAO=textureLod(ambientMap,(q+.5)/halfSize,0.);
        float z=(v.z-sampleAO.a)*threshold;
        vec2 delta=q-grid;
        float weight=max(.01,1.-dot(delta,delta)*.21)/(1.+z*z);
        sum+=sampleAO.rgb*weight;
        total+=weight;
      }
    }
    return (sum+.01)/(total+.01);
  }
  // Reflejo ancho del ventanal en los acabados satinados de la cocina
  // y el piso sellado. Los montantes se proyectan desde el ojo del visitante.
  float glare(vec3 p,vec3 n){
    vec3 eye=normalize(p-world[3].xyz);
    vec3 ray=reflect(eye,n);
    float fresnel=pow(1.-min(1.,abs(dot(n,eye))),4.);
    vec2 hit=p.xy+ray.xy*max(0.,2.84-p.z)/max(.01,ray.z);
    float glazing=(1.-smoothstep(2.9,4.,abs(hit.x)))*smoothstep(-.6,.58,hit.y)
      *(1.-smoothstep(2.1,3.1,hit.y))*smoothstep(.16,.62,ray.z);
    float panes=abs(mod(hit.x+.475,.95)-.475);
    float grille=.63+.37*smoothstep(0.,.31,panes);
    float kitchens=smoothstep(2.,2.12,-p.z)*smoothstep(.86,.98,n.z);
    float floorFinish=(1.-smoothstep(.002,.009,abs(p.y)))*smoothstep(.7,.98,n.y);
    return glazing*grille*(.091*kitchens+(.031+.29*fresnel)*floorFinish);
  }
  // Recuperar contraste local de la trama y la veta en luz lineal antes
  // de comprimir los blancos. Acotar el realce evita halos en los perfiles.
  vec3 grain(vec3 light) {
    vec2 stepUV = 1.16/resolution;
    vec3 blur = texture2D(colorMap,uv0+vec2(stepUV.x,0.)).rgb
      +texture2D(colorMap,uv0-vec2(stepUV.x,0.)).rgb
      +texture2D(colorMap,uv0+vec2(0.,stepUV.y)).rgb
      +texture2D(colorMap,uv0-vec2(0.,stepUV.y)).rgb;
    vec3 diff = light-blur*.25;
    vec3 limit = .101*light;
    return light + clamp(diff*.42,-limit,limit);
  }
  // Halo óptico en altas luces. Usar el color HDR antes de comprimirlo
  // mantiene las bajas luces intactas y evita umbrales en la imagen final.
  vec3 scatter(){
    float turn=sampleIndex*2.399963;
    vec2 ray=vec2(cos(turn),sin(turn));
    vec2 aspect=vec2(resolution.y/resolution.x,1.);
    vec3 halo=vec3(0.);
    for(int k=0;k<5;k++){
      float f=(float(k)+.5)*.2;
      vec2 stepUV=ray*aspect*(.002+.043*f*f);
      vec3 flux=textureLod(colorMap,uv0+stepUV,0.).rgb;
      float high=smoothstep(.54,1.73,dot(flux,vec3(.29,.58,.13)));
      halo+=min(flux,vec3(3.))*high;
      ray=mat2(-.73737,.67549,-.67549,-.73737)*ray;
    }
    return halo*vec3(.006,.0057,.0053);
  }
  void main(){
    vec4 pixel=texture2D(colorMap,uv0);
    float depth=texture2D(depthMap,uv0).r;
    vec3 v=calc(uv0,depth);
    vec3 dx=dFdx(v),dy=dFdy(v);
    if(depth>=1.){gl_FragColor=pixel;return;}
    vec3 n=normalize(cross(dx,dy));
    vec3 p=(world*vec4(v,1.)).xyz;
    vec3 contact=occlusion(v);
    vec3 nw=mat3(world)*n;
    float up=max(0.,nw.y);
    float back=smoothstep(-2.7,2.7,p.z);
    float indoor=apartment*smoothstep(-.16,0.,p.y)*(1.-smoothstep(2.8,3.3,p.z));
    float walls=min(3.8-abs(p.x),2.8+p.z);
    float recess=1.-.32*exp(-max(.0,walls)*2.9)*up;
    float bounce=1.-.40*exp(-max(.0,p.y)*3.9)*(1.-up);
    float topShade=1.-.19*smoothstep(1.8,2.61,p.y)*(1.-up);
    vec3 c=grain(pixel.rgb)*contact;
    float skyLevel=skyPhase.x<0.?1.:skyPhase.x;
    float sunWarmth=skyPhase.x<0.?1.:skyPhase.y*skyPhase.z;
    if(fromPlan){
      float inside=apartment*(1.-smoothstep(roomSize.y+.08,roomSize.y+.2,p.y))
        *(1.-smoothstep(.505,.53,max(abs(p.x)/roomSize.x,abs(p.z)/roomSize.z)));
      c*=mix(vec3(1.),vec3(bounce*topShade)*(1.+.22*max(0.,-nw.y)),inside);
      if(inside>0. && textureSize(roomMap,0).x>1) {
        vec3 sky=texture2D(roomMap,(p.xz+.074*nw.xz)/roomSize.xz+.5).rgb;
        vec2 direction=sky.rg*2.-1.;
        float ambient=sky.b;
        float incidence=dot(direction,nw.xz);
        // La pared frente al vano recibe luz de cielo y el cielo raso
        // recoge el tono cálido del piso. El efecto se atenúa al sol.
        float reflected=max(0.,-nw.y);
        vec3 skylight=vec3(.72,.7,.68)
          +vec3(.83,.94,1.07)*ambient*(.95+.96*incidence+.16*abs(nw.y))
          +vec3(.22,.16,.09)*reflected;
        c*=mix(vec3(1.),skylight,inside*(1.-.78*smoothstep(.4,1.8,c.g)));
        // Reflejo satinado del vano sobre las tablas en ángulo rasante.
        vec3 eye=normalize(world[3].xyz-p);
        float shine=smoothstep(.08,.85,-dot(direction,eye.xz))*pow(1.-clamp(eye.y,0.,1.),3.);
        c+=skyLevel*vec3(.35,.38,.4)*ambient*shine*contact*(1.-smoothstep(.001,.006,abs(p.y)))*inside;
      }
    }else{
    vec4 field = irradiance(p,nw);
    // El suelo baña de luz cálida la parte baja del muro. El gradiente
    // depende de la profundidad y de la distancia real a la fachada.
    float nearWindow=exp(-abs(p.z-1.49)*.86);
    float oak=nearWindow*(1.-smoothstep(.5,2.1,p.y))*(1.-up)*indoor;
    float linen=exp(-max(0.,2.78-p.z)*1.36)*indoor;
    c+=skyLevel*vec3(.89,.95,1.)*glare(p,nw)*indoor*contact;
    c*=mix(vec3(.67,.87,1.18),vec3(1.),apartment);
    vec3 returnLight = field.rgb*(.54-.31*nw.y);
    vec3 diffuse = returnLight * (1.-.64*smoothstep(.36,1.65,c));
    c*=vec3(1.)+indoor*(diffuse-vec3(.51*field.a));
    c*=vec3(1.)+vec3(.12,.069,.031)*oak+vec3(.11,.079,.046)*linen;
    c*=mix(vec3(1.),vec3(1.01,.963,1.),smoothstep(0.8,2.58,p.y)*indoor);
    c*=mix(vec3(1.),vec3(recess*bounce*topShade)*(1.+.28*back),indoor);
    c*=mix(vec3(1.),vec3(1.37,1.2,1.04),max(0.,-nw.y)*indoor);
    // Luz reflejada en el enlucido del muro y en los textiles.
    float area=smoothstep(1.2,2.6,p.x)*smoothstep(-1.2,-.2,p.z)*indoor;
    float sideWall=smoothstep(3.5,3.74,p.x);
    c*=mix(vec3(1.),vec3(.93,.935,.913),area);
    c*=mix(vec3(1.),vec3(.72,.623,.476),area*sideWall);
    float goldenHour = sunWarmth*area*(1.-smoothstep(2.72,2.93,p.z));
    c*=mix(vec3(1.),vec3(1.043,.952,.801),goldenHour);
    c*=mix(vec3(1.),vec3(1.082,.99,.893),goldenHour*(1.-smoothstep(.14,.62,c.g)));
    // Sombra indirecta del zócalo retraído bajo los módulos de cocina.
    vec2 kick=max(abs(p.xz-vec2(1.954,-2.505))-vec2(1.018,.289),vec2(0.));
    c*=1.-.58*exp(-dot(kick,kick)*111.)*(1.-smoothstep(.01,.16,p.y))*indoor;
    // Difusión cálida de los dos focos y del aro sobre la loza y la madera.
    if(p.x < -1.052 && p.z < -.54 && p.y < 2.59) {
      vec3 basin=p-vec3(-1.63,1.28,-2.43);
      float falloff=1./(1.+dot(basin,basin)*2.7);
      float spots=exp(-1.35*pow(abs(p.z+1.92),2.))*smoothstep(.24,2.17,p.y);
      c*=vec3(1.18,1.053,.926)+vec3(.98,.64,.35)*falloff+vec3(.88,.57,.35)*spots;
    }
    // Los apliques bañan los paños, con una caída suave alrededor de la pantalla.
    vec2 bedside = vec2(p.y-.91,abs(p.z-1.195)-1.165);
    float pool = exp(-dot(bedside,bedside)*6.8)*smoothstep(3.46,3.72,-p.x);
    c*=vec3(1.)+pool*vec3(1.25,.68,.25);
    c*=mix(vec3(1.),vec3(.98,1.,1.04),indoor);
    }
    c+=scatter()*apartment;
    // Leve caída óptica en los extremos y hombro continuo en las altas luces.
    c*=1.-.305*dot(uv0-.5,uv0-.5);
    // Balance de blancos interior. Las sombras reciben luz fría del cielo
    // mientras las zonas directamente expuestas conservan el color del sol.
    float cool=(1.-smoothstep(.13,.95,c.g))*apartment;
    c*=mix(vec3(1.),fromPlan?vec3(.996,1.,1.04):vec3(.952,1.008,1.086),cool);
    c=pow(max(vec3(0.),c),vec3(1.146));
    c*=vec3(1.026,1.,.992);
    float peak=max(c.r,max(c.g,c.b));
    float white=.484;
    if(peak>white){
      float level=1.-(1.-white)*(1.-white)/(peak+1.-2.*white);
      c=mix(c*level/peak,vec3(level),1.-1./(1.+.382*(peak-level)));
    }
    c=mix(vec3(dot(c,vec3(.28,.58,.14))),c,.954);
    gl_FragColor=vec4(c,pixel.a);
    gl_FragColor=sRGBTransferOETF(gl_FragColor);
    gl_FragColor.rgb+=(noise(gl_FragCoord.xy)-.5)*.011;
    // El balcón y la panorámica de radio 54 m están fuera de la unidad.
    // Medir desde el origen y no desde el ojo conserva la cocina cuando
    // el encuadre de una planta angosta aleja la cámara más de 36 m.
    if(!fromPlan && world[3].y>2.44 && apartment==1. && (p.z>2.95 || dot(p,p)>36.*36.))
      gl_FragColor*=1.-smoothstep(2.44,3.82,world[3].y);
    if(sampleIndex>1.)gl_FragColor=mix(texture2D(history,uv0),gl_FragColor,1./sampleIndex);
  }`

// Un fotograma en movimiento jamás promedia resultados anteriores. Comparamos
// la cámara y también las instancias: al agotar un producto cambia el mueble
// aunque la cámara mantenga su ángulo para comparar las dos versiones.
function tracking(scene, camera) {
  const previous = []
  const maps = ['map','bumpMap','normalMap','roughnessMap']
  let cursor, changed
  function track(number) {
    if (previous[cursor] === undefined || Math.abs(previous[cursor]-number) > .00003) {
      previous[cursor] = number
      changed = true
    }
    cursor++
  }
  function visit(obj) {
    // La panorámica sigue a la cámara y nunca proyecta sombras.
    if(obj.userData.horizon)return
    track(obj.id)
    track(obj.position.x)
    track(obj.position.y)
    track(obj.position.z)
    track(obj.quaternion.x)
    track(obj.quaternion.y)
    track(obj.quaternion.z)
    track(obj.quaternion.w)
    track(obj.scale.x)
    track(obj.scale.y)
    track(obj.scale.z)
    if (obj.isLight) track(obj.intensity)
    if (obj.isMesh) {
      track(obj.material.id)
      track(obj.material.version)
      for (const name of maps) {
        const map = obj.material[name]
        track(map?.id ?? -1)
        track(map?.version ?? 0)
      }
    }
  }
  const dirty = { world: true, camera: true }
  return size => {
    cursor = 0
    changed = false
    track(size.x)
    track(size.y)
    track(camera.focus)
    camera.matrixWorld.elements.forEach(track)
    camera.projectionMatrix.elements.forEach(track)
    dirty.camera = changed
    changed = false
    scene.traverseVisible(visit)
    if (cursor !== previous.length) changed = true
    previous.length = cursor
    dirty.world = changed
    return dirty
  }
}

export function daylight(renderer, camera, scene, plan=null) {
  const fromPlan=Boolean(plan)
  const openings=plan && apertures(plan)
  const solar=scene.children.find(o=>o.isDirectionalLight && o.castShadow)
  if(openings){
    solar.position.copy(openings.sun).multiplyScalar(solar.shadow.camera.right*1.55)
    solar.intensity=6.35
  }
  const illuminate = fromPlan?()=>{}:roomLights(scene)
  const target = new T.WebGLRenderTarget(1, 1, {
    type: T.HalfFloatType,
    samples: 4,
    depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType),
  })
  // MSAA 4× durante la visita, el armado y los cambios de mueble.
  // Solo una GPU con saturación sostenida usa el filtro direccional.
  const constrained=motionQuality()
  const movingTarget = new T.WebGLRenderTarget(1,1,{
    type:T.HalfFloatType,depthTexture:new T.DepthTexture(1,1,T.UnsignedIntType),
  })
  const display = new T.Vector2()
  const ambientTarget = new T.WebGLRenderTarget(1, 1, {
    type: T.HalfFloatType, depthBuffer: false,
    minFilter: T.NearestFilter, magFilter: T.NearestFilter,
  })
  const moved = tracking(scene, camera)
  const volume = fromPlan?null:radianceVolume(renderer)
  const skyPhase={value:new T.Vector3(-1,0,0)}
  const reflect = fromPlan?()=>{}:mirrors(renderer,skyPhase)
  const history = Array.from({ length: 2 }, () => new T.WebGLRenderTarget(1, 1, { depthBuffer: false }))
  const uniforms = {
    sampleIndex: { value: 0 },
    history: { value: null },
    colorMap: { value: target.texture },
    depthMap: { value: target.depthTexture },
    ambientMap: { value: ambientTarget.texture },
    roomMap: { value: volume?.texture || openings?.texture || null },
    sunRay:{value:solar.position.clone().normalize()},
    skyPhase,
    roomSize:{value:plan ? new T.Vector3(plan.width,plan.height,plan.depth) : new T.Vector3(8,2.55,6)},
    fromPlan: { value: fromPlan },
    inverseProjection: { value: camera.projectionMatrixInverse },
    world: { value: camera.matrixWorld },
    resolution: { value: display },
    apartment: { value: 1 },
  }
  const pass = fragmentShader => new FullScreenQuad(
    new T.ShaderMaterial({
      depthWrite: false,
      depthTest: false,
      uniforms,
      vertexShader: vertex,
      fragmentShader,
    }),
  )
  const updateShadow=sunExposure(renderer,solar.shadow.camera,fromPlan,uniforms.sampleIndex,uniforms.sunRay)
  const illuminateSky=solarLighting(scene,plan,openings,solar,{sunRay:uniforms.sunRay,skyPhase:uniforms.skyPhase})
  if(!fromPlan){
    // La planta oculta el frente y la luminaria del comedor. Una pasada
    // fuera de pantalla de 1 × 1 prepara sus programas y mapas antes de
    // cruzar la losa. La primera captura de reflejos también usa esos materiales.
    installShadows(scene)
    reflect(scene,camera,false,true)
    const entrance = new T.PerspectiveCamera(104,1.8,.04,90)
    entrance.position.set(.1,1.25,-2.05)
    entrance.rotation.y=Math.PI
    renderer.setRenderTarget(movingTarget)
    renderer.render(scene,entrance)
    renderer.setRenderTarget(null)
  }
  const shade = pass(ambient)
  // Durante el giro solo hay una exposición. Suavizar el ruido de la luz
  // en su propia cuadrícula cuesta menos que repetir los mismos cálculos
  // para cada píxel de salida. La veta y los tejidos no pasan por este filtro.
  const softLight = ambientTarget.clone()
  // Conservar el historial de exposiciones y los dos estados del comparador.
  const prepareBuffers = lightBuffers(renderer.domElement.ownerDocument,[target,movingTarget],[ambientTarget,softLight])
  const soften = pass(`
    uniform sampler2D ambientMap;
    void main(){
      ivec2 cell = ivec2(gl_FragCoord.xy);
      ivec2 endCell = textureSize(ambientMap,0)-1;
      vec4 center = texelFetch(ambientMap,cell,0);
      float inv = 1./(.016-.007*center.a);
      vec3 irradiance = vec3(0.);
      float weight = 0.;
      for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){
        // En las cuatro esquinas el peso es siempre cero (1 - 8 * 0.135).
        if(abs(x)+abs(y)==4)continue;
        ivec2 k = clamp(cell+ivec2(x,y),ivec2(0),endCell);
        vec4 n = texelFetch(ambientMap,k,0);
        float dz = (n.a-center.a)*inv;
        float w = max(0.,1.-float(x*x+y*y)*.135)/(1.+dz*dz);
        irradiance+=n.rgb*w;
        weight+=w;
      }
      gl_FragColor = vec4(irradiance/weight,center.a);
    }
  `)
  const output = pass(finish)
  const present = pass(`
    varying vec2 uv0;
    uniform sampler2D history;
    void main(){gl_FragColor=texture2D(history,uv0);}
  `)
  // Antialiasing sobre la imagen ya expuesta. Las dos pasadas usan la
  // misma cuadrícula para que la profundidad y sus derivadas coincidan.
  // Suaviza sólo en la dirección del borde, sin difuminar los tejidos.
  const antialias = pass(`
    varying vec2 uv0;
    uniform sampler2D history;
    uniform vec2 resolution;
    float luma(vec4 v){return dot(v.rgb,vec3(.25,.62,.13))+.23*v.a;}
    void main(){
      vec2 pixel = 1./resolution;
      vec4 middle = texture2D(history,uv0);
      float y = luma(middle);
      float a = luma(texture2D(history,uv0+pixel*vec2(-.5,-.5)));
      float b = luma(texture2D(history,uv0+pixel*vec2( .5,-.5)));
      float c = luma(texture2D(history,uv0+pixel*vec2(-.5, .5)));
      float d = luma(texture2D(history,uv0+pixel*vec2( .5, .5)));
      float low = min(y,min(min(a,b),min(c,d)));
      float high = max(y,max(max(a,b),max(c,d)));
      float edge = smoothstep(.034,.13,high-low);
      if(edge==0.){gl_FragColor=middle;return;}
      vec2 axis = vec2(a+b-c-d,b+d-a-c);
      axis /= max(abs(axis.x),abs(axis.y))+.01;
      vec2 offset = pixel*axis*.84;
      vec4 nearColor = .5*(textureLod(history,uv0-offset*.48,0.)+textureLod(history,uv0+offset*.48,0.));
      vec4 farColor = .5*nearColor+.25*(textureLod(history,uv0-offset*1.6,0.)+textureLod(history,uv0+offset*1.6,0.));
      float farY=luma(farColor);
      gl_FragColor=mix(middle,farY<low || farY>high ? nearColor : farColor,edge*.88);
    }
  `)
  // En interior, la cama, las almohadas y los pliegues se solapan a
  // pantalla completa. Dibujar primero la profundidad de las caras opacas
  // evita sombrear con lino y luces cada pliegue que queda oculto.
  const depthOnly=new T.MeshBasicMaterial({colorWrite:false,polygonOffset:true,polygonOffsetUnits:3})
  const excluded=[]
  function opaqueDepth(scene) {
    const shadows=renderer.shadowMap.needsUpdate, previous=scene.overrideMaterial
    renderer.shadowMap.needsUpdate=false
    scene.traverseVisible(obj=>{
      const m=obj.material
      if(!obj.isMesh || (m.isMeshStandardMaterial && m.side!==T.BackSide && !m.transparent &&
        !m.alphaTest && m.depthWrite && m.colorWrite && !m.polygonOffset))return
      obj.visible=false
      excluded.push(obj)
    })
    scene.overrideMaterial=depthOnly
    try {
      renderer.render(scene,camera)
    } finally {
      scene.overrideMaterial=previous
      renderer.shadowMap.needsUpdate=shadows
      for(const obj of excluded)obj.visible=true
      excluded.length=0
    }
  }
  const lens=captureLens(camera)
  let samples = 0, refineLight = false, refineGlass = false
  let solarSweep = 0, lastBounce = 0, lastGlass = 0
  // El vacío y el amoblado tienen luces y sombras distintas. Mientras se
  // desplaza el divisor o se funden, repetir el render sólo si cambia la
  // cámara, el modelo o sus texturas. Se reutilizan los dos búferes en reposo.
  const layers = history.map(()=>({check:tracking(scene,camera),ready:false}))
  const draw = (scene, from = 0, to = 1, apartment = 1, mix = 1, moving = false, layer=-1) => {
    illuminate(apartment,uniforms.skyPhase.value)
    uniforms.apartment.value = apartment
    const size = renderer.getDrawingBufferSize(display)
    if(layer>=0){
      const cache=layers[layer]
      const change=cache.check(size)
      if (cache.ready && !change.world && !change.camera) {
        uniforms.history.value = history[layer].texture
        paint(present,from,to,mix)
        return false
      }
      cache.ready=true
    }else layers.forEach(cache=>cache.ready=false)
    installShadows(scene)
    const quick = moving && layer<0
    const now=performance.now()
    const adaptive=constrained(now,quick)
    const image=adaptive?movingTarget:target
    const dirty = moved(size)
    if (moving || dirty.world || dirty.camera || layer>=0 || apartment !== 1) samples = 0
    else if (samples === lensSamples) {
      present.render(renderer)
      return false
    }
    else samples++
    // Se acumula el resultado ya expuesto en dos búferes RGBA8. Nunca se lee
    // el destino del fotograma en curso, ni se guarda una mitad del comparador.
    uniforms.sampleIndex.value = samples
    if (samples <= 1) uniforms.history.value = null
    if(samples)lens.expose(samples,size.x,size.y)
    prepareBuffers(size.x,size.y)
    uniforms.colorMap.value = image.texture
    uniforms.depthMap.value = image.depthTexture
    uniforms.ambientMap.value = ambientTarget.texture
    // La visibilidad solar y el rebote pertenecen a la escena. Mover el
    // ojo no vuelve a calcularlos. Vaciar o cambiar una pieza sí lo hace.
    renderer.shadowMap.autoUpdate = false
    renderer.shadowMap.needsUpdate = dirty.world && (solar.intensity>0 || !solar.shadow.map)
    // Cuando se arrastra la hora, la proyección solar responde en cada
    // cuadro. Los rebotes y reflejos de baja frecuencia pueden intercalarse
    // si el ojo no cambia. Soltar el control vuelve a calcular ambos.
    const scrub=quick && !dirty.camera && now<solarSweep
    let capturedGlass=false
    if (dirty.camera || dirty.world || refineGlass) {
      const updateSurfaces = dirty.world || refineGlass
      refineGlass=scrub && now-lastGlass<92
      if (!refineGlass) {
        reflect(scene,camera,apartment === 1 && camera.position.y<2.48,updateSurfaces)
        lastGlass=now
        capturedGlass=apartment===1 && camera.position.y<2.48
      }
    }
    renderer.setRenderTarget(image)
    const prepass=adaptive && !fromPlan && camera.position.y<2.48 && apartment===1
    if(prepass) {
      opaqueDepth(scene)
      const clear=renderer.autoClearDepth
      renderer.autoClearDepth=false
      try {renderer.render(scene,camera)}
      finally {renderer.autoClearDepth=clear}
    }else renderer.render(scene,camera)
    if (volume && apartment>0 && (dirty.world || (!quick && refineLight))) {
      if(!scrub || now-lastBounce>=(capturedGlass?140:54)){
        volume.update(scene,quick)
        lastBounce=now
      }
      refineLight=quick
    }
    renderer.setRenderTarget(ambientTarget)
    shade.render(renderer)
    // Incluye el primer cuadro de una pieza nueva y el último del gesto.
    if(!samples && !adaptive){
      renderer.setRenderTarget(softLight)
      soften.render(renderer)
      uniforms.ambientMap.value=softLight.texture
    }
    // En el recorrido con MSAA la exposición va directa al lienzo. Solo
    // necesitamos guardar el color para integrar, comparar o filtrar.
    if (samples || layer>=0 || adaptive) {
      const buffer = history[layer>=0 ? layer : samples % 2]
      buffer.setSize(size.x, size.y)
      renderer.setRenderTarget(buffer)
      output.render(renderer)
      if(samples)lens.restore()
      uniforms.history.value = buffer.texture
      paint(adaptive?antialias:present,from,to,mix)
      return layer<0 && samples<lensSamples
    }
    paint(output,from,to,mix)
    return apartment===1
  }
  draw.solar=point=>{
    solarSweep=performance.now()+110
    illuminateSky(point)
    updateShadow()
    samples=0
    for(const layer of layers)layer.ready=false
    return point?1-uniforms.skyPhase.value.x:0
  }
  return draw
  function paint(pass,from,to,mix) {
    renderer.setRenderTarget(null)
    if (from > 0 || to < 1) {
      const scale = renderer.getPixelRatio()
      const x = Math.round(display.x * from)
      // WebGLRenderer redondea hacia abajo al convertir al búfer físico.
      const width = Math.round(display.x * to) - x
      renderer.setScissor((x+.001) / scale, 0, (width+.001) / scale, (display.y+.001) / scale)
      renderer.setScissorTest(true)
    }
    // Durante el fundido se dibujan ambos estados 3D desde el mismo ojo.
    // Mezclar después de aplicar las sombras y la exposición evita que se
    // vean las caras interiores que dejaría expuestas un mueble translúcido.
    if (mix < 1) {
      const material = pass.material
      material.blending = T.CustomBlending
      material.blendSrc = T.ConstantAlphaFactor
      material.blendDst = T.OneMinusConstantAlphaFactor
      material.blendAlpha = mix
      renderer.autoClear = false
      pass.render(renderer)
      renderer.autoClear = true
      material.blending = T.NormalBlending
    } else pass.render(renderer)
    renderer.setScissorTest(false)
  }
}
