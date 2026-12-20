// Catálogo local exclusivo de pruebas. Ancho y fondo en centímetros.
// Las tallas carecen de precio, URL y vendedor. Ninguna se incorpora a
// los productos de la propuesta ni se consulta en los portales.
const sizes={
  sofa:[[146,85],[175,90],[210,100]],
  coffee:[[58,45],[90,55],[110,60]],
  rug:[[140,110],[185,140],[230,160]],
  console:[[90,30],[120,38],[155,45]],
  bed:[[90,190],[105,190],[150,200]],
  night:[[30,35],[40,40],[55,48]],
  dining:[[75,50],[85,85],[180,90]],
  chair:[[38,40],[42,48],[48,53]],
  desk:[[80,40],[100,50],[140,70]],
  office:[[40,42],[46,51],[55,60]],
  fridge:[[52,55],[60,64],[75,72]],
  washer:[[55,42],[60,55],[65,64]]
}
export const synthetic=Object.fromEntries(Object.entries(sizes).map(([kind,pairs])=>[
  kind,pairs.map(([width,depth],index)=>({kind,width,depth,sku:'test-'+kind+'-'+index}))
]))

export function trialSet(index,seats) {
  const entries=Object.entries(synthetic).map(([kind,items])=>[kind,items[index]])
  const items=Object.fromEntries(entries)
  items.bed=synthetic.bed[2]
  const compactBeds=[synthetic.bed[1],synthetic.bed[0]]
  for(const item of compactBeds)items[item.sku]=item
  return {items,compactBeds,seats}
}
