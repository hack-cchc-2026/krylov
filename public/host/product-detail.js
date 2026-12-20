import { money, product } from '../ui.js'
import { canUseInDesign } from './products.js'

export function productsText({kind,qty,subtotal},difference) {
  const units=qty===1?'1 unidad':qty+(kind==='chair'?' sillas':kind==='night'?' veladores':' unidades')
  const price=money(subtotal)+(qty===2?' el par':'')
  const change=!Number.isSafeInteger(difference)?'':difference===0?'Mismo subtotal de productos':
    money(Math.abs(difference))+(difference<0?' menos':' más')+' en productos'
  return [units,price,change].filter(Boolean).join(' · ')
}

// La tienda sigue decidiendo las alternativas, los mensajes y si se puede
// aceptar. Aquí solo agrupamos sus controles para la presentación comercial.
export function arrangeProduct(panel,base,kind,sku,draft,originalSku=base.settings.choices[kind]) {
  const shop=panel.querySelector('.product-shop')
  if (!shop) return
  const state=sku && draft || base
  const code=sku && draft ? sku : originalSku
  const line=state.quote.lines.find(row=>row.kind===kind && row.sku===code)
  if (!line) return
  const model=product(state,sku || line.sku)
  const status=shop.nextElementSibling
  const details=document.createElement('details')
  details.className='product-details'
  const title=document.createElement('summary')
  title.textContent='Detalles'
  details.append(title)
  const supplier=shop.querySelector('.source-link')
  if (supplier) details.append(supplier)
  while (status?.nextElementSibling?.matches('small,.source-link')) details.append(status.nextElementSibling)
  const accept=panel.querySelector('[data-action=accept]')
  const toggle=panel.querySelector('.switch')
  const available=panel.querySelector('.product-delivery')
  const summary=document.createElement('div')
  summary.className='product-amount'
  const amount=document.createElement('strong')
  const qty=line.qty
  const subtotal=sku && !draft ? base.alternatives[kind].find(item=>item.sku===sku)?.total : state.quote.total
  const products=model.sku===line.sku?line.subtotal:model.price*qty
  amount.textContent=productsText({...line,subtotal:products},sku?subtotal-base.quote.total:undefined)
  const conditions=document.createElement('small')
  const pending=model.status==='unknown'
  conditions.textContent=[pending?'Precio de referencia':model.status==='listed'?'':status?.textContent,
    available?'': 'Despacho y montaje por cotizar'].filter(Boolean).join(' · ')
  if (accept?.disabled || !canUseInDesign(model)) conditions.className='danger'
  summary.append(amount,conditions)
  if (base.sale && kind==='tv') {
    const note=document.createElement('small')
    note.textContent='El televisor se retira junto con el rack. Te pediremos confirmación.'
    summary.append(note)
  }
  if (qty===1) shop.querySelector('b')?.remove()
  if (status?.matches('p')) details.append(status)
  const other=panel.querySelector('h3')
  const rows=panel.querySelectorAll('[data-action^="compare:"]')
  for (const row of rows) {
    const item=product(base,row.dataset.action.slice('compare:'.length))
    if (!item) continue
    const availability=row.querySelector('small:last-child')
    if (item.status==='listed' || pending && item.status==='unknown') availability?.remove()
    row.querySelector('b').textContent=money(item.price*qty)+(qty===2?' el par':'')
    row.setAttribute('aria-pressed',String(item.sku===model.sku))
    if (base.settings.locks.includes(kind)) row.disabled=true
  }
  shop.after(summary)
  if (toggle) summary.after(toggle)
  // El subtotal ya lo calculó la previsualización con todas las cantidades.
  if (accept) {
    const total=toggle?.nextElementSibling
    if (total?.matches('p') && Number.isSafeInteger(subtotal)) total.textContent='Subtotal de productos · '+money(subtotal)
    if (accept.disabled) {
      const reason=document.createElement('small')
      reason.className='danger accept-reason'
      reason.id='accept-reason'
      const existing=accept.previousElementSibling
      if (existing?.matches('small.danger')) {
        reason.textContent=existing.textContent
        existing.remove()
      } else reason.textContent=base.settings.locks.includes(kind)?'Libera esta selección antes de aceptar.':
        'Este modelo no está disponible para la propuesta.'
      accept.setAttribute('aria-describedby',reason.id)
      accept.before(reason)
    }
  }
  if (other) {
    const secondary=panel.querySelector('.exclude-piece, .open-catalog, [data-action=lock], [data-action^="restore:"], [data-action="pick:tv"]')
    if (secondary && !base.settings.locks.includes(kind)) secondary.before(other,...rows)
  }
  panel.append(details)
}
