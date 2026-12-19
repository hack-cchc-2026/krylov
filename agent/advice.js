// Toda comparación procede de una cotización de la sesión, incluidos stock,
// agenda, montaje y despachos. Estas funciones no modifican ninguna selección.
export const money = number => '$' + number.toLocaleString('es-CL')
export const day = date => new Date(date).toLocaleDateString('es-CL', {
  weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
})

function variants(state, kind) {
  const line = state.quote.lines.find(item => item.kind === kind)
  if (!line) return []
  const locked = state.settings.locks.includes(kind)
  return [{ ...state.quote, sku: line.sku }, ...state.alternatives[kind]].map(option => {
    const item = state.catalog.find(product => product.sku === option.sku)
    const current = option.sku === line.sku
    const pending = state.market && item.status === 'unknown'
    const reason = locked && !current ? 'La pieza actual está protegida.' : pending ? 'Falta verificar la ficha.' : option.reasons?.[0]
    return {
      ...option, ...item, label: item.name.split(' · ')[0], current, reason,
      available: option.feasible && !pending && (!locked || current),
    }
  })
}

export function compareProducts(state, skus) {
  const kind = state.catalog.find(item => item.sku === skus[0]).kind
  const [best, other] = variants(state, kind).filter(item => skus.includes(item.sku))
    .sort((a, b) => Number(b.available) - Number(a.available) || a.total - b.total || String(a.date).localeCompare(String(b.date)))
  if (!best || !other) return 'Activa el puesto de trabajo para comparar ambos modelos.'
  const problem = item => item.label + ' queda fuera. ' + item.reason
  if (!best.available) return [problem(best), problem(other)].join(' ')
  if (!other.available) return 'Te recomiendo ' + best.label + '. ' + problem(other)
  const saving = other.total - best.total
  const difference = saving ? 'Te recomiendo ' + best.label + '. Ahorras ' + money(saving) : 'Ambos cuestan lo mismo'
  const dates = state.market ? '. Entrega por confirmar' : best.date === other.date ? ' y la fecha es la misma' :
    '. ' + best.label + ' llega el ' + day(best.date) + ' y ' + other.label + ' el ' + day(other.date)
  return difference + dates + '. ' + best.label + ' mide ' + best.width + ' cm y ' + other.label + ' mide ' + other.width + ' cm'
}

// Un tope por producto se aplica a su precio unitario. La factibilidad exige
// además cumplir el presupuesto con servicios y el plazo de toda la vivienda.
export function filterProduct(state, kind, { price, width, maximum }, requested) {
  const items = variants(state, kind)
  const current = items[0]
  if (!current) return { warning: 'Este modelo requiere activar el puesto de trabajo.' }
  const requirements = [
    price != null && 'hasta ' + money(price) + ' por unidad',
    width != null && (maximum ? 'hasta ' : '') + width.toLocaleString('es-CL') + ' cm de ancho',
  ].filter(Boolean).join(' y ')
  const matches = items.filter(item =>
    (!requested || requested === item.sku) &&
    (price == null || item.price <= price) &&
    (width == null || (maximum ? item.width <= width : item.width === width))
  )
  const eligible = matches.filter(item => item.available)
    .sort((a, b) => Number(b.current) - Number(a.current) || (state.market ? 0 : a.total - b.total))
  const chosen = eligible[0]
  if (chosen) {
    const facts = [
      price != null && money(chosen.price) + ' por unidad',
      width != null && chosen.width + ' cm de ancho',
    ].filter(Boolean).join(' y ')
    return { sku: chosen.sku, note: (chosen.current ? chosen.label + ' · ' : '') + facts }
  }
  const subject = requested ? items.find(item => item.sku === requested)?.label : current.label.split(' ')[0]
  const heading = subject + ' · ' + requirements + '. '
  const candidate = matches.find(item => state.market ? item.status==='listed' : state.stock[item.sku] >= current.qty) ?? matches[0]
  if (candidate) {
    if (candidate.date > state.settings.deadline && candidate.reasons?.length === 1 && candidate.reason?.includes('atrasa'))
      return { warning: heading + candidate.label + ' cuesta ' + money(candidate.price) + ' y llegaría el ' + day(candidate.date) + ', fuera de plazo.' }
    return { warning: heading + (candidate.reason?.includes(candidate.label) ? '' : candidate.label + '. ') + candidate.reason }
  }
  const visible = items.filter(item => item.available)
  const closest = width != null
    ? visible.sort((a, b) => Math.abs(a.width - width) - Math.abs(b.width - width))[0]
    : visible.sort((a, b) => a.price - b.price)[0]
  const alternative = closest
    ? ' ' + closest.label + (width != null ? ' mide ' + closest.width + ' cm.' : ' cuesta ' + money(closest.price) + '.')
    : ''
  return { warning: heading + 'No encontré una coincidencia.' + alternative }
}

export function compareWork(trial, patch, preview) {
  const { settings, quote } = trial
  if (settings.locks.some(kind => kind === 'desk' || kind === 'office'))
    return 'El puesto de trabajo está protegido. Libéralo para comparar.'
  const other = preview({ ...patch, work: !settings.work }).quote
  if (!other.feasible) return (settings.work ? 'Sin escritorio. ' : 'Con escritorio. ') + other.reasons[0]
  const [withDesk, withoutDesk] = settings.work ? [quote, other] : [other, quote]
  const change = money(Math.abs(withDesk.total - withoutDesk.total))
  const date = trial.market ? 'entrega por confirmar' : withDesk.date === withoutDesk.date ? 'sin cambiar la fecha' : 'con entrega el ' + day(other.date)
  return settings.work
    ? 'Si quitas el escritorio y la silla ahorras ' + change + ', ' + date + '. ¿Los conservamos?'
    : 'Con escritorio y silla serían ' + money(withDesk.total) + ' (' + change + ' más), ' + date + '. ¿Quieres incluirlos?'
}
