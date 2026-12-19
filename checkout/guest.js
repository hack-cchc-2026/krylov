// La compra y los datos de contacto quedan siempre en el comercio.
// Ningún botón de esta integración envía el formulario del comprador.
import { carts, readIkeaCart, readRosenCart } from './stores.js'
import { readBasket } from './sodimac.js'
import { clean, regionName } from './delivery.js'
import { normalizeStreet } from './streets.js'
import { identifySodimacStep, readSodimacHome } from './sodimac-home.js'
import { readSummary } from './summary.js'

const ikea='IKEA Chile',rosen='Rosen Chile',sodimac='Sodimac'
export const assisted=supplier=>[ikea,rosen,sodimac].includes(supplier)
const check=(valid,message='Revisa la pestaña de la tienda antes de continuar.')=>{
  if(!valid)throw Object.assign(new Error(message),{status:409})
}
export function guestRoute(url,supplier){
  if(!URL.canParse(url))return null
  const site=new URL(url)
  if(!assisted(supplier) || site.origin!==new URL(carts[supplier]).origin || site.username || site.password || /(?:payment|pago|confirmacion)/i.test(site.hash))return null
  const path=site.pathname.replace(/\/$/,'')
  if(path===new URL(carts[supplier]).pathname.replace(/\/$/,''))return 'cart'
  if(supplier===ikea){
    if(path==='/cl/es/checkout/details')return 'identity'
    if(/^\/cl\/es\/checkout\/(delivery|shipping|review|summary)$/.test(path))return 'review'
  }
  if(supplier===rosen && /^\/checkout(?:\/(shipping|review|delivery))?$/.test(path) &&
      (!site.hash || /^#(shipping|delivery|review)$/.test(site.hash)))return 'review'
  if(supplier===sodimac && /^\/sodimac-cl\/checkout\/(delivery|shipping|review)$/.test(path))return 'delivery'
  return null
}

export async function guestStep(page,supplier){
  const route=guestRoute(page.url(),supplier)
  if(!route)return null
  if(await page.locator('input[autocomplete^=cc-]:visible').count())return null
  if(supplier===sodimac)return identifySodimacStep(page)
  if(supplier===rosen && route==='cart'){
    if(await page.locator('#street_1:visible').count())return 'identity'
    if(await page.locator('.action-continue-guest:visible').count())return 'guest'
  }
  if(route==='review' && await page.locator('input[type=password]:visible').count())return null
  return route
}

async function sameCart(page,supplier,lines,district){
  const actual=supplier===ikea ? await readIkeaCart(page)
    : supplier===rosen ? await readRosenCart(page,lines[0])
    : readBasket(await page.locator('body').innerText(),await page.locator('input[id^="qty-"]:visible')
      .evaluateAll(inputs=>inputs.map(e=>[e.id,e.value])),district)
  return lines.length===Object.keys(actual.quantities).length && lines.every(l=>actual.quantities[l.sku]===l.qty) &&
    lines.reduce((sum,l)=>sum+l.subtotal,0)===actual.subtotal
}

async function nextStep(page,supplier,lines,place,policy){
  const route=await guestStep(page,supplier)
  if(route==='cart') {
    check(await sameCart(page,supplier,lines,place.district),'Cambió el carrito. Vuelve a comprobar cantidades y precios.')
    check(await guestStep(page,supplier)==='cart')
    if(supplier===sodimac){
      check(!/al continuar|al hacer clic|confirmar compra|acepto|aceptas|aceptar|reservar|pagar|condiciones/i.test(await page.locator('body').innerText()),
        'Revisa las condiciones de Sodimac directamente en la tienda.')
      await page.getByRole('button',{name:'Continuar',exact:true}).click({timeout:4500})
      await page.waitForURL(url=>guestRoute(url.href,supplier)==='delivery',{timeout:14000,waitUntil:'domcontentloaded'})
      await page.locator('input:visible, main h1:visible').first().waitFor({timeout:8000}).catch(()=>{})
      return
    }
    if(supplier===ikea){
      check(policy===true,'Lee y acepta la política de privacidad de IKEA para entrar al paso de entrega.')
      const notice=await page.locator('body').innerText()
      check(notice.includes('Al hacer click en "ir a pagar" estás aceptando nuestra Política de privacidad'),
        'Revisa la política de IKEA directamente en su carrito.')
      await page.getByRole('button',{name:'Ir a pagar',exact:true}).click({timeout:4500})
      await page.locator('#shipping-addressOne:visible').waitFor({timeout:19000})
      return
    }
    // El botón del carro abre el selector de invitado. El selector no
    // coincide con el de confirmar y pagar en el formulario posterior.
    check(await page.getByText('Costo de envío no incluido',{exact:true}).count()===1)
    const checkout=page.locator('button.checkout.mp-btn-checkout[title="Go to Checkout"]:visible:enabled')
    await checkout.waitFor({timeout:14000})
    const zone=clean(await page.locator('.shipping-info-action:visible').first().innerText({timeout:3500}))
    check(zone.startsWith(clean(place.district)+' opciones de entrega'),'Selecciona la comuna de tu propuesta en el carro de Rosen.')
    check(await guestStep(page,supplier)==='cart')
    await checkout.click({timeout:4500})
    await page.locator('button.action-continue-guest:visible').waitFor({timeout:8000}).catch(()=>{})
  }
  if(supplier===rosen && await guestStep(page,supplier)==='guest'){
    await page.locator('button.action-continue-guest:visible').filter({hasText:/continuar como invitado/i}).click({timeout:4300})
    await page.locator('#street_1:visible').waitFor({timeout:8000})
  }
}

const single=(labels,target,part)=>{
  const matches=labels.map((label,i)=>({label:clean(label),i}))
    .filter(({label})=>part?label.includes(clean(target)):label===clean(target))
  return matches.length===1?matches[0].i:-1
}

async function ikeaDestination(page,place){
  const valid=()=>check(guestRoute(page.url(),ikea)==='identity')
  const street=page.locator('#shipping-addressOne:visible')
  const banner=page.locator('ikea-cookie-consent[open]')
  // La pestaña se abre en un contexto de invitado nuevo. Solo se desactivan
  // las cookies opcionales. Si cambia el aviso, lo revisa el comprador.
  if(await banner.count()){
    try{
      await banner.getByRole('button',{name:'Configuración de cookies',exact:true}).click({timeout:2000})
      const switches=banner.getByRole('switch')
      await switches.first().waitFor({timeout:1800})
      if(await switches.count()!==3)return 'cookies'
      for(const control of await switches.all()){
        valid()
        if(await control.getAttribute('aria-checked')==='true' || await control.isChecked().catch(()=>false))
          await control.click({timeout:1400})
      }
      if(await banner.getByRole('switch',{checked:true}).count())return 'cookies'
      await banner.getByRole('button',{name:'Confirmar mis preferencias',exact:true}).click({timeout:2000})
      await banner.waitFor({state:'hidden',timeout:1500})
    }catch{return 'cookies'}
  }
  if(!await street.count())return 'destination'
  const region=regionName(place.district)
  if(!region)return 'destination'
  const fields=[['region',region],['commune',place.district]]
  const existing=await street.inputValue()
  if(existing && normalizeStreet(existing)!==normalizeStreet(place.street+' '+place.number))return 'different'
  for(const [name,target] of fields){
    valid()
    const input=page.locator('#shipping-'+name+':visible')
    const current=await input.inputValue()
    if(current){
      if(single([current],target,name==='region')<0)return 'different'
      continue
    }
    await input.click({timeout:2800})
    const options=page.locator('li:visible')
    await options.first().waitFor({timeout:3200})
    const i=single(await options.allInnerTexts(),target,name==='region')
    if(i<0)return 'destination'
    valid()
    await options.nth(i).click({timeout:3200})
    if(single([await input.inputValue()],target,name==='region')<0)return 'destination'
  }
  valid()
  if(!existing && !await street.inputValue())await street.fill(place.street+' '+place.number)
  return normalizeStreet(await street.inputValue())===normalizeStreet(place.street+' '+place.number)?'entered':'different'
}

async function rosenDestination(page,place){
  const valid=()=>check(guestRoute(page.url(),rosen)==='cart')
  const street=page.locator('#street_1:visible'),number=page.locator('#street_2:visible')
  const existing=await street.inputValue()
  const numberValue=await number.inputValue()
  if(existing && normalizeStreet(existing)!==normalizeStreet(place.street) ||
    numberValue && clean(numberValue)!==clean(place.number))return 'different'
  const fields=[['region_id',regionName(place.district)],['city_id',place.district]]
  for(const [name,target] of fields){
    valid()
    if(!target)return 'destination'
    const input=page.locator('#'+name+':visible')
    await input.locator('option').nth(1).waitFor({state:'attached',timeout:5500})
    const options=await input.locator('option').allTextContents()
    const pos=single(options,target,name==='region_id')
    if(pos<1)return 'destination'
    const current=await input.evaluate(el=>el.selectedIndex)
    if(current>0 && current!==pos)return 'different'
    if(current!==pos)await input.selectOption({index:pos})
  }
  if(!existing && !numberValue){
    valid()
    await street.fill(place.street+' '+place.number)
    const candidates=page.locator('.pac-item:visible')
    if(!await candidates.first().waitFor({timeout:4500}).then(()=>true,()=>false))return 'destination'
    const labels=await candidates.evaluateAll(els=>els.map(el=>[el.querySelector('.pac-item-query')?.textContent,el.lastElementChild?.textContent]))
    const matches=labels.map(([address,zone],i)=>normalizeStreet(address)===normalizeStreet(place.street+' '+place.number) &&
      zone?.split(',').some(part=>clean(part)===clean(place.district))?i:-1).filter(i=>i>=0)
    if(matches.length!==1)return 'destination'
    valid()
    await candidates.nth(matches[0]).click({timeout:2500})
    await page.waitForFunction(()=>document.querySelector('#street_2')?.value,undefined,{timeout:3000}).catch(()=>{})
  }
  valid()
  const district=await page.locator('#city_id:visible').evaluate(el=>el.selectedOptions[0]?.textContent)
  return normalizeStreet(await street.inputValue())===normalizeStreet(place.street) &&
    clean(await number.inputValue())===clean(place.number) && clean(district)===clean(place.district)?'entered':'destination'
}

export async function guideGuest(page,supplier,lines,place,{policy=false,advance=false}={}){
  check(assisted(supplier))
  const stage=await guestStep(page,supplier)
  check(stage,'Vuelve al paso de despacho de la tienda.')
  if(advance && ['cart','guest'].includes(stage))await nextStep(page,supplier,lines,place,policy)
  const next=await guestStep(page,supplier)
  if(next==='identity' && supplier===ikea)return ikeaDestination(page,place)
  if(next==='identity' && supplier===rosen && await page.locator('#street_1:visible').count())return rosenDestination(page,place)
  return next || 'review'
}

export async function guestReceipt(page,supplier,lines,place){
  const step=await guestStep(page,supplier)
  if(step!=='review')return {step:step || 'review',quote:null}
  const quote=supplier===sodimac ? await readSodimacHome(page,lines,place) : await readSummary(page,supplier,lines,place)
  return {step:'review',quote:await guestStep(page,supplier)==='review'?quote:null}
}
