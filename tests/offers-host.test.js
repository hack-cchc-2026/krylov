import test from 'node:test'
import assert from 'node:assert/strict'
import {setup,seed604} from './host/harness.js'
import {offersBase} from '../public/offers/index.js'
import {createActions} from '../public/host/actions.js'
import {startHost} from './offers/host.js'
import {seed604 as seedOffer,saveVisit} from './offers/journey.js'

test('la sala autenticada y la voz consultan la misma visita con los servicios pendientes',async t=>{
  const host=await setup(null)
  t.after(host.close)
  const {baseUrl}=host
  const {saleId,cookie}=await seed604(host)
  const path='/api/visits/'+saleId+'/offers'
  const base=baseUrl+offersBase(path,saleId)
  assert.equal(base,offersBase(baseUrl+'/',saleId))
  assert.equal(base,offersBase(base+'/',saleId))
  assert.equal((await fetch(base+'/internal')).status,401)
  const headers={cookie,Origin:baseUrl,'Content-Type':'application/json'}
  assert.equal((await fetch(base+'/internal',{headers})).status,200)
  const response=await fetch(base+'/read-quote',{method:'POST',headers,body:JSON.stringify({patch:{work:true},revision:1})})
  assert.equal(response.status,200)
  const {quote}=await response.json()
  assert.equal(quote.totalClp,null)
  assert.equal(quote.ufClp,40000)
  const actions=createActions({read:()=>({revision:1}),verify:()=>{},reference:()=>{},
    run:async(key,name)=>{
      assert.deepEqual([key,name],['offers','readQuote'])
      return {ok:true,data:quote}
    }})
  const message=await actions([{name:'simulateCredit',args:{}}],()=>true)
  assert.match(message,/conocidos.*el despacho y el armado/)
  assert.doesNotMatch(message,/total de|simulación|seller:|\[object Object\]/i)
})

test('sin SII la propuesta conserva los pesos y bloquea la aprobación y la orden',async t=>{
  const host=await startHost({ufReader:async()=>{throw new Error('Sin conexión')}})
  t.after(host.close)
  const {saleId}=await seedOffer(host.baseUrl)
  await saveVisit(host.baseUrl,saleId)
  const result=await host.offers.compute(saleId)
  assert.equal(result.quote.totalClp,2220000)
  assert.equal(result.quote.totalUf,null)
  assert.equal(result.quote.ufClp,null)
  assert.equal(result.quote.ufDate,null)
  const {decision,promotion}=host.offers.analyze(result)
  assert.equal(promotion.savings,null)
  assert.equal(decision.allowed,false)
  assert.ok(decision.missing.some(row=>row.code==='uf'))
  const {hash}=await host.offers.saveProposal(saleId)
  await assert.rejects(host.offers.approve(saleId,{hash}),{status:409,message:/UF/})
})
