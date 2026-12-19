import { Color, MathUtils } from 'three'
import { maps } from './envelope.js'

// La posición del sol llega en coordenadas del modelo. El paisaje representa
// el contexto de una ciudad, no la vista ni los edificios vecinos de la unidad.
function atmosphere(material,uniforms) {
  const compile=material.onBeforeCompile
  const key=material.customProgramCacheKey()+'/atmosphere'
  material.customProgramCacheKey=()=>key
  material.onBeforeCompile=function(shader,renderer) {
    compile.call(this,shader,renderer)
    Object.assign(shader.uniforms,uniforms)
    shader.vertexShader='varying vec3 towardSky;\n'+shader.vertexShader.replace('#include <project_vertex>',`
      #include <project_vertex>
      towardSky = (modelMatrix*vec4(transformed,1.)).xyz - cameraPosition;
    `)
    shader.fragmentShader='uniform vec3 sunRay; uniform vec3 skyPhase; varying vec3 towardSky;\n'+
      shader.fragmentShader.replace('#include <opaque_fragment>',`
        if(skyPhase.x>=0.) {
          vec3 viewDir=normalize(towardSky);
          float day=skyPhase.x, warmth=skyPhase.y;
          float height=smoothstep(-.025,.45,viewDir.y);
          float peak=clamp(dot(viewDir,sunRay),0.,1.);
          float distanceToSun=length(viewDir-sunRay);
          vec3 city=outgoingLight;
          float brightness=dot(city,vec3(.26,.61,.13));
          // La bóveda se vuelve azul en el crepúsculo. El resplandor se
          // concentra en la dirección solar y va desapareciendo bajo el horizonte.
          float ridge=smoothstep(.53,.593,vMapUv.y);
          float dusk=warmth*skyPhase.z;
          vec3 orange=vec3(1.,.43,.135);
          vec3 sky=city*mix(vec3(.92,.96,1.03),vec3(1.15,.70,.43),dusk*(1.-height));
          sky+=orange*(.06+.38*pow(peak,6.))*dusk*ridge;
          vec3 night=vec3(.016,.033,.072)*(.32+ridge*.53)*(city+.08);
          // Las luces de la ciudad se distribuyen solo entre las fachadas
          // visibles, bajo el perfil de las montañas. La semilla es espacial.
          float skyline=smoothstep(.32,.44,vMapUv.y)*(1.-smoothstep(.474,.50,vMapUv.y));
          if(skyline>0. && day<.92){
            vec2 cell=vMapUv*vec2(578.,205.);
            vec3 random=fract(floor(cell).xyx*vec3(.113,.103,.207));
            random+=dot(random,random.yzx+29.3);
            vec3 seed=fract((random.xxy+random.yzz)*random.zyx);
            vec2 lamp=fract(cell)-mix(vec2(.25),vec2(.75),seed.xy);
            float halo=exp(-dot(lamp,lamp)*19.);
            float power=smoothstep(.26,.81,brightness)*step(.885,seed.z);
            night+=mix(vec3(.68,.87,1.),vec3(1.,.57,.18),smoothstep(.895,.907,seed.z))
               *skyline*power*halo*1.14*(1.-smoothstep(.15,.85,day));
          }
          vec3 haze=orange*dusk*ridge*(1.-height)*(.19+.74*pow(peak,10.));
          vec3 disc=mix(vec3(1.),vec3(1.,.72,.37),warmth)
            *(12.*(1.-smoothstep(.004,.0054,distanceToSun))+.031/(.012+distanceToSun));
          outgoingLight=mix(night,sky,day)+haze+disc*ridge*day*skyPhase.z;
        }
        #include <opaque_fragment>`)
  }
}

const smooth=MathUtils.smoothstep
const amber=new Color(0xff9d60), white=new Color(0xfff2e1)
const blue=new Color(0xe1edff), cream=new Color(0xffebda)
const twilight=new Color(0xffd7b8), tungsten=new Color(0xffd4aa)
const lamp=new Color(0xffbf7f), ground=new Color(0xffddbe)
const net=new Color(0x82694f), cloudy=new Color(0xf3f9ff)

// La orientación se aplica sin reconstruir el modelo ni sus programas WebGL.
// La altura determina dirección y visibilidad del sol. La radiancia del
// cielo y de las lámparas son aproximaciones artísticas de un día despejado.
export function solarLighting(scene,plan,openings,sun,uniforms) {
  const sky=scene.children.find(o=>o.isHemisphereLight)
  const fill=scene.children.find(o=>o.isDirectionalLight && o!==sun)
  const frustum=sun.shadow.camera
  const curtains=new Set()
  scene.traverse(o=>{
    const mat=o.material
    if(!mat?.isMeshBasicMaterial)return
    if(mat.map===maps.andes)atmosphere(mat,uniforms)
    if(mat.vertexColors && mat.forceSinglePass && mat.transparent)curtains.add(mat)
  })
  const lights=[sky,sun,fill]
  const initial=lights.map(light=>({
    position:light.position.clone(),color:light.color.clone(),intensity:light.intensity
  }))
  const originalCurtains=Array.from(curtains,mat=>[mat,mat.color.clone()])
  const groundColor=sky.groundColor.clone(), ambient=scene.environmentIntensity
  const frame={left:frustum.left,right:frustum.right,bottom:frustum.bottom,top:frustum.top,far:frustum.far}
  const direction=uniforms.sunRay.value, phase=uniforms.skyPhase.value
  const radius=plan?Math.hypot(plan.width*.5,plan.depth*.5,plan.height)+.35:5.05
  const height=plan?plan.height:2.6
  function restore(){
    lights.forEach((light,i)=>{
      light.position.copy(initial[i].position)
      light.color.copy(initial[i].color)
      light.intensity=initial[i].intensity
    })
    sky.groundColor.copy(groundColor)
    scene.environmentIntensity=ambient
    originalCurtains.forEach(([m,c])=>m.color.copy(c))
    direction.copy(sun.position).normalize()
    phase.set(-1,0,0)
    Object.assign(frustum,frame)
    frustum.updateProjectionMatrix()
  }
  return point=>{
    if(!point)return restore()
    direction.set(point.x,point.y,point.z).normalize()
    const elevation=point.altitude
    const day=smooth(elevation,-7,11)
    const glow=smooth(elevation,-9,1)
    const warm=1-smooth(elevation,0,33)
    const beam=smooth(elevation,0,9)
    phase.set(day,warm,glow)
    // La proyección del mapa debe contener el departamento a cualquier
    // azimut, también cuando el sol está sobre las esquinas de la planta.
    const high=Math.max(0,direction.y)
    const spread=radius*high
    const limit=height*Math.hypot(direction.x,direction.z)
    Object.assign(frustum,{left:-radius,right:radius,bottom:-spread-.28,top:spread+limit+.32,far:4*radius+height})
    frustum.updateProjectionMatrix()
    sun.position.copy(direction).multiplyScalar(2*radius+height)
    sun.color.copy(white).lerp(amber,warm*.82)
    // Los planos sin vanos reconocibles reciben solamente luz ambiente.
    const glass=plan?(openings?1:0):smooth(direction.z,0,.13)
    sun.intensity=beam*glass*(plan?6.15:7.75)
    sky.color.copy(blue).lerp(cream,warm*glow).lerp(twilight,1-day)
    sky.groundColor.copy(ground).lerp(lamp,warm*.56)
    sky.intensity=plan ? .47+1.0*day : .336+.254*day
    fill.color.copy(tungsten).lerp(blue,day)
    fill.intensity=plan ? .64-.27*day : .34-.21*day
    scene.environmentIntensity=.033+.119*day
    const cloth=net.clone().lerp(cloudy,day).multiplyScalar(.44+.56*day)
    for(const [mat,original] of originalCurtains)mat.color.copy(original).multiply(cloth)
  }
}
