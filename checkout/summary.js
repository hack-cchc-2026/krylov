// Para IKEA y Rosen, se cotejan valores de un mismo resumen visible.
// Una dirección autocompletada o una referencia comunal no acreditan entrega.
import { amount, clean, calendarDate } from './delivery.js'

function addressKey(text) {
  return clean(text).replace(/^(?:direccion de (?:envio|despacho|entrega)|entrega en|despacho a|envio a) /,'')
    .replace(/^av(?:da)? /,'avenida ').replace(/ (?:nro|numero|n) (?=\d)/,' ')
}
function matches(rows,place) {
  const wanted=addressKey(place.street+' '+place.number)
  const district=clean(place.district)
  // Se admiten la dirección y la comuna en renglones sucesivos.
  if(!clean(place.street) || !district || !/^\d{1,7}[a-z]?$/i.test(place.number))return false
  let count=0
  for(const [i,row] of rows.entries()){
    const name=addressKey(row)
    if(name===wanted && clean(rows[i+1]).split(' region ')[0]===district ||
      name===wanted+' '+district || name.startsWith(wanted+' '+district+' region ') ||
      name===wanted+' '+district+' chile')count++
    else if(/^(?:avenida|calle|pasaje|pje) .* \d/.test(name) ||
      /^direccion de (?:envio|entrega|despacho) .+ \d/.test(clean(row)) ||
      /^.+ \d+[a-z]?\s*,\s*[^\d,]+/i.test(row))return false
  }
  return count===1
}
function labeled(text,label) {
  const pattern=new RegExp('^(?:'+label+')\\s*:?\\s*(\\$\\s*[\\d.,]+|gratis|sin costo)\\s*$','gim')
  const found=[...text.matchAll(pattern)]
  return found.length===1 ? found[0][1].startsWith('$')?amount(found[0][1]):0 : null
}
function matchItems(text,lines) {
  const items=[...text.matchAll(/^(?:(?:SKU|C[oó]digo(?: del producto)?|N[°º.]? de art[ií]culo)\s*:?\s*)?(\d{3}\.\d{3}\.\d{2}|\d{8})[ \t]*$/gim)]
  if(!items.length)return false
  const missing=new Map(lines.map(line=>[line.sku.replaceAll('.',''),line]))
  let confirmed=true
  for(const [i,m] of items.entries()){
    const sku=m[1].replaceAll('.','')
    const item=missing.get(sku)
    if(!item)return null
    missing.delete(sku)
    const details=text.slice(m.index,items[i+1]?.index)
    const counts=[...details.matchAll(/^(?:Cantidad|Cant\.?)\s*:?\s*(\d+)(?:\s+unidades?)?\s*$/gim)]
    if(counts.length>1 || counts.length && Number(counts[0][1])!==item.qty)return null
    if(!counts.length || !/^(?:Stock disponible|En stock|Disponible para (?:despacho|env[ií]o)(?: a domicilio)?)\s*$/im.test(details))confirmed=false
  }
  return missing.size?null:confirmed
}
export function summaryQuote(raw,supplier,lines,place,now) {
  if(!['IKEA Chile','Rosen Chile'].includes(supplier) || !place || !lines?.length ||
    new Set(lines.map(l=>l.sku)).size!==lines.length ||
    lines.some(l=>l.supplier!==supplier || !/^(?:\d{3}\.\d{3}\.\d{2}|\d{8})$/.test(l.sku) || !Number.isSafeInteger(l.qty) || l.qty<1 ||
      !Number.isSafeInteger(l.subtotal) || l.subtotal<1))return null
  if(!raw || raw.length>14000 || !/despacho|entrega|env[ií]o/i.test(raw) ||
    /retiro|facturaci[oó]n|sin (?:stock|cobertura)|no (?:est[aá] )?disponible|agotad[oa]|estimaci[oó]n|referencial|sujeto a|no podemos|sin despacho|no llega|desde\s*\$|por confirmar|por calcular|no incluido|\bentre\b|\d\s+(?:o|hasta)\s+\d|[2-9] (?:env[ií]os|entregas|despachos)/i.test(raw))return null
  const rows=raw.split('\n').map(s=>s.trim()).filter(Boolean)
  // IKEA duplica algunos importes para accesibilidad, con y sin separador.
  const text=rows.filter((row,i)=>!(i && amount(row)!==null && /^\$\s*[\d.]+$/.test(row) &&
    /^\$\s*[\d.]+$/.test(rows[i-1]) && amount(row)===amount(rows[i-1]) && supplier==='IKEA Chile')).join('\n')
  if(!matches(rows,place))return null
  const dateRows=rows.flatMap((s,i)=>{
    if(!/^(?:fecha (?:de )?(?:entrega|despacho|env[ií]o)|llega|recib(?:e|ir[aá]s)|entrega|despacho|env[ií]o)\b/i.test(s))return []
    if(/\b(o|hasta)\b/i.test(s))return [null]
    const date=calendarDate(s,now) || (/^(?:fecha de (?:entrega|env[ií]o|despacho)|entrega el)\s*:?$/i.test(s) && calendarDate(rows[i+1]||'',now))
    return date?[date]:[]
  })
  if(!dateRows[0] || dateRows.length!==1 || calendarDate(text,now)!==dateRows[0])return null
  const count=text.match(/^Productos \((\d+)\)/im)
  if(count && Number(count[1])!==lines.reduce((sum,l)=>sum+l.qty,0))return null
  const subtotal=labeled(text,'Subtotal(?: de productos| incl\\. IVA)?|Productos(?: \\(\\d+\\))?')
  const cost=labeled(text,'(?:(?:costo|precio|valor) (?:de|del) )?(?:despacho|envío|entrega)(?: a domicilio)?')
  const total=labeled(text,'(?:precio )?total(?: a pagar| incl\\. IVA)?')
  if(!subtotal || cost===null || total!==subtotal+cost || subtotal!==lines.reduce((n,l)=>n+l.subtotal,0))return null
  const stockVerified=matchItems(text,lines)
  if(stockVerified===null)return null
  return {source:'checkout',addressMatched:true,stockVerified,cost,date:dateRows[0],subtotal}
}
export async function readSummary(page,supplier,lines,place){
  const block=await page.locator('body').evaluate(body=>{
    const active=el=>el.getClientRects().length>0 && getComputedStyle(el).visibility!=='hidden'
    if([...body.querySelectorAll('input[type=password],input[autocomplete^=cc-],input[type=email]')].some(active))return ''
    const main=[...body.querySelectorAll('main,[role=main]')].find(active) || body
    // Los valores editables y datos de contacto no se devuelven a HABITA.
    return main.innerText.split('\n').filter(row=>!/@|\+56|\b(?:rut|celular|teléfono|contacto|correo)\b|\d{1,2}\.\d{3}\.\d{3}-[\dk]\b/i.test(row)).join('\n')
  })
  return summaryQuote(block,supplier,lines,place)
}
