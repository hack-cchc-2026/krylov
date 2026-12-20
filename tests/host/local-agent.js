import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spokenCommands} from '../../public/host/commands.js'
import {categories} from '../../public/host/alternatives.js'
import {planTurn} from '../../public/host/plan.js'

// Ensayo sin credenciales en equipos con voz y modelo de español instalados.
// El modelo puede elegir una intención. Solo el visor resuelve la selección,
// cotiza y comprueba vigencia. No recibe acceso al servidor ni a sus datos.
export function localPlan(text,intent) {
  if (Array.isArray(intent.requests)) {
    const steps=intent.requests.map(request=>localPlan(text,request))
    if (steps.every(Boolean)) return planTurn(steps.flat())
    return
  }
  const words=text.toLowerCase().normalize('NFD').replace(/\p{Mark}/gu,'')
  const named=Object.keys(categories).filter(k=>categories[k][2].test(words))
  const inferred=({nightstand:'night',coffeeTable:'coffee',diningTable:'dining',officeChair:'office'})[intent.furniture] || intent.furniture
  const kind=named.length===1?named[0]:inferred
  if (named.length>1 && !named.includes(kind) && kind!=='current') return
  const args=Object.hasOwn(categories,kind)?{kind}:{}
  const filters={}
  for (const key of ['maxWidthCm','maxUnitClp']) {
    const n=intent[key]
    if (n && words.replace(/[., ]/g,'').includes(String(n))) filters[key]=n
  }
  const turn=[]
  const add=(name,args)=>turn.push({name,args})
  switch(intent.intent) {
    case 'list': add('findProducts',{...args,...filters}); break
    case 'recommend': add('findProducts',{...args,...filters,recommend:true}); break
    case 'tryAnother': add('replaceObject',{...args,...filters,another:true}); break
    case 'cheapest': case 'expensive': add('replaceObject',{...args,...filters,sort:intent.intent}); break
    case 'tryNumber': add('replaceObject',{...args,position:intent.position}); break
    case 'original': add('replaceObject',{...args,original:true}); break
    case 'show': add('focusObject',args); break
    case 'dimensions': add('inspectScene',{...args,detail:'measurements'}); break
    case 'price': add('inspectScene',{...args,detail:'price'}); break
    case 'quote': add('readQuote',{}); break
    case 'room': add('setView',{view:intent.room}); break
    case 'light': break
    case 'addDesk': case 'removeDesk': add('previewDesign',{work:intent.intent==='addDesk'}); break
    default: return
  }
  if (intent.lighting && /\b(noche|dia|luz|oscuro|ilumina\w*)\b/.test(words))
    add('setLighting',{lighting:intent.lighting})
  return planTurn(turn)
}

export async function localAgent(directory) {
  const program=join(directory,'voz')
  const source=fileURLToPath(new URL('local-speech.swift',import.meta.url))
  const run=promisify(execFile)
  await run('swiftc',['-module-cache-path',join(directory,'cache'),source,'-o',program],{timeout:90000})
  await run(program,['check'],{timeout:8000})
  let busy=false
  return async (audio,signal,dictation=false)=>{
    if (busy) throw Object.assign(new Error('Hay otra frase en curso.'),{status:429})
    busy=true
    function ask(mode,body) {
      const job=run(program,[mode],{signal,timeout:12000,maxBuffer:8192})
      job.child.stdin.on('error',()=>{})
      job.child.stdin.end(body)
      return job.then(({stdout})=>stdout.trim())
    }
    try {
      const text=await ask('speech',audio)
      if (dictation || !text) return {text}
      const direct=spokenCommands(text)
      if (direct) return {calls:direct}
      if (/https?:|@|\b(?:no|guarda\w*|compr\w*|autoriz\w*|confirma\w*|pedido|aprueb\w*|paga\w*|reserva\w*|emite\w*)\b/i.test(text)) return {}
      return {calls:localPlan(text,JSON.parse(await ask('plan',text)))}
    } catch {
      throw Object.assign(new Error('No se pudo procesar la frase en el equipo.'),{status:503})
    } finally {busy=false}
  }
}
