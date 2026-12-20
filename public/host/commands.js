import { marketStyles } from '../styles.js'
import { categories, catalogCommand, optionsFor } from './alternatives.js'
import {budgetCommand,productRequests,solarCommand} from './phrases.js'

const choice = values => ({type:'string',enum:values})
const uf = {type:'number',exclusiveMinimum:0,maximum:100000}
const itemId = {type:'string',pattern:'^[a-zA-Z0-9_-]{1,100}$'}
const lighting = choice(['night','day','studio'])
const clp = {type:'integer',minimum:1,maximum:9_999_999_999}
const views=['home','inside','living','bedroom','kitchen','bathroom','workspace','current']
const kind=choice(Object.keys(categories))
const position={type:'integer',minimum:1,maximum:3}
const size={type:'number',exclusiveMinimum:0,maximum:2000}
const zoom=choice(['in','out','reset'])
const criteria={
  kind,sort:choice(['cheapest','expensive','narrowest','widest','shortest','tallest','recommended']),
  query:{type:'string',pattern:'^[a-zA-Z0-9áéíóúñüÁÉÍÓÚÑÜ][a-zA-Z0-9 áéíóúñüÁÉÍÓÚÑÜ/-]{0,47}$',description:'Marca o modelo mencionado.'},
  maxUnitClp:clp,maxWidthCm:size,maxDepthCm:size,maxHeightCm:size,cheaperOnly:{type:'boolean'},
}
// Se conservan los eventos de la primera interfaz y sus atajos en local.
// La sesión nueva recibe solo las operaciones generales.
const legacy={
  showAlternatives:['',{kind},['kind']],
  previewAlternative:['',{position},['position']],
}
const commands = {
  previewDesign:['Cotizar o ajustar solo lo pedido. work incluye escritorio y silla. MM=1000000 pesos, luca=1000. budgetClp limita productos, budgetDeltaClp ajusta ese tope (+/-). Con servicios usa totalClp en pesos o totalUf en UF.',
    {work:{type:'boolean'},
      style:choice(Object.keys(marketStyles)),priority:choice(['style','price','near']),
      budgetClp:clp,budgetDeltaClp:{...clp,minimum:-clp.maximum},totalClp:clp,totalUf:uf}],
  findProducts:['Listar y enfocar sin sustituir. Para recomendar usa recommend=true. Sin kind se usa la categoría activa.',{...criteria,recommend:{type:'boolean'}}],
  replaceObject:['Probar y enfocar por criterio o número de lista. Usa another=true para otro modelo, original=true para volver. Para varias piezas llama una vez por categoría en el orden pedido, con sort cheapest o expensive según corresponda.',
    {...criteria,position,original:{type:'boolean'},another:{type:'boolean'}}],
  focusObject:['Enfocar un objeto ya colocado. instance cuenta ejemplares físicos desde 1.',
    {kind,instance:{type:'integer',minimum:1,maximum:100},zoom}],
  inspectScene:['Consultar pieza, opción o inventario sin cambios.',
    {kind,position,detail:choice(['product','difference','measurements','inventory','availability'])}],
  setView:['Ambiente o zoom (current).',
    {view:choice(views),zoom},['view']],
  setLighting:['Cambiar la luz. Para atardecer usa sunset. Para una hora usa time y minute en minutos desde medianoche local.',
    {lighting:choice([...lighting.enum,'sunset','time']),minute:{type:'integer',minimum:0,maximum:1439}},['lighting']],
  placeOwnedItem:['Usar la pieza propia fotografiada y quitarla del cobro. Omite ID si hay una captura.',{itemId}],
  previewExternalItem:['Probar la ficha o enlace externo pendiente. Omite ID si hay una ficha.',{itemId}],
  restoreItem:['Deshacer sustitución propia o externa. Sin slot, la última. desk:0 escritorio, office:0 silla.',
    {slot:{type:'string',pattern:'^[a-z][a-z0-9_-]{0,39}:[0-9]{1,3}$'},lighting}],
  readQuote:['Consultar cotización vigente.',{}],
  simulateCredit:['Simular crédito en UF. Sin importe explícito se usa el total verificado.',{extraUf:uf}],
}
export const tools = Object.entries(commands).map(([name,[description,properties,required=[]]])=>({
  type:'function',name,description,parameters:{type:'object',properties,required,additionalProperties:false},
}))

// El visor conserva siempre los patrones y límites de validación completos.
// En Realtime basta comunicar tipos, opciones y la numeración de la lista.
function transportFields(fields) {
  return Object.fromEntries(Object.entries(fields).map(([key,field])=>{
    if (key==='position') return [key,field]
    if (key==='kind') return [key,{type:'string'}]
    const {type,description,enum:values}=field
    return [key,{type,...(values && {enum:values}),...(description && {description})}]
  }))
}

// Proyección acotada del estado público. No copiar textos de fichas, claves,
// referencias externas, historial ni identificadores al contexto del modelo.
export function sceneContext(state,selection,focus) {
  const lines=state.quote.lines.filter(line=>Object.hasOwn(categories,line.kind))
  const placed=lines.map(({kind,qty})=>kind+(qty>1?'×'+Number(qty):''))
  const context=['Piezas '+placed.join(', ')]
  if (Object.hasOwn(categories,focus)) context.push('En foco '+focus)
  if (selection && Object.hasOwn(categories,selection.kind)) {
    const models=optionsFor(state,selection)
    const value=n=>Number.isFinite(n) && n>0?n:'?'
    if (models.length) context.push('Lista '+selection.kind+' (posición, selección, CLP unitarios, ancho×fondo×alto cm) '+models.map((model,i)=>
      [i+1,model.selected?'actual':model.initial?'original':'opción',model.returnOnly?'solo para volver':'',value(model.price),model.status==='listed'?'vigente':'estimado',
        [model.width,model.depth,model.height].map(value).join('×')].filter(Boolean).join(' ')).join(', '))
  }
  return context.join('. ')+'.'
}

export const hasWorkspace=state=>['desk','office'].every(kind=>
  state.placements?.filter(place=>place.kind===kind).length===1)
export const missingWorkspace='No pude incorporar el escritorio con su silla. Revisa el espacio disponible y las piezas protegidas.'

// Aplicar solo al pedido explícito, antes de combinarlo con el formulario.
// El motor conserva la lista completa y admite claves con o sin recinto.
export function workspacePatch(settings,delta) {
  const removed=settings.removedFurniture
  if (delta.work!==true || !removed?.length) return delta
  const slot=key=>key?.match(/^(?:[^:]+:)?((?:desk|office):\d+)$/)?.[1]
  const keep=removed.filter(key=>{
    const target=slot(key)
    return !target || settings.locks.includes(target.split(':')[0]) ||
      settings.customItems?.some(item=>slot(item.slot)===target)
  })
  return keep.length===removed.length ? delta : {...delta,removedFurniture:[...new Set(keep)]}
}

export function voiceTools({rooms,current,work,selection,items,offers,state,focus}) {
  if (state?.placements) work=hasWorkspace(state)
  const available=structuredClone(tools)
  const tool=name=>available.find(t=>t.name===name)
  const camera=tool('setView')
  camera.parameters.properties.view.enum=[...rooms.map(([id])=>id),'current']
  if (!work && !rooms.some(([id])=>id==='workspace')) camera.parameters.properties.view.enum.push('workspace')
  camera.description+=' '+rooms.map(([id,label])=>id+'='+label).join(', ')+'. Actual '+current+'. workspace=pieza con escritorio.'
  if (!work) camera.description+=' Requiere crear el puesto con work=true.'
  tool('previewDesign').description+=' Puesto '+(work?'activo':'inactivo')+'.'
  tool('findProducts').description+=' kind para todas las herramientas: '+Object.entries(categories).map(([key,[label]])=>key+'='+label).join(', ')+'.'
  if (state) tool('replaceObject').description+=' '+sceneContext(state,selection,focus)
  const unavailable=[]
  if (!items) unavailable.push('placeOwnedItem','previewExternalItem','restoreItem')
  if (!offers) {
    unavailable.push('simulateCredit')
    tool('readQuote').description+=' Solo productos.'
  }
  if (unavailable.length) tool('inspectScene').description+=' Para consultar funciones ausentes usa availability.'+
    (!items?' Sin piezas propias o externas.':'')+(!offers?' Sin servicios ni crédito.':'')
  return available.filter(t=>!unavailable.includes(t.name)).map(tool=>{
    tool.parameters.properties=transportFields(tool.parameters.properties)
    return tool
  })
}

export function validCall({name,args}={}) {
  const source=Object.hasOwn(commands,name)?commands:legacy
  if (typeof name!=='string' || !Object.hasOwn(source,name) || !args || typeof args!=='object' || Array.isArray(args)) return false
  const [,fields,required=[]] = source[name]
  if (name==='setLighting' && (args.lighting==='time')!==Object.hasOwn(args,'minute')) return false
  if (name==='replaceObject' && args.original && Object.keys(args).some(k=>!['kind','original'].includes(k))) return false
  if (name==='replaceObject' && args.another && args.position) return false
  if (name==='previewDesign' && (args.totalClp!==undefined && args.totalUf!==undefined ||
      args.budgetDeltaClp===0 || args.budgetDeltaClp!==undefined && args.budgetClp!==undefined)) return false
  if (name==='setView' && args.view==='current' && !args.zoom) return false
  return required.every(key=>Object.hasOwn(args,key)) && Object.entries(args).every(([key,value])=>{
    if (!Object.hasOwn(fields,key)) return false
    const field = fields[key]
    if (field.type==='integer') return Number.isSafeInteger(value) && value>=field.minimum && value<=field.maximum
    if (typeof value!==field.type) return false
    if (key==='view' && /^(?:room|bedroom)[1-9]\d?$/.test(value)) return true
    if (field.enum) return field.enum.includes(value)
    if (field.pattern) return new RegExp(field.pattern).test(value)
    if (field.type==='number') return Number.isFinite(value) && value>field.exclusiveMinimum && value<=field.maximum
    return true
  })
}

export function mergePatch(patch, delta) {
  if (!delta || typeof delta!=='object' || Array.isArray(delta) ||
      'customItems' in delta && !Array.isArray(delta.customItems) ||
      'choices' in delta && (!delta.choices || typeof delta.choices!=='object' || Array.isArray(delta.choices)))
    throw new Error('Revisa el cambio solicitado.')
  return structuredClone({...patch,...delta,choices:{...patch.choices,...delta.choices}})
}

export const includesServices=text=>/\b(?:servicios|despacho y armado|todo incluido|incluido el envio)\b/i.test(text.normalize('NFD').replace(/\p{Mark}/gu,''))

// Al principio de una frase hablada «pon» se puede reconocer como «con».
// Solo se corrige ante un pedido completo de selección por precio.
export function spokenCommands(text,rooms) {
  const calls=visitCommands(text,rooms)
  if (calls || !/^con /i.test(text)) return calls
  const corrected=visitCommands(text.replace(/^con /i,'pon '),rooms)
  if (corrected?.every(c=>c.name==='replaceObject' && c.args.kind && c.args.sort)) return corrected
}

// El texto y el dictado usan el mismo despachador para las órdenes del visor.
// Los demás encargos siguen por el intérprete de diseño existente.
export function visitCommands(text,rooms=[],split=true) {
  const source = text.toLowerCase().normalize('NFD').replace(/\p{Mark}/gu,'')
  const corrected = source.split(/\b(?:perdon|mejor dicho|quise decir|en realidad|corrijo)\b|[,;]\s*no[,;]\s*/).at(-1)
  const words = corrected.replace(/[^a-z0-9.,]+/g,' ').trim()
  if (/https?:|@|\+56|\b(?:correo|rut|telefono|whatsapp|direccion|clave|contrasena)\b/.test(source)) return
  if (/\b(?:compra|compralo|aprueba|autoriza|guarda|emite|confirma el pedido|paga|reserva)\b/.test(source))
    return [{name:'previewDesign',args:{}}]
  // Con verbos explícitos se puede combinar una hora, el presupuesto y
  // varias piezas. La elipsis «y el más caro» se resuelve en productRequests.
  if (split) {
    const parts=corrected.split(/(?:,\s*|\s+y\s+|\s+(?=luego |despues ))(?:(?:luego|despues) )?(?=(?:pon(?:me)?|recomienda(?:me)?|ajusta|muestra(?:me)?|ver|prueba|elige|cambia|simula|busca) )/)
    if (parts.length>1 && parts.length<=5) {
      const requests=parts.map(part=>visitCommands(part,rooms,false))
      if (requests.every(part=>part?.length && part.every(c=>['showAlternatives','findProducts','replaceObject','previewDesign','setLighting'].includes(c.name))))
        return requests.flat()
    }
  }
  const style=words.match(/^(?:elige|selecciona|pon|cambia a) (?:el )?estilo ([a-z ]+)[.,]?$/)
  if (style) {
    const name=Object.keys(marketStyles).find(key=>
      marketStyles[key].title.toLowerCase().normalize('NFD').replace(/\p{Mark}/gu,'').replaceAll('-',' ')===style[1])
    if (name) return [{name:'previewDesign',args:{style:name}}]
  }
  const budget=budgetCommand(words)
  if (budget) return [budget]
  if (/\b\d{7,}\b/.test(source)) return
  const time=solarCommand(corrected)
  if (time && !/\b(?:no|sin)\b/.test(words)) return [{name:'setLighting',args:time}]
  const requests=productRequests(words)
  if (requests) return requests
  const calls = []
  const add = (name,args={})=>calls.push({name,args})
  const amount = words.match(/\b(\d+(?:[.,]\d+)?)\s*uf\b/)
  const total = amount && includesServices(words)
  const work=words.match(/^(?:agrega|pon(?:me)?|quita|saca|sin|vuelve a (?:agregar|poner)) (?:nuevamente |de nuevo )?(?:un |el )?(.+?)[.,]?$/)
  if (total) {
    const args = {totalUf:Number(amount[1].replace(',','.'))}
    if (/\b(?:escritorio|trabaj\w* (?:desde |en )?casa|teletrabajo)\b/.test(words))
      args.work = !/\b(?:sin|quita|saca|no quiero) (?:el )?escritorio/.test(words)
    add('previewDesign',args)
  } else if (/^trabajo (?:en|desde) casa[.,]?$/.test(words) ||
    work && /^(?:escritorio(?: (?:con|y) (?:su |la )?silla)?|puesto de trabajo)$/.test(work[1])) {
    add('previewDesign',{work:!/^(quita|saca|sin)/.test(words)})
  } else if (/\b(?:vuelve|volver|restaura|recupera|regresa)\b.*\b(?:anterior|original|primero|escritorio|silla)\b/.test(words)) {
    add('restoreItem', /escritorio/.test(words)?{slot:'desk:0'}:{})
  } else if (/\b(?:enlace|link|otra tienda|externo)\b/.test(words) && /\b(?:prueba\w*|pon|usa|agrega|muestra)\b/.test(words)) {
    add('previewExternalItem')
  } else if (/\b(?:usa|pon|coloca|agrega|prueba)\b.*\b(?:mi silla|mi mueble|mi escritorio|foto\w*|silla propia)\b|silla es mia|^mi silla$/.test(words)) {
    add('placeOwnedItem')
  } else if (/\b(?:financiad[ao]|financiara|financiamiento|credito|dividendo)\b/.test(words)) {
    add('simulateCredit', amount?{extraUf:Number(amount[1].replace(',','.'))}:{})
  } else if (/\b(?:cuanto (?:pago|pagaria|es el total|cuesta (?:todo|al final))|total con servicios|ver total)\b/.test(words)) add('readQuote')
  const view = {planta:'home',plano:'home',recorrido:'inside',living:'inside',comedor:'living',cocina:'kitchen',dormitorio:'bedroom',bano:'bathroom'}
  for (const [id,label] of rooms) view[label.toLowerCase().normalize('NFD').replace(/\p{Mark}/gu,'')]=id
  const zoom=/\b(?:acerca\w*|zoom in)\b/.test(words)?'in':/\b(?:aleja\w*|zoom out)\b/.test(words)?'out':undefined
  const target=words.replace(/^(?:(?:muestra\w*|ver|lleva\w*|vamos|ir|vuelve|acerca\w*|aleja\w*|enfoca\w*|zoom)\s+)?(?:a |en )?(?:la |el |al )?/,'')
    .replace(/(?: y)? de (?:dia|noche)$|[.,]$/,'').replace(/^(?:pieza|habitacion) /,'dormitorio ')
  if (!calls.length && Object.hasOwn(view,target)) add('setView',{view:view[target],...(zoom?{zoom}:{})})
  else if (!calls.length && zoom && /^(?:|mas|camara)$/.test(target)) add('setView',{view:'current',zoom})
  else if (!calls.length) {
    const catalog=catalogCommand(words)
    if (catalog) calls.push(catalog)
  }
  if (/\b(?:noche|apaga la luz del dia)\b/.test(words) && !/mesas? de noche/.test(words)) add('setLighting',{lighting:'night'})
  else if (/\b(?:de dia|luz de estudio|^dia)\b/.test(words)) add('setLighting',{lighting:words.includes('estudio')?'studio':'day'})
  return calls.length ? calls : null
}
