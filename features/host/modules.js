import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

// El nombre de un paquete jamás procede de la URL. Un despliegue incompleto,
// una dependencia ausente y un fallo al importar se propagan al arranque.
async function present(file) {
  try {
    if (!(await stat(file)).isFile()) throw new Error('No es un archivo: ' + file)
    return true
  } catch (error) {
    if (error.code === 'ENOENT') return false
    throw error
  }
}

export async function discoverModules(root, demo) {
  const flags = {items:false, offers:false}
  const handlers = new Map()
  const canDefer = new Map()
  if (!demo) for (const key of Object.keys(flags)) {
    const server = join(root, 'features', key, 'http.js')
    const client = join(root, 'public', key, 'index.js')
    const [api, ui] = await Promise.all([present(server), present(client)])
    if (!api && !ui) continue
    if (!api || !ui) throw new Error('Módulo incompleto: ' + key + '. Falta ' + (api ? client : server))
    const {handle,deferMount} = await import(pathToFileURL(server))
    if (typeof handle !== 'function') throw new Error('Falta handle(ctx) en ' + server)
    handlers.set(key, handle)
    // Los módulos que dibujan piezas o controles al entrar se montan de inmediato.
    if (typeof deferMount==='function') canDefer.set(key,deferMount)
    flags[key] = true
  }
  return {flags, handlers, canDefer}
}
