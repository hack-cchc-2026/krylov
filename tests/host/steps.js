import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {open604} from './harness.js'

async function stage(name,{page,saleId}){
  const panel=page.locator('[data-test-items]')
  const path={stageChair:'capture',stageDesk:'desk',stageWide:'wide'}[name]
  const response=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/visits/'+saleId+'/items/'+path)
  let buffer
  if(name==='stageChair'){
    buffer=await readFile(new URL('../../public/atelier/piezas/305.537.06.webp',import.meta.url))
    await panel.locator('input').setInputFiles({name:'silla.webp',mimeType:'image/webp',buffer})
  }else await panel.locator('[data-'+path+']').click()
  const {item,receipt}=await (await response).json()
  assert.equal(receipt.saleId,saleId)
  if(buffer){
    assert.equal(receipt.bytes,buffer.length)
    assert.equal(receipt.sha256,createHash('sha256').update(buffer).digest('hex'))
  }
  await page.locator('[data-staged="'+item.id+'"]').waitFor({state:'attached'})
  return {itemId:item.id}
}

async function checkOrder({page}){
  const panel=page.locator('[data-test-offers]')
  await panel.locator('[data-order]:enabled').waitFor()
  const click=async(name,field)=>{
    await panel.locator('[data-'+name+']').click()
    return JSON.parse(await panel.locator('output').filter({hasText:field}).textContent())
  }
  const business=await click('internal','savingUf')
  assert.deepEqual(business,{savingUf:6,contributionUf:3})
  const order=await click('order','simulated')
  assert.ok(order.simulated && order.id)
  assert.deepEqual(Object.keys(order).sort(),['id','simulated','totalClp','units','version'])
  return {units:order.units,totalClp:order.totalClp}
}

export async function step(name,ctx){
  if(name==='open604')return open604(ctx,{program:ctx.program})
  if(name==='checkOrder')return checkOrder(ctx)
  if(['stageChair','stageDesk','stageWide'].includes(name))return stage(name,ctx)
  assert.fail('Paso desconocido: '+name)
}
