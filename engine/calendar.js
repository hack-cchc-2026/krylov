import { suppliers } from './catalog.js'

const local = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' })
export function today() { return local.format(new Date()) }

// Días civiles de Santiago. El mediodía UTC solo se usa para sumar días sin sesgo por horario de verano.
export function dayAfter(date, days) {
  return new Date(Date.parse(date + 'T12:00:00Z') + days * 86400000).toISOString().slice(0, 10)
}

export function validDate(value) {
  return typeof value === 'string' && /^20\d\d-\d\d-\d\d$/.test(value)
    && Number.isFinite(Date.parse(value)) && dayAfter(value, 0) === value
}

function weekday(date) { return new Date(date + 'T12:00:00Z').getUTCDay() }

export function nextFriday(date) {
  return dayAfter(date, (5 - weekday(date) + 7) % 7)
}

// Cada proveedor dispone de una ventana propia en la mañana. La cuadrilla toma
// toda la vivienda en un turno de tarde. El sábado hay media capacidad.
function deliverySlot(ready, keys, days) {
  let date = ready < keys ? keys : ready
  while (!days.includes(weekday(date))) date = dayAfter(date, 1)
  return date
}

function crewSlot(start, units) {
  const capacity = [0, 16, 16, 16, 16, 16, 8]
  if (units > Math.max(...capacity)) throw new Error('Se superó la capacidad de montaje para esta tipología.')
  let date = start
  while (capacity[weekday(date)] < units) date = dayAfter(date, 1)
  return date
}

function installSlot(delivered, delay, units) {
  const original = crewSlot(delivered, units)
  const earliest = delay ? dayAfter(original, delay) : original
  const date = delay ? crewSlot(earliest, units) : original
  return { date, weekend: date !== (delay ? earliest : delivered) }
}

// Cota inferior por pieza al buscar reemplazos, incluido el acceso de la cuadrilla.
export function earliestInstall(item, state, units) {
  const ready = dayAfter(state.today, item.lead)
  const date = deliverySlot(ready, state.settings.keys, suppliers[item.supplier].days)
  return installSlot(date, state.delay, units).date
}

export function calendar(groups, keys, day, delay, providers = suppliers) {
  const schedule = []
  let units = 0
  for (const [supplier, lines] of groups) {
    const { time, fee, days } = providers[supplier]
    const slowest = lines.reduce((max, p) => p.lead > max.lead ? p : max)
    const ready = dayAfter(day, slowest.lead)
    const date = deliverySlot(ready, keys, days)
    units += lines.reduce((sum, p) => sum + p.qty, 0)
    schedule.push({ supplier, date, time, fee, skus: lines.map(p => p.sku), critical: slowest.name, ready })
  }
  schedule.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time))
  const last = schedule.at(-1)
  const { date, weekend } = installSlot(last.date, delay, units)
  for (const stop of schedule) stop.install = date
  let driver = 'El último despacho es de ' + last.supplier + ' (' + last.critical + ').'
  if (keys > last.ready) {
    driver = keys === last.date
      ? 'Las llaves determinan el primer acceso a la unidad.'
      : last.supplier + ' no despacha el día de las llaves. Se usa su próxima ventana.'
  } else if (last.date > last.ready) {
    driver += ' El proveedor no despacha el día en que queda lista la carga.'
  }
  if (delay) driver = 'La cuadrilla aplazó el montaje ' + delay + (delay === 1 ? ' día.' : ' días.')
  if (weekend) driver += ' El próximo turno con capacidad es el lunes.'
  return { schedule, date, driver }
}
