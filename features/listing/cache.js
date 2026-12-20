// Caché de lecturas de fichas. Las vistas previas se sirven desde el propio
// servidor durante 15 minutos: el navegador nunca pide nada a la tienda.
import {randomUUID} from 'node:crypto'
import {readListing} from './read.js'

const ttl = 15 * 60000
export const imageId = /^[0-9a-f-]{36}$/

/**
 * imagePath(id) define la ruta pública de cada vista previa. Como máximo hay
 * dos lecturas en curso por caché.
 */
export function createListingCache({fetch: request = fetch, env = process.env, imagePath = id => '/api/image/' + id} = {}) {
  const images = new Map()
  const results = new Map()
  let running = 0

  function sweep() {
    const now = Date.now()
    for (const store of [images, results]) for (const [key, entry] of store) if (entry.expires < now) store.delete(key)
  }

  function publish(listing) {
    const expires = Date.now() + ttl
    const shown = entry => {
      const {preview, order, ...rest} = entry
      if (!preview) return rest
      const id = randomUUID()
      images.set(id, {bytes: preview, expires})
      return {...rest, image: imagePath(id)}
    }
    return {...listing, images: {...listing.images, useful: listing.images.useful.map(shown),
      discarded: listing.images.discarded.map(shown)}}
  }

  async function lookup(url) {
    sweep()
    const key = typeof url === 'string' ? url.trim() : ''
    const cached = results.get(key)
    if (cached) return cached.data
    if (running >= 2) throw Object.assign(new Error('Hay dos lecturas en curso. Reintenta en unos segundos.'), {status: 429})
    running++
    try {
      const data = publish(await readListing(url, {fetch: request, env}))
      results.set(key, {data, expires: Date.now() + ttl})
      return data
    } finally {
      running--
    }
  }

  // Devuelve los bytes JPEG o null si la vista previa no existe o expiró.
  function image(id) {
    const entry = imageId.test(id) ? images.get(id) : null
    return entry && entry.expires >= Date.now() ? entry.bytes : null
  }

  return {lookup, image}
}
