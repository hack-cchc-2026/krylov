// Recorrido compartido con el servidor integrado de Rodrigo (tests/host-integrated.js).
//   step('open604', {page, baseUrl, dataDir})        → {saleId, unitId}
//   step('checkOrder', {page, baseUrl, dataDir, saleId, unitId}) → {units, totalClp}
// Solo usa HTTP y la pantalla: nunca programa respuestas del producto. Si la pantalla
// no responde, falla. `ctx.viewerPath(saleId)` permite apuntar al visor del host real.
import assert from 'node:assert/strict'
import {plan604,termsOf,SERVICES_CLP} from './fixtures.js'
import {call} from './host.js'

export const forbidden=/margin|commission|variableCost|terms|collected/i

async function ok(baseUrl,path,options) {
  const result=await call(baseUrl,path,options)
  assert.ok(result.status<300,path+' → '+result.status+' '+JSON.stringify(result.body))
  return result.body
}

// Crea el proyecto Arrayán (604 y el 603 de control), la visita del 604 y sus condiciones.
export async function seed604(baseUrl,{terms=termsOf(),historical=true}={}) {
  const geometry=await plan604({historical})
  const created=await ok(baseUrl,'/api/properties',{method:'POST',body:{type:'create',role:'inmobiliaria',project:'Arrayán',district:'Ñuñoa',
    geometry,units:[{unit:'604',floor:6,area:65,bedrooms:2,bathrooms:1},{unit:'603',floor:6,area:65,bedrooms:2,bathrooms:1}]}})
  const unit=created.units.find(u=>u.unit==='604'),control=created.units.find(u=>u.unit==='603')
  const visit=async(target,alias)=>(await ok(baseUrl,'/api/sales',{method:'POST',
    body:{type:'create',unitId:target.id,alias,requestId:'req-'+alias.replace(/\W/g,'')+'-0001'}})).sale
  const sale=await visit(unit,'Visita A'),other=await visit(unit,'Visita B'),controlSale=await visit(control,'Visita C')
  const current=await ok(baseUrl,'/api/visits/'+sale.id+'/offers/terms')
  await ok(baseUrl,'/api/visits/'+sale.id+'/offers/terms',{method:'PUT',body:{version:current.terms.termsVersion,...terms}})
  return {saleId:sale.id,unitId:unit.id,otherSaleId:other.id,controlSaleId:controlSale.id,controlUnitId:control.id}
}

// Guarda la visita como lo hace el botón del visor (configure con work:true).
export async function saveVisit(baseUrl,saleId,patch={work:true}) {
  const state=await ok(baseUrl,'/api/'+saleId)
  return ok(baseUrl,'/api/'+saleId,{method:'POST',body:{type:'configure',version:state.version,patch:{...patch,choices:state.settings.choices}}})
}

const viewer=(ctx,saleId)=>ctx.baseUrl+(ctx.viewerPath?ctx.viewerPath(saleId):'/?s='+saleId)

export async function step(name,ctx) {
  if(name==='open604') {
    const ids=await seed604(ctx.baseUrl)
    await saveVisit(ctx.baseUrl,ids.saleId)
    await ctx.page.goto(viewer(ctx,ids.saleId))
    // El visor integrado carga la cotización dentro de un diálogo cerrado.
    await ctx.page.locator('.offers [data-field=total]').waitFor({state:'attached',timeout:20000})
    return {saleId:ids.saleId,unitId:ids.unitId}
  }
  if(name==='checkOrder') {
    const {page,baseUrl,saleId}=ctx
    // El total esperado se recalcula aparte: catálogo de la visita + servicios conocidos.
    const state=await ok(baseUrl,'/api/'+saleId)
    const expected=state.quote.total+SERVICES_CLP
    const panel=page.locator('.offers')
    const shown=Number(await panel.locator('[data-field=total]').getAttribute('data-clp'))
    assert.equal(shown,expected,'El total de la pantalla no coincide con el recálculo')
    const units=Number(await panel.locator('[data-field=units]').getAttribute('data-value'))
    assert.equal(units,state.quote.units)
    await panel.locator('[data-action=save]').click()
    await panel.locator('[data-action=approve]:not([disabled])').click()
    const orders=[]
    page.on('response',r=>{if(r.url().endsWith('/offers/order') && r.request().method()==='POST')orders.push(r)})
    await panel.locator('[data-action=order]:not([disabled])').dblclick()
    await panel.locator('[data-field=order]').waitFor()
    const summary=await ok(baseUrl,'/api/visits/'+saleId+'/offers/summary')
    assert.equal(summary.order.status,'test')
    assert.equal(summary.order.sentAt,null)
    assert.equal(summary.order.totalClp,expected)
    for(const r of orders)assert.ok(r.ok(),'orden rechazada')
    const text=await page.locator('.offers').innerText()
    assert.doesNotMatch(text+JSON.stringify(summary),forbidden,'Dato interno visible para el comprador')
    return {units,totalClp:expected}
  }
  throw new Error('Paso desconocido: '+name)
}
