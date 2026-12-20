import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {rm} from 'node:fs/promises'
import {showcase} from '../features/host/showcase.js'
import {createHostServer} from '../features/host/server.js'

test('la pestaña que guarda recibe una sola copia y las demás se actualizan y reconectan', {timeout:15000}, async t=>{
  delete process.env.HABITA_ENSAYO
  delete process.env.HABITA_STAFF_PIN
  const options=await showcase()
  const server=await createHostServer(options)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(async()=>{
    server.close()
    server.closeAllConnections()
    await rm(options.dataDir,{recursive:true,force:true})
  })
  const origin='http://127.0.0.1:'+server.address().port
  const url=origin+'/api/'+options.cover.tour
  const page=await fetch(origin)
  const cookie=page.headers.get('set-cookie').split(';')[0]
  const a=crypto.randomUUID(), b=crypto.randomUUID()
  assert.equal((await fetch(url+'/events?client='+a)).status,401)

  async function subscribe(client) {
    const response=await fetch(url+'/events?client='+client,{headers:{cookie}})
    assert.equal(response.status,200)
    const reader=response.body.pipeThrough(new TextDecoderStream()).getReader()
    let pending=''
    async function next() {
      while (!pending.includes('\n\n')) {
        const {done,value}=await reader.read()
        assert.equal(done,false)
        pending+=value
      }
      const end=pending.indexOf('\n\n')
      const state=JSON.parse(pending.slice(6,end))
      pending=pending.slice(end+2)
      return state
    }
    return {next,close:()=>reader.cancel()}
  }
  async function change(client,version,budget) {
    const headers={cookie,origin,'Content-Type':'application/json'}
    if (client) headers['X-Habita-Client']=client
    const response=await fetch(url,{method:'POST',headers,
      body:JSON.stringify({type:'configure',version,patch:{budget}})})
    assert.equal(response.status,200)
    const state=await response.json()
    assert.equal(state.settings.budget,budget)
    return state
  }
  const first=await subscribe(a), second=await subscribe(b)
  const original=await first.next()
  assert.ok(original.unit.geometry && original.catalog.length)
  assert.deepEqual(await second.next(),original)
  const fromA=await change(a,original.version,2_800_000)
  assert.deepEqual(await second.next(),fromA)
  // Si hubiera eco, el siguiente evento de A sería su propio cambio.
  const fromB=await change(b,fromA.version,2_900_000)
  assert.deepEqual(await first.next(),fromB)
  await first.close()
  const legacy=await change(null,fromB.version,3_000_000)
  assert.deepEqual(await second.next(),legacy)
  const reconnected=await subscribe(a)
  assert.deepEqual(await reconnected.next(),legacy)
  await Promise.all([reconnected.close(),second.close()])
})
