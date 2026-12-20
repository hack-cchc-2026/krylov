// Un worker de módulo no hereda el mapa de importación de la ventana.
// Las dos rutas del navegador apuntan al mismo Three.js del servidor local.
export const background = typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope
export const T = await import(background ? '/three/three.module.min.js' : 'three')

// Las piezas de un mismo acabado comparten atributos flotantes. Al reunirlas
// conservamos el orden de los triángulos y los índices originales, sin repetir
// los vértices de cada cara ni crear listas intermedias de números en JS.
export function mergeParts(parts) {
  const geometry = new T.BufferGeometry()
  const count = parts.reduce((n,g)=>n+g.attributes.position.count,0)
  const indexCount = parts.reduce((n,g)=>n+(g.index?.count ?? g.attributes.position.count),0)
  const indices = count >= 65535 ? new Uint32Array(indexCount) : new Uint16Array(indexCount)
  for (const [name,source] of Object.entries(parts[0].attributes)) {
    const values = new Float32Array(count*source.itemSize)
    let start = 0
    for(const g of parts) {
      const array = g.attributes[name].array
      values.set(array,start)
      start+=array.length
    }
    geometry.setAttribute(name,new T.BufferAttribute(values,source.itemSize))
  }
  let vertex=0, offset=0
  const accents=[]
  for(const g of parts) {
    const ids=g.index?.array
    if (ids) {
      for(let i=0;i<ids.length;i++) indices[offset++]=ids[i]+vertex
    } else {
      for(let i=0;i<g.attributes.position.count;i++) indices[offset++]=i+vertex
    }
    if (g.userData.dye) accents.push({vertex,dye:g.userData.dye})
    vertex+=g.attributes.position.count
  }
  geometry.setIndex(new T.BufferAttribute(indices,1))
  if (accents.length) geometry.userData.accents=accents
  return geometry
}

// Los elementos fijos son de uso exclusivo del grupo y pueden pasar directamente
// al visor. El taller siempre crea buffers propios para transferirlos al cliente.
export function mergeStatic(parts) {
  return parts.length===1 ? parts[0] : mergeParts(parts)
}
