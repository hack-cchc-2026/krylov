// Descarga segura del lector de fichas. Solo se consultan tiendas y CDN de una
// lista cerrada, sin cookies ni datos del comprador. Cada redirección vuelve a
// pasar por la lista, de modo que una ficha no puede llevar al servidor a otro host.
import {stores} from '../../market/shops.js'

export const pageHosts = new Map([
  ...Object.entries(stores).map(([name, {origin}]) => [new URL(origin).hostname, name]),
  ['www.sodimac.cl', 'Sodimac'], ['www.falabella.com', 'Falabella'], ['www.ikea.com', 'IKEA Chile'],
  ['www.rosen.cl', 'Rosen'], ['www.paris.cl', 'Paris'], ['simple.ripley.cl', 'Ripley'], ['www.lider.cl', 'Lider'],
  ['www.easy.cl', 'Easy'], ['www.mercadolibre.cl', 'Mercado Libre'], ['articulo.mercadolibre.cl', 'Mercado Libre'],
])
const apiHosts = new Set(['api.mercadolibre.com'])
const imageHosts = new Set(['media.falabella.com', 'http2.mlstatic.com'])
const imageSuffixes = ['.vteximg.com.br', '.vtexassets.com', '.walmartimages.cl']

export const allowedPage = host => pageHosts.has(host) || apiHosts.has(host)
export const allowedImage = host => pageHosts.has(host) || imageHosts.has(host) || imageSuffixes.some(s => host.endsWith(s))

export function fail(message, status = 400) {
  throw Object.assign(new Error(message), {status})
}

export function checkUrl(value, allowed = allowedPage) {
  if (typeof value !== 'string' || value.length > 2048 || !URL.canParse(value.trim()))
    fail('Pega el enlace completo del producto, empezando por https://.')
  const url = new URL(value.trim())
  if (url.protocol !== 'https:' || url.username || url.password || url.port)
    fail('Usa un enlace https de la tienda, sin usuario ni puerto.')
  if (!allowed(url.hostname))
    fail(allowed === allowedImage ? 'La imagen está en un servidor no permitido: ' + url.hostname + '.'
      : 'Por ahora solo se leen fichas de estas tiendas: ' + [...new Set(pageHosts.values())].join(', ') + '.')
  url.hash = ''
  return url
}

/**
 * Descarga con redirecciones manuales: cada salto vuelve a pasar por la lista.
 * kind 'image' usa la lista de CDN de imágenes. timeout se expresa en ms.
 */
export function downloader(request = fetch) {
  return async function download(value, {accept = 'text/html', limit = 6_000_000, kind = 'page', headers = {}, timeout} = {}) {
    const allowed = kind === 'image' ? allowedImage : allowedPage
    let url = checkUrl(value, allowed)
    for (let hop = 0; ; hop++) {
      const response = await request(url.href, {
        redirect: 'manual', credentials: 'omit', signal: AbortSignal.timeout(timeout ?? (kind === 'image' ? 15000 : 11000)),
        headers: {Accept: accept, 'Accept-Language': 'es-CL,es', ...headers},
      }).catch(error => fail(error.name === 'TimeoutError' ? `${url.hostname} no respondió a tiempo.` :
        `No se pudo conectar con ${url.hostname}.`, 502))
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        await response.body?.cancel()
        const next = response.headers.get('location')
        if (!next || hop >= 3) fail('La tienda redirigió demasiadas veces.', 502)
        url = checkUrl(new URL(next, url).href, allowed)
        continue
      }
      if (!response.ok) {
        await response.body?.cancel()
        if ([401, 403, 429].includes(response.status))
          fail(`${pageHosts.get(url.hostname) || url.hostname} rechazó la lectura automática (código ${response.status}). Copia las medidas a mano desde la ficha.`, 502)
        fail(`${url.hostname} respondió con el código ${response.status}.`, 502)
      }
      const length = Number(response.headers.get('content-length'))
      if (length > limit) {
        await response.body?.cancel()
        fail('La respuesta de la tienda es demasiado grande.', 502)
      }
      const chunks = []
      let size = 0
      for await (const chunk of response.body ?? []) {
        size += chunk.length
        if (size > limit) fail('La respuesta de la tienda es demasiado grande.', 502)
        chunks.push(chunk)
      }
      return {url, body: Buffer.concat(chunks), type: response.headers.get('content-type') || ''}
    }
  }
}
