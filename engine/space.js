// Límites en centímetros, antes de girar la pieza. El nicho de la lavadora va bajo cubierta.
export const limits = {
  sofa: [210, 100], bed: [168, 205], night: [45, 50], dining: [92, 88],
  chair: [48, 52], console: [145, 40], coffee: [100, 65], rug: [230, 175],
  fridge: [73, 70, 196], washer: [62, 62, 86], desk: [110, 55], office: [54, 55]
}

// Rectángulos en cm [oeste, norte, este, sur]. Se descuentan zócalos y cabecera.
const bedroom = [-374, -39, -109, 280]
const living = [-91, -280, 377, 280]
const niches = {
  washer: [23, -280, 92, -202],
  fridge: [300, -280, 377, -202]
}
// El barrido real de cada puerta queda dentro del cuadrado reservado.
const clearances = [
  ['cocina', [92, -280, 300, -204]],
  ['acceso a la cocina', [-10, -204, 377, -132]],
  ['apertura de acceso', [-85, -280, 12, -175]],
  ['acceso al baño', [-186, -192, -16, -108]],
  ['circulación de entrada', [-85, -175, -10, 15]],
  ['circulación del estar', [-47, -60, 27, 181]],
  ['paso al dormitorio', [-165, 176, 6, 272]],
  ['cortinas', [-380, 264, -340, 280]],
  ['cortinas', [-149, 264, -105, 280]],
  ['cortinas', [-97, 264, -53, 280]],
  ['cortinas', [310, 264, 377, 280]]
]

function inside([left, back, right, front], [west, north, east, south]) {
  return left >= west && back >= north && right <= east && front <= south
}
function overlap([left, back, right, front], [west, north, east, south]) {
  return left < east && right > west && back < south && front > north
}
function footprint({ x, z, angle }, { width, depth }) {
  const rotated = Math.abs(angle) % 180 === 90
  const halfX = (rotated ? depth : width) / 2
  const halfZ = (rotated ? width : depth) / 2
  const cx = Math.round(x * 100)
  const cz = Math.round(z * 100)
  return [cx - halfX, cz - halfZ, cx + halfX, cz + halfZ]
}

export function inspectSpace(instances) {
  const reasons = new Set()
  const placed = []
  for (const { item, place } of instances) {
    const { kind, name, width, depth, height } = item
    const [w, d, h = 240] = limits[kind]
    if (![width, depth, height].every(n => Number.isFinite(n) && n > 0) ||
        !Number.isFinite(place.angle) || place.angle % 90 !== 0) {
      reasons.add(name + ' requiere medidas válidas y una orientación ortogonal.')
      continue
    }
    if (width > w) reasons.add(name + ' mide ' + width + ' cm de ancho. Hay ' + w + ' cm útiles.')
    else if (depth > d || height > h) reasons.add(name + ' excede el fondo o la altura disponibles.')
    const zone = kind === 'bed' || kind === 'night' ? bedroom : living
    const rect = footprint(place, item)
    if (!inside(rect, zone)) reasons.add(name + ' sale de su ambiente.')
    if (niches[kind] && (!inside(rect, niches[kind]) || place.angle % 360 !== 0))
      reasons.add(name + ' debe quedar en su nicho, con el frente hacia la cocina.')
    for (const [area, space] of clearances) {
      if (overlap(rect, space)) reasons.add(name + ' invade el área de ' + area + '.')
    }
    for (const other of placed) {
      if (!overlap(rect, other.rect)) continue
      const pair = [kind, other.item.kind]
      if (pair.includes('rug') && pair.includes('sofa')) continue
      if (pair.includes('rug') && pair.includes('coffee')) continue
      reasons.add(name + ' se cruza con ' + other.item.name + '.')
    }
    placed.push({ item, rect })
  }
  // La mesa se eleva en la escena para apoyarse sobre la alfombra. También
  // se debe rechazar una mesa totalmente separada, aunque no haya intersección.
  for (const { item, rect } of placed) {
    if (item.kind === 'coffee' && !placed.some(p => p.item.kind === 'rug' && inside(rect, p.rect)))
      reasons.add('La mesa de centro no queda completa sobre la alfombra.')
  }
  return [...reasons]
}
