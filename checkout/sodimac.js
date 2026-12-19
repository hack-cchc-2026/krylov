import { amount, clean, regionName, sodimacSlot } from './delivery.js'

const origin = 'https://www.sodimac.cl'
const basket = origin + '/sodimac-cl/basket'
const body = page => page.locator('body').innerText()
const currentDistrict = (text,district) => !!district && text.split('\n').some(line=>clean(line)==='entrega en '+clean(district))
async function visit(page,url) {
  const response = await page.goto(url,{waitUntil:'domcontentloaded',timeout:26000})
  if(!response?.ok() || new URL(page.url()).origin!==origin) throw new Error('Revisar la tienda')
}

export function matchesProduct(text, line) {
  const code = text.match(/cód\.?\s+del producto:\s*(\S+)/i)?.[1]
  const seller = text.match(/vendido por\s+([^\n]+)/i)?.[1]
  return code===line.sku && !!clean(seller) && clean(seller)===clean(line.seller)
}

export function readBasket(text, rows, district) {
  const localized = currentDistrict(text,district)
  const summary = text.split(/Resumen de la compra/i)[1]
  const total = summary?.match(/^Total:?\s*(\$[\d. ]+)\s*$/im)
  const count = Number(summary?.match(/Productos\s*\((\d+)\)/i)?.[1])
  const quantities = {}
  for(const [id,value] of rows) {
    const sku = id.match(/^qty-(\d+)$/)?.[1]
    if(!sku || !/^[1-9]\d*$/.test(value)) return {quantities:{},subtotal:null,localized}
    quantities[sku] = (quantities[sku]||0) + Number(value)
  }
  const consistent = rows.length && count === Object.values(quantities).reduce((a,b)=>a+b,0)
  return {quantities, subtotal:consistent ? amount(total?.[1]) : null, localized}
}

async function localize(page,district) {
  const region = regionName(district)
  if(!region) return false
  await page.getByText('Ingresa tu ubicación',{exact:true}).first().click({timeout:4500})
  const list = page.locator('li[class*=suggestion]:visible')
  await page.getByPlaceholder('Ingresa una Región').fill(region)
  await list.filter({hasText:region}).first().click({timeout:2800})
  await page.getByPlaceholder('Ingresa una Comuna').fill(district)
  await list.first().waitFor({timeout:2800})
  const index = (await list.allInnerTexts()).findIndex(x=>clean(x)===clean(district))
  if(index<0) return false
  await list.nth(index).click()
  await page.getByRole('button',{name:'Guardar',exact:true}).click()
  await page.getByText('Entrega en '+district,{exact:true}).first().waitFor({timeout:5000})
  return currentDistrict(await body(page),district)
}

export function resolveDelivery(teaser,text,district) {
  const result = sodimacSlot(text,district)
  if (result?.unavailable && /llega|recibe|entrega/i.test(teaser) ||
      result?.options && /sin envío|no disponible/i.test(teaser)) return {conflict:true}
  return result
}

async function shipping(page,district) {
  const option = page.locator('.availability-item:visible').filter({hasText:/envío a domicilio/i}).first()
  await option.waitFor({timeout:3800})
  await option.filter({hasText:/llega|sin envío|recibe|entrega/i}).waitFor({timeout:1350}).catch(()=>{})
  const teaser = await option.innerText()
  try {
    await option.click({timeout:2500})
    const review = page.getByRole('button',{name:'Revisar',exact:true})
    await review.waitFor({timeout:2200})
    const chosen = await page.getByPlaceholder('Ingresa una Comuna').inputValue()
    if(clean(chosen)!==clean(district)) return null
    await review.click()
    await page.waitForFunction(()=>/En tienda\s+Env[ií]o\s+Retiro\s+[\s\S]*(?:No disponible para envío|\$)/i.test(document.body.innerText),null,{timeout:3200})
    return resolveDelivery(teaser,await body(page),district)
  } finally {
    const close = page.getByRole('button',{name:'Cerrar',exact:true}).first()
    if(await close.isVisible()) await close.click({timeout:1800})
  }
}

async function add(page,line) {
  const button = page.locator('#add-to-cart-button:visible').first()
  if(!await button.isVisible()) {
    return /^(?:producto agotado|agotado en línea|sin stock (?:online|en línea))$/im.test(await body(page)) ? 'missing' : 'review'
  }
  if(!await button.isEnabled()) return 'missing'
  const quantity = page.locator('#quantity-selector-increment-input:visible').first()
  const current = Number(await quantity.inputValue({timeout:2500}))
  if(current!==1 || !Number.isSafeInteger(line.qty) || line.qty<1) return 'review'
  if(line.qty>1) {
    const max = Number(await quantity.getAttribute('max'))
    if(max && line.qty>max) return 'missing'
    for(let i=1;i<line.qty;i++) await page.locator('#quantity-selector-increment-btn:visible').first().click({timeout:2400})
    if(Number(await quantity.inputValue())!==line.qty) return 'review'
  }
  if(!matchesProduct(await body(page),line)) return 'review'
  if(!await button.isEnabled()) return 'missing'
  await button.click({timeout:4000})
  const skip = page.getByText('Continuar sin protección',{exact:true}).first()
  const done = page.getByText('Ir al carro',{exact:true}).first()
  await skip.or(done).first().waitFor({timeout:5500})
  if(await skip.isVisible()) await skip.click()
  await done.waitFor({timeout:5000})
  return 'added'
}

export async function sodimac(page,lines,district,report,{inspectOnly=false}={}) {
  for(const line of lines) {
    let status = 'review', delivery = null
    try {
      const url = new URL(line.url)
      if(url.origin!==origin || !url.pathname.startsWith('/sodimac-cl/articulo/')) continue
      await visit(page,line.url)
      await page.getByText(/Cód\. del producto:/i).first().waitFor({timeout:4400})
      if(!matchesProduct(await body(page),line)) continue
      if(!currentDistrict(await body(page),district)) {
        const localized = await localize(page,district).catch(()=>false)
        // Un selector de comuna abierto impediría agregar la referencia.
        if(!localized && await page.getByPlaceholder('Ingresa una Región').isVisible()) await visit(page,line.url)
      }
      if(currentDistrict(await body(page),district)) delivery = await shipping(page,district).catch(()=>null)
      if(!inspectOnly) status = await add(page,line)
    } catch {
      // La falta de respuesta de la tienda no prueba un quiebre de stock.
    } finally {
      report(line.sku,{status,delivery})
    }
  }
  if(inspectOnly) return
  await visit(page,basket)
  await page.getByText('Resumen de la compra',{exact:true}).first().waitFor({timeout:6500}).catch(()=>{})
  const rows = await page.locator('input[id^="qty-"]:visible').evaluateAll(inputs=>inputs.map(e=>[e.id,e.value]))
  return readBasket(await body(page),rows,district)
}
