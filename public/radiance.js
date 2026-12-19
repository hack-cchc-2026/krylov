import * as T from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'

// Una vista ortográfica interior registra luminosidad lineal y altura de
// los acabados, incluida la selección de muebles. Las 32 rebanadas de luz
// indirecta ocupan un único atlas, independiente de la cámara del visitante.
const field = `
  uniform sampler2D radiance, heightMap;
  uniform bool moving;
  void main(){
    vec2 tile = floor(gl_FragCoord.xy/vec2(96.,72.));
    vec2 uv = fract(gl_FragCoord.xy/vec2(96.,72.));
    float h = (tile.y*8.+tile.x+.5)/12.;
    vec3 flux = vec3(0.);
    float cover = 0.;
    vec2 axis = vec2(1.,0.);
    // En la transformación varían las alturas en cada cuadro. Muestrear
    // el mismo radio con menos anillos y refinar al terminar el movimiento.
    int rings = moving ? 26 : 64;
    for(int i=0;i<rings;i++){
      float t = (float(i)+.5)/float(rings);
      float r = .053 + 2.9*t*t;
      vec2 delta = axis*r;
      vec2 q = uv + delta/vec2(8.,6.);
      float surface = 2.54 - 2.75*textureLod(heightMap,q,0.).r;
      float dh = h - surface;
      float d2 = max(.012, r*r + dh*dh);
      // El área de la corona y los dos cosenos de la transferencia difusa.
      // Los elementos detrás de un tabique pertenecen a otro recinto.
      float sameRoom = step(0.,(q.x-.375)*(uv.x-.375));
      float inside = step(abs(q.x-.5),.474)*step(abs(q.y-.5),.466);
      float ring = 2.*r*5.8*t/float(rings);
      float contribution = ring * max(0.,dh) * (.57*max(0.,dh)+.27*r)/(d2*d2);
      vec3 light = textureLod(radiance,q,clamp(log2(r*12.),1.,5.)).rgb;
      flux += min(light,vec3(1.6))*contribution*inside*sameRoom;
      // Las cotas más altas que la sonda reducen el cielo visible.
      float horizon = smoothstep(-.015,.015+r*.65,-dh);
      cover += horizon*inside*sameRoom*exp(-r*2.6)*(.053*64./float(rings));
      axis = mat2(-.737369,.67549,-.67549,-.737369)*axis;
    }
    gl_FragColor = vec4(min(flux,vec3(1.4)),min(cover,1.));
  }
`

// Interpolación trilineal sin cruzar el borde de una rebanada. Se evalúa
// ligeramente fuera del sólido para no recoger el color de su interior.
export const lookup = `
  uniform sampler2D roomMap;
  vec2 atLayer(float i, vec2 uv) {
    return (vec2(mod(i,8.),floor(i/8.))+uv)/vec2(8.,4.);
  }
  vec4 irradiance(vec3 point, vec3 normal) {
    vec3 p = point + normal*.087;
    vec2 uv = clamp(vec2(.5)+p.xz/vec2(8.,-6.),.008,.992);
    float h = clamp(p.y*12.-.5,0.,30.999);
    float i = floor(h);
    return mix(texture2D(roomMap,atLayer(i,uv)),texture2D(roomMap,atLayer(i+1.,uv)),fract(h));
  }`

export function radianceVolume(renderer) {
  const overhead = new T.OrthographicCamera(-4,4,3,-3,.01,2.76)
  overhead.position.set(0,2.55,0)
  overhead.rotation.x = -Math.PI/2
  const input = new T.WebGLRenderTarget(384,288,{
    type:T.HalfFloatType,
    depthTexture:new T.DepthTexture(384,288,T.UnsignedIntType),
    generateMipmaps:true, minFilter:T.LinearMipmapLinearFilter,
  })
  const atlas = new T.WebGLRenderTarget(768,288,{ type:T.HalfFloatType, depthBuffer:false })
  const integrate = new FullScreenQuad(new T.ShaderMaterial({
    uniforms: { moving:{value:false}, radiance:{value:input.texture}, heightMap:{value:input.depthTexture} },
    vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:field, depthTest:false, depthWrite:false,
  }))
  return {
    texture: atlas.texture,
    update(scene,moving) {
      integrate.material.uniforms.moving.value=moving
      renderer.setRenderTarget(input)
      renderer.render(scene,overhead)
      renderer.setRenderTarget(atlas)
      integrate.render(renderer)
    },
  }
}
