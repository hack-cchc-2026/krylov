import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { today, nextFriday, validDate } from '../engine/calendar.js'
import {products} from './shops.js'
import {discoveryRecord} from './discovery.js'
import { listings } from './catalog.js'
import { assess, selection, evaluate } from './quote.js'
import { districts } from './locality.js'
import { createReader } from './feeds.js'
import { marketStyles } from '../public/styles.js'

function check(ok,message,status=400) {
  if (!ok) throw Object.assign(new Error(message),{status})
}
const record = v => v && typeof v==='object' && !Array.isArray(v)
const conflict = 'Cambió la propuesta. Revisa la última versión.'
const keys = new Set(listings.map(i=>i.kind))
const bySku = new Map(listings.map(i=>[i.sku,i]))

function configure(state, patch, preview) {
  const current = state.settings
  check(record(patch) && Object.keys(patch).every(k=>Object.hasOwn(current,k)),'Ajuste desconocido.')
  const next = {...current,...patch}
  check(Number.isSafeInteger(next.budget) && next.budget>0 && next.budget<1e10,'Indica un monto válido en pesos.')
  check(typeof next.work==='boolean' && districts.includes(next.district),'Revisa los requisitos del cliente.')
  check(['near','style','price'].includes(next.priority) && typeof next.style==='string' &&
    Object.hasOwn(marketStyles,next.style),'Revisa el estilo y la prioridad.')
  check(validDate(next.keys) && validDate(next.deadline) && next.deadline>=state.today && next.keys<=next.deadline,
    'Revisa las fechas de llaves y entrega.')
  check(Array.isArray(next.locks) && next.locks.every(k=>keys.has(k)), 'Pieza desconocida.')
  check(next.work || !next.locks.some(k=>['desk','office'].includes(k)), 'Libera las piezas del escritorio antes de retirarlas.')
  check(record(next.choices), 'Revisa la selección.')
  next.choices = {...current.choices}
  if ('style' in patch || next.district!==current.district || next.priority!==current.priority) {
    next.choices = selection(assess(state.items,next,state.today,state.exclusions?.[next.district]),next)
  }
  for (const [kind,sku] of Object.entries(patch.choices || {})) {
    const discovered=discoveryRecord(sku)
    check(keys.has(kind) && (bySku.get(sku) || discovered)?.kind===kind,'El modelo no corresponde a la pieza.')
    check(!current.locks.includes(kind) || !next.locks.includes(kind) || current.choices[kind]===sku,
      'Primero libera la pieza protegida.')
    if(discovered && !state.items.some(p=>p.sku===sku))state.items.push(discovered)
    next.choices[kind]=sku
  }
  if (!preview) state.history.push(current)
  state.settings=next
  state.configured=true
}

function snapshot(state,geometry) {
  const {id,today,settings,version,items,configured,history,prepared,notice}=state
  const excluded=state.exclusions?.[settings.district] || []
  const catalog=assess(items,settings,today,excluded)
  return { id,today,version,configured,prepared,notice,excluded,discoveryKinds:[...new Set(products.map(p=>p.kind))],canUndo:!prepared && !!history.length,
    ...evaluate(settings,catalog,geometry) }
}
function start(id,day,items,district='Ñuñoa') {
  const settings = { budget:3000000, keys:day, deadline:nextFriday(day), work:false, district,
    priority:'style',style:'natural',locks:[],choices:{} }
  settings.choices=selection(assess(items,settings,day),settings)
  return { id,today:day,version:1,items,settings,history:[],prepared:null,configured:false }
}

// Verificar el vendedor y los precios antes de preparar el pedido. Un cambio
// debe volver a la persona que decide, incluso si baja el total.
export function createMarketStore(dir, reader=createReader(), clock=today, getProperty=()=>null, sales=null) {
  const getUnit=id=>getProperty(sales?.unitId(id) ?? id)
  const view=state=>snapshot(state,getUnit(state.id)?.geometry)
  mkdirSync(dir,{recursive:true})
  // Una sesión nueva parte de las últimas lecturas públicas del proceso.
  // Al preparar se consultan igual todas las fichas seleccionadas.
  let latest=listings
  const file = id => {
    check(typeof id==='string' && /^[A-Za-z0-9_-]{1,80}$/.test(id),'Identificador inválido.')
    return join(dir,'cl-'+Buffer.from(id).toString('hex')+'.json')
  }
  function save(state,quote) {
    if (sales?.unitId(state.id)) return sales.save(state,quote)
    const path=file(state.id), temp=path+'.'+randomUUID()+'.tmp'
    writeFileSync(temp,JSON.stringify(state),{flag:'wx',flush:true,mode:0o600})
    renameSync(temp,path)
  }
  function read(id) {
    const path=file(id), day=clock()
    const unit=getUnit(id)
    const revision=unit?createHash('sha256').update(JSON.stringify(unit)).digest('hex'):undefined
    const sale=sales?.unitId(id)
    const load=()=>sale?sales.load(id):JSON.parse(readFileSync(path,'utf8'))
    let state=sale || existsSync(path)?load():null
    if (!state) {
      const initial=start(id,day,latest,unit?.district)
      if(unit?.geometry && unit.bedrooms>1 && unit.geometry.rooms.length>2) initial.settings.work=true
      save({...initial,revision})
      state=load()
    }
    if (revision!==state.revision) {
      state.revision=revision
      state.version++
      save(state)
    }
    // Una sesión antigua conserva su selección al ampliar el catálogo.
    if(!state.prepared) {
      const known=new Set(state.items.map(i=>i.sku))
      const extra=latest.filter(i=>!known.has(i.sku))
      if(extra.length) {
        state.items.push(...extra)
        state.version++
        save(state)
      }
    }
    if (state.today!==day && !state.prepared) {
      state.today=day
      if (!state.configured) Object.assign(state.settings,{keys:day,deadline:nextFriday(day)})
      state.version++
      save(state)
    }
    return state
  }
  function current(state) {
    const unit=getUnit(state.id)
    return unit?{...view(state),unit,...(sales?.unitId(state.id)?{sale:true}:{})}:view(state)
  }
  function preview(id,patch) {
    const state=read(id)
    check(!state.prepared,'Vuelve a editar para cambiar la selección.',409)
    configure(state,patch,true)
    return current(state)
  }
  async function act(id,action) {
    const state=read(id)
    const {type,version}=action
    check(version===state.version,conflict,409)
    check(!state.prepared || ['reference','costs','reopen'].includes(type),'El pedido está preparado. Vuelve a editar para modificarlo.',409)
    state.notice=''
    if (type==='configure') configure(state,action.patch,false)
    else if (type==='undo') {
      check(state.history.length,'No hay ajustes anteriores.')
      state.settings=state.history.pop()
    } else if (type==='exclude' || type==='restore') {
      // Una restricción del cliente afecta solo a su sesión y comuna.
      const {district}=state.settings
      state.exclusions ??= {}
      const codes=new Set(state.exclusions[district])
      check(state.configured && state.items.some(i=>i.sku===action.sku),'Producto desconocido.')
      if (type==='exclude') {
        check(!codes.has(action.sku) && view(state).quote.lines.some(l=>l.sku===action.sku),'Revisa la selección.')
        codes.add(action.sku)
      } else check(codes.delete(action.sku),'El producto ya se puede elegir.')
      state.exclusions[district]=[...codes]
    } else if (type==='costs') {
      const order=state.prepared?.orders[action.index]
      check(Number.isInteger(action.index) && order,'Primero prepara el pedido.',409)
      const {delivery,assembly}=action
      check([delivery,assembly].every(n=>Number.isSafeInteger(n) && n>=0 && n<1e10),
        'Indica los dos costos en pesos, sin puntos ni decimales.')
      order.costs={delivery,assembly,recordedAt:new Date().toISOString()}
    } else if (type==='reference') {
      const order=state.prepared?.orders[action.index]
      check(Number.isInteger(action.index) && order && !order.reference,'Pedido inexistente o ya registrado.',409)
      check(typeof action.reference==='string' && /^[A-Za-z0-9._-]{4,60}$/.test(action.reference),
        'Ingresa solo el número que entregó la tienda.')
      order.reference=action.reference
      order.recordedAt=new Date().toISOString()
    } else if (type==='reopen') {
      check(state.prepared && state.prepared.orders.every(o=>!o.reference),'Ya hay un número de compra asociado.',409)
      state.prepared=null
      state.today=clock()
    } else if (type==='refresh' || type==='prepare') {
      const before=view(state)
      const preparing=type==='prepare'
      if (preparing) {
        check(state.configured && before.quote.feasible,'Revisa las piezas y el presupuesto.',409)
        check(state.settings.deadline>=state.today,'Actualiza la fecha objetivo.')
      }
      const selected=new Set(before.quote.lines.map(l=>l.sku))
      const items=state.items.filter(i=>!preparing || selected.has(i.sku))
      // Nunca se usa una URL enviada por el comprador.
      const updates=await reader(items.map(i=>({...(bySku.get(i.sku) || discoveryRecord(i.sku)), availability:i.availability})))
      check(read(id).version===version,conflict,409)
      latest=latest.map(i=>{
        const update=updates.get(i.sku)
        return update?.checkedAt && update.checkedAt>=i.checkedAt ? {...i,...update} : i
      })
      const changed=[]
      state.items=state.items.map(i=>{
        const update=updates.get(i.sku)
        if (!update) return i
        if (selected.has(i.sku) && update.price && i.price!==update.price)
          changed.push(i.name+' ($'+i.price.toLocaleString('es-CL')+' → $'+update.price.toLocaleString('es-CL')+')')
        return {...i,...update}
      })
      if (!state.configured) {
        state.settings.choices=selection(assess(state.items,state.settings,state.today),state.settings)
      }
      const after=view(state)
      const unavailable=after.quote.lines.some(l=>l.status==='sold')
      if (unavailable) state.notice='Hay productos sin disponibilidad. Revisa las alternativas.'
      else if (after.quote.unverified) state.notice='Hay precios sin verificar. Reintenta la consulta.'
      else if (changed.length) state.notice='Cambió el precio de ' + changed.join(', ') + '. Revisa el subtotal.'
      else if (preparing) {
        check(after.quote.feasible && [...selected].every(sku=>updates.get(sku)?.availability==='listed'),
          'No se pudieron verificar todas las líneas.',409)
        state.prepared={at:new Date().toISOString(),version:version+1,
          orders:after.quote.schedule.map(group=>({...group,reference:''}))}
      } else state.notice='Consulta terminada. Revisa la disponibilidad de cada tienda.'
    } else check(false,'Acción desconocida.')
    state.version++
    const result=current(state)
    save(state,['configure','undo','exclude','restore'].includes(type)?result.quote:null)
    return result
  }
  return {get:id=>current(read(id)),preview,act}
}
