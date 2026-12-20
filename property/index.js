import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { randomBytes, randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { districts } from '../market/locality.js'
import municipalities from '../market/communes.json' with {type:'json'}
import { withRoomCounts } from '../public/room-program.js'
import { validateGeometry } from './geometry.js'
import { enclosedArea, mirrorNorth, verifyPlan } from '../public/plan-trace.js'
import { inDistrict } from '../checkout/geocode.js'
import { resolveStreet, streetMap, streetScale } from '../checkout/streets.js'
import { solarZone } from '../public/solar-zone.js'

function check(valid,message,status=400) {
  if (!valid) throw Object.assign(new Error(message),{status})
}
const record=value=>value && typeof value==='object' && !Array.isArray(value)
const slug=value=>value.normalize('NFD').replace(/\p{Mark}/gu,'').toUpperCase()
const keyOf=({district,project,unit})=>[district,slug(project),slug(unit.replace(/ /g,'')).replace(/^0+(?=\d+$)/,'')].join('/')
const byDistrict=new Map(districts.map(value=>[slug(value),value]))
const fields=['unit','floor','layout','area','bedrooms','bathrooms']

// El norte apunta desde el centro del plano hacia arriba a 0°, en sentido
// horario. Solo se conserva el punto confirmado, nunca la calle ni el número.
function solarSite(value,district) {
  check(record(value) && Object.keys(value).every(k=>['lat','lon','north','zone'].includes(k)),
    'Revisa la ubicación y el norte del plano.')
  const {lat,lon,north}=value
  const zone=solarZone(district)
  check(Number.isFinite(north) && north>=0 && north<360,'Elige el norte del plano entre 0° y 359,99°.')
  check(inDistrict(district,lat,lon),'El punto está fuera de '+district+'. Comprueba las coordenadas y la comuna.')
  check(value.zone===undefined || value.zone===zone,'El huso horario no corresponde a la comuna.')
  return {lat,lon,north,zone}
}

// El punto municipal solo centra la vista inicial. Cada vértice [x,y] está
// en metros desde ese centro, con el eje x al este y el eje y al sur.
function solarMap(point) {
  const streets=point ? streetMap(point.lat,point.lon,{halfWidth:900,halfHeight:600}) : []
  return {point,streets,scale:streetScale}
}

const mirrors=['none','x','z']
const unitId=/^[A-Z0-9]{8}$/
const tolerance=area=>Math.max(.05,.01*area)

// El estado «verificado» lo decide siempre el servidor con verifyPlan. El
// cliente solo aporta el origen, el espejo y la cota con que calibró.
function readPlanMeta(value,saved,project,district) {
  check(record(value) && Object.keys(value).every(k=>['status','source','typicalId','mirror','calibration'].includes(k)),
    'Revisa los datos del plano.')
  const source=value.source ?? 'unit', mirror=value.mirror ?? 'none'
  check(['unit','typical'].includes(source) && mirrors.includes(mirror),'Revisa el origen y el espejo del plano.')
  const meta={source,mirror}
  if (source==='typical') {
    const typical=saved.find(u=>u.id===value.typicalId)
    check(typical && typical.project===project && typical.district===district,'La planta tipo debe ser de este proyecto.')
    meta.typicalId=typical.id
  } else check(value.typicalId===undefined,'Solo un plano replicado indica su planta tipo.')
  if (value.calibration!==undefined) {
    const c=value.calibration
    check(record(c) && Object.keys(c).length===2 && Number.isFinite(c.pixels) && Number.isFinite(c.meters) &&
      c.pixels>=8 && c.pixels<=100000 && c.meters>=.2 && c.meters<=200,'Revisa la cota de calibración.')
    meta.calibration={pixels:c.pixels,meters:c.meters}
  }
  return meta
}

function planRecord(unit,geometry,meta={source:'unit',mirror:'none'}) {
  const {status}=verifyPlan({...geometry,calibration:meta.calibration},unit.area)
  return {status,...meta}
}

// Cada grupo comparte una escala. Medir y comprobar los muros una vez basta
// incluso cuando el mismo plano se repite en muchos pisos.
function assignPlan(units,geometry,meta) {
  const {area}=units[0]
  check(units.every(unit=>unit.area===area),'Las unidades que comparten un plano deben tener la misma superficie.')
  if (geometry.scale==='area') check(Math.abs(area-enclosedArea(geometry))<=tolerance(area),
    'La escala del plano no coincide con la superficie.')
  const plan=planRecord(units[0],geometry,meta)
  const variants=new Map()
  for (const unit of units) {
    const key=unit.bedrooms+'-'+unit.bathrooms
    if(!variants.has(key))variants.set(key,withRoomCounts(geometry,unit))
    Object.assign(unit,{geometry:variants.get(key),plan,reference:false})
  }
}

// Los índices solo identifican filas de esta carga. Se validan y asignan
// antes de crear identificadores o escribir en el portafolio.
function assignPlans(units,plans) {
  check(Array.isArray(plans) && plans.length>=1 && plans.length<=units.length,'Revisa los planos del proyecto.')
  const assigned=new Set()
  for (const group of plans) {
    check(record(group) && Object.keys(group).every(k=>['indices','geometry','plan'].includes(k)),
      'Revisa los datos del grupo de unidades.')
    const {indices,geometry,plan}=group
    check(Array.isArray(indices) && indices.length>=1 && indices.length<=units.length,
      'Selecciona las unidades de cada plano.')
    check(record(plan) && plan.source==='unit' && !('typicalId' in plan),'Cada grupo necesita un plano propio.')
    const targets=[]
    for (const index of indices) {
      check(Number.isInteger(index) && index>=0 && index<units.length,'El plano hace referencia a una fila que no existe.')
      check(!assigned.has(index),'La unidad '+units[index].unit+' aparece más de una vez en los planos.')
      assigned.add(index)
      targets.push(units[index])
    }
    assignPlan(targets,validateGeometry(geometry),readPlanMeta(plan))
  }
}

function label(value,max,where) {
  check(typeof value==='string',where+' es obligatorio.')
  const name=value.normalize('NFC').trim().replace(/\s+/g,' ')
  check(name.length<=max && /^[\p{Letter}\d][\p{Letter}\d '&.,()º°’+-]*$/u.test(name),
    where+' debe empezar con una letra o número y tener hasta '+max+' caracteres.')
  check(!/\b(?:CALLE|AV\.|AVENIDA|AVDA|PASAJE|PJE\.|CAMINO|DIRECCION)\s+.*\d|\d{8,}|[\d.]+-[\dK]\b.*(?:RUT|ROL)/.test(slug(name)),
    'Usa un nombre sin calle, número de domicilio ni datos personales.')
  return name
}

function number(value,min,max,title,decimal=false) {
  const raw=typeof value==='string'?value.trim().replace(',','.'):String(value)
  const valid=decimal ? /^\d+(?:\.\d{1,2})?$/.test(raw) : /^-?\d+$/.test(raw)
  check(['string','number'].includes(typeof value) && valid && Number(raw)>=min && Number(raw)<=max,
    title+' debe estar entre '+min+' y '+max+(decimal?' m², con hasta dos decimales.':', sin decimales.'))
  return Number(raw)
}

function normalize(input,context,i) {
  const prefix='Fila '+(i+1)+' · '
  check(record(input) && Object.keys(input).every(k=>k==='solar' || fields.includes(k)),prefix+'Hay campos desconocidos.')
  const unit=label(input.unit,24,prefix+'El código de unidad').toUpperCase()
  check(/^[\p{Letter}\d][\p{Letter}\d .-]*$/u.test(unit),prefix+'Revisa el código de unidad.')
  const floor=number(input.floor,-10,200,prefix+'El piso')
  const area=number(input.area,5,9999,prefix+'La superficie',true)
  const bedrooms=number(input.bedrooms,0,30,prefix+'La cantidad de dormitorios')
  const bathrooms=number(input.bathrooms,1,30,prefix+'La cantidad de baños')
  const layout=input.layout===undefined || (typeof input.layout==='string' && !input.layout.trim())
    ? (bedrooms?bedrooms+'D'+bathrooms+'B':'Estudio') : label(input.layout,36,prefix+'La tipología')
  return {...context,unit,label:context.project+' '+unit,floor,layout,area,bedrooms,bathrooms,
    reference:area!==42.6 || bedrooms!==1 || bathrooms!==1}
}

export function newId(dir,taken) {
  const letters='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  for (;;) {
    const id=Array.from(randomBytes(8),b=>letters[b%32]).join('')
    if (taken.has(id) || existsSync(join(dir,'sales',id+'.json')) || existsSync(join(dir,'cl-'+Buffer.from(id).toString('hex')+'.json'))) continue
    taken.add(id)
    return id
  }
}

// Las unidades tienen una identidad permanente independiente del nombre del
// proyecto. No se crean archivos de cotización hasta que se abre su enlace.
export function createPortfolio(dir) {
  mkdirSync(dir,{recursive:true})
  const path=join(dir,'portfolio.json')
  // Los adjuntos se confirman en el mismo reemplazo atómico que los muros.
  // Las rutas internas no forman parte de la ficha ni de la revisión comercial.
  let files=new Map(),saved=[],revision
  // Cada guardado cambia el archivo completo. Si otra ejecución lo reemplazó
  // desde otro puerto, releemos juntas las fichas y las referencias.
  const currentRevision=()=>statSync(path,{throwIfNoEntry:false})?.ino
  function refresh(){
    const latest=currentRevision()
    if(latest===revision)return
    const loaded=new Map()
    saved=latest===undefined?[]:JSON.parse(readFileSync(path,'utf8')).map(({_files,...row})=>{
      if(_files)loaded.set(row.id,_files)
      return row
    })
    files=loaded
    revision=latest
  }
  refresh()
  const get=id=>structuredClone(saved.find(unit=>unit.id===id) ?? null)
  // Los registros individuales anteriores (role «inversionista») se conservan
  // para que sus visitas abran, pero ya no se ofrecen en la sala ni en la portada.
  const visible=unit=>unit.role!=='inversionista'
  const index=({legacy=false}={})=>saved.filter(u=>legacy||visible(u)).map(({id,label,district,role})=>({id,label,district,role}))
  const list=({legacy=false}={})=>({units:structuredClone(legacy?saved:saved.filter(visible)),districts:[...districts]})

  function persist(next,changes=new Map()) {
    check(currentRevision()===revision,'Cambió la biblioteca. Vuelve a abrir el proyecto.',409)
    const nextFiles=new Map([...files,...changes])
    const records=next.map(row=>nextFiles.has(row.id)?{...row,_files:nextFiles.get(row.id)}:row)
    const temp=path+'.'+randomUUID()+'.tmp'
    writeFileSync(temp,JSON.stringify(records),{encoding:'utf8',mode:0o600,flag:'wx',flush:true})
    const nextRevision=statSync(temp).ino
    renameSync(temp,path)
    revision=nextRevision
    files=nextFiles
    saved=next
  }

  const file=(id,kind)=>files.get(id)?.[kind]
  function setFile(ids,kind,value) {
    persist(saved,new Map(ids.map(id=>[id,{...files.get(id),[kind]:value}])))
  }

  // ctx.prepared(id) indica si la unidad tiene una propuesta preparada. El servidor
  // la aplica hoy solo al actualizar; aquí se respeta además al replicar la planta tipo.
  function act(action,ctx={}) {
    if (action?.type==='solarMap') {
      const {district,lat,lon}=action
      check(record(action) && Object.keys(action).every(k=>['type','district','lat','lon'].includes(k)),
        'Revisa los datos del mapa solar.')
      check(districts.includes(district),'Selecciona la comuna del departamento.')
      if ('lat' in action || 'lon' in action) {
        check(inDistrict(district,lat,lon),'El punto está fuera de '+district+'. Comprueba las coordenadas y la comuna.')
        return solarMap({lat,lon})
      }
      const center=municipalities[district]
      return solarMap(center && {lat:center[0],lon:center[1]})
    }
    if (action?.type==='solarPoint') {
      const {district,street,number}=action
      check(districts.includes(district),'Selecciona la comuna del departamento.')
      if ('solar' in action) return {solar:solarSite(action.solar,district)}
      const point=resolveStreet({street,number},district,inDistrict)
      return point ? solarMap(point) : {point:null}
    }
    if (action?.type==='extend') {
      // Agregar unidad dentro de un proyecto existente: hereda proyecto y comuna.
      check(record(action) && Object.keys(action).every(k=>['type','projectOf','units','geometry','plan','plans','preview'].includes(k)),
        'Solo se admiten datos de identificación de la unidad.')
      const base=get(action.projectOf)
      check(base,'Este proyecto no existe.',404)
      check(base.role==='inmobiliaria','Los registros históricos no se amplían.',409)
      const {projectOf,preview,...rest}=action
      return act({...rest,type:preview?'preview':'create',role:'inmobiliaria',project:base.project,district:base.district},ctx)
    }
    if (action?.type==='applySolar') return applySolar(action)
    if (action?.type==='applyTypical') return applyTypical(action,ctx)
    check(record(action) && ['preview','create','update'].includes(action.type),'Acción de portafolio desconocida.')
    const edit=action.type==='update'
    const current=edit?get(action.id):null
    if (edit) check(current,'Esta unidad no existe.',404)
    const allowed=edit?['type','id','project','solar',...fields]:['type','role','project','district','units','plans']
    check(Object.keys(action).every(k=>allowed.includes(k) || k==='geometry' || k==='plan'),'Solo se admiten datos de identificación de la unidad.')
    check(!('plans' in action) || !('geometry' in action || 'plan' in action),'Elige un plano común o asigna planos por grupo.')
    const countChange=edit && current.geometry && ['bedrooms','bathrooms'].some(k=>action[k]!==undefined && Number(action[k])!==current[k])
    if (edit && (action.geometry!==undefined || countChange))
      check(!ctx.prepared?.(current.id),'Vuelve a editar la propuesta antes de cambiar su plano.',409)
    const plan=action.geometry===undefined ? current?.geometry : action.geometry===null ? null : validateGeometry(action.geometry)
    const role=current?.role ?? action.role ?? 'inmobiliaria'
    check(['inmobiliaria','inversionista'].includes(role),'Elige cómo cargar las unidades.')
    check(edit || role==='inmobiliaria','Las unidades se agregan dentro de un proyecto.',403)
    const project=label(action.project ?? current?.project,70,'El nombre del proyecto')
    const district=current?.district ?? byDistrict.get(slug(String(action.district ?? '').trim()))
    check(district,'Elige una comuna de la lista.')
    const meta=plan && (action.plan===undefined ? current?.plan : readPlanMeta(action.plan,saved,project,district))
    check(plan || action.plan===undefined,'Primero carga el plano de la unidad.')
    const rows=edit?[Object.fromEntries(fields.map(k=>[k,action[k] ?? current[k]]))]:action.units
    check(Array.isArray(rows) && rows.length>=1 && rows.length<=1000,'Carga entre 1 y 1.000 unidades por vez.')
    const existing=new Map(saved.filter(u=>u.id!==current?.id).map(u=>[keyOf(u),u]))
    const keys=new Map()
    const units=rows.map((row,index)=>{
      const unit=normalize(row,{role,project,district},index)
      const solar=edit ? (action.solar===undefined ? current.solar : action.solar) : row.solar
      if (solar!=null) unit.solar=solarSite(solar,district)
      const key=keyOf(unit)
      // Dos fichas antiguas podían compartir número si se cargaban por vías distintas.
      // Ambas se pueden corregir sin perder sus propuestas ni crear otro duplicado.
      check(!existing.has(key) || (current && keyOf(current)===key),'Fila '+(index+1)+' · La unidad '+unit.unit+' ya está registrada en '+project+'.',409)
      check(!keys.has(key),'Fila '+(index+1)+' · La unidad '+unit.unit+' se repite en la fila '+keys.get(key)+'.')
      keys.set(key,index+1)
      return unit
    })
    if ('plans' in action) assignPlans(units,action.plans)
    else if (plan) {
      check(units.length<=100,'Usa un plano por grupo de igual superficie, hasta 100 unidades.')
      check(!current || action.geometry!==undefined || current.area===units[0].area || plan.scale==='width',
        'Vuelve a calibrar el plano con la superficie actual.')
      assignPlan(units,plan,meta)
    }
    if (action.type==='preview') return {units}
    const taken=new Set(saved.map(row=>row.id))
    for (const row of units) row.id=current?.id ?? newId(dir,taken)
    const changes=new Map()
    for(const [i,unit] of units.entries()){
      const attachments={...files.get(unit.id)}
      if(edit && slug(current.project)!==slug(project))delete attachments.cover
      if(ctx.files?.plans.has(i)){
        const plan=ctx.files.plans.get(i)
        attachments.plan=plan?.keepOriginal ? {preview:plan.preview,original:attachments.plan?.original ?? plan.preview} : plan
      } else if(edit && action.geometry===null)attachments.plan=null
      if(ctx.files?.cover)attachments.cover=ctx.files.cover
      if(files.has(unit.id) || Object.keys(attachments).length)changes.set(unit.id,attachments)
    }
    ctx.files?.commit()
    persist(edit ? saved.map(u=>u.id===current.id?units[0]:u) : [...saved,...units],changes)
    return {units:structuredClone(units)}
  }

  // El proyecto fija la comuna y el ámbito de la selección. El norte se
  // aplica tal como se confirmó, sin replicar ni transformar ningún plano.
  function applySolar(action) {
    check(record(action) && Object.keys(action).every(k=>['type','projectOf','ids','solar'].includes(k)),
      'Solo se admiten las unidades y su orientación solar.')
    const {projectOf,ids}=action
    check(typeof projectOf==='string' && unitId.test(projectOf),'Selecciona un proyecto.')
    check(Array.isArray(ids) && ids.length && new Set(ids).size===ids.length &&
      ids.every(id=>typeof id==='string' && unitId.test(id)),'Selecciona una o más unidades distintas.')
    const byId=new Map(saved.map(unit=>[unit.id,unit]))
    const base=byId.get(projectOf)
    check(base,'Este proyecto no existe.',404)
    check(base.role==='inmobiliaria','Los registros históricos no se pueden modificar.',409)
    const project=slug(base.project)
    const solar=action.solar===null ? null : solarSite(action.solar,base.district)
    const changes=new Map()
    for (const id of ids) {
      const unit=byId.get(id)
      check(unit,'Una de las unidades no existe.',404)
      check(unit.role==='inmobiliaria' && unit.district===base.district && slug(unit.project)===project,
        'Las unidades deben ser del mismo proyecto y comuna.')
      const next={...unit}
      if (solar) next.solar={...solar}
      else delete next.solar
      changes.set(id,next)
    }
    persist(saved.map(unit=>changes.get(unit.id) ?? unit))
    return {units:structuredClone([...changes.values()])}
  }

  // Replica la planta tipo (con su espejo y norte) solo en las unidades indicadas.
  // Una unidad con plano propio no se reemplaza si no se marca de forma explícita.
  function applyTypical(action,ctx) {
    check(Object.keys(action).every(k=>['type','typicalId','unitIds','mirror','north','overwrite'].includes(k)),
      'Solo se admiten datos de la planta tipo.')
    const typical=saved.find(u=>u.id===action.typicalId)
    check(typical,'La planta tipo no existe.',404)
    check(typical.role==='inmobiliaria' && typical.geometry,'La unidad elegida no tiene un plano para replicar.',409)
    const mirror=action.mirror ?? 'none'
    check(mirrors.includes(mirror),'El espejo debe ser ninguno, x o z.')
    const ids=action.unitIds
    check(Array.isArray(ids) && ids.length>=1 && ids.length<=100 && new Set(ids).size===ids.length &&
      ids.every(id=>typeof id==='string' && unitId.test(id)),'Elige entre 1 y 100 unidades distintas.')
    check(!ids.includes(typical.id),'La planta tipo no se replica sobre sí misma.')
    const overwrite=action.overwrite ?? []
    check(Array.isArray(overwrite) && overwrite.every(id=>ids.includes(id)),'Solo se reemplazan unidades elegidas.')
    check(action.north===undefined || (Number.isFinite(action.north) && action.north>=0 && action.north<360),
      'Elige el norte del plano entre 0° y 359,99°.')
    check(action.north===undefined || typical.solar,'Define primero la ubicación del edificio en la planta tipo.')
    const targets=ids.map(id=>saved.find(u=>u.id===id))
    check(targets.every(Boolean),'Una de las unidades no existe.',404)
    check(targets.every(u=>u.role==='inmobiliaria' && u.project===typical.project && u.district===typical.district),
      'Las unidades deben ser del mismo proyecto.')
    const own=targets.filter(u=>u.geometry && (u.plan?.source ?? 'unit')==='unit' && !overwrite.includes(u.id))
    check(!own.length,'Estas unidades tienen plano propio: '+own.map(u=>u.unit).join(', ')+'. Márcalas para reemplazarlo.',409)
    check(!targets.some(u=>ctx.prepared?.(u.id)),'Vuelve a editar la propuesta antes de cambiar su plano.',409)
    const {rooms,...base}=typical.geometry
    const geometry=validateGeometry({...base,mirror})
    const surface=geometry.scale==='area'?enclosedArea(geometry):null
    const meta={source:'typical',typicalId:typical.id,mirror,...(typical.plan?.calibration?{calibration:typical.plan.calibration}:{})}
    const axis=mirror==='none'?null:mirror
    const updated=targets.map(unit=>{
      check(!surface || Math.abs(unit.area-surface)<=tolerance(unit.area),
        'La superficie de la unidad '+unit.unit+' no coincide con la de la planta tipo.')
      const next={...unit,geometry:structuredClone(withRoomCounts(geometry,unit)),reference:false}
      next.plan=planRecord(next,geometry,meta)
      if (typical.solar) {
        const north=action.north ?? (axis?mirrorNorth(typical.solar.north,axis):typical.solar.north)
        next.solar=solarSite({...typical.solar,north},unit.district)
      }
      return next
    })
    const byId=new Map(updated.map(u=>[u.id,u]))
    const changes=new Map(ids.map(id=>[id,{...files.get(id),plan:file(typical.id,'plan') ?? null}]))
    persist(saved.map(u=>byId.get(u.id) ?? u),changes)
    return {units:structuredClone(updated)}
  }
  return {get,index,list,act,file,setFile,refresh}
}
