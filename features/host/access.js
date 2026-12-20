import { randomBytes, timingSafeEqual } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// Cada proceso atiende una sola sala de confianza en el equipo del ejecutivo.
// Nunca reasignar por accidente a otra organización un directorio ya utilizado.
function localActor(dataDir) {
  const orgId = process.env.HABITA_ORG_ID || 'local'
  const file = join(dataDir, 'host-org.json')
  try {
    writeFileSync(file, JSON.stringify({orgId}), {flag:'wx', mode:0o600})
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
    if (JSON.parse(readFileSync(file, 'utf8')).orgId !== orgId)
      throw new Error('HABITA_DATA ya pertenece a otra inmobiliaria.')
  }
  return Object.freeze({orgId, role:'staff'})
}

const belongs = (record, actor) => record && (record.orgId === undefined || record.orgId === actor.orgId)
const validId = id => typeof id === 'string' && /^[A-Z0-9]{8}$/.test(id)

export function createAccess(dataDir, portfolio, sales) {
  const actor = localActor(dataDir)
  const token = randomBytes(32).toString('base64url')
  const pin = process.env.HABITA_STAFF_PIN
  const cookie = req => 'habita_staff_' + req.socket.localPort + '=' + token
  const signedIn = req => req.headers.cookie?.split(/;\s*/).includes(cookie(req))

  // El PIN opcional se solicita solo para abrir la sala. Sin PIN, la frontera
  // de confianza es el equipo local. La cookie deja de servir al reiniciar.
  function enter(req, res) {
    if (signedIn(req)) return true
    if (pin) {
      const expected = Buffer.from('Basic ' + Buffer.from('staff:' + pin).toString('base64'))
      const received = Buffer.from(req.headers.authorization || '')
      if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
        res.writeHead(401, {'WWW-Authenticate':'Basic realm="HABITA"', 'Cache-Control':'no-store'}).end()
        return false
      }
    }
    res.setHeader('Set-Cookie', cookie(req) + '; Path=/; HttpOnly; SameSite=Strict')
    return true
  }

  const inProject = row => belongs(row, actor) && validId(row.id) && row.role === 'inmobiliaria' && row.project
  function unit(id) {
    const row = validId(id) && portfolio.get(id)
    return inProject(row) ? row : null
  }
  function canVisit(row) {
    return belongs(row, actor) && validId(row.id) && sales.unitId(row.id) === row.unitId && !!unit(row.unitId)
  }
  function visit(id) {
    if (!validId(id) || !sales.unitId(id)) return null
    const row = sales.list().sales.find(sale => sale.id === id)
    return canVisit(row) ? row : null
  }
  const design = id => sales.unitId(id) ? visit(id) : unit(id)
  const properties = () => {
    const data = portfolio.list()
    return {...data, units:data.units.filter(inProject)}
  }
  const projects = () => {
    const allowed = new Set(properties().units.map(row => row.id))
    return portfolio.index().filter(row => allowed.has(row.id))
  }
  const visits = () => ({sales:sales.list().sales.filter(canVisit)})
  function mayEditProperties(action) {
    if (Object.hasOwn(action, 'orgId')) return false
    if (action.plan?.typicalId !== undefined && !unit(action.plan.typicalId)) return false
    if (action.type === 'update') return !!unit(action.id)
    if (action.type === 'extend') return !!unit(action.projectOf)
    if (action.type === 'applySolar') {
      if (!validId(action.projectOf) || !Array.isArray(action.ids)) return false
      const allowed = new Set(properties().units.map(row => row.id))
      return allowed.has(action.projectOf) && action.ids.every(id => allowed.has(id))
    }
    if (action.type === 'applyTypical')
      return !!unit(action.typicalId) && Array.isArray(action.unitIds) && action.unitIds.length <= 100 && action.unitIds.every(unit)
    if (['create','preview'].includes(action.type)) return action.role === undefined || action.role === 'inmobiliaria'
    return true
  }
  function mayEditSales(action) {
    if (Object.hasOwn(action, 'orgId') || Object.hasOwn(action, 'role')) return false
    if (action.type === 'update' || action.type === 'delete') return !!visit(action.id)
    if (action.type === 'create') return !!unit(action.unitId)
    return true
  }

  function pageAllowed(path, params) {
    if (['proveedor','perfil','rol'].some(key => params.has(key))) return false
    for (const key of ['s','unidad','ampliar','proyecto','disenar','propuesta','nuevo'])
      if (params.getAll(key).length>1) return false
    if (params.has('ejemplo') && !params.has('nuevo')) return false
    if (params.has('nuevo') && (path !== '/unidades.html' || params.get('nuevo') !== 'proyecto')) return false
    for (const key of ['unidad','ampliar','proyecto','disenar']) {
      if (params.has(key) && !unit(params.get(key))) return false
    }
    if (params.has('propuesta')) {
      const sale = visit(params.get('propuesta'))
      if (!sale || params.has('unidad') && sale.unitId !== params.get('unidad') ||
          params.has('s') && sale.id !== params.get('s')) return false
    }
    if (path === '/ventas.html' || path === '/unidades.html') return !params.has('s')
    if (path !== '/' && path !== '/index.html') return false
    const id = params.get('s')
    return !!design(id)
      && (!params.has('unidad') || params.get('unidad') === (sales.unitId(id) ?? id))
  }
  return {actor, signedIn, enter, unit, visit, design, projects, properties, visits, mayEditProperties, mayEditSales, pageAllowed}
}
