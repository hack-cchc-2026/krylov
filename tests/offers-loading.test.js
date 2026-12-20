import test from 'node:test'
import assert from 'node:assert/strict'
import {setup,seed604} from './host/harness.js'

test('la cotización se difiere hasta que la visita tiene una propuesta imprimible',async t=>{
  const host=await setup(null)
  t.after(host.close)
  const {saleId,unitId,cookie}=await seed604(host)
  const headers={cookie,Origin:host.baseUrl,'Content-Type':'application/json'}
  const api=(path,data)=>fetch(host.baseUrl+'/api/'+path,{headers,
    method:data?'POST':'GET',body:JSON.stringify(data)})
  const modules='habita/modules?s='+saleId
  assert.equal((await fetch(host.baseUrl+'/api/'+modules)).status,401)
  assert.equal((await api('habita/modules?s='+unitId)).status,404)
  assert.deepEqual((await (await api(modules)).json()).deferred,['offers'])
  const {version}=await (await api(saleId)).json()
  const saved=await api(saleId,{type:'configure',version,patch:{work:true}})
  assert.equal(saved.status,200)
  assert.deepEqual((await (await api(modules)).json()).deferred,['offers'])
  const proposal=await api('visits/'+saleId+'/offers/proposal',{})
  assert.equal(proposal.status,201)
  assert.deepEqual((await (await api(modules)).json()).deferred,[])
})
