// Servidor de prueba del lector de fichas. Solo escucha en 127.0.0.1 y no
// comparte sesión ni datos con el anfitrión de HABITA.
//   pnpm enlace            → http://127.0.0.1:4180
import {readFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {fileURLToPath} from 'node:url'
import {createListingCache} from './cache.js'

const page = fileURLToPath(new URL('./index.html', import.meta.url))

function send(res, status, body, type = 'application/json; charset=utf-8') {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)
  res.writeHead(status, {'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'self'; img-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'"})
  res.end(data)
}

async function json(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json')
    throw Object.assign(new Error('Se requiere JSON.'), {status: 415})
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 4096) throw Object.assign(new Error('Solicitud demasiado grande.'), {status: 413})
    chunks.push(chunk)
  }
  try { return JSON.parse(Buffer.concat(chunks).toString()) } catch {
    throw Object.assign(new Error('Solicitud inválida.'), {status: 400})
  }
}

export function createListingServer({fetch: request = fetch, env = process.env} = {}) {
  const {lookup, image: preview} = createListingCache({fetch: request, env})

  const server = createServer(async (req, res) => {
    try {
      const host = req.headers.host
      const port = server.address().port
      // Evita que otra página del navegador use este servidor (DNS rebinding o CSRF).
      if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(host) ||
        (req.method !== 'GET' && req.headers.origin !== 'http://' + host)) return send(res, 403, {error: 'Origen no permitido.'})
      const {pathname} = new URL(req.url, 'http://' + host)
      if (req.method === 'GET' && pathname === '/') return send(res, 200, await readFile(page), 'text/html; charset=utf-8')
      if (pathname === '/favicon.ico') return res.writeHead(204).end()
      if (req.method === 'POST' && pathname === '/api/listing') {
        const {url} = await json(req)
        return send(res, 200, await lookup(url))
      }
      const image = pathname.match(/^\/api\/image\/([0-9a-f-]{36})$/)
      if (req.method === 'GET' && image) {
        const bytes = preview(image[1])
        if (!bytes) return send(res, 404, {error: 'La imagen expiró. Vuelve a leer la ficha.'})
        return send(res, 200, bytes, 'image/jpeg')
      }
      return send(res, 404, {error: 'Ruta desconocida.'})
    } catch (error) {
      if (res.headersSent) return res.destroy()
      if (error.status) return send(res, error.status, {error: error.message})
      console.error('Lector de fichas:', error)
      return send(res, 500, {error: 'No se pudo leer la ficha.'})
    }
  })
  return server
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 4180)
  createListingServer().listen(port, '127.0.0.1', function () {
    console.log('Lector de fichas · http://127.0.0.1:' + this.address().port)
    if (!process.env.OPENAI_API_KEY) console.log('Sin OPENAI_API_KEY: medidas solo por reglas y fotos con clasificación aproximada.')
  })
}
