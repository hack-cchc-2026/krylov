import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { day } from './ui.js'

// Cada bandeja reúne las instancias del despacho confirmado en el borrador.
// Los muebles no cambian de tamaño cuando pasan de la planta al calendario.
export function buildBatches(scene, stage) {
  const trays = []
  const screen = new T.Vector3()
  const palette = [0xf4ead3, 0xe2e4c8, 0xd2d8ce]
  let span = 8
  function layout(queue, pieces) {
    for (const tray of trays) {
      scene.remove(tray.mesh)
      tray.mesh.geometry.dispose()
      tray.mesh.material.dispose()
      tray.tag.remove()
    }
    trays.length = 0
    const groups = queue.map((row) => pieces.filter((p) => p.item.supplier === row.supplier))
    const width = (group) => group.reduce((w, p) => w + p.item.width * 0.01 + 0.24, 0)
    span = Math.max(7.6, ...groups.map(width)) + 0.35
    groups.forEach((group, index) => {
      const row = queue[index]
      const depth = index - (groups.length - 1) * 0.5
      const z = depth * 2.71
      const y = 1.8 - depth * 1.44
      let cursor = -width(group) * 0.5 + 0.12
      for (const p of group) {
        const w = p.item.width * 0.01
        p.target.set(cursor + w / 2, y, z)
        cursor += w + 0.24
      }
      const mesh = new T.Mesh(
        new RoundedBoxGeometry(span, 0.16, 2.39, 3, 0.074),
        new T.MeshStandardMaterial({ color: palette[index], roughness: 0.45 }),
      )
      mesh.castShadow = true
      mesh.receiveShadow = true
      mesh.visible = false
      scene.add(mesh)
      const tag = document.createElement('span')
      tag.className = 'batch'
      tag.dataset.batch = index
      tag.textContent = index + 1 + ' · ' + row.supplier + '   /   ' + day(row.date)
      stage.append(tag)
      trays.push({ mesh, y, z, tag, name: row.supplier })
    })
  }
  function update(t, camera, filter, showLabels) {
    for (const { mesh, y, z, tag, name } of trays) {
      mesh.visible = t > 0.12 && (!filter || filter === name)
      mesh.scale.setScalar(Math.max(0.001, (t - 0.12) / 0.88))
      mesh.position.set(0, y - 0.08 - 4 * (1 - t), z)
      tag.hidden = !showLabels || !mesh.visible || t < 0.79
      if (!tag.hidden) {
        screen.set(-span / 2 + 0.28, y - 0.04, z + 1.21).project(camera)
        tag.style.transform =
          'translate(' +
          Math.round((0.5 + 0.5 * screen.x) * stage.clientWidth) +
          'px,' +
          Math.round((0.5 - 0.5 * screen.y) * stage.clientHeight) +
          'px) translateY(-30%)'
        tag.style.opacity = Math.min(1, (t - 0.79) * 6)
      }
    }
  }
  return {
    layout,
    update,
    get distance() {
      return Math.max(17.5, span * 1.77)
    },
  }
}
