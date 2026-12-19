// Prueba optativa con la dirección municipal autorizada. No ingresar datos
// de identidad en estas sesiones desechables ni avanzar al pago.
import { mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { launchBrowser } from './browser.js'
import { listings } from '../market/catalog.js'
import { ikea,rosen } from '../checkout/stores.js'
import { sodimac } from '../checkout/sodimac.js'
import { guideGuest,guestReceipt,guestStep } from '../checkout/guest.js'

const place={street:'Av. Irarrázaval',number:'3550',district:'Ñuñoa'}
const suppliers=[['Rosen Chile',rosen,'16015895',1],['Sodimac',sodimac,'110007607',1],['IKEA Chile',ikea,'004.572.35',2]]
const selected=suppliers.filter(([name])=>!process.argv[2] || name.startsWith(process.argv[2]))
assert.ok(selected.length)
if(selected.some(([s])=>s==='IKEA Chile'))assert.equal(process.env.IKEA_PRIVACY_ACCEPTED,'1','Lee y acepta la política de privacidad de IKEA antes de ejecutar el ensayo.')
const dir=process.env.EVIDENCE || 'evidence/invitado'
mkdirSync(dir,{recursive:true})
const browser=await launchBrowser()
const report=[]
try{
  for(const [supplier,open,sku,qty] of selected){
    const p=await browser.newPage({locale:'es-CL',timezoneId:'America/Santiago',viewport:{width:1380,height:870}})
    p.setDefaultTimeout(12000)
    const name=supplier.split(' ')[0]
    const entry={supplier,sku,qty,checkedAt:new Date().toISOString()}
    report.push(entry)
    try{
      const model=listings.find(l=>l.sku===sku)
      const lines=[{...model,qty,subtotal:model.price*qty}]
      const result=await open(p,lines,place.district,()=>{})
      assert.equal(result.quantities[sku],qty)
      assert.equal(result.subtotal,model.price*qty)
      entry.subtotal=result.subtotal
      assert.equal(await guestStep(p,supplier),'cart')
      if(supplier==='IKEA Chile')await assert.rejects(guideGuest(p,supplier,lines,place,{advance:true}),/política/)
      const advance=()=>guideGuest(p,supplier,lines,place,{policy:supplier==='IKEA Chile',advance:true})
      entry.step=await advance()
      if(entry.step==='cart' && supplier==='Rosen Chile' &&
        await p.getByText('Ingresa tus datos antes de continuar con el pago.',{exact:true}).isVisible())
        entry.step=await advance()
      await p.waitForTimeout(1000)
      if(supplier==='Rosen Chile')await p.locator('#street_1:visible').scrollIntoViewIfNeeded({timeout:1800}).catch(()=>{})
      if(supplier==='IKEA Chile')await p.locator('#shipping-addressOne:visible').scrollIntoViewIfNeeded({timeout:1800}).catch(()=>{})
      await p.screenshot({path:dir+'/'+name+'.png'})
      entry.required=await guestStep(p,supplier)
      entry.offer=(await guestReceipt(p,supplier,lines,place)).quote
      assert.equal(entry.offer,null,'El paso de identificación no es una cotización de despacho.')
      assert.equal(entry.required,'identity')
      assert.equal(entry.step,supplier==='Sodimac'?'identity':'entered')
      if(entry.step==='entered')assert.equal(await guideGuest(p,supplier,lines,{...place,number:'3551'}),'different')
      console.log(entry)
    }catch(error){
      entry.error=error.message.slice(0,260)
      await p.screenshot({path:dir+'/'+name+'-revisar.png'}).catch(()=>{})
      console.log(entry)
      process.exitCode=1
    }finally{await p.close()}
  }
}finally{
  await browser.close()
  writeFileSync(dir+'/prueba.json',JSON.stringify(report,null,2)+'\n')
}
