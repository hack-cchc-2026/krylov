import http from 'node:http'
import { createPortfolio } from './property/index.js'
import { createSales } from './property/sales.js'
import { readFile, stat } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('.', import.meta.url))
const assets = {
  '/three/': 'node_modules/three/build',
  '/addons/': 'node_modules/three/examples/jsm',
  '/type/display/': 'node_modules/@fontsource-variable/instrument-sans/files',
  '/': 'public',
}
const mime = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.mp4': 'video/mp4',
  '.svg': 'image/svg+xml',
}
const port = Number(process.env.PORT || 4173)

async function serve(path, response, request) {
  const prefix = Object.keys(assets).find((key) => path.startsWith(key))
  const folder = resolve(root, assets[prefix])
  const file = resolve(folder, path.slice(prefix.length) || 'index.html')
  const type = mime[extname(file)]
  if (!type || !file.startsWith(folder + sep)) throw new Error('Ruta desconocida')
  if (!salesEnabled && file.toLowerCase()===resolve(root,'public/ventas.html').toLowerCase())
    return response.writeHead(302,{Location:'/', 'Cache-Control':'no-store'}).end()
  if (type==='video/mp4') {
    // Safari comprueba el soporte de rangos antes de iniciar un video.
    const {size}=await stat(file)
    const headers={'Accept-Ranges':'bytes','Content-Type':type,'Cache-Control':'no-cache'}
    const range=/^bytes=(\d*)-(\d*)$/.exec(request.headers.range||'')
    const partial=range && (range[1] || range[2])
    const start=partial ? (range[1] ? Number(range[1]) : Math.max(0,size-Number(range[2]))) : 0
    const end=partial && range[1] && range[2] ? Math.min(size-1,Number(range[2])) : size-1
    if (start>end) return response.writeHead(416,{'Content-Range':'bytes */'+size}).end()
    if (partial) headers['Content-Range']='bytes '+start+'-'+end+'/'+size
    response.writeHead(partial?206:200,{...headers,'Content-Length':end-start+1})
    if (request.method==='HEAD') return response.end()
    const stream=createReadStream(file,{start,end})
    response.once('close',()=>stream.destroy())
    stream.once('error',error=>response.destroy(error))
    return stream.pipe(response)
  }
  const data = await readFile(file)
  response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' })
  response.end(salesEnabled && type==='text/html'
    ? data.toString().replace('<html ', '<html data-sales ')
    : data)
}

import { createStore } from './engine/index.js'
import { createMarketStore } from './market/store.js'
import { createCheckout } from './checkout/index.js'
import { createDeliveryService } from './checkout/service.js'
import { investigate } from './checkout/logistics.js'
import { districtQuote } from './checkout/direct.js'
import { interpret } from './agent/index.js'
import { createUFReader } from './market/uf.js'

// Los catálogos ficticios quedan aislados en los ensayos automatizados.
const demo = process.env.HABITA_ENSAYO === '1'
const dataDir=process.env.HABITA_DATA || resolve(root,'.data')
const portfolio=demo?null:createPortfolio(dataDir)
// Las propuestas previas conservan su propia sesión, aunque la sala esté oculta.
const salesEnabled=!demo && process.env.HABITA_VENTAS==='1'
const sales=portfolio && createSales(dataDir,portfolio)
const store = demo ? createStore(dataDir) : createMarketStore(dataDir,undefined,undefined,portfolio.get,sales)
const clients = new Map()
const checkout = createCheckout()
const delivery = createDeliveryService(store,checkout)
const currentUF = createUFReader()
const json = (res, data, status = 200) => {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(data))
}
function event(res, data) {
  res.write('data: ' + JSON.stringify(data) + '\n\n')
}
async function api(req, res, id, stream) {
  const properties=!!portfolio && id==='properties' && !stream
  const tracking=id==='sales'
  if(tracking && (!salesEnabled || stream))return res.writeHead(404).end()
  if (req.method === 'GET') {
    if(tracking)return json(res,sales.list())
    if(properties) return json(res,portfolio.list())
    const state = store.get(id)
    if (!stream) return json(res, state)
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    })
    if (!clients.has(id)) clients.set(id, new Set())
    const group = clients.get(id)
    group.add(res)
    event(res, state)
    const ping = setInterval(() => res.write(': conectado\n\n'), 20000)
    res.on('close', () => {
      clearInterval(ping)
      group.delete(res)
      if (!group.size) clients.delete(id)
    })
    return
  }
  if (
    req.method !== 'POST' ||
    req.headers['content-type'] !== 'application/json' ||
    req.headers.origin !== 'http://' + req.headers.host
  )
    return res.writeHead(403).end()
  let raw = ''
  req.setEncoding('utf8')
  for await (const chunk of req) {
    raw += chunk
    if (raw.length > (properties?1048576:24576)) return json(res,{error:'Reduce el tamaño de la solicitud.'},413)
  }
  const action = JSON.parse(raw)
  if (!action || typeof action.type !== 'string') return json(res, { error:'Falta la acción.' },400)
  if(tracking) return json(res,sales.act(action))
  if(properties) {
    const edit=action.type==='update' && portfolio.get(action.id)
    if(edit && action.geometry!==undefined && (sales.prepared(action.id) || store.get(action.id).prepared))
      return json(res,{error:'Vuelve a editar la propuesta antes de cambiar su plano.'},409)
    const result=portfolio.act(action)
    if(edit)for(const [session,group] of clients) {
      if((sales.unitId(session) ?? session)!==action.id)continue
      const updated=store.get(session)
      for (const client of group) event(client,updated)
    }
    return json(res,result)
  }
  if(!demo && action.type==='dispatch') return json(res,await delivery(id,action))
  if (!demo && action.type==='carts') {
    const response=await checkout.request(store.get(id),action)
    return json(res,response)
  }
  if (!demo && ['reopen','reference'].includes(action.type) && checkout.busy(id))
    return json(res,{error:'Espera a que termine la preparación de los carritos.'},409)
  if (action.type === 'preview') {
    const draft = store.preview(id, action.patch)
    if (draft.version !== action.version) return json(res, { error: 'Cambió la propuesta.' }, 409)
    if (draft.market) return json(res, draft)
    const { version, settings, catalog, placements, quote } = draft
    return json(res, { version, settings, catalog, placements, quote })
  }
  if (action.type === 'interpret') {
    const before = store.get(id)
    if (before.version !== action.version || before.approved)
      return json(res, { error: 'Revisa la versión vigente.' }, 409)
    const pending = action.pending || {}
    const draft = store.preview(id, pending)
    const combine = (patch) => {
      const choices = { ...pending.choices, ...patch.choices }
      if (draft.market && patch.style && patch.style!==draft.settings.style) {
        for (const key of Object.keys(pending.choices || {})) {
          if (!patch.choices?.[key]) delete choices[key]
        }
      }
      if (draft.market) {
        const keep = patch.locks ?? draft.settings.locks
        for (const key of keep) choices[key]=draft.settings.choices[key]
      }
      return { ...pending, ...patch, choices }
    }
    const plan = await interpret(action.text, draft, action.mode, (patch) =>
      store.preview(id, combine(patch)),
      action.history,
      (draft,kind)=>investigate(draft,{kind},{regional:districtQuote}),
      currentUF,
    )
    plan.patch = combine(plan.patch)
    const current = store.get(id)
    if (current.version !== before.version || current.approved)
      return json(res, { error: 'Cambió la propuesta. Repite el ajuste.' }, 409)
    return json(res, { ...plan, version: before.version })
  }
  const state = await store.act(id, action)
  for (const client of clients.get(id) || []) event(client, state)
  json(res, state)
}

export const server = http
  .createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost')
      const localPort = server.address().port
      if (!['127.0.0.1:' + localPort, 'localhost:' + localPort].includes(req.headers.host))
        return res.writeHead(403).end()
      // La portada solo necesita títulos, roles, comunas e identificadores, sin planos ni coordenadas.
      if (portfolio && url.pathname==='/api/properties/index' && req.method==='GET')
        return json(res,portfolio.index())
      if (url.pathname === '/api/indicators/uf') {
        if (req.method !== 'GET') return res.writeHead(405, { Allow: 'GET' }).end()
        try {
          return json(res, await currentUF())
        } catch {
          return json(res, {error:'No se pudo verificar la UF de hoy en el SII.'}, 503)
        }
      }
      const route = url.pathname.match(/^\/api\/([A-Za-z0-9_-]{1,80})(\/events)?$/)
      if (route) return await api(req, res, route[1], route[2])
      const landing=!demo && url.pathname==='/' && !['s','vista','proveedor'].some(key=>url.searchParams.has(key))
      await serve(landing?'/inicio.html':url.pathname,res,req)
    } catch (error) {
      if (error.status) return json(res, { error: error.message }, error.status)
      if (error instanceof SyntaxError) return json(res, { error: 'Solicitud inválida.' }, 400)
      res.writeHead(error.code === 'ENOENT' ? 404 : 500).end()
    }
  })
  .listen(port, '127.0.0.1', () => console.log('HABITA · http://127.0.0.1:' + server.address().port))

server.on('close',()=>checkout.close().catch(()=>{}))
