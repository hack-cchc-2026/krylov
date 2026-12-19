import { calendar } from './calendar.js'
import { placements, catalog, bySku } from './catalog.js'
import { inspectSpace } from './space.js'

const pesos = new Intl.NumberFormat('es-CL')
const apartment = { catalog, placements, bySku }

export function activePlaces(settings, source = apartment) {
  return source.placements.filter(p => settings.work || !['desk', 'office'].includes(p.kind))
}

// Fuente común para la vista 3D, las comparaciones, el agente y la confirmación.
export function calculate(state, choices = state.settings.choices, source = apartment) {
  const { settings, stock, today, delay } = state
  const instances = activePlaces(settings, source).map(place => ({
    item: source.bySku[choices[place.kind]], place
  }))
  const reasons = inspectSpace(instances)
  const counts = new Map()
  for (const { item } of instances) counts.set(item, 1 + (counts.get(item) || 0))

  const groups = new Map()
  const lines = []
  let products = 0
  let assembly = 0
  for (const [item, qty] of counts) {
    const { sku, kind, price, supplier, name } = item
    if (stock[sku] < qty) {
      const locked = settings.locks.includes(kind) ? ' Lo marcaste para conservar.' : ''
      reasons.push(name + ' sin stock suficiente (' + stock[sku] + ' de ' + qty + ').' + locked)
    }
    if (!groups.has(supplier)) groups.set(supplier, [])
    groups.get(supplier).push({ ...item, qty })
    const subtotal = price * qty
    lines.push({ sku, kind, qty, subtotal })
    products += subtotal
    assembly += item.assembly * qty
  }
  const { schedule, date, driver } = calendar(groups, settings.keys, today, delay, source.suppliers)
  const delivery = schedule.reduce((sum, row) => sum + row.fee, 0)
  const total = products + delivery + assembly
  const excess = total - settings.budget
  if (excess > 0) reasons.push('Supera tu presupuesto en $' + pesos.format(excess) + '.')
  if (date > settings.deadline) {
    const days = (Date.parse(date) - Date.parse(settings.deadline)) / 86400000
    reasons.push('La habilitación se atrasa ' + days + (days === 1 ? ' día.' : ' días.'))
  }
  return { lines, products, assembly, delivery, total, date, driver, schedule,
    feasible: reasons.length === 0, reasons }
}

export function compare(state, quote, source = apartment) {
  const { choices } = state.settings
  const alternatives = {}
  for (const { kind, sku: current } of quote.lines) {
    const variants = source.catalog.filter(item => item.kind === kind && item.sku !== current)
    alternatives[kind] = variants.map(({ sku }) => {
      const { total, date, feasible, reasons, delivery, assembly } =
        calculate(state, { ...choices, [kind]: sku }, source)
      return { sku, total, date, feasible, reasons, delivery, assembly }
    }).sort((a, b) => Number(b.feasible) - Number(a.feasible)
      || a.reasons.length - b.reasons.length
      || Math.abs(a.total - quote.total) - Math.abs(b.total - quote.total))
  }
  return alternatives
}
