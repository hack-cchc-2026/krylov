// Prueba optativa. Verifica productos nuevos en carritos separados de
// invitado y retira el destino público al terminar cada verificación.
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {expanded,stores,guestUnits} from '../market/shops.js'
import {guestRequest,quoteGuests} from '../checkout/guest-quotes.js'
import {assess,selection,evaluate} from '../market/quote.js'
import {discover,family} from '../market/discovery.js'
import {today,dayAfter} from '../engine/calendar.js'
import {listings} from '../market/catalog.js'

const out=process.env.EVIDENCE || 'evidence/catalogo'
mkdirSync(out,{recursive:true})
const address={street:'Av. Irarrázaval',number:'3550',district:'Ñuñoa',confirmed:true,source:'public',
  lat:-33.45423000799997,lon:-70.59367000799995}
const settings={style:'natural',priority:'style',district:'Ñuñoa',locks:[],keys:today(),deadline:dayAfter(today(),7),work:true,budget:10000000}
const catalog=assess(listings,settings,today())
settings.choices=selection(catalog,settings)
const state={...evaluate(settings,catalog),today:today(),version:1,configured:true}
const reports=[]
async function check(supplier){
  const items=expanded.filter(p=>p.supplier===supplier)
  const seen=new Set()
  const ranked=items.toSorted((a,b)=>Number(a.kind==='extra')-Number(b.kind==='extra') || a.price-b.price)
  const unique=ranked.filter(i=>!seen.has(family(i)) && seen.add(family(i)))
  const candidates=[...new Set([...unique,...ranked])]
  let successes=0,attempts=0
  for(const p of candidates){
    const query={group:family(p),supplier,text:p.sku}
    const found=discover(state,query)
    if(!found.items.some(i=>i.sku===p.sku))continue
    const request=guestRequest(state,{skus:[p.sku],search:query,shareAddress:true,address})
    const result=await quoteGuests(state,request)
    const r=result.rows[0]
    assert.equal(r.qty,guestUnits(p))
    assert.equal(r.subtotal,p.price*r.qty)
    const verified=r.addressMatched && r.stock==='destination' && r.delivered===r.subtotal+r.cost && !!r.date
    if(verified)successes++
    attempts++
    reports.push({...r,url:p.url,name:p.name})
    console.log(supplier,p.sku,r.status,r.date,r.cost)
    assert.ok(!r.cleanupPending)
    if(successes>=3 || attempts>=5)break
  }
  return {supplier,products:items.length,attempts,successes}
}
const queue=Object.keys(stores),summary=[]
async function worker(){while(queue.length)summary.push(await check(queue.shift()))}
await Promise.all(Array.from({length:3},worker))
const text=JSON.stringify({summary,reports},null,2)
assert.doesNotMatch(text,/geoCoordinates|orderFormId|receiverName/)
writeFileSync(join(out,'despachos.json'),text)
console.table(summary)
assert.ok(summary.every(s=>s.successes>=2))
