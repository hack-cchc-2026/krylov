import { furnished } from './objects.js'

// Transferir los buffers del taller sin serializar a JSON ni crear copias
// de los vértices. Ninguna cámara, textura WebGL o sesión viaja al taller.
const sent = new Set()
function prepare(item) {
  const buffers = []
  function pack(node) {
    const part = {y:node.position.y}
    if (!node.isMesh) return {...part,children:node.children.map(pack)}
    const {geometry,material}=node
    part.name=material.name
    part.x=node.rotation.x
    geometry.computeBoundingSphere()
    part.sphere=geometry.boundingSphere
    part.index=geometry.index.array
    buffers.push(part.index.buffer)
    part.attributes={}
    for (const [key,attribute] of Object.entries(geometry.attributes)) {
      part.attributes[key]=attribute.array
      buffers.push(attribute.array.buffer)
    }
    part.accents=geometry.userData.accents
    // Dos camas con las mismas medidas comparten los tintes del cubrecama.
    // Copiarlos evita separar el buffer que la plantilla aún necesita.
    if(part.name!=='cloth')for(const {dye} of part.accents || [])buffers.push(dye.buffer)
    if (material.map && !sent.has(material)) {
      sent.add(material)
      part.pixels=material.map.image
      buffers.push(part.pixels.data.buffer)
    }
    return part
  }
  const model=pack(furnished(item))
  self.postMessage({sku:item.sku,model},buffers)
}

self.onmessage=({data})=>{
  for(const item of data)prepare(item)
  self.postMessage(null)
  self.close()
}
// El módulo espera la importación de Three.js. Recibir pedidos solo cuando
// el controlador de mensajes ya esté instalado.
self.postMessage({ready:true})
