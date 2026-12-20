import * as T from 'three'

// El servidor ya expandió las simetrías de las 24 piezas de HABITA.
// Repartir el presupuesto entre ellas limita también sofás y camas con muchos cojines.
const maxParts = 24 * 4
const maxTriangles = 72000
const radians = T.MathUtils.degToRad
const meters = cm => cm / 100

// La retícula concentra vértices en los biseles. El centro de cada cara se
// subdivide solo para el abombamiento del tapizado y las curvas de HABITA.
function padded(type, size, bend, arch, budget) {
  const thickness = Math.min(...size)
  const cushion = type === 'cushion'
  const radius = type === 'box' ? Math.min(.0025, thickness * .08) : thickness * (cushion ? .355 : .215)
  const limit = 2 * Math.floor(Math.sqrt(budget / 12) / 2)
  const edges = Math.min(type === 'box' ? 1 : 3, limit / 2 - 1)
  const segments = size.map((side, axis) => {
    const curved = (axis === 0 && bend) || (axis === 1 && arch)
    const middle = cushion ? Math.min(24, 2 * Math.ceil(4 * side / thickness)) : 1
    return Math.min(limit, 2 * edges + Math.max(middle, curved ? 24 : 1))
  })
  const geometry = new T.BoxGeometry(2, 2, 2, ...segments)
  const { position, normal } = geometry.attributes
  const inner = size.map(length => length / 2 - radius)
  const thin = size.indexOf(thickness), a = (thin + 1) % 3, b = (thin + 2) % 3
  const point = new T.Vector3(), core = new T.Vector3(), direction = new T.Vector3()
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i)
    for (let axis = 0; axis < 3; axis++) {
      const t = point.getComponent(axis), n = segments[axis]
      const step = (1 - Math.abs(t)) * n / 2
      const distance = step < edges ? size[axis] / 2 - radius * step / edges
        : inner[axis] * (n - 2 * step) / (n - 2 * edges)
      point.setComponent(axis, Math.sign(t) * distance)
      core.setComponent(axis, Math.sign(t) * Math.min(distance, inner[axis]))
    }
    direction.subVectors(point, core).normalize()
    normal.setXYZ(i, direction.x, direction.y, direction.z)
    point.copy(core).addScaledVector(direction, radius)
    if (cushion) {
      const u = point.getComponent(a) * 2 / size[a], v = point.getComponent(b) * 2 / size[b]
      const puff = .134 * (1 - u * u) * (1 - v * v)
      point.setComponent(thin, point.getComponent(thin) * (1 + puff) / 1.134)
    }
    position.setXYZ(i, point.x, point.y, point.z)
  }
  return geometry
}

// El largo de la pieza corresponde a la cuerda del arco. La curva positiva
// adelanta los extremos hacia +Z, tanto a lo ancho como a lo alto.
function bent(geometry, span, degrees, axis) {
  const angle = radians(Math.min(Math.abs(degrees), 180))
  const radius = span / (2 * Math.sin(angle / 2)), sign = Math.sign(degrees)
  const p = geometry.attributes.position
  for (let i = 0; i < p.count; i++) {
    const t = angle * p.getComponent(i, axis) / span
    const r = radius - sign * p.getZ(i)
    p.setComponent(i, axis, r * Math.sin(t))
    p.setZ(i, sign * (radius - r * Math.cos(t)))
  }
}

function shape(part, budget) {
  const size = part.size.map(meters)
  const type = part.shape
  const round = type === 'cylinder' || type === 'leg'
  const bend = !round && Math.abs(part.bend) >= 3
  const arch = Math.abs(part.arch) >= 3
  const radial = Math.min(48, 4 * Math.floor(Math.sqrt(budget) / 4))
  if (type === 'sphere') return new T.SphereGeometry(.5, radial, radial / 2).scale(...size)
  const rings = arch ? Math.min(24, Math.floor(budget / (2 * radial)) - 1) : 1
  const geometry = round
    ? new T.CylinderGeometry(.5, type === 'leg' ? .27 : .5, 1, radial, rings).scale(...size)
    : padded(type, size, bend, arch, budget)
  if (bend) bent(geometry, size[0], part.bend, 0)
  if (arch) bent(geometry, size[1], part.arch, 1)
  if (bend || arch || type === 'cushion') geometry.computeVertexNormals()
  return geometry
}

// Relieves periódicos neutros. Se conserva el color estimado de la pieza
// sin hornear las sombras de la foto ni guardar sus píxeles en el modelo.
function relief(type) {
  const n = 128, pixels = new Uint8Array(n * n * 4)
  const heights = new Float32Array(n * n)
  let seed = 403
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const noise = (seed = seed * 16807 % 2147483647) / 2147483647 - .5
    const u = 2 * Math.PI * x / n, v = 2 * Math.PI * y / n
    const grain = 9 * v + Math.sin(u + 3 * v) + .3 * Math.sin(4 * u + v)
    heights[y * n + x] = type === 'wood' ? .14 * Math.sin(grain) + .05 * Math.sin(4 * grain) + .08 * noise
      : type === 'fabric' ? .18 * (Math.cos(32 * u) + Math.sin(32 * v)) + .14 * noise : .32 * noise
  }
  const height = (x, y) => heights[((y + n) % n) * n + (x + n) % n]
  const normal = new T.Vector3()
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    normal.set(height(x - 1, y) - height(x + 1, y), height(x, y - 1) - height(x, y + 1), 1).normalize()
    const i = (y * n + x) * 4
    pixels[i] = 128 + 127 * normal.x
    pixels[i + 1] = 128 + 127 * normal.y
    pixels[i + 2] = 128 + 127 * normal.z
    pixels[i + 3] = 255
  }
  const map = new T.DataTexture(pixels, n, n)
  map.wrapS = map.wrapT = T.RepeatWrapping
  const repeat = type === 'wood' ? 1 : 4
  map.repeat.set(repeat, repeat)
  map.generateMipmaps = true
  map.minFilter = T.LinearMipmapLinearFilter
  map.magFilter = T.LinearFilter
  map.needsUpdate = true
  return map
}

const roughness = { matte:.72, gloss:.26, metal:.28, fabric:.93, wood:.49, leather:.44 }
function surface({ material, color }, maps) {
  if (['fabric', 'wood', 'leather'].includes(material) && !maps.has(material)) maps.set(material, relief(material))
  return new T.MeshStandardMaterial({
    color, roughness:roughness[material], metalness:material === 'metal' ? .85 : 0,
    normalMap:maps.get(material) ?? null
  })
}

// Las medidas se obtienen de los vértices transformados, no de las cajas
// originales. El servidor usa la misma geometría sin crear materiales ni DOM.
function assemble(spec, render) {
  if (!spec.parts?.length || spec.parts.length > maxParts) throw new Error('Cantidad de piezas inválida.')
  const budget = Math.floor(maxTriangles / spec.parts.length)
  const group = new T.Group(), maps = new Map()
  group.name = spec.name
  for (const part of spec.parts) {
    const mesh = new T.Mesh(shape(part, budget), render ? surface(part, maps) : null)
    mesh.name = part.name
    mesh.castShadow = mesh.receiveShadow = true
    mesh.position.fromArray(part.position.map(meters))
    mesh.rotation.set(...part.rotation.map(radians))
    group.add(mesh)
  }
  const bounds = new T.Box3().setFromObject(group, true)
  return { group, bounds }
}

export function buildModel(spec) {
  const { group, bounds } = assemble(spec, true)
  const origin = bounds.getCenter(new T.Vector3())
  origin.y = bounds.min.y
  for (const mesh of group.children) mesh.position.sub(origin)
  const size = bounds.getSize(new T.Vector3()).multiplyScalar(100)
  group.userData.originalSize = { width:size.x, depth:size.z, height:size.y }
  if (spec.transform) resizeModel(group,spec.transform)
  group.updateMatrixWorld(true)
  return group
}

// Escalar desde las medidas de fábrica evita el error acumulado al arrastrar.
// El origen sigue en el centro del apoyo, incluso con piezas curvas o inclinadas.
export function resizeModel(group,{width,depth,height}) {
  const base = group.userData.originalSize
  group.scale.set(width/base.width,height/base.height,depth/base.depth)
}

export function measureModel(spec) {
  const { group, bounds } = assemble(spec, false)
  const size = bounds.getSize(new T.Vector3()).multiplyScalar(100)
  disposeModel(group)
  const {width=size.x,depth=size.z,height=size.y}=spec.transform ?? {}
  return {width,depth,height}
}

export function disposeModel(group) {
  const maps = new Set()
  for (const mesh of group.children) {
    mesh.geometry.dispose()
    if (mesh.material?.normalMap) maps.add(mesh.material.normalMap)
    mesh.material?.dispose()
  }
  for (const map of maps) map.dispose()
  group.clear()
}

// Exportación en el navegador sin arrastrar la posición del mueble en la visita.
export async function exportGLB(group) {
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js')
  const model = new T.Group()
  model.name = group.name
  model.scale.copy(group.scale)
  for (const mesh of group.children) model.add(mesh.clone())
  const binary = await new GLTFExporter().parseAsync(model, { binary:true })
  return new Blob([binary], { type:'model/gltf-binary' })
}
