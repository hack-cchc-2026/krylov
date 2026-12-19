// Prueba voluntaria con la sede municipal publicada por SUBDERE, sin datos de contacto.
// Cotiza en carritos de invitado aislados. Nunca inicia una compra ni una reserva.
import { mkdirSync,writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { listings } from '../market/catalog.js'
import { createReader } from '../market/feeds.js'
import { directQuote,directCartQuote,districtQuote,mademsa,electrolux } from '../checkout/direct.js'
import { launchBrowser } from './browser.js'

const destination={street:'Av. Irarrázaval',number:'3550',district:'Ñuñoa',geoCoordinates:[-70.59367000799995,-33.45423000799997]}
const run={date:new Date().toISOString(),destination,products:[],
  addressSource:'https://www.nunoa.cl/direcciones-y-coorporaciones/administracion-municipal/',
  positionSource:'https://geoportal.cl/index.php/geoportal/catalog/35603/municipios',objectID:151}
const folder=process.env.EVIDENCE || 'evidence/despacho-directo'
mkdirSync(folder,{recursive:true})
const read=createReader()
const browser=await launchBrowser()

// Se ejecuta exclusivamente en los contextos efímeros de esta prueba.
async function clearTestAddress(page,line) {
  const host=new URL(line.url).origin
  const api=host+'/api/checkout/pub/orderForm'
  const suffix='?sc='+(line.supplier==='Mademsa'?'5':'6')
  const cart=await (await page.request.get(api+suffix,{maxRedirects:0})).json()
  const [address]=cart.shippingData?.selectedAddresses || []
  if(!address?.street) return false
  assert.ok(!cart.loggedIn && !cart.clientProfileData && /^[0-9a-f]{32}$/.test(cart.orderFormId))
  assert.equal(address.street,destination.street)
  assert.equal(address.number,destination.number)
  const reset=await page.request.post(api+'/'+cart.orderFormId+'/attachments/shippingData'+suffix,
    {maxRedirects:0,data:{selectedAddresses:[]}})
  return (await reset.json()).shippingData.selectedAddresses.length===0
}

async function verify(line,add) {
  const {supplier,sku,url}=line
  const record={supplier,sku,url}
  run.products.push(record)
  const lines=[{...line,qty:1,subtotal:line.price}]
  // Evidencia mínima. Se excluyen ID de carrito, cookies, mensajes e ID de domicilio.
  async function inspect(url,init) {
    const response=await fetch(url,init)
    if(!url.includes('/attachments/shippingData?')) return response
    const data=await response.clone().json()
    const {selectedAddresses,logisticsInfo}=data.shippingData
    if(!JSON.parse(init.body).selectedAddresses.length) {
      record.cleared=selectedAddresses.length===0
    } else {
      const [a]=selectedAddresses
      record.receipt={
        address:{street:a.street,number:a.number,district:a.neighborhood,geoCoordinates:a.geoCoordinates},
        zone:a.postalCode,
        sameAddress:logisticsInfo.every(l=>a.addressId && l.addressId===a.addressId),
        lines:data.items.map(i=>({id:i.id,qty:i.quantity,available:i.availability,price:i.priceDefinition.total/100})),
        shipping:data.totalizers.find(t=>t.id==='Shipping')?.value/100,
        total:data.value/100,
      }
    }
    return response
  }
  const [results,address,district]=await Promise.all([
    read([line]),directQuote(supplier,lines,destination,inspect),districtQuote(supplier,lines,destination.district),
  ])
  const listing=results.get(sku)
  Object.assign(record,{listing,address,district})
  // Segundo flujo. El comprador autoriza agregar el domicilio al carrito visible.
  const page=await browser.newPage({locale:'es-CL',timezoneId:'America/Santiago',viewport:{width:1380,height:870}})
  page.setDefaultTimeout(14000)
  try {
    record.cart=await add(page,lines,destination.district,(_,info)=>{record.line=info})
    record.visible=await directCartQuote(page,supplier,lines,destination)
  } finally {
    try {
      // El resumen puede estar listo mientras el comercio termina su transición.
      await page.waitForFunction(()=>Array.from(document.querySelectorAll('tr.Items')).some(el=>{
        const box=el.getBoundingClientRect()
        return box.width && box.height && el.checkVisibility({opacityProperty:true,visibilityProperty:true})
      }),null,{timeout:5000}).catch(()=>{})
      await page.evaluate(()=>document.fonts.ready)
      await page.screenshot({path:folder+'/carrito-'+sku+'.png',fullPage:true,animations:'disabled'})
    } finally {
      record.visibleCleared=await clearTestAddress(page,line)
      await page.close()
    }
  }
  assert.equal(listing.availability,'listed')
  assert.equal(address?.source,'store')
  assert.equal(address.addressMatched,true)
  assert.equal(address.stockVerified,true)
  assert.equal(address.subtotal,listing.price)
  assert.ok(address.options.length)
  assert.deepEqual(record.receipt.address,destination)
  assert.equal(record.receipt.sameAddress,true)
  assert.equal(record.receipt.total,listing.price+record.receipt.shipping)
  if(address.selected) assert.equal(address.selected.cost,record.receipt.shipping)
  assert.equal(record.cleared,true)
  assert.equal(district?.source,'district')
  assert.equal(record.cart.quantities[sku],1)
  assert.equal(record.cart.subtotal,listing.price)
  assert.equal(record.visibleCleared,true)
  assert.equal(record.visible?.inCart,true)
  assert.equal(record.visible.subtotal,listing.price)
  assert.equal(record.visible.cost,record.receipt.shipping)
  assert.deepEqual(record.visible.selected,address.selected)
  console.log(supplier,sku,listing.price,address.selected,'·',address.options.length,'fechas')
}

try {
  const results=await Promise.allSettled([['Mademsa',mademsa],['Electrolux',electrolux]].map(async ([supplier,add])=>{
    const items=listings.filter(l=>l.supplier===supplier)
    assert.ok(items.length)
    for (const item of items) await verify(item,add)
  }))
  for(const result of results) if(result.status==='rejected') throw result.reason
} finally {
  await browser.close()
  writeFileSync(folder+'/consulta.json',JSON.stringify(run,null,2)+'\n')
}
