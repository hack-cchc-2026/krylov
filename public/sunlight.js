import { ShaderChunk, Vector3 } from 'three'

// PCSS en metros. Un disco aparente algo mayor que el solar modela la
// difusión del visillo. Cada exposición gira la secuencia de muestras.
// Durante el movimiento se conserva el contacto con un disco más económico.
const solarDisk = `
  // Descartar rayos que chocarían inequívocamente con la losa o el
  // muro lateral de Olivo antes de buscar bloqueadores en la textura.
  vec3 place = cameraPosition - transpose(mat3(viewMatrix)) * vViewPosition;
  vec2 glass = place.xy + toSun.xy / max(.002,toSun.z) * (2.84-place.z);
  if(sunScale.z>0. && place.z<2.8 && place.y<2.54 && abs(place.x)<3.79
      && (glass.y>2.78 || abs(glass.x)>4.12))return 0.;
  vec2 stepAngle = vec2(-.737369, .675490);
  mat2 spin = mat2(stepAngle, vec2(-stepAngle.y, stepAngle.x));
  float pixelNoise = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711,.00584))));
  float phi = 6.28318 * fract(.381966*sunSample+pixelNoise);
  vec2 direction = vec2(cos(phi),sin(phi));
  float blockers = 0.;
  float separation = 0.;
  int searchSteps = sunSample > 0. ? 8 : 4;
  int steps = sunSample > 0. ? 16 : 8;
  // El muestreo central conserva la sombra de un canto o de una pata.
  for(int i=0;i<searchSteps;i++){
    vec2 offset = sunScale.xy * direction * (.047*float(i)/float(searchSteps));
    float z = unpackRGBAToDepth(texture2D(shadowMap, shadowCoord.xy+offset));
    float dist = (shadowCoord.z-z)*abs(sunScale.z);
    float hit = step(.002,dist);
    blockers += hit;
    separation += dist*hit;
    direction = spin * direction;
  }
  // Una superficie a pleno sol no requiere volver a muestrear el disco
  // de penumbra. La primera consulta incluye siempre el texel central.
  shadow = 1.;
  if(blockers>0.){
    float radius = clamp(.0196*separation/blockers,.0036,.115);
    float visibility=0.;
    for(int i=0;i<steps;i++){
      vec2 offset = sunScale.xy * direction * (radius * sqrt((float(i)+.35)/float(steps)));
      visibility += texture2DCompare(shadowMap, shadowCoord.xy+offset, shadowCoord.z);
      direction = spin * direction;
    }
    shadow = visibility / float(steps);
  }
  // La transmisión de los vanos de Olivo solo corresponde a esa fachada.
  if (sunScale.z>0.) {
    float veil = smoothstep(3.04,3.68,abs(glass.x));
    float high = smoothstep(1.26,2.26,glass.y);
    float east = smoothstep(1.95,2.69,place.x);
    shadow *= (1.-.865*high*east)*(1.-.72*veil);
  }
`

const source = ShaderChunk.shadowmap_pars_fragment
const begin = source.indexOf('vec2 texelSize',source.indexOf('float getShadow('))
const end = source.indexOf('#elif defined( SHADOWMAP_TYPE_PCF_SOFT )',begin)
// Si una futura versión de Three cambia el bloque, conservar su PCF.
const filtered = begin>=0 && end>begin
  ? 'uniform vec3 toSun; uniform vec3 sunScale; uniform float sunSample;\n'+source.slice(0,begin)+solarDisk+source.slice(end)
  : source

// Un aplique fuera de alcance aporta cero. También el sol a espaldas
// del acabado. Evitar evaluar el BRDF y la penumbra en esos fragmentos
// conserva los mismos materiales, muestras y resolución al mover la cámara.
const direct = ShaderChunk.lights_fragment_begin
  .replace('directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap',
    'directLight.visible && receiveShadow && dot( geometryNormal, directLight.direction ) > 0. && directLight.color != vec3(0.) ) ? getShadow( directionalShadowMap')
  .replaceAll('RE_Direct( directLight,',
    'if ( directLight.visible && dot( geometryNormal, directLight.direction ) > 0. && directLight.color != vec3(0.) ) RE_Direct( directLight,')

// Si las cuatro esquinas del emisor quedan detrás de la superficie,
// tanto la reflexión difusa como la especular reciben energía cero.
// No hace falta evaluar dos integrales LTC para esa luz.
const area = ShaderChunk.lights_physical_pars_fragment.replace(
  'vec3 lightColor = rectAreaLight.color;', `
    vec3 lightColor = rectAreaLight.color;
    vec3 directionToLight = lightPos - position;
    float extent = abs(dot(normal,halfWidth)) + abs(dot(normal,halfHeight));
    if (dot(normal,directionToLight) + extent <= 0. ||
        dot(cross(halfWidth,halfHeight),directionToLight) <= 0.) return;`)

const solarSettings = new WeakMap()
// Distancias de la cámara de sombra de cada visor, incluso al precalentar
// el programa del mueble antes de incorporarlo al departamento.
export function sunExposure(renderer,camera,fromPlan,sunSample,toSun) {
  const sunScale={value:new Vector3()}
  solarSettings.set(renderer,{sunSample,sunScale,toSun})
  function refresh(){
    const {left,right,bottom,top,near,far}=camera
    sunScale.value.set(1/(right-left),1/(top-bottom),(far-near)*(fromPlan?-1:1))
  }
  refresh()
  return refresh
}

const ready = new WeakSet()
function prepare(object) {
  const mat = object.material
  if (!mat?.isMeshStandardMaterial || ready.has(mat)) return
  ready.add(mat)
  const compile = mat.onBeforeCompile
  const key = mat.customProgramCacheKey() + '/sunlight'
  mat.customProgramCacheKey = () => key
  mat.needsUpdate = true
  mat.onBeforeCompile = function(shader,renderer) {
    compile.call(this,shader,renderer)
    const settings = solarSettings.get(renderer)
    if(!settings)return
    Object.assign(shader.uniforms,settings)
    shader.fragmentShader = shader.fragmentShader.replace('#include <shadowmap_pars_fragment>',filtered)
      .replace('#include <lights_physical_pars_fragment>',area)
    // El barniz puede tener una segunda normal independiente.
    if(!mat.isMeshPhysicalMaterial)shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_begin>',direct)
  }
}
export function installShadows(scene) {
  scene.traverseVisible(prepare)
}
