import assert from 'node:assert/strict'
import {today} from '../../engine/calendar.js'
import {createReader} from '../../market/feeds.js'
import {createMarketStore} from '../../market/store.js'
import {setup} from './harness.js'

// Mantener el precio de cada modelo para comparar alternativas sin consultar tiendas.
async function catalogPrices(items) {
  const checkedAt=new Date().toISOString()
  return new Map(items.map(item=>[item.sku,{
    price:item.price,seller:item.seller,availability:'listed',checkedAt,validUntil:today()
  }]))
}

export function proposalRoom(live=false) {
  const reader=live ? createReader() : catalogPrices
  return setup(null,{storeFactory:(dir,_,...rest)=>createMarketStore(dir,reader,...rest)})
}

export async function openProposal(page,root) {
  async function api(path,data) {
    const url=root+'/api/'+path
    const response=data ? await page.request.post(url,{headers:{Origin:root},data}) : await page.request.get(url)
    if(!response.ok())assert.fail(path+' · '+response.status()+' · '+await response.text())
    return response.json()
  }
  await page.goto(root+'/ventas.html')
  const {units:[unit,other]}=await api('properties',{
    type:'create',role:'inmobiliaria',project:'Olivo',district:'Ñuñoa',
    units:['604','603'].map(unit=>({unit,floor:6,area:42.6,bedrooms:1,bathrooms:1}))
  })
  await page.goto(root+'/ventas.html?unidad='+unit.id+'&nueva=1')
  await page.locator('#new-sale [name=alias]').fill('Arriendo amoblado')
  await page.locator('#new-sale button[type=submit]').click()
  await page.locator('.opening').waitFor()
  const id=new URL(page.url()).searchParams.get('s')
  const read=()=>api(id)
  const draft=await read()
  assert.ok(draft.sale && !draft.configured)
  assert.equal(draft.unit.id,unit.id)
  return {id,unit,other,api,read,draft}
}
