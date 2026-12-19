import { randomUUID } from 'node:crypto'
import { today, validDate } from '../engine/calendar.js'
import { locationOf } from './address.js'
import { regionOf } from './delivery.js'

// El servidor elige el canal. La petición del navegador nunca aporta URL ni credenciales.
const channels = new Map([['IKEA Chile','IKEA'],['Sodimac','SODIMAC'],['Rosen Chile','ROSEN']])
export function partnerConfigured(supplier) {
  const channel=channels.get(supplier)
  if(!channel)return false
  const endpoint=process.env['HABITA_'+channel+'_QUOTE_URL']
  const token=process.env['HABITA_'+channel+'_QUOTE_TOKEN']
  if(!endpoint || !token || /\s/.test(token) || !URL.canParse(endpoint))return false
  const url=new URL(endpoint)
  return url.protocol==='https:' && !url.username && !url.password && !url.hash
}
const pesos = value => Number.isSafeInteger(value) && value >= 0 && value < 1e10
const maxBytes = 65536
const maxValidity = 15 * 60 * 1000
const neutralError = 'No se pudo verificar la cotización de la tienda.'
function check(ok) {
  if (!ok) throw new Error(neutralError)
}

// Se procesa únicamente una respuesta JSON breve. El límite también se aplica
// si la tienda entrega una respuesta comprimida o sin Content-Length.
async function readQuote(response) {
  if(response.status!==200 || response.redirected ||
      !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type'))) {
    await response.body?.cancel()
    throw new Error(neutralError)
  }
  const parts = []
  let size = 0
  for await (const chunk of response.body) {
    size += chunk.byteLength
    check(size<=maxBytes)
    parts.push(chunk)
  }
  return JSON.parse(Buffer.concat(parts).toString('utf8'))
}

function validate(quote, reference, requested, prices) {
  const now = new Date()
  check(quote.reference===reference && quote.currency==='CLP')
  check(quote.scope==='address' && quote.destinationMatched===true)
  check(typeof quote.expiresAt==='string' && /^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(quote.expiresAt))
  const expires = new Date(quote.expiresAt)
  const canonical = quote.expiresAt.includes('.') ? quote.expiresAt : quote.expiresAt.replace('Z','.000Z')
  check(expires>now && expires-now<=maxValidity && expires.toISOString()===canonical)
  check(Array.isArray(quote.lines) && quote.lines.length===requested.length)
  const remaining = new Map(requested.map(item=>[item.sku,item]))
  const skus = []
  let sum = 0,changed=false,shortfall=0
  for(const line of quote.lines) {
    const item = remaining.get(line.sku)
    check(item && item.qty===line.qty && item.seller===line.seller)
    remaining.delete(line.sku)
    check(Number.isSafeInteger(line.available) && line.available>=0)
    if(line.available<item.qty){
      skus.push(line.sku)
      shortfall+=item.qty-line.available
    }
    if(quote.status==='quoted') {
      check(pesos(line.subtotal) && line.subtotal>0)
      if(prices && prices.get(line.sku)!==line.subtotal)changed=true
      sum+=line.subtotal
    }
  }
  if(quote.status==='unavailable') {
    check(skus.length>0 && !['date','cost','subtotal'].some(key=>Object.hasOwn(quote,key)))
    return {unavailable:true,skus,source:'partner',...(prices?{shortfall,checkedAt:now.toISOString(),expiresAt:quote.expiresAt}:{})}
  }
  const {date,cost,subtotal,expiresAt} = quote
  check(quote.status==='quoted' && !skus.length && validDate(date) && date>=today())
  check(pesos(cost) && pesos(subtotal) && subtotal===sum)
  return {date,cost,subtotal,expiresAt,checkedAt:now.toISOString(),source:'partner',...(changed?{changed:true}:{})}
}

export async function partnerQuote(supplier, lines, place, request=fetch, {detailed=false,signal}={}) {
  const channel = channels.get(supplier)
  if(!channel) return null
  const endpoint = process.env['HABITA_'+channel+'_QUOTE_URL']
  const token = process.env['HABITA_'+channel+'_QUOTE_TOKEN']
  if(!endpoint || !token) return null
  try {
    const url = new URL(endpoint)
    check(url.protocol==='https:' && !url.username && !url.password && !url.hash && !/\s/.test(token))
    check(regionOf(place.district))
    const destination = locationOf(place,place.district)
    const requested = lines.map(({sku,qty,seller,supplier:store})=>{
      check((!store || store===supplier) && typeof sku==='string' && sku.trim() &&
        typeof seller==='string' && seller.trim() && Number.isSafeInteger(qty) && qty>0)
      return {sku,qty,seller}
    })
    check(requested.length && new Set(requested.map(item=>item.sku)).size===requested.length)
    const reference = randomUUID()
    const timeout=AbortSignal.timeout(8000)
    const response = await request(url.href,{
      method:'POST',redirect:'error',cache:'no-store',credentials:'omit',signal:signal?AbortSignal.any([signal,timeout]):timeout,
      headers:{Authorization:'Bearer '+token,Accept:'application/json','Content-Type':'application/json'},
      body:JSON.stringify({operation:'quote',reference,currency:'CLP',destination,lines:requested}),
    })
    const prices=detailed?new Map(lines.map(l=>[l.sku,l.subtotal])):null
    return validate(await readQuote(response),reference,requested,prices)
  } catch {
    // Ni errores de transporte, ni cuerpos de la tienda, ni direcciones se propagan al cliente.
    throw new Error(neutralError)
  }
}
