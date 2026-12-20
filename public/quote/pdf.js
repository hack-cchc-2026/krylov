// Se carga únicamente al descargar. No lee formularios, carritos ni otras propuestas.
import './vendor/jspdf.umd.min.js'
import * as fonts from './vendor/instrument.js'
import { money, product } from '../ui.js'
import { externalSummary, orderFees } from '../shop.js'

const ink = '#16382f', muted = '#505f59', copper = '#92411f'
const left = 36, right = 559, width = right - left
const description = left + 47, quantity = 357, unitPrice = 462, amount = right - 9
const band = 24
const date = new Intl.DateTimeFormat('es-CL', {
  timeZone: 'America/Santiago', day: 'numeric', month: 'short', year: 'numeric',
})
const time = new Intl.DateTimeFormat('es-CL', {
  timeZone: 'America/Santiago', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})
const day = value => date.format(value).replaceAll('.', '')
const count = (n, one, many) => n + ' ' + (n === 1 ? one : many)
const label = s => s.unit?.label || 'Olivo 604'

// Las miniaturas locales son opcionales. Una imagen ausente no impide cotizar.
async function thumbnail(sku) {
  try {
    const image = new Image()
    image.src = '/atelier/piezas/' + encodeURIComponent(sku) + '.webp'
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 144
    canvas.height = 128
    const ctx = canvas.getContext('2d')
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.92)
  } catch {
    return null
  }
}

// El símbolo vectorial usa las coordenadas de la marca del visor.
function brand(pdf) {
  pdf.setFillColor(ink)
  for (const path of [
    [[1,9],[6,6],[6,25],[1,28]],
    [[9,4],[14,1],[14,13],[18,11],[18,5],[23,8],[23,26],[18,23],[18,16],[14,18],[14,26],[9,29]],
    [[26,10],[30,12],[30,29],[26,27]],
  ]) {
    pdf.path(path.map(([x,y],i) => ({op: i ? 'l' : 'm', c: [left + x * .72, 26 + y * .72]}))).fill()
  }
  pdf.setFont('Instrument','bold').setFontSize(14).setTextColor(ink)
  pdf.text('HABITA', left + 29, 41.7, {charSpace: 2.5})
}

function drawQuote(pdf, state, images) {
  const { quote, unit, settings, prepared } = state
  const groups = prepared?.orders ?? quote.schedule
  const fees = orderFees(groups)
  const extra = externalSummary(quote)
  const complete = fees.ready && !extra.pending
  const price = complete ? quote.total + fees.delivery + fees.assembly + extra.external : quote.total
  const stamp = prepared ? new Date(prepared.at) : new Date()
  const reference = quote.unverified || quote.lines.some(line => line.status !== 'listed')
  const font = (size, bold) => pdf.setFont('Instrument', bold ? 'bold' : 'normal').setFontSize(size)
  const text = (value, x, y, size, bold = false, color = ink, align = 'left') => {
    font(size, bold).setTextColor(color).text(String(value), x, y, {align})
  }
  const rule = (y, color = '#d6dcd7', thickness = .5) => {
    pdf.setDrawColor(color).setLineWidth(thickness).line(left, y, right, y)
  }
  const wrap = (value, max, size, bold) => font(size,bold).splitTextToSize(value, max)
  const title = label(state)
  const titleSize = font(28,true).getTextWidth(title) <= 290 ? 28 : 19
  const titleLines = wrap(title, 290, titleSize, true)
  const details = [unit?.district || settings.district, unit?.floor != null && 'Piso ' + unit.floor,
    unit?.area && unit.area.toLocaleString('es-CL') + ' m²', unit?.layout].filter(Boolean)
  const detailLines = wrap(details.join('   ·   '), 300, 10)
  const start = 153 + (titleLines.length - 1) * 22 + (detailLines.length - 1) * 12
  const notes = []
  if (extra.external || extra.pending) notes.push('Piezas externas ' + (extra.pending ? 'por confirmar' : money(extra.external)))
  if (extra.direct) notes.push('Gastos directos del comprador fuera del total ' + money(extra.direct))
  if (state.omitted?.length) notes.push('Fuera de la cotización · ' + state.omitted.join(', '))
  const noteLines = notes.flatMap(note => wrap(note, width, 9))
  const end = 732 - noteLines.length * 12

  function header() {
    brand(pdf)
    text('Cotización de equipamiento', right, 34, 13, true, ink, 'right')
    const dated = (prepared ? 'Precios del ' : 'Emitida el ') + day(stamp) + ' · ' + time.format(stamp)
    text(dated + '   /   Versión ' + state.version, right, 48, 9, false, muted, 'right')
    rule(60, ink, .9)
    titleLines.forEach((line,i) => text(line, left, 94 + i * 22, titleSize, true))
    detailLines.forEach((line,i) => text(line, left, 112 + (titleLines.length - 1) * 22 + i * 12, 10, false, muted))
    const value = money(price)
    text(value, right, 94, Math.min(28, 210 / font(1,true).getTextWidth(value)), true, ink, 'right')
    const scope = complete ? 'Total con servicios' : reference ? 'Productos a precios de referencia' : 'Subtotal de productos'
    text(scope + ' · CLP', right, 112, 10, true, copper, 'right')
    const summary = count(quote.units,'producto','productos') + '   /   ' + count(groups.length,'vendedor','vendedores')
    text(summary, left, start - 9, 10, true)
    text('Cant.', quantity, start - 9, 9, true, muted, 'center')
    text('Precio unitario', unitPrice, start - 9, 9, true, muted, 'right')
    text('Subtotal', amount, start - 9, 9, true, muted, 'right')
  }

  function footer(page, pages) {
    rule(end + 6, ink, .9)
    const y = end + 25
    if (fees.ready) {
      text('Productos  ' + money(quote.total), left, y, 10, true)
      text('Despacho  ' + money(fees.delivery), 296, y, 10, true, ink, 'center')
      text('Armado  ' + money(fees.assembly), right, y, 10, true, ink, 'right')
    } else {
      const sellers = fees.pending < groups.length ? ' con ' + count(fees.pending,'vendedor','vendedores') : ''
      text('Despacho y armado por cotizar' + sellers, left, y, 10.5, true)
    }
    noteLines.forEach((line,i) => text(line, left, y + (i+1)*12, 9, false, muted))
    const objective = day(new Date(settings.deadline + 'T12:00:00Z'))
    const destination = unit?.district && unit.district !== settings.district ? '   ·   Destino ' + settings.district : ''
    text('Fecha objetivo de entrega   ' + objective + destination, left, 778, 9.5)
    text('Stock y fecha de entrega por confirmar con cada vendedor.', left, 803, 9, false, muted)
    text(page + ' / ' + pages, right, 803, 9, true, muted, 'right')
  }

  function seller(group, y, continued) {
    pdf.setFillColor('#e6eee9').rect(left, y, width, band, 'F')
    const name = group.seller || group.supplier
    const store = name.toLowerCase() === group.supplier.toLowerCase() ? '' : ' en ' + group.supplier
    text(name + store + (continued ? ' (continuación)' : ''), left + 9, y + 16, 11, true)
    if (continued) return
    if (group.costs) {
      const { delivery, assembly } = group.costs
      text('Despacho ' + money(delivery) + '   ·   Armado ' + money(assembly), unitPrice, y + 15.5, 8.5, false, muted, 'right')
    }
    text(money(group.subtotal), amount, y + 16, 11, true, ink, 'right')
  }

  function itemRow(row, y, height) {
    const { line, names, info, item } = row
    const middle = y + height / 2
    const image = images.get(line.sku)
    if (image) {
      const h = Math.min(height - 6, 29)
      pdf.addImage(image, 'JPEG', left + 22 - h * 9/16, middle - h/2, h * 9/8, h)
    }
    let base = middle - (row.extra / 2) - 2
    for (const name of names) {
      text(name, description, base, 10.5, true)
      base += 12
    }
    if (item.url?.startsWith('https://')) {
      const x = description + pdf.getTextWidth(names.at(-1)) + 5
      const top = base - 18.5
      pdf.setDrawColor(copper).setLineWidth(.85)
      pdf.line(x, top + 5, x + 5, top).line(x + .6, top, x + 5, top).line(x + 5, top, x + 5, top + 4.4)
      pdf.link(left, y, quantity - left - 18, height, {url: item.url})
    }
    for (const detail of info) {
      text(detail, description, base, 8.5, false, muted)
      base += 10
    }
    text(line.qty, quantity, middle + 3.5, 10, false, ink, 'center')
    text(money(line.subtotal / line.qty), unitPrice, middle + 3.5, 10, false, muted, 'right')
    text(money(line.subtotal), amount, middle + 3.5, 10, true, ink, 'right')
  }

  // Medir antes de paginar para que cada ficha y su precio permanezcan juntos.
  const lines = new Map(quote.lines.map(line => [line.sku, line]))
  const sections = groups.map(group => group.skus.map((sku,index) => {
    const line = lines.get(sku)
    const item = product(state, sku)
    const names = wrap(item.name.replaceAll('″','"'), 242, 10.5, true)
    const detail = ['SKU ' + sku, item.finish].filter(Boolean).join('   ·   ').replaceAll('″','"')
    const info = wrap(detail, 250, 8.5)
    const extra = 12 * (names.length - 1) + 10 * (info.length - 1)
    return {group, index, line, item, names, info, extra}
  }))
  const space = end - start
  const rows = sections.flat()
  const fixed = band * groups.length + rows.reduce((sum,row) => sum + row.extra, 0)
  const sheets = Math.ceil((32 * rows.length + fixed) / space)
  const height = Math.min(46, (sheets * space - fixed) / rows.length)
  const pages = [[]]
  let used = 0
  function nextPage() {
    pages.push([])
    used = 0
  }
  for (const section of sections) {
    // Mantener el pedido de cada vendedor en una hoja siempre que quepa completo.
    const block = section.reduce((sum,row) => sum + height + row.extra, band)
    if (block <= space && used + block > space + .01) nextPage()
    for (const row of section) {
      const size = height + row.extra
      if (used + size + (row.index ? 0 : band) > space + .01) nextPage()
      if (!used || !row.index) used += band
      pages.at(-1).push(row)
      used += size
    }
  }
  pages.forEach((page,i) => {
    if (i) pdf.addPage()
    header()
    let y = start
    for (const row of page) {
      if (!row.index || y === start) {
        seller(row.group, y, row.index > 0)
        y += band
      } else rule(y)
      itemRow(row, y, height + row.extra)
      y += height + row.extra
    }
    footer(i + 1, pages.length)
  })
}

export async function downloadQuote(state) {
  const pdf = new globalThis.jspdf.jsPDF({unit:'pt', format:'a4', compress:true, putOnlyUsedFonts:true, precision:3})
  pdf.setProperties({title:'Cotización de equipamiento · ' + label(state), author:'HABITA'})
  pdf.setLanguage('es-CL')
  for (const [style, data] of Object.entries(fonts)) {
    pdf.addFileToVFS(style + '.ttf', data)
    pdf.addFont(style + '.ttf', 'Instrument', style)
  }
  const images = new Map(await Promise.all(state.quote.lines.map(async ({sku}) => [sku, await thumbnail(sku)])))
  drawQuote(pdf, state, images)
  const unit = label(state).normalize('NFD').replace(/\p{Mark}/gu, '').replace(/[^a-z0-9]+/gi, '-')
  const link = document.createElement('a')
  link.href = URL.createObjectURL(pdf.output('blob'))
  link.download = 'HABITA-Cotizacion-' + unit + '-v' + state.version + '.pdf'
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(link.href), 60000)
}
