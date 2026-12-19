// Un worker de módulo no hereda el mapa de importación de la ventana.
// Las dos rutas del navegador apuntan al mismo Three.js del servidor local.
export const background = typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope
export const T = await import(background ? '/three/three.module.js' : 'three')
