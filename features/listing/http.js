// Lectura de fichas por enlace dentro de una visita de HABITA.
//   POST /listing {url}         → ficha con medidas y fotos útiles
//   GET  /listing/image/<uuid>  → vista previa JPEG servida por HABITA
// El servidor de HABITA ya comprobó la sesión, el origen y la visita. Solo el
// equipo de la inmobiliaria con la visita abierta puede leer fichas.
import {createListingCache} from './cache.js'

const caches = new WeakMap()
function cacheFor(request) {
  if (!caches.has(request)) caches.set(request, createListingCache({fetch: request, imagePath: id => 'listing/image/' + id}))
  return caches.get(request)
}

async function body(req) {
  if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json')
    throw Object.assign(new Error('Solicitud no válida.'), {status: 415})
  const chunks = []
  let size = 0
  for await (const chunk of req.iterator({destroyOnReturn: false})) {
    size += chunk.length
    if (size > 4096) throw Object.assign(new Error('El enlace es demasiado largo.'), {status: 413})
    chunks.push(Buffer.from(chunk))
  }
  let data
  try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { data = null }
  if (!data || typeof data !== 'object' || Object.keys(data).join() !== 'url')
    throw Object.assign(new Error('Pega el enlace completo del producto.'), {status: 400})
  return data.url
}

export const handlesListing = path => path === '/listing' || path.startsWith('/listing/')

export async function handle(ctx) {
  const {actor, req, res, path, json, saleId} = ctx
  const error = (status, message) => json(res, {error: message}, status)
  if (actor?.role !== 'staff' || !actor.orgId || !saleId) return error(403, 'Abre la visita para continuar.')
  const cache = cacheFor(ctx.fetch ?? globalThis.fetch)
  try {
    if (path === '/listing') {
      if (req.method !== 'POST') return error(405, 'Solicitud no válida.')
      return json(res, await cache.lookup(await body(req)))
    }
    const image = path.match(/^\/listing\/image\/([0-9a-f-]{36})$/)
    if (!image) return error(404, 'Opción no disponible.')
    if (req.method !== 'GET') return error(405, 'Solicitud no válida.')
    const bytes = cache.image(image[1])
    if (!bytes) return error(404, 'La imagen expiró. Vuelve a leer la ficha.')
    res.writeHead(200, {'Content-Type': 'image/jpeg', 'Content-Length': bytes.length,
      'Cache-Control': 'private, max-age=900', 'X-Content-Type-Options': 'nosniff'})
    return res.end(bytes)
  } catch (cause) {
    if (res.headersSent || res.destroyed) return
    if (cause.status) return error(cause.status, cause.message)
    console.error('Lector de fichas:', cause)
    return error(502, 'No se pudo leer la ficha.')
  }
}
