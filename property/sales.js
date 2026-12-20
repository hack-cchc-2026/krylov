import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { today, validDate } from '../engine/calendar.js'
import { activeFurniture } from '../public/photo/furniture.js'
import { newId } from './index.js'

function check(ok, message, status=400) {
  if (!ok) throw Object.assign(new Error(message),{status})
}

const key = alias => alias.normalize('NFD').replace(/\p{Mark}/gu,'').toLowerCase().replace(/[ .’'-]/g,'')
function readAlias(value) {
  const alias=typeof value==='string'?value.normalize('NFC').trim().replace(/\s+/g,' '):''
  const slug=alias.normalize('NFD').replace(/\p{Mark}/gu,'').toLowerCase()
  check(alias.length>=2 && alias.length<=40 && /^[\p{Letter}\d][\p{Letter}\d .’'-]*$/u.test(alias) && /\p{Letter}/u.test(alias),
    'Usa un alias de 2 a 40 caracteres, por ejemplo Visita A.')
  check(!/\b(?:rut|run|mail|correo|tel|telefono|fono|celular|whatsapp|direccion|avenida|av|avda|calle|pasaje|pje|camino|domicilio)\b/.test(slug)
    && slug.replace(/\D/g,'').length<4,'Usa un alias sin dirección, RUT ni datos de contacto.')
  return alias
}

// Una ficha y su sesión 3D comparten un único reemplazo atómico. En memoria
// solo queda el índice. Listar las visitas no abre cotizaciones ni crea planos.
export function createSales(dir, portfolio, day=today) {
  const folder=join(dir,'sales')
  mkdirSync(folder,{recursive:true})
  const index=new Map()
  const path=id=>join(folder,id+'.json')
  const read=id=>JSON.parse(readFileSync(path(id),'utf8'))
  function remember({request,sale,state}){
    index.set(sale.id,{request,sale,prepared:!!state?.prepared,inode:statSync(path(sale.id)).ino})
  }
  function loadRecord(id){
    const record=read(id)
    const {sale,state}=record
    // Corregir en memoria las fichas antiguas sin recalcular precios ni tocar las reservas.
    if(sale.saved?.work && state?.settings) {
      const placements=(state.frozenDesign ?? state.design)?.placements
      const removed=state.settings.removedFurniture
      sale.saved.work=placements ? activeFurniture(placements,removed).some(p=>p.kind==='desk') : !removed?.includes('desk:0')
    }
    remember(record)
  }
  // Dos puertos pueden compartir la biblioteca. Al cambiar el directorio,
  // retirar las fichas eliminadas y releer solo los archivos reemplazados.
  let revision
  function refresh(){
    const latest=statSync(folder,{bigint:true}).mtimeNs
    if(latest===revision)return
    const missing=new Set(index.keys())
    for(const file of readdirSync(folder)){
      if(!/^[A-Z0-9]{8}\.json$/.test(file))continue
      const id=file.slice(0,8)
      missing.delete(id)
      if(index.get(id)?.inode!==statSync(path(id)).ino)loadRecord(id)
    }
    for(const id of missing)index.delete(id)
    revision=latest
  }
  refresh()
  function commit(record){
    const target=path(record.sale.id)
    const temp=target+'.'+randomUUID()+'.tmp'
    writeFileSync(temp,JSON.stringify(record),{flag:'wx',flush:true,mode:0o600})
    renameSync(temp,target)
    remember(record)
  }
  const unitId=id=>index.get(id)?.sale.unitId
  const prepared=id=>Array.from(index.values()).some(r=>r.sale.unitId===id && r.prepared)
  const list=()=>({sales:structuredClone(Array.from(index.values(),r=>r.sale)
    .sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)))})
  function available(id){
    check(!Array.from(index.values()).some(r=>r.sale.unitId===id && r.sale.status==='reserved'),
      'Esta unidad ya tiene una reserva registrada. Revisa su seguimiento.',409)
  }
  function create(action){
    const {unitId,requestId}=action
    check(typeof requestId==='string' && /^[a-zA-Z0-9_-]{8,80}$/.test(requestId),'Reintenta crear la propuesta.')
    const alias=readAlias(action.alias)
    const request=createHash('sha256').update(requestId).digest('hex')
    const prior=Array.from(index.values()).find(r=>r.request===request)
    if(prior){
      check(prior.sale.unitId===unitId && prior.sale.alias===alias,'Esta solicitud ya corresponde a otra propuesta.',409)
      return prior.sale
    }
    const unit=portfolio.get(unitId)
    check(unit,'No encontramos el departamento.',404)
    // Las visitas anteriores de un registro individual siguen abriendo, pero no se crean nuevas.
    check(unit.role!=='inversionista','Este registro individual es histórico. Crea la visita desde un proyecto.',409)
    available(unitId)
    check(!Array.from(index.values()).some(r=>r.sale.unitId===unitId && key(r.sale.alias)===key(alias)),
      'Ese alias ya existe en la unidad. Usa otro o abre la propuesta anterior.',409)
    const id=newId(dir,new Set(portfolio.index({legacy:true}).map(row=>row.id)))
    const at=new Date().toISOString()
    const sale={id,unitId,alias,status:'draft',next:'',version:1,createdAt:at,updatedAt:at,
      saved:null,history:[{status:'draft',at,next:''}]}
    commit({sale,request,state:null})
    return sale
  }
  function currentRow(action){
    const row=index.get(action.id)
    check(row,'No encontramos la propuesta.',404)
    check(action.version===row.sale.version,'La propuesta cambió. Revisa la última versión e inténtalo otra vez.',409)
    return row
  }
  function remove(action){
    const {sale,prepared}=currentRow(action)
    check(sale.status!=='reserved','Quita la reserva registrada antes de eliminar la propuesta.',409)
    check(!prepared,'Esta propuesta tiene un pedido preparado. Vuelve a editarlo en 3D antes de eliminarla.',409)
    unlinkSync(path(sale.id))
    index.delete(sale.id)
    rmSync(join(dir,'offers',sale.id+'.json'),{force:true})
    return {deleted:sale.id}
  }
  function update(action){
    const {sale:current}=currentRow(action)
    const {status,next=''}=action
    check(['open','followup','reserved','lost'].includes(status),'Elige un estado de seguimiento válido.')
    if(status==='followup')check(validDate(next) && next>=day(),'Indica una fecha de seguimiento desde hoy.')
    else check(next==='','Solo el seguimiento admite una próxima fecha.')
    const target=status==='open' && !current.saved?'draft':status
    if(current.status===target && current.next===next)return current
    const at=new Date().toISOString()
    const event={status:target,next,at}
    const record=read(action.id)
    if(status==='reserved'){
      check(current.saved,'Guarda la propuesta en 3D antes de registrar una reserva.',409)
      available(current.unitId)
      // El ejecutivo registra un resultado observado. Ninguna tienda recibe un pedido.
      event.saved={...current.saved,choices:{...record.state.settings.choices}}
    }
    record.sale={...current,version:current.version+1,updatedAt:at,status:target,next,history:[...current.history,event]}
    commit(record)
    return record.sale
  }
  const allowedFields={
    create:['type','alias','unitId','requestId'],
    update:['type','id','status','version','next'],
    delete:['type','id','version'],
  }
  function act(action){
    const {type}=action
    check(typeof type==='string' && Object.hasOwn(allowedFields,type),'Acción de seguimiento desconocida.')
    check(Object.keys(action).every(k=>allowedFields[type].includes(k)),'No incluyas datos adicionales en el seguimiento.')
    refresh()
    if(type==='delete')return remove(action)
    return {sale:structuredClone(type==='create'?create(action):update(action))}
  }

  // Las cotizaciones solo cuentan como guardadas al aplicar una decisión en
  // el visor. Consultar precios o probar un cambio no altera la conversión.
  const load=id=>read(id).state
  function save(state, quote){
    const row=index.get(state.id)
    const sale=structuredClone(row.sale)
    if(quote && state.configured){
      const at=new Date().toISOString()
      const {style,budget}=state.settings
      const work=quote.lines.some(line=>line.kind==='desk' && line.qty>0)
      sale.saved={style,budget,total:quote.total,work,at,version:state.version}
      sale.version++
      sale.updatedAt=at
      if(sale.status==='draft'){
        sale.status='open'
        sale.history.push({status:'open',at,next:''})
      }
    }
    commit({request:row.request,sale,state})
  }
  return {act,list,unitId,prepared,load,save,refresh}
}
