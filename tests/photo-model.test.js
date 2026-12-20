import test from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Vector3 } from 'three'
import { buildModel, disposeModel, measureModel } from '../public/photo/model.js'

const part = (options = {}) => ({
  name:'Pieza', shape:'box', material:'wood', color:'#b98a5a',
  size:[44, 4, 44], position:[0, 45, 0], rotation:[0, 0, 0], bend:0, arch:0, ...options
})
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < .0001, actual + ' ≠ ' + expected)
const boundsOf = group => new Box3().setFromObject(group, true)

test('HABITA conserva centímetros incluso en sofás de más de dos metros', () => {
  const spec = {name:'Sofá', parts:[part({shape:'rounded', size:[245, 90, 105], position:[60, 52, -22]})]}
  const {width, height, depth} = measureModel(spec)
  near(width, 245)
  near(height, 90)
  near(depth, 105)
  const model = buildModel(spec)
  const bounds = boundsOf(model)
  near(bounds.min.x, -1.225)
  near(bounds.min.y, 0)
  near(bounds.max.z, .525)
  assert.equal(model.name, spec.name)
  disposeModel(model)
})

test('HABITA mide una lavadora con la puerta girada en grados hacia +Z', () => {
  const spec = {name:'Lavadora', parts:[
    part({size:[60, 85, 60], position:[0, 42.5, 0], material:'matte'}),
    part({shape:'cylinder', material:'gloss', size:[45, 4, 45], position:[0, 40, 30], rotation:[90, 0, 0]})
  ]}
  const {width, height, depth} = measureModel(spec)
  near(width, 60)
  near(height, 85)
  near(depth, 62)
  const model = buildModel(spec)
  near(boundsOf(model.children[1]).max.z, .31)
  disposeModel(model)
})

test('HABITA centra el volumen final de un respaldo curvo, cojín y patas arqueadas', () => {
  const spec = {name:'Sillón', parts:[
    part({shape:'rounded', size:[82, 56, 10], position:[0, 69, -36], bend:150, rotation:[-12, 0, 0]}),
    part({shape:'cushion', material:'fabric', size:[70, 20, 68], position:[0, 38, 0]}),
    ...[-1, 1].map(z => part({shape:'leg', size:[4, 29, 4], position:[22, 14.5, z * 28], arch:35 * z})),
    part({shape:'sphere', material:'metal', size:[2, 4, 6], position:[20, 52, 3]})
  ]}
  const original = structuredClone(spec)
  const model = buildModel(spec)
  assert.equal(model.children.length, spec.parts.length)
  const bounds = boundsOf(model), size = bounds.getSize(new Vector3())
  const dimensions = measureModel(spec)
  near(bounds.min.y, 0)
  near(bounds.min.x, -bounds.max.x)
  near(bounds.min.z, -bounds.max.z)
  near(size.x * 100, dimensions.width)
  near(size.y * 100, dimensions.height)
  near(size.z * 100, dimensions.depth)
  assert.ok(boundsOf(model.children[0]).getSize(new Vector3()).z > .32)
  assert.ok(boundsOf(model.children[2]).getSize(new Vector3()).z > .05)
  assert.deepEqual(spec, original)
  disposeModel(model)
})

test('HABITA conserva los colores y libera los relieves compartidos una sola vez', () => {
  const materials = ['wood', 'wood', 'fabric', 'leather', 'metal', 'gloss', 'matte']
  const model = buildModel({parts:materials.map(material => part({material}))})
  let meshes = 0, maps = 0
  for (const mesh of model.children) {
    assert.ok(mesh.castShadow && mesh.receiveShadow && mesh.material.isMeshStandardMaterial)
    assert.equal(mesh.material.color.getHexString(), 'b98a5a')
    mesh.geometry.addEventListener('dispose', () => meshes++)
  }
  const surfaces = model.children.map(mesh => mesh.material)
  assert.equal(surfaces[0].normalMap, surfaces[1].normalMap)
  assert.ok(surfaces[4].metalness > .8 && surfaces[2].roughness > surfaces[5].roughness)
  for (const i of [0, 2, 3]) surfaces[i].normalMap.addEventListener('dispose', () => maps++)
  disposeModel(model)
  assert.equal(meshes, materials.length)
  assert.equal(maps, 3)
  assert.equal(model.children.length, 0)
})

test('HABITA limita la geometría incluso con las 24 piezas repetidas en cuatro esquinas', () => {
  for (const count of [4, 24, 96]) {
    const parts = Array.from({length:count}, () => part({shape:'cushion', bend:90, arch:8}))
    const model = buildModel({parts})
    const triangles = model.children.reduce((sum, mesh) => sum + mesh.geometry.index.count / 3, 0)
    assert.ok(triangles <= 72000)
    assert.ok(model.children.every(mesh => mesh.geometry.attributes.position.array.every(Number.isFinite)))
    disposeModel(model)
  }
  assert.throws(() => buildModel({parts:Array(97).fill(part())}))
})
