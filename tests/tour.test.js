import test from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Vector3 } from 'three'
import { bySku, catalog, placements } from '../engine/catalog.js'
import { listings } from '../market/catalog.js'
import { canVisit, inspection, interiorPath, rooms } from '../public/tour.js'
import { proposalCamera } from './render-proposal.js'

// Probar todas las variantes a la vez equivale a comprobar la unión de sus huellas.
const pieces = placements.flatMap(place => [...catalog,...listings]
  .filter(item => item.kind === place.kind)
  .map(item => ({ place, item })))

function eye([x, y, z, azimuth, elevation, distance]) {
  return new Vector3().setFromSphericalCoords(distance, Math.PI / 2 - elevation, azimuth)
    .add(new Vector3(x, y, z))
}

const views = Object.entries({ ...rooms, ...inspection }).map(([name, pose]) => [name, eye(pose)])

test('portada · ambas visitas entran y salen de frente sin invertir la inclinación', () => {
  const start = proposalCamera(rooms, true, 0)
  for (const work of [true, false]) {
    const shot = n => proposalCamera(rooms, work, n)
    const room = work ? rooms.ventana : rooms.piloto
    const opening = shot(0)
    assert.ok(new Vector3(...opening.position).distanceTo(new Vector3(...start.position)) < 1e-6)
    for (const key of ['yaw', 'pitch', 'fov', 'offsetX', 'offsetY']) assert.equal(opening[key], start[key])
    assert.deepEqual(shot(135), shot(831))
    assert.ok(eye(room).distanceTo(new Vector3(...shot(309).position)) < 1e-6)
    // Comparar el descenso con el ascenso reproducido al revés, a 60 fps.
    for (const at of [i => 135 + i, i => 831 - i]) {
      let previous = shot(at(0))
      for (let i = 1; i <= 174; i++) {
        const frame = shot(at(i))
        const [x, y, z] = frame.position
        assert.ok(Math.abs(frame.yaw - room[3]) < 1e-6)
        assert.ok(y <= previous.position[1])
        assert.ok(frame.pitch <= previous.pitch && previous.pitch - frame.pitch < Math.PI / 180)
        if (y <= 2.6) assert.ok(canVisit(x, z, pieces))
        previous = frame
      }
    }
  }
})

test('cada ambiente y ficha conserva un punto de vista libre, incluso con teletrabajo', () => {
  assert.deepEqual(new Set(Object.keys(inspection)), new Set(catalog.map(item => item.kind)))
  for (const [name, { x, y, z }] of views) {
    assert.ok([x, y, z].every(Number.isFinite) && y > 0 && y < 2.58, name)
    assert.ok(canVisit(x, z, pieces), name)
  }
})

test('recorrido de ida y vuelta entre ambientes, fichas y posiciones manuales del pasillo', () => {
  const stops = [...views, ['umbral', new Vector3(-.9, 1, 2)], ['pasillo', new Vector3(-.6, 1, -.2)]]
  // Durante un vuelo la cámara puede pasar por encima de una pieza baja.
  const volumes = pieces.map(({ place, item }) => {
    const size = new Vector3(item.width, item.height, item.depth).multiplyScalar(.01)
    if (Math.abs(place.angle) === 90) [size.x, size.z] = [size.z, size.x]
    return new Box3().setFromCenterAndSize(new Vector3(place.x, size.y / 2, place.z), size)
  })
  for (const [from, a] of stops) for (const [to, b] of stops) {
    if (a === b) continue
    const path = interiorPath(a, b)
    let previous = a
    for (let i = 0; i <= 64; i++) {
      const t = i / 64
      const p = path ? path.getPointAt(t) : a.clone().lerp(b, t)
      const where = `${from} → ${to} (${i}/64)`
      assert.ok(p.distanceTo(previous) < .2, where)
      assert.ok(canVisit(p.x, p.z, []), where)
      assert.ok(!volumes.some(box => box.containsPoint(p)), where)
      if (Math.abs(p.x + 1) < .06) assert.ok(((p.z > 1.76 && p.z < 2.72) || (p.z > -1.85 && p.z < -1.08)) && p.y < 2.2, where)
      previous = p
    }
    assert.ok(previous.distanceTo(b) < 1e-6)
  }
})

test('la caminata respeta el ancho del sofá girado, el recambio y la alfombra transitable', () => {
  const place = placements.find(p => p.kind === 'sofa')
  const pass = (sku, dx, dz) => canVisit(place.x + dx, place.z + dz, [{ place, item: bySku[sku] }])
  assert.ok(pass('SOFA-1', -.8, 0))
  assert.ok(!pass('SOFA-1', 0, .8))
  assert.ok(pass('SOFA-1', 0, 1.11))
  assert.ok(!pass('SOFA-2', 0, 1.11))
  const rug = placements.find(p => p.kind === 'rug')
  assert.ok(canVisit(rug.x, rug.z, pieces.filter(p => p.item.kind === 'rug')))
  assert.ok(!canVisit(rug.x, rug.z, pieces))
})

test('las piezas comerciales y las de ensayo mantienen base, ancho, fondo y alto sin contar sus sombras', async () => {
  const { furniture } = await import('../public/objects.js')
  for (const item of [...catalog,...listings]) {
    const bounds = new Box3()
    for (const mesh of furniture(item).children) {
      if (mesh.material.name === 'contact') continue
      for (const data of Object.values(mesh.geometry.attributes))
        assert.ok(data.array.every(Number.isFinite), item.sku)
      bounds.expandByObject(mesh,true)
    }
    const size = bounds.getSize(new Vector3()).multiplyScalar(100)
    assert.ok(Math.abs(bounds.min.y) < .0001, item.sku)
    assert.ok(size.distanceTo(new Vector3(item.width, item.height, item.depth)) < .001, item.sku)
  }
})

test('el televisor se coloca justo sobre la cubierta del rack elegido', async () => {
  const { furnished } = await import('../public/objects.js')
  for (const rack of listings.filter(p=>p.kind==='console')) for (const tv of listings.filter(p=>p.kind==='tv')) {
    const model = furnished(rack,tv)
    model.updateMatrixWorld()
    const bounds = new Box3().setFromObject(model.getObjectByName(tv.sku),true)
    assert.ok(Math.abs(bounds.min.y - rack.height/100)<.0001, rack.sku+' '+tv.sku)
  }
})
