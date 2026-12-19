// La dirección existe solo en la pestaña del comprador y durante la acción.
// Nunca se guarda en la sesión de HABITA, el historial del chat o el PDF.
import { clean, amount, calendarDate } from './delivery.js'
import { carts } from './stores.js'

export function locationOf(input,district) {
  const street=typeof input?.street==='string' ? input.street.trim() : ''
  const number=typeof input?.number==='string' ? input.number.trim() : ''
  if(!/^[\p{L}\d][\p{L}\p{M}\d .'’°-]{1,89}$/u.test(street) || !/^\d{1,7}[A-Za-z]?$/.test(number))
    throw Object.assign(new Error('Ingresa calle y número sin datos de contacto.'),{status:400})
  return {street,number,district}
}

function verifySite(page,supplier) {
  const url=new URL(page.url())
  if(url.origin!==new URL(carts[supplier]).origin || !/\/(?:checkout|despacho|shipping|delivery|cart|basket)(?:\/|$)/i.test(url.pathname))
    throw Object.assign(new Error('En la tienda, avanza hasta la dirección de despacho.'),{status:409})
}

// Solo se completan campos visibles y unívocos. Seleccionar una sugerencia,
// iniciar sesión, aceptar políticas y continuar queda a cargo del comprador.
export async function fillDestination(page,supplier,place) {
  verifySite(page,supplier)
  const text=page.locator('input:is(:not([type]),[type=text],[type=search],[type=number]):visible')
  const candidates=await text.evaluateAll(fields=>fields.map(e=>{
    const desc=[e.autocomplete,e.placeholder,e.getAttribute('aria-label'),...[...e.labels||[]].map(l=>l.innerText)]
      .filter(Boolean).join(' ').toLowerCase()
    if(e.disabled || e.readOnly || /tel[eé]f|contacto|piso|depto|departamento|tarjeta|card|documento|rut|c[oó]digo|destinatario|nombre|factur|postal|identidad|pago/.test(desc)) return ''
    if(/n[uú]mero (?:de |del )?(?:casa|calle|domicilio)|^n[uú]mero\s*\*?$/.test(desc.trim())) return 'number'
    if(/street-address|address-line1|calle|avenida|direcci[oó]n de (?:env[ií]o|despacho|entrega)|busca (?:tu )?direcci[oó]n/.test(desc)) return 'street'
    return ''
  }))
  if(candidates.filter(x=>x==='street').length!==1 || candidates.filter(x=>x==='number').length>1) return false
  const street=text.nth(candidates.indexOf('street'))
  const number=candidates.filter(x=>x==='number').length===1 ? text.nth(candidates.indexOf('number')) : null
  if (await street.inputValue() || number && await number.inputValue()) return false
  verifySite(page,supplier)
  if(number) await number.fill(place.number)
  verifySite(page,supplier)
  await street.fill(number ? place.street : place.street+' '+place.number+', '+place.district)
  return true
}

export function extractDelivery(blocks,place,now) {
  const address=' '+clean(place.street+' '+place.number)+' '
  const district=' '+clean(place.district)+' '
  const offers=new Map()
  for (const block of blocks) {
    const normalized=' '+clean(block)+' '
    if (!normalized.includes(address) || !normalized.includes(district) ||
        !/despacho|entrega|envío|llega|recibe/i.test(block) ||
        /sin stock|agotado|no disponible|retiro|desde |entre |no incluido|por calcular|referencial|estimación inicial|por confirmar|sujeto a|sin cobertura|\d\s*(?:al?|hasta|[-–])\s*\d/i.test(block)) continue
    const lines=block.split(/\n/).map(l=>l.trim()).filter(Boolean)
    const dates=new Set(),costs=new Set()
    const singleDate=calendarDate(block,now)
    if(!singleDate) continue
    for (const [i,line] of lines.entries()) {
      if(/(?:env[ií]o|despacho|entrega|llega|recibe|fecha).*/i.test(line)) {
        const area=[line,lines[i+1],lines[i+2]].filter(Boolean).join(' ')
        const date=calendarDate(area,now)
        if(date) dates.add(date)
        const label=/^(?:(?:costo|valor|total) del? )?(?:env[ií]o|despacho|entrega)(?: a domicilio)?(?: est[aá]ndar)?\s*:?\s*(\$\s*[\d.]+|gratis|sin costo)?$/i.exec(line)
        if(label) {
          const value=label[1] || lines[i+1] || ''
          if(/^(gratis|sin costo)$/i.test(value)) costs.add(0)
          if(/^\$\s*[\d.]+$/.test(value) && amount(value)!==null) costs.add(amount(value))
        }
      }
    }
    if(dates.size===1 && dates.has(singleDate) && costs.size===1) {
      const result={date:[...dates][0],cost:[...costs][0]}
      offers.set(JSON.stringify(result),result)
    }
  }
  return offers.size===1 ? [...offers.values()][0] : null
}

export async function readDestination(page,supplier,place) {
  verifySite(page,supplier)
  const blocks=await page.locator('main,section,fieldset,article,[role=region],[class*=delivery],[class*=shipment],[class*=shipping],[class*=despacho],[class*=checkout]').evaluateAll(els=>
    els.filter(e=>e.getBoundingClientRect().width && !e.querySelector('input[type=password],input[autocomplete^=cc-]'))
      .map(e=>e.innerText).filter(s=>s && s.length<2200 && /envío|despacho|entrega/i.test(s)))
  verifySite(page,supplier)
  const offer=extractDelivery(blocks,place)
  if(!offer) return null
  const totals=new Set()
  for (const block of blocks) {
    if(!extractDelivery([block],place)) continue
    for (const match of block.matchAll(/^(?:Subtotal(?: de productos| incl\. IVA)?|Productos(?: \(\d+\))?)\s*:?\s*(\$\s*[\d.]+)\s*$/gim)) {
      const price=amount(match[1])
      if(price) totals.add(price)
    }
  }
  return {...offer,source:'checkout',subtotal:totals.size===1?[...totals][0]:null}
}
