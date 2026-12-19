import { catalog, suppliers } from './catalog.js'
import { calculate, compare } from './quote.js'
import { limits } from './space.js'
import { earliestInstall, validDate } from './calendar.js'

// Los reemplazos directos ya se muestran en la ficha. Cuando ninguno sirve,
// ofrecer hasta dos conjuntos distintos sin modificar la selección actual.
export function recommendations(state, quote, alternatives) {
  const result = { savings: null, repair: null, repairs: [], later: null }
  if (quote.feasible) return result
  const missing = quote.lines.filter(line => state.stock[line.sku] < line.qty)
  if (missing.some(({ kind }) => alternatives[kind].some(option => option.feasible))) return result
  const candidates = available(state, quote)
  if (candidates.some(list => !list.length)) return result
  if (missing.length || quote.total <= state.settings.budget) {
    result.repairs = search(state, candidates, 2, quote.date)
    result.repair = result.repairs[0] ?? null
    if (missing.length && !result.repair) result.later = firstLater(state, candidates, missing)
  } else {
    result.savings = search(state, candidates, 1)[0] ?? null
  }
  return result
}

// Una pieza protegida solo admite comparación si ya no hay stock de esa pieza.
function available(state, quote) {
  const { settings, stock } = state
  const units = quote.lines.reduce((sum, line) => sum + line.qty, 0)
  return quote.lines.map(({ sku, qty, kind }) => {
    const [width, depth, height = 240] = limits[kind]
    const keep = stock[sku] >= qty && settings.locks.includes(kind)
    return catalog.filter(p =>
      p.kind === kind && (!keep || p.sku === sku)
      && stock[p.sku] >= qty && p.width <= width && p.depth <= depth && p.height <= height
    ).map(p => ({ ...p, change: sku !== p.sku, cost: (p.price + p.assembly) * qty,
      date: earliestInstall(p, state, units) }))
      .sort((a, b) => Number(a.change) - Number(b.change) || a.cost - b.cost)
  })
}

// Un solo turno por vivienda. La fecha la fija la pieza más tardía, contando
// despacho, llaves, capacidad y atraso. Solo esos días pueden desbloquear un plan.
function firstLater(state, candidates, missing) {
  const dates = new Set(candidates.flat().map(p => p.date))
  for (const deadline of [...dates].sort()) {
    if (deadline <= state.settings.deadline || !validDate(deadline)) continue
    const trial = { ...state, settings: { ...state.settings, deadline } }
    const [plan] = search(trial, candidates, 1)
    if (!plan) continue
    if (Object.keys(plan.choices).length > 1) return plan
    // La ficha de un único sustituto prioriza la menor diferencia de precio.
    // Mostrar aquí la misma opción que verá el comprador al ampliar el plazo.
    const { kind } = missing[0]
    const { sku, total, date } = compare(trial, calculate(trial))[kind].find(p => p.feasible)
    return { choices: { [kind]: sku }, total, date }
  }
  return null
}

// Entre los planes con menos cambios, evitar aplazar la entrega en un rescate.
// Si solo se pidió una rebaja, priorizar el menor precio dentro del plazo.
function search(state, candidates, limit, preferredDate = state.settings.deadline) {
  const { settings } = state
  const options = candidates.map(list => list.filter(p => p.date <= settings.deadline))
  if (options.some(list => !list.length)) return []
  options.sort((a, b) => a.length - b.length)

  // Cotas inferiores para podar la búsqueda. Los despachos se consolidan
  // una sola vez, aun cuando los productos se seleccionen en pasos distintos.
  const floor = Array(options.length + 1).fill(0)
  const mandatory = Array(options.length + 1).fill(0)
  for (let i = options.length - 1; i >= 0; i--) {
    floor[i] = floor[i + 1] + Math.min(...options[i].map(option => option.cost))
    mandatory[i] = mandatory[i + 1] + Number(options[i].every(option => option.change))
  }
  const choices = {}
  const included = new Set()
  const best = []
  const late = plan => plan.date > preferredDate
  let changes = Infinity
  function visit(index, spent, count) {
    const minChanges = count + mandatory[index]
    if (minChanges > changes || spent + floor[index] > settings.budget) return
    // Un plan más caro aún puede ser mejor si evita un aplazamiento.
    if (minChanges === changes && best.length === limit) {
      const last = best.at(-1)
      if (!late(last) && spent + floor[index] >= last.total) return
    }
    if (index === options.length) {
      const { feasible, total, date } = calculate(state, { ...settings.choices, ...choices })
      if (feasible) {
        if (count < changes) best.length = 0
        changes = count
        best.push({ choices: { ...choices }, total, date })
        best.sort((a, b) => Number(late(a)) - Number(late(b)) || a.total - b.total)
        if (best.length > limit) best.pop()
      }
      return
    }
    for (const { kind, sku, supplier, cost, change } of options[index]) {
      const hasDelivery = included.has(supplier)
      included.add(supplier)
      if (change) choices[kind] = sku
      visit(index + 1, spent + cost + (hasDelivery ? 0 : suppliers[supplier].fee), count + Number(change))
      if (!hasDelivery) included.delete(supplier)
      if (change) delete choices[kind]
    }
  }
  visit(0, 0, 0)
  return best
}
