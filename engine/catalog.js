// Datos sintéticos. Las medidas se expresan en cm y los precios brutos en pesos chilenos.
export const suppliers = {
  'Trama 42': { fee: 30000, time: '08:00–09:30', days: [1, 2, 3, 4, 5, 6] },
  'Veta Nueve': { fee: 25000, time: '09:30–11:00', days: [1, 2, 3, 4, 5, 6] },
  'Voltio 8': { fee: 20000, time: '11:00–12:30', days: [1, 2, 3, 4, 5] }
}

const [textiles, wood, appliances] = Object.keys(suppliers)
const entries = []
function add(kind, name, width, depth, height, price, assembly, supplier, lead) {
  const variant = entries.filter(p => p.kind === kind).length
  entries.push({ kind, sku: kind.toUpperCase() + '-' + (variant + 1), variant, name,
    width, depth, height, price, assembly, supplier, lead })
}

add('sofa', 'Sofá Duna · lino', 195, 92, 84, 425000, 15000, textiles, 2)
add('sofa', 'Sofá Greda · terracota', 205, 95, 81, 455000, 15000, textiles, 2)
add('sofa', 'Sofá Prado · oliva', 190, 86, 84, 378000, 15000, wood, 6)
add('sofa', 'Sofá Niebla · gris', 222, 96, 90, 355000, 15000, textiles, 2)

add('bed', 'Cama Alba · roble', 155, 202, 105, 595000, 35000, textiles, 2)
add('bed', 'Cama Bosque · nogal', 161, 204, 97, 655000, 35000, wood, 3)
add('bed', 'Cama Tilo · arcilla', 145, 199, 99, 539000, 32000, textiles, 6)
add('night', 'Velador Bruma · roble', 41, 39, 82, 46000, 2500, wood, 1)
add('night', 'Velador Senda · nogal', 44, 41, 83, 39000, 2500, textiles, 2)

add('dining', 'Mesa Círculo · roble', 86, 86, 75, 179000, 15000, wood, 1)
add('dining', 'Mesa Óvalo · nogal', 92, 83, 76, 152000, 10000, textiles, 2)
add('dining', 'Mesa Piedra · travertino', 80, 76, 75, 224000, 15000, wood, 6)
add('chair', 'Silla Ría · roble', 46, 47, 83, 74000, 5000, wood, 1)
add('chair', 'Silla Nativa · nogal', 45, 48, 79, 89000, 5000, wood, 2)
add('chair', 'Silla Tinta · negra', 43, 49, 81, 56000, 5000, textiles, 3)

add('console', 'TV + rack Canal · roble', 135, 36, 117, 196000, 10000, wood, 1)
add('console', 'TV + rack Lagos · nogal', 142, 38, 115, 219000, 10000, wood, 3)
add('console', 'TV + rack Umbral · negro', 124, 36, 111, 152000, 10000, textiles, 4)
add('coffee', 'Centro Río · roble', 88, 55, 39, 134000, 0, wood, 1)
add('coffee', 'Centro Cala · nogal', 92, 60, 36, 159000, 0, wood, 3)
add('coffee', 'Centro Sur · negra', 74, 54, 38, 97000, 0, textiles, 2)
add('rug', 'Alfombra Litoral · arena', 230, 175, 1, 84000, 0, textiles, 2)
add('rug', 'Alfombra Valle · greda', 214, 162, 1, 72000, 0, textiles, 1)

add('fridge', 'Refrigerador Austral · inox', 67, 67, 184, 379000, 15000, appliances, 2)
add('fridge', 'Refrigerador Laja · pizarra', 70, 66, 176, 418000, 15000, appliances, 2)
add('fridge', 'Refrigerador Hielo · blanco', 61, 60, 160, 319000, 15000, appliances, 5)
add('washer', 'Lavadora Marea · inox', 60, 58, 85, 299000, 20000, appliances, 1)
add('washer', 'Lavadora Lago · pizarra', 60, 60, 85, 269000, 20000, appliances, 3)

add('desk', 'Escritorio Claro · roble', 106, 51, 76, 129000, 10000, wood, 2)
add('desk', 'Escritorio Sombra · nogal', 96, 48, 75, 104000, 10000, wood, 3)
add('office', 'Silla Isla · natural', 52, 53, 88, 80000, 5000, wood, 2)
add('office', 'Silla Faro · nogal', 51, 52, 85, 72000, 5000, textiles, 3)

export const catalog = entries
export const bySku = Object.fromEntries(catalog.map(p => [p.sku, p]))
export const defaults = Object.fromEntries(catalog.filter(p => !p.variant).map(p => [p.kind, p.sku]))

// Metros y grados. El frente del mueble apunta hacia +Z cuando el ángulo es cero.
export const placements = [
  { kind: 'sofa', x: 3.23, z: 1.05, angle: -90 },
  { kind: 'bed', x: -2.7, z: 1.19, angle: 90 },
  { kind: 'night', x: -3.48, z: .03, angle: 90 },
  { kind: 'night', x: -3.48, z: 2.36, angle: 90 },
  { kind: 'dining', x: 1.78, z: -.88, angle: 0 },
  { kind: 'chair', x: 1.05, z: -.88, angle: 90 },
  { kind: 'chair', x: 2.51, z: -.88, angle: -90 },
  { kind: 'console', x: -.69, z: .98, angle: 90 },
  { kind: 'coffee', x: 2, z: 1.05, angle: -90 },
  { kind: 'rug', x: 2.25, z: 1.05, angle: -90 },
  { kind: 'fridge', x: 3.38, z: -2.4, angle: 0 },
  { kind: 'washer', x: .56, z: -2.44, angle: 0 },
  { kind: 'desk', x: .62, z: 2.48, angle: 180 },
  { kind: 'office', x: .62, z: 1.88, angle: 0 }
]
