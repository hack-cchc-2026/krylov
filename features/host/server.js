import http from 'node:http'
import {pipeline} from 'node:stream'
import {sendAsset, playbackRate, paceVideo} from './assets.js'
import { createPortfolio } from '../../property/index.js'
import { createSales } from '../../property/sales.js'
import { readFile, stat } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createStore } from '../../engine/index.js'
import { createMarketStore } from '../../market/store.js'
import { createCheckout } from '../../checkout/index.js'
import { createDeliveryService } from '../../checkout/service.js'
import { investigate } from '../../checkout/logistics.js'
import { districtQuote } from '../../checkout/direct.js'
import { interpret } from '../../agent/index.js'
import { createUFReader } from '../../market/uf.js'
import { createAccess } from './access.js'
import { projectFile, readProject } from './project-files.js'
import { discoverModules } from './modules.js'
import { meter, tokenCounts } from '../usage.js'
import { createVoiceSecret, voiceModel } from './realtime.js'

const root = fileURLToPath(new URL('../../', import.meta.url))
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

async function serve(path, response, request, salesEnabled, moduleRoot, localVoice, cover) {
  const prefix = Object.keys(assets).find((key) => path.startsWith(key))
  const folder = resolve(moduleRoot || root, assets[prefix])
  const file = resolve(folder, path.slice(prefix.length) || 'index.html')
  const type = mime[extname(file)]
  if (!type || !file.startsWith(folder + sep)) return response.writeHead(404).end()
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
    const rate=playbackRate(path,request)
    if(rate)return pipeline(stream,paceVideo(rate),response,error=>{
      if(error && !response.destroyed)response.destroy(error)
    })
    response.once('close',()=>stream.destroy())
    stream.once('error',error=>response.destroy(error))
    return stream.pipe(response)
  }
  if (type!=='text/html') return sendAsset(file,type,request,response)
  const data = await readFile(file)
  response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' })
  if (!salesEnabled) return response.end(data)
  const voice = localVoice ? ' data-local-voice' : ''
  const links = cover ? ` data-pilot="${cover.pilot}" data-tour="${cover.tour}" data-pilot-unit="${cover.unit}" data-tour-unit="${cover.tourUnit}"` : ''
  response.end(data.toString().replace('<html ', `<html data-sales${voice}${links} `))
}

const json = (res, data, status = 200) => {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(data))
}
function event(res, data) {
  res.write('data: ' + JSON.stringify(data) + '\n\n')
}

function reject(res, status = 404) {
  return json(res, {error: status === 404 ? 'No encontramos esa visita o proyecto.' : 'Abre la sala de ventas para continuar.'}, status)
}
function redirect(res) {
  res.writeHead(302, {Location:'/ventas.html', 'Cache-Control':'no-store'}).end()
}
async function readJSON(req, max = 24576, allowModels=false) {
  if (req.headers['content-type'] !== 'application/json')
    throw Object.assign(new Error('Se requiere JSON.'), {status:403})
  const limit=allowModels ? 512*1024 : max
  const tooLarge=()=>Object.assign(new Error('Reduce el tamaño de la solicitud.'), {status:413})
  let raw = '', bytes=0
  req.setEncoding('utf8')
  for await (const chunk of req) {
    bytes+=Buffer.byteLength(chunk)
    if(bytes>limit)throw tooLarge()
    raw += chunk
  }
  const action=JSON.parse(raw)
  if(bytes>max) {
    // Solo las geometrías de varias referencias pueden superar los 24 KiB.
    // Los demás campos del borrador y las otras rutas conservan su límite.
    const models=action?.patch?.photoModels
    if(!['preview','configure'].includes(action?.type) || !Array.isArray(models) || models.length<2 ||
      bytes-Buffer.byteLength(JSON.stringify(models))>max)throw tooLarge()
  }
  return action
}

export async function createHostServer({
  dataDir = process.env.HABITA_DATA || resolve(root,'.data'),
  moduleRoot = root,
  storeFactory = createMarketStore,
  voiceSecret = createVoiceSecret,
  transcribe,
  cover,
} = {}) {
  // Los catálogos ficticios quedan aislados en los ensayos automatizados.
  const demo = process.env.HABITA_ENSAYO === '1'
  const modules = await discoverModules(moduleRoot, demo)
  const portfolio=demo?null:createPortfolio(dataDir)
  const sales=portfolio && createSales(dataDir,portfolio)
  const access = !demo && createAccess(dataDir, portfolio, sales)
  if (cover && (!access || !access.visit(cover.pilot) || !access.visit(cover.tour)))
    throw new Error('La portada necesita dos visitas de la sala local.')
  const showcase = cover && {
    pilot:cover.pilot, tour:cover.tour, unit:sales.unitId(cover.pilot), tourUnit:sales.unitId(cover.tour),
  }
  const store = demo ? createStore(dataDir) : storeFactory(dataDir,undefined,undefined,portfolio.get,sales)
  const clients = new Map()
  const checkout = createCheckout()
  const delivery = createDeliveryService(store,checkout)
  const currentUF = createUFReader()

  async function api(req, res, id, stream, clientId) {
    const properties=!!portfolio && id==='properties' && !stream
    const tracking=id==='sales'
    if ((tracking || id==='properties') && (demo || stream)) return reject(res)
    if (!demo && !properties && !tracking && !access.design(id)) return reject(res)
    if (stream && req.method !== 'GET') return res.writeHead(405,{Allow:'GET'}).end()
    if (req.method === 'GET') {
      if(tracking)return json(res,access.visits())
      if(properties) {
        const data=access.properties()
        const archived={}
        for(const {id} of data.units) {
          const plan=portfolio.file(id,'plan')!==undefined
          const cover=portfolio.file(id,'cover')!==undefined
          if(plan || cover)archived[id]={plan,cover}
        }
        return json(res,{...data,archived})
      }
      const state = store.get(id)
      if (!stream) return json(res, state)
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      })
      if (!clients.has(id)) clients.set(id, new Map())
      const group = clients.get(id)
      group.set(res,clientId)
      // Al conectar o reconectar siempre se entrega el estado actual completo.
      event(res, state)
      const ping = setInterval(() => res.write(': conectado\n\n'), 20000)
      res.on('close', () => {
        clearInterval(ping)
        group.delete(res)
        if (!group.size) clients.delete(id)
      })
      return
    }
    if (req.method !== 'POST') return res.writeHead(405,{Allow:'GET, POST'}).end()
    const {action,files}=properties && req.headers['content-type']?.startsWith('multipart/form-data;')
      ? await readProject(req,dataDir)
      : {action:await readJSON(req, properties ? 1048576 : 24576, !demo && !properties && !tracking)}
    if (!action || typeof action.type !== 'string') return json(res, { error:'Falta la acción.' },400)
    if (tracking) {
      if (!access.mayEditSales(action)) return reject(res)
      if (action.type==='delete' && showcase && [showcase.pilot,showcase.tour].includes(action.id))
        return json(res,{error:'Esta propuesta de ejemplo se usa en la portada y no se puede eliminar.'},409)
      const result=sales.act(action)
      if (result.deleted) for (const client of clients.get(result.deleted)?.keys() ?? []) client.end()
      return json(res,result)
    }
    if(properties) {
      portfolio.refresh()
      if (!access.mayEditProperties(action)) return reject(res,403)
      const prepared = id => sales.prepared(id) || store.prepared(id)
      const result=portfolio.act(action,{prepared,files})
      if (!['update','applyTypical','applySolar'].includes(action.type)) return json(res,result)
      const changed = new Set(result.units.map(unit=>unit.id))
      for(const [session,group] of clients) {
        if(!changed.has(sales.unitId(session) ?? session))continue
        if (!access.design(session)) {
          for (const client of group.keys()) client.end()
          continue
        }
        const updated=store.get(session)
        for (const client of group.keys()) event(client,updated)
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
    // La pestaña que guardó ya recibe esta instantánea en la respuesta HTTP.
    // El identificador solo evita el eco. No concede acceso a la sesión.
    const sender=req.headers['x-habita-client']
    for (const [client,recipient] of clients.get(id) || []) {
      if (sender && recipient===sender && !res.destroyed) continue
      event(client, state)
    }
    json(res, state)
  }

  // WebRTC termina en el navegador. Una credencial habilita un único
  // informe breve para la misma unidad o propuesta. Nunca se devuelven costos.
  const voiceTurns = new Map()
  async function voice(req, res, id, authorized, path) {
    const local = path==='/local'
    if (!authorized(id) || (local && !transcribe)) return reject(res)
    if (req.method !== 'POST') return res.writeHead(405, {Allow:'POST'}).end()
    if (path==='/usage') {
      const ticket=req.headers['x-habita-turn']
      const turn=voiceTurns.get(ticket)
      if (!turn || turn.id!==id || turn.authorized!==authorized) return reject(res)
      const usage=await readJSON(req,1024)
      if (usage!==null && (!tokenCounts(usage) || usage.input_tokens_details)) return res.writeHead(400).end()
      // Otro envío podría haber consumido el turno mientras se leía el cuerpo.
      if (!voiceTurns.delete(ticket)) return reject(res)
      clearTimeout(turn.timeout)
      meter.record('voice',turn.model,usage)
      return res.writeHead(204,{'Cache-Control':'no-store'}).end()
    }
    const request = local?{version:Number(req.headers['x-habita-version'])}:await readJSON(req)
    if (!Number.isSafeInteger(request?.version) || Object.keys(request).length !== 1)
      return json(res, {error:'Indica la versión de la propuesta.'}, 400)
    const editable = () => {
      const current = store.get(id)
      return current.version === request.version && !current.prepared && !current.approved
    }
    const conflict = () => json(res, {error:'Revisa la propuesta antes de iniciar la voz.'}, 409)
    if (!editable()) return conflict()
    if (local) {
      // PCM mono a 16 kHz. Solo se acepta en un diseño editable del servidor local.
      const maximum=20*16000*2
      const length=Number(req.headers['content-length'])
      if (req.headers['content-type']!=='application/octet-stream' || !Number.isInteger(length) ||
          length<=0 || length%2 || length>maximum) return json(res,{error:'Audio inválido.'},400)
      const chunks=[]
      for await (const part of req) chunks.push(part)
      const controller=new AbortController()
      res.once('close',()=>controller.abort())
      const dictation=req.headers['x-habita-mode']==='dictation'
      const {text,calls}=await transcribe(Buffer.concat(chunks),controller.signal,dictation)
      if (!authorized(id) || !editable()) return conflict()
      return json(res,dictation?{text}:{calls})
    }
    const {value, expires_at} = await voiceSecret()
    if (!authorized(id) || !editable()) return conflict()
    const ticket=crypto.randomUUID()
    const timeout=setTimeout(()=>voiceTurns.delete(ticket),180_000).unref()
    voiceTurns.set(ticket,{id,authorized,model:voiceModel(),timeout})
    res.setHeader('X-Habita-Turn',ticket)
    return json(res, {value, expires_at})
  }

  async function visitRoute(req, res, [,saleId, key, path='/']) {
    if (key === 'voice') return ['/','/local','/usage'].includes(path)
      ? voice(req, res, saleId, access.visit, path) : reject(res)
    const sale = access.visit(saleId)
    if (!sale) return reject(res)
    const handle = modules.handlers.get(key)
    if (!handle) return reject(res)
    // No decodificar, convertir a texto ni consumir la subida. El módulo aplica
    // su límite mientras lee el flujo, incluso si llega sin Content-Length.
    if (Number(req.headers['content-length']) > 32 * 1024 * 1024)
      return json(res, {error:'Reduce el tamaño de la subida.'}, 413)
    await handle({req, res, path, saleId, unitId:sale.unitId, actor:access.actor,
      store, sales, portfolio, dataDir, json, ufReader:currentUF})
  }

  const server = http.createServer(async (req, res) => {
    try {
      const host = req.headers.host
      const localPort = server.address().port
      const read = req.method === 'GET' || req.method === 'HEAD'
      if (!['127.0.0.1:' + localPort, 'localhost:' + localPort].includes(host)
        || ![undefined, 'same-origin', 'none'].includes(req.headers['sec-fetch-site'])
        || ((!read || req.headers.origin !== undefined) && req.headers.origin !== 'http://' + host))
        return res.writeHead(403).end()
      if (!/^\/(?!\/)/.test(req.url) || /\\|%2f|%5c|%2e|\/\.\.?(?:\/|$)/i.test(req.url.split('?')[0]))
        return res.writeHead(400).end()
      const {pathname, searchParams} = new URL(req.url, 'http://' + host)
      if (pathname.startsWith('/api/')) {
        if (!demo && !access.signedIn(req)) return reject(res,401)
        portfolio?.refresh()
        sales?.refresh()
        if (pathname === '/api/habita/modules') {
          if (req.method !== 'GET') return res.writeHead(405, {Allow:'GET'}).end()
          if (!demo && searchParams.has('s')) {
            const saleId=searchParams.get('s')
            if (!access.visit(saleId)) return reject(res)
            const deferred=[]
            for (const [key,defer] of modules.canDefer)
              if (defer({saleId,store,sales,dataDir,ufReader:currentUF})) deferred.push(key)
            return json(res,{...modules.flags,deferred})
          }
          return json(res, modules.flags)
        }
        const unitVoice = pathname.match(/^\/api\/units\/([A-Z0-9]{8})\/voice(\/(?:local|usage))?$/)
        if (unitVoice && !demo) return await voice(req, res, unitVoice[1], access.unit, unitVoice[2])
        const visit = pathname.match(/^\/api\/visits\/([A-Z0-9]{8})\/(items|offers|voice)(\/.*)?$/)
        if (visit && !demo) return await visitRoute(req, res, visit)
        if (!demo && pathname === '/api/properties/index' && req.method === 'GET')
          return json(res, access.projects())
        const file=pathname.match(/^\/api\/units\/([A-Z0-9]{8})\/(plan|cover)(\/original)?$/)
        if(!demo && file)return await projectFile(req,res,file,{access,portfolio,dataDir,json})
        if(!demo && pathname==='/api/properties/files' && req.method==='POST')
          return await api(req,res,'properties')
        const thumbnail = pathname.match(/^\/api\/([A-Z0-9]{8})\/thumbnail$/)
        if (!demo && thumbnail && req.method === 'GET') {
          const id = thumbnail[1]
          const sample = id === showcase?.pilot || id === showcase?.tour
          // Solo las dos visitas de ejemplo se muestran como diseño de una unidad.
          if (!(sample ? access.visit(id) : access.unit(id))) return reject(res)
          return json(res, store.thumbnail(id,sample))
        }
        if (pathname === '/api/indicators/uf') {
          if (req.method !== 'GET') return res.writeHead(405, { Allow: 'GET' }).end()
          try {
            return json(res, await currentUF())
          } catch {
            return json(res, {error:'No se pudo verificar la UF de hoy en el SII.'}, 503)
          }
        }
        const route = pathname.match(/^\/api\/([A-Za-z0-9_-]{1,80})(\/events)?$/)
        if (route) return await api(req, res, route[1], route[2], searchParams.get('client'))
        return reject(res)
      }
      if (!read) return res.writeHead(405, {Allow:'GET, HEAD'}).end()
      const home = !demo && (pathname === '/' || pathname === '/inicio.html') && !searchParams.size
      if (!demo && (pathname === '/' || pathname.toLowerCase().endsWith('.html'))) {
        portfolio.refresh()
        sales.refresh()
        res.setHeader('X-Frame-Options', 'DENY')
        if (home || pathname === '/ventas.html' || pathname === '/unidades.html') {
          if (!access.enter(req, res)) return
        } else if (!access.signedIn(req)) return redirect(res)
        if (!home && !access.pageAllowed(pathname, searchParams)) return redirect(res)
      }
      // La edición de compatibilidad de PDF.js incluye las funciones de Map
      // que faltan en algunos navegadores. Solo se sirven estos dos módulos.
      const pdf = pathname.match(/^\/plans\/(pdf(?:\.worker)?\.min)\.js$/)
      if (pdf) {
        if (demo || !access.signedIn(req)) return reject(res)
        return await sendAsset(resolve(root,'node_modules/pdfjs-dist/legacy/build',pdf[1]+'.mjs'),'text/javascript',req,res)
      }
      const asset = pathname.match(/^\/(items|offers)\//)
      if (asset && (!modules.handlers.has(asset[1]) || !access.signedIn(req))) return reject(res)
      // Adelantar el motor y los dos mapas de madera que requiere la primera vista.
      if (!home && (pathname==='/' || pathname==='/index.html') && !searchParams.has('proveedor'))
        res.setHeader('Link',[
          '</scene.js>; rel=modulepreload',
          '</scene-layout.js>; rel=modulepreload',
          '</three/three.module.min.js>; rel=modulepreload',
          '</three/three.core.min.js>; rel=modulepreload',
          '</finishes/wood.webp>; rel=preload; as=image; crossorigin; fetchpriority=low',
          '</finishes/oak.webp>; rel=preload; as=image; crossorigin; fetchpriority=low',
        ].join(', '))
      await serve(home ? '/inicio.html' : pathname, res, req, !demo, asset ? moduleRoot : root, !!transcribe, showcase)
    } catch (error) {
      if (res.headersSent) return res.destroy(error)
      if (error.status) return json(res, {error:error.message}, error.status)
      if (error instanceof SyntaxError) return json(res, {error:'Solicitud inválida.'}, 400)
      if (error.code === 'ENOENT') return res.writeHead(404).end()
      console.error('Error de HABITA:', error)
      return json(res, {error:'No se pudo completar la operación.'}, 500)
    }
  })
  server.on('close', () => checkout.close().catch(() => {}))
  return server
}
