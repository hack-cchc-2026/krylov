import { today, validDate } from '../engine/calendar.js'

const months = 'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(' ')

// El SII publica cada dato dos veces. Cotejamos el mes con la tabla anual
// exportable para evitar desplazar un día o una columna si cambia el HTML.
export function readUF(html, date) {
  const reject = () => { throw new Error('La tabla del SII no confirma la UF del día.') }
  if (!validDate(date)) reject()
  const [year, month, day] = date.split('-').map(Number)
  if (html.match(/<h2\b[^>]*>\s*UF\s+(\d{4})\s*<\/h2>/i)?.[1] !== String(year)) reject()

  const tables = [...html.matchAll(/<table\b[^>]*>[\s\S]*?<\/table>/gi)].map(m => m[0])
  const findTable = pattern => {
    const found = tables.filter(table => pattern.test(table))
    if (found.length !== 1) reject()
    return found[0].replace(/<([a-z]+)\b[^>]*>/gi, '<$1>').replace(/\s+/g, '')
  }
  const name = months[month - 1]
  const monthly = findTable(new RegExp('<h2>\\s*' + name + '\\s*</h2>', 'i'))
  const annual = findTable(/^<table\b[^>]*\bid=["']table_export["']/i)
  const cell = new RegExp('<th><strong>' + day + '</strong></th><td>([^<]*)</td>', 'g')
  const values = [...monthly.matchAll(cell)]
  if (values.length !== 1) reject()
  const value = values[0][1]
  if (!/^[1-9]\d{0,2}\.\d{3},\d{2}$/.test(value)) reject()
  const headings = [...annual.matchAll(/<th>([A-Za-z]{3})<\/th>/g)].map(m => m[1].toLowerCase())
  if (headings.length !== 12 || headings[month - 1] !== name.slice(0, 3)) reject()
  const rows = [...annual.matchAll(/<tr><th>(\d+)<\/th>(.*?)<\/tr>/g)].filter(m => Number(m[1]) === day)
  if (rows.length !== 1) reject()
  const cells = [...rows[0][2].matchAll(/<td>(.*?)<\/td>/g)]
  if (cells.length !== 12 || cells[month - 1][1] !== value) reject()
  return Number(value.replace(/[.,]/g, ''))
}

export function createUFReader(request = fetch, clock = today) {
  let pending
  async function load(date) {
    const source = 'https://www.sii.cl/valores_y_fechas/uf/uf' + date.slice(0, 4) + '.htm'
    const response = await request(source, { redirect: 'error', signal: AbortSignal.timeout(6000) })
    if (!response.ok) throw new Error('SII no disponible.')
    const cents = readUF(await response.text(), date)
    if (clock() !== date) throw new Error('Cambió el día durante la consulta.')
    return { date, cents, source }
  }

  // Una lectura por día de Santiago. Compartir la solicitud en curso y
  // permitir reintentar tras un error, sin reutilizar valores del día anterior.
  return () => {
    const date = clock()
    if (pending?.date === date) return pending.result
    const result = load(date).catch(error => {
      if (pending?.date === date) pending = undefined
      throw error
    })
    pending = { date, result }
    return result
  }
}
