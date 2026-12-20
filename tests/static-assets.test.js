import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdtemp,rm,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHostServer} from '../features/host/server.js'

async function start(t) {
  const dataDir=await mkdtemp(join(tmpdir(),'habita-assets-'))
  const server=await createHostServer({dataDir})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(async()=>{
    server.closeAllConnections()
    await new Promise(resolve=>server.close(resolve))
    await rm(dataDir,{recursive:true,force:true})
  })
  const origin='http://127.0.0.1:'+server.address().port
  return (path,headers={},method='GET')=>fetch(origin+path,{headers,method})
}

test('Los módulos comprimidos conservan los bytes y se revalidan sin reenviar el cuerpo',async t=>{
  const get=await start(t)
  const path='/three/three.module.min.js'
  const expected=await readFile(new URL('../node_modules/three/build/three.module.min.js',import.meta.url))
  const response=await get(path,{'Accept-Encoding':'gzip'})
  assert.equal(response.headers.get('content-encoding'),'gzip')
  assert.equal(response.headers.get('vary'),'Accept-Encoding')
  assert.ok(Number(response.headers.get('content-length'))<expected.length)
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),expected)
  const tag=response.headers.get('etag')
  assert.ok(tag)
  const cached=await get(path,{'If-None-Match':'"otro", '+tag})
  assert.equal(cached.status,304)
  assert.equal(await cached.text(),'')
  const plain=await get(path,{'If-None-Match':'"anterior"','Accept-Encoding':'gzip;q=0, identity'})
  assert.equal(plain.status,200)
  assert.equal(plain.headers.get('content-encoding'),null)
  assert.deepEqual(Buffer.from(await plain.arrayBuffer()),expected)
  const head=await get('/finishes/wood.webp',{},'HEAD')
  assert.ok(head.headers.get('etag'))
  assert.equal(head.headers.get('content-encoding'),null)
  assert.equal(await head.text(),'')
})

test('El video mantiene los rangos solicitados y no se comprime de nuevo',async t=>{
  const get=await start(t)
  const path='/atelier/portada/propuesta.mp4'
  const response=await get(path,{Range:'bytes=1200-1535','Sec-Fetch-Dest':'video'})
  assert.equal(response.status,206)
  assert.equal(response.headers.get('content-encoding'),null)
  const video=await readFile(new URL('../public'+path,import.meta.url))
  assert.equal(response.headers.get('content-range'),'bytes 1200-1535/'+video.length)
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),video.subarray(1200,1536))
})
