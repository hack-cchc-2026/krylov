import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { randomBytes, randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { districts } from '../market/locality.js'
import { validateGeometry } from './geometry.js'
import { enclosedArea } from '../public/plan-trace.js'
import { inDistrict } from '../checkout/geocode.js'
import { resolveStreet, streetMap } from '../checkout/streets.js'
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
  let saved=existsSync(path)?JSON.parse(readFileSync(path,'utf8')):[]
  const get=id=>structuredClone(saved.find(unit=>unit.id===id) ?? null)
  const index=()=>saved.map(({id,label,district,role})=>({id,label,district,role}))
  const list=()=>({units:structuredClone(saved),districts:[...districts]})

  function act(action) {
    if (action?.type==='solarPoint') {
      const {district,street,number}=action
      check(districts.includes(district),'Selecciona la comuna del departamento.')
      if ('solar' in action) return {solar:solarSite(action.solar,district)}
      const point=resolveStreet({street,number},district,inDistrict)
      return point ? {point,streets:streetMap(point.lat,point.lon)} : {point:null}
    }
    check(record(action) && ['preview','create','update'].includes(action.type),'Acción de portafolio desconocida.')
    const edit=action.type==='update'
    const current=edit?get(action.id):null
    if (edit) check(current,'Esta unidad no existe.',404)
    const allowed=edit?['type','id','project','solar',...fields]:['type','role','project','district','units']
    check(Object.keys(action).every(k=>allowed.includes(k) || k==='geometry'),'Solo se admiten datos de identificación de la unidad.')
    const plan=action.geometry===undefined ? current?.geometry : action.geometry===null ? null : validateGeometry(action.geometry)
    const role=current?.role ?? action.role
    check(['inmobiliaria','inversionista'].includes(role),'Elige cómo cargar las unidades.')
    const project=label(action.project ?? current?.project,70,'El nombre del proyecto')
    const district=current?.district ?? byDistrict.get(slug(String(action.district ?? '').trim()))
    check(district,'Elige una comuna de la lista.')
    const rows=edit?[Object.fromEntries(fields.map(k=>[k,action[k] ?? current[k]]))]:action.units
    check(Array.isArray(rows) && rows.length>=1 && rows.length<=1000,'Carga entre 1 y 1.000 unidades por vez.')
    check(role==='inmobiliaria' || rows.length===1,'Para agregar varias unidades, elige Cargar un proyecto.')
    const existing=new Map(saved.filter(u=>u.id!==current?.id).map(u=>[keyOf(u),u]))
    const keys=new Map()
    const surface=plan?.scale==='area'?enclosedArea(plan):null
    const batchArea=plan?normalize(rows[0],{role,project,district},0).area:null
    const units=rows.map((row,index)=>{
      const unit=normalize(row,{role,project,district},index)
      const solar=edit ? (action.solar===undefined ? current.solar : action.solar) : row.solar
      if (solar!=null) unit.solar=solarSite(solar,district)
      if (plan) {
        check(rows.length<=100 && unit.area===batchArea,
          'Usa un plano por grupo de igual superficie, hasta 100 unidades.')
        check(!surface || Math.abs(unit.area-surface)<=Math.max(.05,.01*unit.area),'La escala del plano no coincide con la superficie.')
        check(!current || action.geometry!==undefined || current.area===unit.area || plan.scale==='width',
          'Vuelve a calibrar el plano con la superficie actual.')
        unit.geometry=plan
        unit.reference=false
      }
      const key=keyOf(unit)
      // Dos fichas antiguas podían compartir número si se cargaban por vías distintas.
      // Ambas se pueden corregir sin perder sus propuestas ni crear otro duplicado.
      check(!existing.has(key) || (current && keyOf(current)===key),'Fila '+(index+1)+' · La unidad '+unit.unit+' ya está registrada en '+project+'.',409)
      check(!keys.has(key),'Fila '+(index+1)+' · La unidad '+unit.unit+' se repite en la fila '+keys.get(key)+'.')
      keys.set(key,index+1)
      return unit
    })
    if (action.type==='preview') return {units}
    const taken=new Set(saved.map(row=>row.id))
    for (const row of units) row.id=current?.id ?? newId(dir,taken)
    const next=edit ? saved.map(u=>u.id===current.id?units[0]:u) : [...saved,...units]
    const temp=path+'.'+randomUUID()+'.tmp'
    writeFileSync(temp,JSON.stringify(next),{encoding:'utf8',mode:0o600,flag:'wx',flush:true})
    renameSync(temp,path)
    saved=next
    return {units:structuredClone(units)}
  }
  return {get,index,list,act}
}
