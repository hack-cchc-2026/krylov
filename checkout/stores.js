// Las acciones terminan en el carrito público. Ninguna confirma un pedido,
// acepta términos, decide una modalidad de despacho ni pasa a pagar.
import { amount, clean, regionName, rosenSlots } from './delivery.js'

export const carts = {
  Electrolux:'https://www.electrolux.cl/checkout/#/cart',
  Mademsa:'https://www.tiendamademsa.cl/checkout/#/cart',
  'IKEA Chile': 'https://www.ikea.com/cl/es/cart/',
  'Rosen Chile': 'https://www.rosen.cl/checkout/cart/',
  Sodimac: 'https://www.sodimac.cl/sodimac-cl/basket',
}

const navigate = async (page,url)=>{
  const response=await page.goto(url,{waitUntil:'domcontentloaded',timeout:26000})
  if (!response?.ok() || new URL(page.url()).origin!==new URL(url).origin) throw new Error('Revisar la tienda')
}
const quantity = async (page,sku,qty)=>{
  const button=page.getByRole('button',{name:'Aumentar la cantidad',exact:true}).first()
  for(let n=1;n<qty;n++) await button.click()
  const field=page.locator('input.pipf-quantity-stepper__input:visible').first()
  if(Number(await field.inputValue())!==qty) throw new Error('Cantidad no disponible para '+sku)
}

export async function ikea(page,lines,district,report) {
  for (const item of lines) {
    try {
      await navigate(page,item.url)
      // Los complementos tienen el mismo nombre accesible que el artículo.
      const main=page.locator('.pipf-add-to-cart-section__buy-button-container:visible')
        .filter({has:page.locator('input.pipf-quantity-stepper__input:visible')})
      const add=main.getByRole('button',{name:/^Agregar(?: \d+ productos)? al carrito(?: de compras)?$/i})
      await add.waitFor()
      const text=await page.locator('body').innerText()
      if (!text.includes(item.sku) || !page.url().split('?')[0].includes(item.sku.replaceAll('.',''))) throw new Error('Código distinto')
      if (/Agotado en línea|No disponible para comprar online/i.test(text) || await add.isDisabled()) {
        report(item.sku,{status:'missing'})
        continue
      }
      await quantity(main,item.sku,item.qty)
      await add.click()
      await page.getByText(/^(Añadido al carrito de la compra|Ir al carrito de la compra)$/i).first().waitFor()
      report(item.sku,{status:'added'})
    } catch {
      report(item.sku,{status:'review'})
    }
  }
  await navigate(page,carts['IKEA Chile'])
  await page.getByText('Subtotal incl. IVA',{exact:true}).first().waitFor()
  await page.locator('input[aria-label="Cantidad"]:visible').first().waitFor()
  return readIkeaCart(page)
}

export async function readIkeaCart(page){
  // Cada contador tiene su propio bloque con el número de artículo impreso.
  const quantities=await page.locator('input[aria-label="Cantidad"]:visible').evaluateAll(inputs=>{
    const result={}
    for(const input of inputs) {
      let node=input.parentElement
      while(node) {
        const codes=node.innerText?.match(/\b\d{3}\.\d{3}\.\d{2}\b/g)
        if(codes?.length===1) {
          result[codes[0]]=(result[codes[0]] || 0)+Number(input.value)
          break
        }
        if(codes?.length>1) break
        node=node.parentElement
      }
    }
    return result
  })
  const subtotal=amount((await page.locator('body').innerText()).match(/Subtotal incl\. IVA\s*(\$[\d.]+)/)?.[1])
  return {quantities,subtotal,localized:false}
}

async function selectOption(field,text,partial=false) {
  await field.locator('option').nth(1).waitFor({state:'attached'})
  const options=await field.locator('option').allTextContents()
  const match=options.filter(o=>partial?clean(o).includes(clean(text)):clean(o)===clean(text))
  if(match.length!==1) throw new Error('Ubicación ambigua')
  await field.selectOption({index:options.indexOf(match[0])})
}

export async function rosen(page,lines,district,report,{inspectOnly=false}={}) {
  const single=lines.length===1 && lines[0].qty===1
  if(!lines.length || inspectOnly && !single || new Set(lines.map(l=>l.sku)).size!==lines.length ||
      lines.some(l=>!Number.isSafeInteger(l.qty) || l.qty<1 || l.qty>50))
    throw new Error('Revisar cantidades con Rosen')
  let localized=true
  for(const item of lines) {
    const matched=await rosenProduct(page,item,district,report,inspectOnly,single)
    localized=localized && matched
  }
  if(inspectOnly)return
  await navigate(page,carts['Rosen Chile'])
  return readRosenCart(page,lines,localized)
}

async function rosenProduct(page,item,district,report,inspectOnly,single) {
  // En modo consulta esperamos la actualización del selector y del calendario
  // en la ficha abierta. Una pestaña con carga alta puede tardar en repintar.
  const wait=inspectOnly?12000:undefined
  await navigate(page,item.url)
  const select=page.locator('.link-location:visible').first()
  const ready=()=>page.locator('button.qty-add:visible').first().waitFor({timeout:16500})
  await ready()
  const hasCode=async()=>new RegExp('SKU\\s*'+item.sku+'\\b','i').test(await page.locator('body').innerText())
  if(!await hasCode()) throw new Error('Código distinto')
  let localized=false
  try{
    await select.click({timeout:wait})
    if (!await page.locator('select[name=region_id]:visible').count()) {
      try {await page.locator('select[name=region_id]:visible').waitFor({timeout:1800})}
      catch {await select.click()}
    }
    await selectOption(page.locator('select[name=region_id]:visible'),regionName(district),true)
    await selectOption(page.locator('select[name=city_id]:visible'),district)
    await page.getByRole('button',{name:'Guardar ubicación'}).click({timeout:wait})
    {
      // El botón del calendario puede aparecer antes del cambio de comuna.
      await page.waitForFunction(district=>{
        const text=[...document.querySelectorAll('.link-location')].find(node=>node.getClientRects().length)?.innerText
        return text?.trim().toLocaleLowerCase('es-CL').replace(/\s+/g,' ')==='entrega en '+district.toLocaleLowerCase('es-CL')
      },district,{timeout:wait})
    }
    await page.locator('#delivery-trigger:visible').first().waitFor({timeout:wait})
    localized=clean(await select.innerText())==='entrega en '+clean(district)
  }catch(error){
    if(inspectOnly)throw error
    await navigate(page,item.url)
    await ready()
  }
  // El calendario de una pieza no confirma la entrega del conjunto.
  if(localized && single){
    try{
      const open=page.locator('#delivery-trigger:visible').first()
      await open.click({timeout:wait ?? 6000})
      await page.getByText('Días y franjas horarias disponibles',{exact:true}).first().waitFor({timeout:wait ?? 4200})
      const panel=page.getByText(/Recibirás en/i).filter({visible:true}).first()
      await panel.waitFor({timeout:wait})
      await page.waitForFunction(()=>/Días y franjas horarias disponibles[\s\S]*? de [A-Za-z]+\s+\$/.test(document.body.innerText),null,{timeout:wait ?? 4000})
      const options=rosenSlots(await page.locator('body').innerText(),district)
      if(options.length) report(item.sku,{delivery:{options}})

    }catch{ /* Si el calendario no entrega tarifas, quedan pendientes. */ }
    await page.keyboard.press('Escape')
    const close=page.locator('button.action-close:visible').last()
    if(await close.count()) await close.click({timeout:1600}).catch(()=>{})
  }
  const add=page.locator('form[action*="/checkout/cart/add"] #product-addtocart-button:visible').first()
  if(!await hasCode() || await page.locator('#qty:visible').first().inputValue()!=='1')
    throw new Error('Stock sin confirmar')
  if(inspectOnly)return localized
  for(let i=1;i<item.qty;i++) {
    await page.locator('button.qty-add:visible').first().click()
    if(Number(await page.locator('#qty:visible').first().inputValue())!==i+1)
      throw new Error('Cantidad no disponible para '+item.sku)
  }
  await add.click()
  await page.getByText(/Agregaste /i).filter({visible:true}).first().waitFor({timeout:16000})
  report(item.sku,{status:'added'})
  return localized
}

export async function readRosenCart(page,lines,localized=true) {
  const input=page.locator('input.qty:visible[id^="cart-"]')
  await input.first().waitFor()
  const quantities={}
  // La tienda puede reordenar la cesta. Cotejar la URL y el contador de la
  // misma fila, sin asignar por el orden en que se añadieron las camas.
  const rows=await input.evaluateAll(fields=>fields.map(field=>({
    url:field.closest('tr')?.querySelector('a.product-item-photo')?.href,
    qty:Number(field.value)
  })))
  if(rows.length===lines.length)for(const line of lines) {
    const matches=rows.filter(row=>row.url===line.url)
    if(matches.length===1)quantities[line.sku]=matches[0].qty
  }
  // El título del resumen aparece mientras el subtotal todavía se está calculando.
  await page.waitForFunction(()=>/\nSubtotal\s*\$[\d.]+/.test(document.body.innerText),null,{timeout:8500}).catch(()=>{})
  const subtotal=amount((await page.locator('body').innerText()).match(/\nSubtotal\s*(\$[\d.]+)/)?.[1])
  return {quantities,subtotal,localized}
}
