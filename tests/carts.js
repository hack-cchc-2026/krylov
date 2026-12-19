// Prueba de integración opcional. Usa sesiones anónimas efímeras. Se detiene
// antes de aceptar condiciones, aportar datos personales o iniciar un pago.
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { launchBrowser } from './browser.js'
import { createMarketStore } from '../market/store.js'
import { createCheckout } from '../checkout/index.js'
const directory=process.env.EVIDENCE || 'evidence/transaccion'
mkdirSync(directory,{recursive:true})
const store=createMarketStore(mkdtempSync(join(tmpdir(),'habita-carts-')))
const id='QA'+crypto.randomUUID().slice(0,6)
let state=store.get(id)
async function act(type,values={}) {
  state=await store.act(id,{type,version:state.version,...values})
}
await act('refresh')
await act('configure',{patch:{district:'Ñuñoa',style:'natural',priority:'style'}})
await act('prepare')
assert.ok(state.prepared,state.notice)
const browser=await launchBrowser()
const connector=createCheckout({launch:async()=>browser})
const owner=crypto.randomUUID()
const action=op=>connector.request(state,{op,owner,version:state.version})
try {
  await action('start')
  const start=Date.now()
  while(connector.busy(id) && Date.now()-start<210000) await new Promise(resolve=>setTimeout(resolve,500))
  const {entries}=await action('status')
  console.log(JSON.stringify(entries,null,2))
  writeFileSync(join(directory,'carritos.json'),JSON.stringify(entries,null,2))
  for(const page of browser.contexts()[0].pages()) {
    const host=new URL(page.url()).hostname
    if(!['www.ikea.com','www.sodimac.cl','www.rosen.cl'].includes(host)) continue
    await page.screenshot({path:join(directory,host+'.png'),fullPage:true,timeout:15000}).catch(()=>{})
  }
  assert.equal(entries.length,3)
  assert.ok(entries.every(e=>e.exact && e.subtotal>0 && e.lines.every(l=>l.qty===l.actual)))
  assert.ok(entries.every(e=>!e.addressQuote))
  assert.equal(entries.flatMap(e=>e.lines).reduce((n,l)=>n+l.actual,0),state.quote.units)
  assert.ok(state.prepared.orders.every(g=>!g.reference))
} finally {
  await connector.close()
  await browser.close()
}
