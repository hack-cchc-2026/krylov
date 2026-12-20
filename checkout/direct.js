// VTEX documenta la lectura de catálogo y la cotización aislada del carro.
// https://developers.vtex.com/docs/api-reference/search-api
// https://developers.vtex.com/docs/api-reference/checkout-api
import {products,stores,guestUnits,validUnits,usesDistrict,listing,readPublic as read} from '../market/shops.js'
import { today, validDate, dayAfter } from '../engine/calendar.js'
import { amount, clean, regionOf } from './delivery.js'
import { locationOf } from './address.js'
import { inDistrict } from './geocode.js'
import { districtCodes } from './direct-districts.js'

const dateInChile=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Santiago'})
const clp=n=>Number.isSafeInteger(n) && n>=0 && n<1e12 && n%100===0 ? n/100 : null
function catalogItem(supplier,line) {
  if(!Object.hasOwn(stores,supplier)) return null
  const item=products.find(p=>p.sku===line?.sku && p.supplier===supplier && p.url===line.url)
  if(!item || !validUnits(item,line.qty) ||
    (line.qty!==guestUnits(item) && line.subtotal!==line.qty*line.price) || line.seller!==(item.seller || supplier) || line.supplier!==supplier)return null
  return {...item,qty:line.qty}
}

// Las consultas de despacho por ficha siguen aisladas por referencia.
function selected(supplier,lines) {
  return Array.isArray(lines) && lines.length===1 ? catalogItem(supplier,lines[0]) : null
}

// Se piden fechas por línea en los portales que no las incluyen por defecto.
function queryFor(supplier){
  const sc='sc='+stores[supplier].channel
  return ['Mademsa','Electrolux'].includes(supplier)?'?'+sc:'?individualShippingEstimates=true&'+sc
}

// Mademsa, Electrolux y Fensa comparten el directorio de zonas.
// Requieren el código de su selector incluso con el domicilio completo.
const regions={
  '01':'Región de Tarapacá (I)','02':'Región de Antofagasta (II)','03':'Región de Atacama (III)',
  '04':'Región de Coquimbo (IV)','05':'Región de Valparaíso (V)',
  '06':'Región del Libertador General Bernardo O’Higgins (VI)','07':'Región del Maule (VII)',
  '08':'Región del Biobío (VIII)','09':'Región de La Araucanía (IX)','10':'Región de Los Lagos (X)',
  '11':'Región de Aysén del General Carlos Ibáñez del Campo (XI)',
  '12':'Región de Magallanes y la Antártica Chilena (XII)','13':'Región Metropolitana',
  '14':'Región de Los Ríos (XIV)','15':'Región de Arica y Parinacota (XV)','16':'Región del Ñuble (XVI)',
}

function areaFor(district) {
  const state=regions[regionOf(district)]
  if(!state || !Object.hasOwn(districtCodes,district)) return null
  return {neighborhood:district,state,country:'CHL',postalCode:districtCodes[district],
    addressType:'residential',isDisposable:true}
}

function destination(place) {
  const {district,geoCoordinates,lat,lon}=place
  const area=areaFor(district)
  if(!area || place.postalCode!=null) return null
  const {street,number}=locationOf(place,district)
  const pair=lat!==undefined || lon!==undefined
  if(pair && geoCoordinates && (geoCoordinates[0]!==lon || geoCoordinates[1]!==lat)) return null
  const point=pair ? [lon,lat] : geoCoordinates
  if(!Array.isArray(point) || point.length!==2 || !inDistrict(district,point[1],point[0])) return null
  return {...area,street,number,city:district,geoCoordinates:[...point]}
}

function unavailable(source,sku,reason) {
  return {source,unavailable:true,skus:[sku],reason}
}

function localDay(timestamp) {
  if(typeof timestamp!=='string' || !/^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(timestamp) ||
      !validDate(timestamp.slice(0,10)) || !Number.isFinite(Date.parse(timestamp))) return null
  return dateInChile.format(new Date(timestamp))
}

function homeSlots(sla) {
  const {id,deliveryChannel,pickupPointId,tax,price,availableDeliveryWindows:windows}=sla
  const cost=clp(price)
  if(!id || deliveryChannel!=='delivery' || pickupPointId || sla.pickupStoreInfo?.isPickupStore || tax || cost===null) return []
  // La fecha genérica de «programado» no es una ventana elegible. Solo se
  // publican franjas reales sin recargos y comunes a todas las líneas.
  if(windows?.length) return windows.flatMap(window=>{
    const {startDateUtc:start,endDateUtc:end}=window
    const date=localDay(start)
    if(window.price!==0 || window.tax || Date.parse(end)<=Date.now() || !date || date!==localDay(end) || Date.parse(start)>=Date.parse(end)) return []
    return [{id:id+'|'+start+'|'+end,date,cost}]
  })
  const date=localDay(sla.shippingEstimateDate)
  return date ? [{id,date,cost}] : []
}

// Todas las líneas, incluidos los regalos, deben compartir modalidad y fecha.
// Cada costo se obtiene de un único carrito. Nunca se suman tarifas de consultas
// individuales para deducir cuánto saldría un despacho conjunto.
function schedule(source,options,subtotal) {
  const day=today()
  const choices=[]
  for(const option of options[0]){
    if(!option.id || option.date<day || option.date>dayAfter(day,180)) continue
    const same=options.map(list=>list.filter(o=>o.id===option.id && o.date===option.date))
    if(same.every(list=>list.length===1)) choices.push({date:option.date,cost:same.reduce((sum,[o])=>sum+o.cost,0)})
  }
  const sorted=choices.sort((a,b)=>a.cost-b.cost || a.date.localeCompare(b.date))
  const best=sorted[0]
  if(!best) return null
  const daily=sorted.filter((o,i)=>sorted.findIndex(c=>c.date===o.date)===i)
    .sort((a,b)=>a.date.localeCompare(b.date))
  const now=Date.now()
  return {source,...best,options:daily,subtotal,checkedAt:new Date(now).toISOString(),
    expiresAt:new Date(now+15*60000).toISOString(),stockVerified:source==='store'}
}

function districtResult(data,product,postalCode,price) {
  if(data.country!=='CHL' || data.postalCode!==postalCode) return null
  const rows=data.items
  const primary=rows.findIndex(i=>i.id===product.sku)
  const row=rows[primary]
  if(!row || row.quantity!==1 || row.seller!=='1' || rows.filter(i=>i.id===product.sku).length!==1) return null
  const failure=type=>data.messages.some(m=>m.code===type && m.status==='error' && m.fields?.itemIndex===String(primary))
  if(row.availability==='cannotBeDelivered' && failure('cannotBeDelivered')) return unavailable('district',row.id,'delivery')
  if(row.availability==='withoutStock' && failure('withoutStock')) return unavailable('district',row.id,'stock')
  if(data.messages.some(m=>m.status==='error') || rows.some(r=>r.availability!=='available')) return null
  const subtotal=clp(row.priceDefinition?.total)
  if(subtotal!==price || data.totals.length!==1 || data.totals[0].id!=='Items' || clp(data.totals[0].value)!==subtotal)
    return null
  const gifts=(data.selectableGifts||[]).flatMap(g=>g.availableGifts.filter(i=>i.isSelected===true))
  if(rows.some((r,i)=>i!==primary && (r.sellingPrice!==0 || r.priceDefinition?.total!==0 ||
      !gifts.some(g=>g.id===r.id)))) return null
  if(data.logisticsInfo.length!==rows.length) return null
  const options=rows.map((r,i)=>{
    const logistics=data.logisticsInfo.find(l=>l.itemIndex===i)
    if(logistics?.quantity!==r.quantity || !logistics.shipsTo.includes('CHL')) return []
    return logistics.slas.flatMap(homeSlots)
  })
  return schedule('district',options,subtotal)
}

export async function districtQuote(supplier,lines,district,request=fetch,checked) {
  const product=selected(supplier,lines)
  if(!product || !usesDistrict(supplier) || !Object.hasOwn(districtCodes,district)) return null
  const {origin,channel}=stores[supplier]
  const postalCode=districtCodes[district]
  try {
    const offer=checked || await listing(product,request)
    if(!offer) return null
    if(offer.sold) return unavailable('district',product.sku,'stock')
    const data=await read(request,origin,'/api/checkout/pub/orderForms/simulation?sc='+channel,{
      items:[{id:product.sku,quantity:1,seller:'1'}],country:'CHL',postalCode,
    })
    return districtResult(data,product,postalCode,offer.price)
  } catch { return null }
}

// No se revela el domicilio hasta verificar que se trata del carrito anónimo
// correcto y que solo incluye los artículos y obsequios gratuitos esperados.
function matchesCart(cart,id,expected) {
  const {seller,channel,id:sellerId}=stores[expected[0].item.supplier]
  if(cart.orderFormId!==id || cart.clientProfileData || cart.loggedIn!==false || cart.salesChannel!==channel ||
      cart.sellers.length!==1 || cart.sellers[0].id!==sellerId || cart.sellers[0].name!==seller) return false
  // VTEX puede reordenar líneas y añadir obsequios. Cada SKU de pago se
  // coteja exactamente una vez contra su vendedor, referencia y precio.
  const pending=new Map(expected.map(e=>[e.item.sku,e]))
  if(pending.size!==expected.length) return false
  for(const row of cart.items) {
    if(row.seller!==sellerId) return false
    const match=pending.get(row.id)
    if(!match) {
      if(row.isGift!==true || row.quantity!==1 || row.sellingPrice!==0 || row.priceDefinition?.total!==0 ||
          expected.some(e=>e.item.sku===row.id)) return false
      continue
    }
    const {item,price}=match
    const qty=guestUnits(item)
    if(row.quantity!==qty || row.refId!==item.reference || row.isGift!==false ||
        clp(row.sellingPrice)!==price || clp(row.priceDefinition?.total)!==price*qty) return false
    pending.delete(row.id)
  }
  return !pending.size
}

function matchesAddress(actual,expected) {
  if(!actual?.addressId || actual.receiverName || actual.complement || actual.reference) return false
  return Object.keys(expected).every(k=>k==='geoCoordinates'
    ? Array.isArray(actual[k]) && actual[k].length===2 &&
      actual[k].every((v,i)=>Number.isFinite(v) && Math.abs(v-expected[k][i])<1e-7)
    : actual[k]===expected[k])
}

function cartResult(cart,address,subtotal) {
  const {selectedAddresses,logisticsInfo}=cart.shippingData
  if(selectedAddresses.length!==1 || !matchesAddress(selectedAddresses[0],address)) return null
  const {addressId}=selectedAddresses[0]
  if(logisticsInfo.length!==cart.items.length) return null
  const options=[]
  let shipping=0
  const defaults=[]
  for(const [i,row] of cart.items.entries()){
    const leg=logisticsInfo.find(l=>l.itemIndex===i)
    if(leg?.itemId!==row.id || leg.addressId!==addressId || !leg.shipsTo.includes('CHL')) return null
    const problem=cart.messages.some(m=>m.status==='error' && m.code===row.availability && m.fields?.itemIndex===String(i))
    if(problem && !row.isGift && ['cannotBeDelivered','withoutStock'].includes(row.availability))
      return unavailable('store',row.id,row.availability==='withoutStock'?'stock':'delivery')
    if(row.availability!=='available') return null
    const delivery=leg.slas.filter(s=>s.deliveryChannel==='delivery' && s.deliveryIds?.length &&
      s.deliveryIds.every(d=>Number.isSafeInteger(d.quantity) && d.quantity>0) &&
      s.deliveryIds.reduce((sum,d)=>sum+d.quantity,0)===row.quantity)
    if(!delivery.length && !row.isGift && leg.slas.length && leg.slas.every(s=>s.deliveryChannel==='pickup-in-point'))
      return unavailable('store',row.id,'delivery')
    const active=delivery.filter(s=>s.id===leg.selectedSla)
    if(leg.selectedDeliveryChannel!=='delivery' || active.length!==1) return null
    const slots=homeSlots(active[0])
    if(!slots.length) return null
    defaults.push(slots.length===1?slots[0]:null)
    shipping+=active[0].price
    options.push(delivery.flatMap(homeSlots))
  }
  const totals=cart.totalizers
  if(cart.messages.length || totals.length!==2 || clp(totals.find(t=>t.id==='Items')?.value)!==subtotal ||
      totals.find(t=>t.id==='Shipping')?.value!==shipping || cart.value!==subtotal*100+shipping) return null
  const result=schedule('store',options,subtotal)
  // El despacho preseleccionado por la tienda puede ser distinto al más
  // económico. Si exige elegir una franja, no se presupone ninguna fecha.
  const first=defaults[0]
  const selected=first && first.date>=today() && first.date<=dayAfter(today(),180) &&
    defaults.every(d=>d?.id===first.id && d.date===first.date)
    ? {date:first.date,cost:clp(shipping)} : null
  // Una fecha puede tener dos servicios. Conservamos la preselección
  // comprobada aunque exista una alternativa más económica ese mismo día.
  if(result && selected && !result.options.some(o=>o.date===selected.date && o.cost===selected.cost))
    result.options.push(selected)
  return result && {...result,addressMatched:true,tariffBasis:'district',selected}
}

// https://developers.vtex.com/docs/guides/add-cart-items
async function newBasket(api,expected) {
  const {channel,id:seller}=stores[expected[0].item.supplier]
  const guest=await api('')
  const id=guest.orderFormId
  if(!/^[a-f0-9]{32}$/.test(id) || guest.items.length || guest.clientProfileData || guest.loggedIn!==false ||
      guest.shippingData?.selectedAddresses?.length || guest.salesChannel!==channel) return null
  const orderItems=expected.map(({item})=>({id:item.sku,quantity:guestUnits(item),seller}))
  const basket=await api('/'+id+'/items',{orderItems})
  if(!matchesCart(basket,id,expected) || basket.messages.length ||
      basket.shippingData?.selectedAddresses?.length || basket.items.some(row=>row.availability!=='available')) return null
  return id
}

// https://developers.vtex.com/docs/guides/add-shipping-address-and-delivery-option-to-the-cart
// Sesión desechable, sin cookies ni identificación. No se elige una fecha,
// no se reserva mercadería y el identificador del carro nunca sale de esta función.
export async function directQuote(supplier,lines,place,request=fetch,signal) {
  try {
    const item=selected(supplier,lines)
    const address=destination(place)
    if(!item || !address) return null
    const {origin}=stores[supplier]
    const offer=await listing(item,request,signal)
    if(!offer) return null
    if(offer.sold || offer.maxUnits<guestUnits(item))return unavailable('web',item.sku,'stock')
    const api=(path,body)=>read(request,origin,'/api/checkout/pub/orderForm'+path+queryFor(supplier),body,
      body?.selectedAddresses?.length===0?undefined:signal)
    const expected=[{item,price:offer.price}]
    const id=await newBasket(api,expected)
    if(!id) return null
    const path='/'+id+'/attachments/shippingData'
    let result,removed=false
    try {
      const cart=await api(path,{selectedAddresses:[address]})
      if(matchesCart(cart,id,expected))result=cartResult(cart,address,offer.price*guestUnits(item))
    } catch { /* Se intenta retirar el destino incluso si falla la respuesta. */ }
    finally {
      // Retirar la dirección de este carro anónimo también ante una lectura incompleta.
      for(let attempt=0;attempt<2;attempt++) {
        const reset=await api(path,{selectedAddresses:[]}).catch(()=>null)
        removed=reset?.orderFormId===id && reset.shippingData?.selectedAddresses?.length===0
        if(removed || reset?.loggedIn)break
      }
    }
    if(!removed)return {source:'store',cleanupPending:true}
    return result || null
  } catch { return null }
}

// Solo se conserva el identificador efímero de la sesión propia de esa pestaña.
// Nunca se acepta un ID, dominio o canal indicado por el navegador del comprador.
const carts=new WeakMap()
function checkCart(valid,message='El carrito cambió. Revisa la pestaña de la tienda.') {
  if(!valid) throw Object.assign(new Error(message),{status:409})
}
async function cartApi(page,supplier,path='',body,opening=false) {
  const {origin}=stores[supplier]
  checkCart(page.url()===(opening?'about:blank':origin+'/checkout/#/cart'))
  const response=await page.request.fetch(origin+'/api/checkout/pub/orderForm'+path+queryFor(supplier),{
    method:body?'POST':'GET',maxRedirects:0,timeout:10000,
    ...(body && {data:body}),
  })
  checkCart(response.ok() && response.headers()['content-type']?.startsWith('application/json'))
  return response.json()
}

async function showCart(page,supplier,items,shipping,opening=false) {
  const url=stores[supplier].origin+'/checkout/#/cart'
  checkCart(page.url()===(opening?'about:blank':url))
  if(opening) await page.goto(url,{waitUntil:'domcontentloaded'})
  else await page.reload({waitUntil:'domcontentloaded'})
  for(const item of items) await page.locator('input[id="item-quantity-'+item.sku+'"]:visible').waitFor()
  await page.locator('tr.Items:visible').first().waitFor()
  if(shipping) await page.locator('tr.srp-summary-result:visible, .srp-result .srp-unavailable:visible').first().waitFor()
  checkCart(page.url()===url)
}

function onlyDistrict(cart,district) {
  const addresses=cart.shippingData?.selectedAddresses
  if(addresses?.length!==1) return false
  const [a]=addresses
  return Boolean(a.addressId && !a.receiverName && !a.street && !a.number && !a.complement && !a.reference && !a.city &&
    !a.geoCoordinates?.length && a.country==='CHL' && a.neighborhood===district &&
    a.postalCode===districtCodes[district] && a.addressType==='residential' && a.isDisposable)
}

const selectionOf=cart=>JSON.stringify(cart.shippingData.logisticsInfo.map(l=>[l.itemId,l.selectedSla,l.selectedDeliveryChannel]))
async function unedited(page,item) {
  // No tocar las preferencias de cookies de la tienda. Un cupón escrito
  // o cualquier otro campo de compra abierto requiere revisión manual.
  return page.locator('input:visible,textarea:visible').evaluateAll((fields,{sku,qty})=>{
    const inputs=fields.filter(f=>!(f.id==='cart-coupon' && !f.value) &&
      !(f.type==='checkbox' && f.id.startsWith('CybotCookiebotDialogBodyLevelButton')))
    return inputs.length===1 && inputs[0].id==='item-quantity-'+sku && inputs[0].value===String(qty) &&
      inputs[0].closest('tr')?.dataset.sku===sku
  },{sku:item.sku,qty:guestUnits(item)})
}

// Algunos portales presentan el mismo resumen dos veces. Las cifras de
// ambos bloques deben coincidir antes de acreditar el monto visible.
async function visibleAmount(page,selector,shipping=false) {
  const rows=page.locator(selector)
  const texts=await rows.count()>1 ? await rows.allInnerTexts() : [await rows.innerText()]
  const amounts=texts.map(text=>shipping && /^Gastos del envío\s+Gratis$/i.test(text.trim()) ? 0 : amount(text))
  return amounts.length && amounts.every(n=>n===amounts[0]) ? amounts[0] : null
}

// Este flujo, a diferencia de directQuote, conserva la dirección en el carro
// abierto por el comprador. Requiere autorización explícita en el controlador.
export async function directCartQuote(page,supplier,lines,place) {
  const key=carts.get(page)
  const item=selected(supplier,lines)
  const address=destination(place)
  checkCart(key && item && address && key.item.sku===item.sku && key.item.supplier===supplier &&
    guestUnits(key.item)===guestUnits(item) && key.district===place.district &&
    lines[0].subtotal===key.price*guestUnits(item) && await unedited(page,item))
  const valid=data=>matchesCart(data,key.id,[{item,price:key.price}]) && data.canEditData && data.items.every(i=>i.availability==='available') &&
    !data.messages.length && !data.shippingData.logisticsInfo.some(l=>l.deliveryWindow)
  const current=await cartApi(page,supplier)
  checkCart(valid(current))
  const previous=current.shippingData.selectedAddresses
  if(previous?.length!==1 || !matchesAddress(previous[0],address)) {
    const unchanged=key.areaId ? onlyDistrict(current,key.district) && previous[0].addressId===key.areaId
      : !usesDistrict(supplier) && previous?.length===0
    checkCart(unchanged &&
      selectionOf(current)===key.selection && await unedited(page,item),
      'La tienda ya tiene otro destino o una entrega elegida. Revísala directamente en el carrito.')
    const updated=await cartApi(page,supplier,'/'+key.id+'/attachments/shippingData',{selectedAddresses:[address]})
    checkCart(valid(updated) && matchesAddress(updated.shippingData.selectedAddresses[0],address))
    await showCart(page,supplier,[item],true)
  }
  const final=await cartApi(page,supplier)
  checkCart(valid(final) && await unedited(page,item))
  const result=cartResult(final,address,key.price*guestUnits(item))
  if(!result?.selected || await page.locator('.srp-unavailable:visible').count()) return null
  const shipping=await visibleAmount(page,'tr.srp-summary-result:visible',true)
  const subtotal=await visibleAmount(page,'tr.Items:visible')
  const totals=(await page.locator('tr:visible').allInnerTexts()).filter(text=>/^Total\s*\$/i.test(text.trim()))
  if(shipping!==result.selected.cost || subtotal!==result.subtotal ||
      !totals.length || totals.some(t=>amount(t)!==subtotal+shipping)) return null
  return {...result,...result.selected,inCart:true}
}

export const mademsa=(...args)=>cartFor('Mademsa',...args)
export const electrolux=(...args)=>cartFor('Electrolux',...args)

export async function cartFor(supplier,page,lines,district,report) {
  const items=Array.isArray(lines)?lines.map(line=>catalogItem(supplier,line)):[]
  checkCart(items.length && items.every(i=>i && i.kind!=='extra') &&
    new Set(items.map(i=>i.sku)).size===items.length,'Revisa los productos de '+supplier)
  const expected=[]
  // Comprobar toda la lista antes de crear el carro. Si faltan unidades no
  // dejamos al comprador una cesta parcial que pueda confundir con el pedido.
  for(const item of items) {
    const offer=await listing(item,fetch)
    checkCart(offer,'Revisa la oferta de '+supplier)
    if(offer.sold || offer.maxUnits<guestUnits(item)) report(item.sku,{status:'missing'})
    else expected.push({item,...offer})
  }
  if(expected.length!==items.length) return {quantities:{},subtotal:null,localized:false}
  const api=(path,body)=>cartApi(page,supplier,path,body,true)
  const id=await newBasket(api,expected)
  checkCart(id)
  const single=items.length===1
  const [{item,price}]=expected
  // El despacho por artículo no acredita la fecha ni el costo de un pedido
  // conjunto. Un carro con más de un modelo se abre sin ningún destino.
  const area=single && usesDistrict(supplier) && areaFor(district)
  const delivery=area ? districtQuote(supplier,lines,district,fetch,expected[0]) : null
  if(area) await api('/'+id+'/attachments/shippingData',{selectedAddresses:[area]})
  await showCart(page,supplier,items,Boolean(area),true)
  const cart=await cartApi(page,supplier)
  checkCart(matchesCart(cart,id,expected))
  const localized=Boolean(area && onlyDistrict(cart,district))
  const rows=await page.locator('tr.product-item:visible').evaluateAll(nodes=>nodes.map(n=>({
    sku:n.dataset.sku,text:n.innerText,qty:n.querySelector('input[id^="item-quantity-"]')?.value,
  })))
  const quantities={}
  for(const product of items) {
    const paid=rows.filter(row=>row.sku===product.sku)
    checkCart(paid.length===1 && paid[0].qty===String(guestUnits(product)) &&
      (!usesDistrict(supplier) || clean(paid[0].text).includes(clean(supplier))),'Revisa las cantidades del carro')
    quantities[product.sku]=Number(paid[0].qty)
  }
  const extras=rows.filter(row=>!Object.hasOwn(quantities,row.sku))
  checkCart(extras.every(r=>r.sku && !r.qty && /\bGratis\b/i.test(r.text) &&
    cart.items.some(i=>i.isGift && i.id===r.sku)),'Revisa los extras del carro')
  const gift=extras.map(r=>r.text.split('\n')[0]).join(', ')
  const subtotal=await visibleAmount(page,'tr.Items:visible')
  if(!single) {
    const total=expected.reduce((sum,e)=>sum+e.price*guestUnits(e.item),0)
    const totals=cart.totalizers
    // Dos cambios de precio de signo contrario pueden dejar el mismo total.
    const original=lines.reduce((sum,l)=>sum+l.subtotal,0)
    checkCart(total!==original || expected.every(({price},i)=>price*lines[i].qty===lines[i].subtotal),
      'Cambiaron los precios de los productos. Revisa el detalle en la tienda.')
    checkCart(!cart.messages.length && cart.shippingData?.selectedAddresses?.length===0 &&
      cart.items.every(row=>row.availability==='available') && subtotal===total && clp(cart.value)===total &&
      totals.filter(t=>t.id==='Items').length===1 &&
      totals.every(t=>t.id==='Items' ? clp(t.value)===total : t.value===0),
      'Confirma el subtotal conjunto en la tienda.')
    for(const product of items)
      report(product.sku,{status:'added',...(product===item && gift && {gift})})
    return {quantities,subtotal,localized:false}
  }
  if(subtotal===price*guestUnits(item) &&
    (localized || !usesDistrict(supplier) && cart.shippingData?.selectedAddresses?.length===0))
    carts.set(page,{id,item,district,price,areaId:cart.shippingData.selectedAddresses[0]?.addressId,
      selection:selectionOf(cart)})
  const zone=await delivery
  const warning=await page.locator('.srp-result .srp-unavailable:visible').count()
  const cost=zone ? amount(await page.locator('tr.srp-summary-result:visible').first().innerText({timeout:600}).catch(()=>'')) : null
  const conflict=warning || cost!==null && zone?.options && !zone.options.some(o=>o.cost===cost)
  report(item.sku,{status:'added',...(gift && {gift}),
    delivery:conflict ? {conflict:true} : zone?.date && zone.subtotal===subtotal ? {options:zone.options} : null})
  return {quantities,subtotal,localized}
}
