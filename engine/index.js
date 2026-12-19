import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { catalog, bySku, defaults } from './catalog.js'
import { nextFriday, today, validDate } from './calendar.js'
import { calculate, compare, activePlaces } from './quote.js'
import { recommendations } from './savings.js'
import { limits } from './space.js'

function check(condition, message, status = 400) {
  if (!condition) throw Object.assign(new Error(message), { status })
}

function integer(n, low, high) {
  return Number.isSafeInteger(n) && n >= low && n <= high
}

function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function seed(id, day) {
  const settings = {
    budget: 3000000, keys: day, deadline: nextFriday(day), work: false,
    locks: [], choices: { ...defaults }
  }
  const stock = Object.fromEntries(catalog.map(item => [item.sku, 6]))
  const state = { id, today: day, settings, stock, version: 1, configured: false, delay: 0, history: [] }
  settings.deadline = nextFriday(calculate(state).date)
  return state
}

function configure(state, patch) {
  const { settings } = state
  check(record(patch) && Object.keys(patch).every(key => Object.hasOwn(settings, key)), 'Ajuste desconocido.')
  const next = { ...settings, ...patch }
  check(integer(next.budget, 1, 9999999999), 'Indica un presupuesto en pesos enteros.')
  check(typeof next.work === 'boolean', 'Indica si necesitas teletrabajo.')
  for (const key of ['keys', 'deadline']) {
    if (!Object.hasOwn(patch, key)) continue
    const received = key === 'keys' && next.keys === settings.keys
    check(validDate(next[key]) && (received || next[key] >= state.today), 'Usa una fecha válida desde hoy.')
  }
  const known = kind => typeof kind === 'string' && Object.hasOwn(defaults, kind)
  check(Array.isArray(next.locks) && next.locks.every(known), 'Pieza desconocida al conservar.')
  next.locks = [...new Set(next.locks)]
  check(next.work || ![...settings.locks, ...next.locks].some(kind => kind === 'desk' || kind === 'office'),
    'Libera las piezas de teletrabajo que pediste conservar.')
  check(record(next.choices), 'Selección inválida.')
  for (const [kind, sku] of Object.entries(next.choices)) {
    check(known(kind) && typeof sku === 'string' && bySku[sku]?.kind === kind,
      'El modelo no corresponde a la pieza.')
  }
  next.choices = { ...settings.choices, ...next.choices }
  state.history.push(settings)
  state.settings = next
  state.configured = true
}

function review(state) {
  if (state.receipt) return { ...state.receipt, configured: true }
  const { history, signature, ...data } = state
  const quote = calculate(state)
  const alternatives = compare(state, quote)
  return {
    ...data, quote, placements: activePlaces(state.settings), catalog, limits,
    alternatives, ...recommendations(state, quote, alternatives),
    approved: null, canUndo: history.length > 0
  }
}

// Un reinicio puede cambiar la cotización sin producir un evento en la sesión.
// Detectar cambios en datos, distribución o cálculo antes de aceptar su versión.
function signatureOf(state) {
  const offer = [catalog, limits, activePlaces(state.settings), calculate(state)]
  return createHash('sha256').update(JSON.stringify(offer)).digest('hex')
}

function approve(state) {
  check(state.configured, 'Configura la unidad y revisa la propuesta antes de autorizar.', 409)
  const snapshot = review(state)
  const { quote, id, version } = snapshot
  check(quote.feasible, 'Esta versión no se puede autorizar. Revisa la disponibilidad y las condiciones.', 409)
  const orders = quote.schedule.map(({ supplier, date, install, time, fee, skus }) => ({
    supplier, date, install, time, fee,
    lines: quote.lines.filter(line => skus.includes(line.sku))
  }))
  for (const { sku, qty } of quote.lines) state.stock[sku] -= qty
  snapshot.approved = { id: 'HAB-' + id, version, at: new Date().toISOString(), orders }
  snapshot.canUndo = false
  state.receipt = snapshot
  state.history = []
}

// Una sola instancia de servidor. No hay espera ni llamada externa entre leer,
// revalidar y reemplazar el documento completo de la sesión.
export function createStore(directory, clock = today) {
  mkdirSync(directory, { recursive: true })

  function file(id) {
    check(typeof id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(id), 'Identificador inválido.')
    return join(directory, 'session-' + Buffer.from(id).toString('hex') + '.json')
  }
  function save(state) {
    const path = file(state.id)
    const temp = path + '.' + randomUUID() + '.tmp'
    if (!state.receipt) state.signature = signatureOf(state)
    writeFileSync(temp, JSON.stringify(state), { flag: 'wx', flush: true, mode: 0o600 })
    renameSync(temp, path)
  }
  function read(id) {
    const path = file(id)
    const day = clock()
    if (!existsSync(path)) {
      const initial = seed(id, day)
      save(initial)
      return initial
    }
    const state = JSON.parse(readFileSync(path, 'utf8'))
    // Los ensayos anteriores a la bandera solo guardaban el historial de ajustes.
    state.configured ??= state.history.length > 0 || !!state.receipt
    if (!state.receipt && (state.today !== day || state.signature !== signatureOf(state))) {
      state.today = day
      if (!state.configured) {
        state.settings.keys = day
        state.settings.deadline = nextFriday(calculate(state).date)
      }
      state.version++
      save(state)
    }
    return state
  }

  function act(id, action) {
    const state = read(id)
    check(record(action), 'Falta la acción.')
    const { type, version } = action
    if (type !== 'stock' && type !== 'delay' || version !== undefined) {
      check(version === state.version, 'La propuesta cambió. Revisa la nueva versión.', 409)
    }
    if (state.receipt) {
      check(type === 'approve', 'Esta propuesta ya fue autorizada.', 409)
      return review(state)
    }
    switch (type) {
      case 'stock':
        check(typeof action.sku === 'string' && Object.hasOwn(bySku, action.sku)
          && integer(action.stock, 0, 9999), 'Referencia o cantidad inválida.')
        if (state.stock[action.sku] === action.stock) return structuredClone(review(state))
        state.stock[action.sku] = action.stock
        break
      case 'delay':
        check(integer(action.delay, 0, 365), 'Indica un atraso entre 0 y 365 días.')
        if (state.delay === action.delay) return structuredClone(review(state))
        state.delay = action.delay
        break
      case 'configure':
        configure(state, action.patch)
        break
      case 'repair': {
        check(state.configured, 'Primero configura la unidad.', 409)
        const { repairs } = review(state)
        check(integer(action.index, 0, repairs.length - 1), 'El ajuste ya no está disponible.', 409)
        const plan = repairs[action.index]
        configure(state, { choices: plan.choices })
        const quote = calculate(state)
        check(quote.feasible && quote.total === plan.total && quote.date === plan.date,
          'Cambió la cotización. Revisa el ajuste antes de aceptarlo.', 409)
        break
      }
      case 'undo':
        check(state.history.length, 'No hay cambios que deshacer.', 409)
        state.settings = state.history.pop()
        break
      case 'approve':
        approve(state)
        break
      default:
        check(false, 'Acción desconocida.')
    }
    if (!state.receipt) state.version++
    const result = review(state)
    save(state)
    return structuredClone(result)
  }

  function preview(id, patch) {
    const state = read(id)
    check(!state.receipt, 'La propuesta ya se autorizó.', 409)
    const previous = state.settings
    configure(state, patch)
    // Las herramientas pueden comparar alternativas mediante la ficha. Aceptar
    // el reemplazo de una pieza protegida exige una acción directa del comprador.
    check(previous.locks.every(kind => previous.choices[kind] === state.settings.choices[kind]),
      'Confirma el cambio de la pieza protegida en su ficha.')
    return structuredClone(review(state))
  }

  return { act, get: id => structuredClone(review(read(id))), preview }
}
