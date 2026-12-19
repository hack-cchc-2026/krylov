// Lectura de la pantalla de entrega que el comprador abrió en su propio
// carrito. Nunca se envían formularios ni se entra a la pantalla de pago.
import { amount, calendarDate, clean } from './delivery.js'
import { normalizeStreet } from './streets.js'

function route(page) {
  const url=new URL(page.url())
  if(url.origin!=='https://www.sodimac.cl' || url.username || url.password || /payment|pago|confirmacion/i.test(url.hash))return null
  if(/^\/sodimac-cl\/basket\/?$/.test(url.pathname)) return 'cart'
  if(/^\/sodimac-cl\/checkout\/(?:delivery|shipping|review)\/?$/.test(url.pathname)) return 'delivery'
  return null
}

async function inspect(page,read) {
  const here=route(page)
  if(here!=='delivery')return {step:here}
  const location=page.url()
  const result=await page.locator('body').evaluate((root,include)=>{
    // Solo se reconocen etiquetas de los campos. No se leen valores de
    // correo, claves, dirección, identificación, contactos ni tarjetas.
    const inputs=[...root.querySelectorAll('input,textarea')].filter(e=>e.getClientRects().length && getComputedStyle(e).visibility==='visible')
    const labels=inputs.map(e=>[e.type,e.autocomplete,e.placeholder,e.getAttribute('aria-label')].join(' ')).join(' ')
    if(/password|one-time-code|e-?mail|correo|contrase[nñ]a|tel[eé]fono|celular|\brut\b|verificaci[oó]n|inicia sesi[oó]n/i.test(labels))
      return {step:'identity'}
    if(/cc-|tarjeta|cvv|c[oó]digo de seguridad/i.test(labels))return {step:null}
    if(/direcci[oó]n|calle|avenida|street|address-line/i.test(labels))return {step:'destination'}
    const main=[...root.querySelectorAll('main,[role=main]')].find(el=>el.getClientRects().length && getComputedStyle(el).visibility==='visible')
    const text=(main || root).innerText
    if(/ingresa tu correo|identif[ií]cate|inicia sesi[oó]n para continuar/i.test(text))return {step:'identity'}
    if(!/resumen de(?:l| la)? (?:compra|pedido)/i.test(text) || !/(?:env[ií]o|despacho|entrega) a domicilio/i.test(text) ||
      !/llega|recibe|recibir[aá]s|entrega el|fecha de (?:env[ií]o|entrega|despacho)/i.test(text))
      return {step:'destination'}
    if(!include)return {step:'review'}
    // Omitir también identificadores de contacto del resumen visible.
    const lines=text.split('\n').map(s=>s.trim()).filter(s=>s && !/@|\+56|\b(?:rut|celular|contacto|correo|teléfono)\b|\d{1,2}\.\d{3}\.\d{3}-[\dk]\b/i.test(s))
    return {step:'review',text:lines.join('\n')}
  },read)
  return page.url()===location?result:{step:null}
}

export async function identifySodimacStep(page) {
  return (await inspect(page,false)).step
}

function addressMatches(rows,{street,number,district}) {
  const normalized=normalizeStreet(street),zone=clean(district)
  if(!normalized || !zone || !/^\d{1,7}[a-z]?$/i.test(number)) return false
  const expected=normalized+' '+clean(number)+' '+zone
  let count=0
  for(const [i,row] of rows.entries()){
    // El número debe estar unido a su calle y comuna, sin coincidencias
    // parciales con otra numeración ni con la dirección de facturación.
    const line=clean(row).replace(/^(?:direccion de (?:envio|entrega|despacho)|envio a domicilio|entrega en) /,'')
      .replace(/ (?:numero|nro|n) (?=\d)/,' ')
    const local=normalizeStreet(line)
    const match=[local,local+' '+clean(rows[i+1])].some(s=>s===expected || s.startsWith(expected+' region ') ||
      s.startsWith(expected+' metropolitana ') || s===expected+' chile')
    if(match) count++
    else if(local.startsWith(normalized+' ') || /^(?:av|avda|avenida|calle|pasaje|pje) .* \d/.test(line) ||
      /^.+ \d+[a-z]?\s*,\s*[^\d,]+/i.test(row))return false
  }
  return count===1
}

// El resumen de Sodimac publica Productos antes de descuentos. Se exige el
// recuento de unidades, el neto tras descuentos y el total con envío.
function totals(summary,units,subtotal) {
  const items=[...summary.matchAll(/^Productos\s*\((\d+)\)\s*:?\s*(\$\s*[\d.,]+)$/gim)]
  const promos=[...summary.matchAll(/^Descuentos?\s*(?:\(\d+\))?\s*:?\s*[-−]\s*(\$\s*[\d.,]+)$/gim)]
  const fees=[...summary.matchAll(/^(?:(?:costo|valor) de(?:l)? )?(?:env[ií]o|despacho)(?: a domicilio)?\s*:?\s*(\$\s*[\d.,]+|gratis|sin costo)$/gim)]
  const final=[...summary.matchAll(/^Total(?: a pagar)?\s*:?\s*(\$\s*[\d.,]+)$/gim)]
  if(items.length!==1 || Number(items[0][1])!==units || promos.length>1 || fees.length!==1 || final.length!==1)return null
  const gross=amount(items[0][2])
  const discount=promos.length?amount(promos[0][1]):0
  const cost=fees[0][1].startsWith('$')?amount(fees[0][1]):0
  if(!gross || discount===null || gross-discount!==subtotal || cost===null ||
     amount(final[0][1])!==subtotal+cost)return null
  return cost
}

// La coincidencia de dirección, fecha y tarifa por sí sola no acredita
// stock. Cada referencia debe vincularse con vendedor, cantidad y existencia.
function stockCheck(text,lines) {
  const codes=[...text.matchAll(/^(?:SKU|C[oó]d(?:igo)?\.?(?: del producto)?)\s*:?\s*(\d+)\s*$/gim)]
  if(!codes.length)return false
  const expected=new Map(lines.map(line=>[line.sku,line]))
  let complete=true
  for(const [i,code] of codes.entries()) {
    const line=expected.get(code[1])
    if(!line)return null
    expected.delete(code[1])
    const item=text.slice(code.index,codes[i+1]?.index)
    const qty=[...item.matchAll(/^Cantidad\s*:?\s*(\d+)(?:\s+unidad(?:es)?)?\s*$/gim)]
    const sellers=[...item.matchAll(/^Vendido por\s*:?\s*([^\n]+)$/gim)]
    if(qty.length>1 || sellers.length>1 || qty.length && Number(qty[0][1])!==line.qty ||
       sellers.length && clean(sellers[0][1])!==clean(line.seller))return null
    if(!qty.length || !sellers.length || !/^(?:Stock disponible|Disponible para (?:env[ií]o|despacho) a domicilio)$/im.test(item))
      complete=false
  }
  return expected.size?null:complete
}

export function sodimacHomeQuote(text,lines,place,now) {
  if(!text || text.length>14000 || !place || !lines?.length || lines.some(l=>l.supplier!=='Sodimac' || !/^[0-9]+$/.test(l.sku) ||
    !l.seller || !Number.isSafeInteger(l.qty) || l.qty<1 || !Number.isSafeInteger(l.subtotal) || l.subtotal<=0))return null
  if(new Set(lines.map(l=>l.sku)).size!==lines.length)return null
  const rows=text.split('\n').map(s=>s.trim()).filter(Boolean)
  const parts=rows.join('\n').split(/^Resumen de(?:l| la)? (?:compra|pedido)\s*$/im)
  if(parts.length!==2 || !/(?:env[ií]o|despacho|entrega) a domicilio/i.test(parts[0]))return null
  const normalized=clean(text)
  if(/sin stock|agotad[oa]|sin cobertura|no (?:esta )?disponible|no podemos|sin envio|sin despacho|retiro|facturacion|no llega/.test(normalized) ||
     /por confirmar|por calcular|sujeto a|desde |gratis sobre|estimacion|referencial|\b\d+ (?:envios|entregas)/.test(normalized))return null
  const delivery=parts[0].replace(/(fecha de (?:env[ií]o|entrega|despacho))\s*:?\s*\n/gi,'$1 ').split('\n')
  if(!addressMatches(delivery,place))return null
  const dates=delivery.filter(line=>/^(?:llega|recibe|recibir[aá]s|entrega el|fecha de (?:env[ií]o|entrega|despacho))\b/i.test(line))
  if(dates.length!==1 || /\b(?:o|hasta|entre|y)\b/i.test(dates[0]))return null
  const date=calendarDate(dates[0],now)
  if(!date || calendarDate(text,now)!==date)return null
  const subtotal=lines.reduce((sum,l)=>sum+l.subtotal,0)
  const units=lines.reduce((sum,l)=>sum+l.qty,0)
  const cost=totals(parts[1],units,subtotal)
  const stockVerified=stockCheck(parts[0],lines)
  if(cost===null || stockVerified===null)return null
  return {source:'checkout',addressMatched:true,stockVerified,date,cost,subtotal}
}

export async function readSodimacHome(page,lines,place) {
  const summary=await inspect(page,true)
  return summary.step==='review'?sodimacHomeQuote(summary.text,lines,place):null
}
