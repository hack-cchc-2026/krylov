// La clave identifica la instancia, no el SKU. Dos sillas del mismo modelo
// se mueven por separado y conservan sus lugares si cambia el proveedor.
export function furnitureKey(placements,index) {
  return placements[index].id ?? legacyFurnitureKey(placements,index)
}

// La barra, la voz y las propuestas anteriores numeran por tipo. Se sigue
// aceptando esa dirección, pero los nuevos cambios se anclan al recinto.
export function legacyFurnitureKey(placements,index) {
  const {kind}=placements[index]
  return kind+':'+placements.slice(0,index).filter(p=>p.kind===kind).length
}

// El borrador solo puede modificar el apoyo y el giro. Las tres medidas
// pertenecen al producto que el servidor seleccionó para esta instancia.
export function validMove(move) {
  return !!move && typeof move==='object' && !Array.isArray(move) && Object.keys(move).length===3 &&
    [move.x,move.z].every(value=>Number.isFinite(value) && Math.abs(value)<=100) &&
    Number.isFinite(move.angle) && move.angle>=0 && move.angle<360
}

export function positionFurniture(placements,moves) {
  if(!moves || !Object.keys(moves).length)return {placements}
  // Las reservas del olivo y la cocina siguen ancladas al departamento.
  // Tampoco se debe mutar la distribución compartida de la unidad piloto.
  return {basePlacements:placements,placements:placements.map((place,i)=>{
    const move=moves[furnitureKey(placements,i)] ?? moves[legacyFurnitureKey(placements,i)]
    return move ? {...place,x:move.x,z:move.z,angle:move.angle} : place
  })}
}
