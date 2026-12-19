import * as T from 'three'

// Tres cámaras fuera de eje. Cada una mira a través de su propio paño desde
// el punto simétrico al ojo. El plano cercano corta todo lo que hay detrás
// del vidrio. El reflejo mantiene la perspectiva al mover la cámara.
function mirror(screen,skyPhase,vanity=false) {
  const target = new T.WebGLRenderTarget(screen ? 320 : 768, screen ? 180 : vanity ? 768 : 256, {
    type:T.HalfFloatType, generateMipmaps:true, minFilter:T.LinearMipmapLinearFilter,
  })
  const lens = new T.PerspectiveCamera()
  lens.rotation.y = screen ? -Math.PI/2 : vanity ? Math.PI : 0
  const picture = {value:null}, level = {value:0}
  const projection = {value:new T.Matrix4()}
  const bounds = new T.Box3()
  const coated = new WeakSet()
  function coat(mat) {
    if (coated.has(mat)) return
    coated.add(mat)
    const compile = mat.onBeforeCompile
    const key = mat.customProgramCacheKey() + '/mirror/' + (vanity ? 'vanity' : Number(screen))
    mat.customProgramCacheKey = () => key
    mat.onBeforeCompile = function(shader,renderer) {
      compile.call(this,shader,renderer)
      Object.assign(shader.uniforms, { picture, level, mirrorProjection:projection, skyPhase })
      shader.fragmentShader = `
        uniform mat4 mirrorProjection;
        uniform sampler2D picture;
        uniform float level;
        uniform vec3 skyPhase;
      ` + shader.fragmentShader.replace('#include <opaque_fragment>', `
        if(level > 0.) {
          vec3 p = cameraPosition - transpose(mat3(viewMatrix)) * vViewPosition;
          vec4 q = mirrorProjection * vec4(p,1.);
          vec2 coord = q.xy/q.w*.5+.5;
          float rim = pow(1.-saturate(dot(normal,normalize(vViewPosition))),4.);
          vec3 reflected = min(textureLod(picture,coord,${screen?'1.08':'.55'}).rgb,vec3(3.));
          ${vanity ? `
            outgoingLight=mix(outgoingLight,reflected*vec3(.91,.915,.92),.96);
          ` : screen ? `
            outgoingLight = outgoingLight*.56 + reflected * (.065+.125*rim);
          ` : `
            outgoingLight = mix(outgoingLight,reflected,.82);
            float night = skyPhase.x<0. ? 0. : 1.-skyPhase.x;
            outgoingLight=mix(outgoingLight,reflected,night*.85);
            diffuseColor.a = .081 + .31*rim + .19*night;
          `}
        }
        #include <opaque_fragment>
      `)
    }
    mat.needsUpdate = true
  }
  function visibilityBlocked(eye) {
    const bath=eye.x < -1.05 && eye.z < -.54
    return vanity !== bath
  }
  let surface = null, captured = false
  const lastEye = new T.Vector3()
  return {
    set(mesh) {
      captured = false
      surface = mesh
      if (mesh) coat(mesh.material)
    },
    capture(renderer,scene,camera,frustum) {
      if (!surface) return false
      surface.updateWorldMatrix(true,false)
      const geometry = surface.geometry
      if (!geometry.boundingBox) geometry.computeBoundingBox()
      bounds.copy(geometry.boundingBox).applyMatrix4(surface.matrixWorld)
      if (!frustum.intersectsBox(bounds)) return false
      const {min,max} = bounds
      const eye = camera.position
      const axis = screen ? 'z' : 'x'
      if(visibilityBlocked(eye))return false
      const near = vanity ? eye.z-max.z : screen ? eye.x-max.x : min.z-eye.z
      if (near<.042) return false
      // Un giro en el mismo sitio no desplaza el punto de vista reflejado.
      // Cada paño conserva la proyección completa, incluso fuera de pantalla.
      if(captured && eye.distanceToSquared(lastEye)<1e-10)return true
      lastEye.copy(eye)
      captured=true
      lens.position.copy(eye)
      if (screen) lens.position.x -= 2*near
      else lens.position.z += (vanity ? -2 : 2)*near
      lens.projectionMatrix.makePerspective(vanity ? eye.x-max.x : min[axis]-eye[axis],vanity ? eye.x-min.x : max[axis]-eye[axis],
        max.y-eye.y,min.y-eye.y,near,84)
      lens.projectionMatrixInverse.copy(lens.projectionMatrix).invert()
      lens.updateMatrixWorld()
      projection.value.multiplyMatrices(lens.projectionMatrix,lens.matrixWorldInverse)
      renderer.setRenderTarget(target)
      renderer.render(scene,lens)
      return true
    },
    enable(on) {
      picture.value = on ? target.texture : null
      level.value = on ? 1 : 0
    },
  }
}

export function mirrors(renderer,skyPhase) {
  const panes = [mirror(false,skyPhase),mirror(true,skyPhase),mirror(false,skyPhase,true)]
  const frustum = new T.Frustum()
  const clip = new T.Matrix4()
  return (scene,camera,inside,changed) => {
    if (changed) {
      for(const pane of panes) pane.set(null)
      scene.traverseVisible(o=>{
        if (o.material?.name==='window') panes[0].set(o)
        if (o.material?.name==='screen') panes[1].set(o)
        if (o.material?.name==='vanity') panes[2].set(o)
      })
    }
    for (const pane of panes) pane.enable(false)
    if (!inside) return
    frustum.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    // Desacoplar los mapas durante la captura evita la realimentación de
    // texturas y un reflejo de la versión anterior al reemplazar el sofá.
    const visible = panes.map(pane=>pane.capture(renderer,scene,camera,frustum))
    panes.forEach((pane,i)=>pane.enable(visible[i]))
  }
}
