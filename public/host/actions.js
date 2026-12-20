import { hasWorkspace, missingWorkspace, validCall, workspacePatch } from './commands.js'
import { planTurn } from './plan.js'
import { catalogAction } from './catalog-actions.js'
import { estimateText } from './estimate.js'

const format = n=>n.toLocaleString('es-CL',{maximumFractionDigits:2})
const amount = n=>Number.isSafeInteger(n) && n>=0
const quantity = n=>Number.isFinite(n) && n>=0
const knownItem = (state,slot)=>state.settings.customItems.find(item=>item.slot===slot)

function publicQuote(data) {
  const {units,knownClp,totalClp,pending,ufClp,ufDate} = data || {}
  if (!amount(units) || !amount(knownClp) || !Array.isArray(pending) ||
      totalClp!==null && (!amount(totalClp) || totalClp<knownClp || pending.length)) return
  const validUF = quantity(ufClp) && ufClp>0 && typeof ufDate==='string' && /^\d{4}-\d\d-\d\d$/.test(ufDate) &&
    Number.isFinite(Date.parse(ufDate)) && new Date(ufDate).toISOString().startsWith(ufDate)
  return {units,knownClp,totalClp,pending,ufClp:validUF?ufClp:null,ufDate}
}

function explainQuote(q,limit) {
  if (q.totalClp===null) {
    // Los módulos devuelven códigos y las pruebas de conversación también admiten texto.
    // Nunca leer las etiquetas libres de la visita en voz alta.
    const kinds = q.pending.map(item=>typeof item==='string'?item:item?.kind)
    const missing = []
    if (kinds.some(kind=>/despacho|delivery|env[ií]o/i.test(kind))) missing.push('el despacho')
    if (kinds.some(kind=>/armado|assembly/i.test(kind))) missing.push('el armado')
    return '$'+format(q.knownClp)+' conocidos. Falta confirmar '+(missing.join(' y ') || 'costos o condiciones')+'.'
  }
  const pieces = q.units+(q.units===1?' pieza':' piezas')+' por comprar. '
  const clp=limit?.unit==='CLP'
  const value=clp?q.totalClp:q.ufClp?q.totalClp/q.ufClp:null
  const label=limit && (clp?'$'+format(limit.value):format(limit.value)+' UF')
  const comparison = !limit || value===null?'':value>limit.value?' Supera el tope de '+label+'.':' Dentro del tope de '+label+'.'
  if (clp || !q.ufClp) return pieces+'Total de $'+format(q.totalClp)+' con servicios.'+comparison+(!q.ufClp?' Falta verificar la UF.':'')
  const total = q.totalClp/q.ufClp
  return pieces+'Total de '+format(total)+' UF con servicios.'+comparison
}

function rejection(reason) {
  // Las respuestas libres pueden incluir notas privadas o datos de una ficha.
  if (/no cabe|espacio|ancha|ancho|medidas|colisi[oó]n|fit|wide/i.test(reason))
    return 'Revisa el espacio y las medidas de la pieza.'
  if (/elige|seleccion|varias|ambigu|multiple/i.test(reason)) return 'Selecciona una sola pieza de esta visita.'
  if (/pendiente|captura|ficha|missing/i.test(reason)) return 'Selecciona una captura o ficha pendiente de esta visita.'
  return 'No pude aplicar el cambio. Revisa la selección en el visor.'
}

// El límite con servicios es un criterio de conversación de la visita. Nunca
// se convierte en settings.budget, que limita exclusivamente el catálogo.
export function createActions(viewer) {
  const { read, preview, estimate, run, setLighting, verify, reference, selection }=viewer
  let limit, lastReplacement
  return async (calls,active,voice=false)=>{
    const host=voice?{...viewer,...viewer.voiceCamera}:viewer
    const {setView}=host
    calls=planTurn(calls)
    if (!calls?.length) return 'Revisa la instrucción. Solo puedo simular cambios.'
    const comparing=calls.some(c=>['findProducts','replaceObject','focusObject'].includes(c.name))
    const assertCurrent = revision=>{
      if (!active() || read().revision!==revision) throw new Error('Cambió el borrador.')
    }
    const before = read()
    // Recoger la referencia antes de cualquier cambio. Una nueva simulación
    // puede cerrar la lista pero no puede cambiar el sentido del ordinal.
    const initialList=selection?.()
    await verify(before)
    assertCurrent(before.revision)
    const messages = []
    let price = false, credit
    const explicitLight = calls.some(call=>call.name==='setLighting')
    const changes=calls.filter(call=>call.name==='replaceObject')
    const batch=changes.length>1 && changes.length===calls.length
    const catalogHost=batch?{...host,batch:true}:host
    let number=0
    reference(limit)
    for (const {name,args} of calls) {
      const {revision,state} = read()
      assertCurrent(revision)
      if (name==='replaceObject' && changes.length>1) host.step?.(++number,changes.length,args.kind)
      if (name==='previewDesign') {
        const {totalUf,totalClp,budgetClp,budgetDeltaClp,...delta} = args
        const cap=budgetDeltaClp===undefined?budgetClp:state.settings.budget+budgetDeltaClp
        if (cap!==undefined) {
          if (!validCall({name,args:{budgetClp:cap}})) return 'Revisa el tope de productos en pesos.'
          delta.budget=cap
        }
        if (!Object.keys(args).length) return 'Prueba «Ver camas» o «Agrega escritorio».'
        if (Object.keys(delta).length) {
          // Cotizar un límite (incluso con escritorio) sigue siendo una simulación.
          const decision=!cap && totalUf===undefined && totalClp===undefined &&
            (delta.style || delta.work!==undefined) && host.autoSave?.() &&
            calls.every(c=>['previewDesign','setView','setLighting','readQuote'].includes(c.name))
          const simulate=cap?estimate:decision?host.choose:preview
          const next=await simulate(workspacePatch(state.settings,delta),revision)
          assertCurrent(next.revision)
          const {settings,quote} = next.state
          const missing=delta.work && !hasWorkspace(next.state)
          if (missing || delta.work && decision && !quote.feasible) {
            host.discard?.(before,next.revision)
            return missing ? missingWorkspace :
              'No guardé el puesto de trabajo. Revisa el espacio y el presupuesto de la propuesta.'
          }
          if (Object.keys(delta).some(k=>settings[k]!==delta[k])) return 'Revisa el diseño en el visor.'
          if (decision) {
            const saved=await host.accept(next.revision)
            assertCurrent(saved.revision)
            if (delta.work && !hasWorkspace(saved.state)) return 'No se confirmó el escritorio con su silla. Revisa la propuesta.'
          }
          if (!comparing && !calls.some(call=>call.name==='setView')) {
            if (delta.work) setView('workspace')
            else if (delta.work===false || cap) setView('home')
          }
          if (cap) messages.push(estimateText(next.state,next.lowest))
          else if (!quote.feasible) messages.push('El borrador tiene restricciones. Revisa el espacio y el tope de productos.')
          else if (delta.work!==undefined) messages.push(delta.work?
            decision?'Puesto de trabajo guardado en la propuesta.':'Puesto de trabajo en el borrador.':'Retiré el puesto de trabajo.')
          else messages.push('Preferencias actualizadas.')
        }
        if (totalUf!==undefined) limit={unit:'UF',value:totalUf}
        if (totalClp!==undefined) limit={unit:'CLP',value:totalClp}
        reference(limit)
        price = true
      } else if (['findProducts','replaceObject','focusObject','inspectScene'].includes(name)) {
        const answer=await catalogAction({name,args},catalogHost,assertCurrent,initialList)
        if (!active()) return
        messages.push(answer)
      } else if (name==='restoreItem' && !args.slot && selection()) {
        const answer=await catalogAction({name:'replaceObject',args:{original:true}},host,assertCurrent)
        if (!active()) return
        messages.push(answer)
        if (args.lighting && !explicitLight) messages.push(setLighting(args.lighting))
      } else if (name==='setView') {
        const room = setView(args.view,args.zoom)
        if (room) messages.push('Vista de '+room+'.')
        else if (args.view==='workspace' && !state.settings.work) messages.push('Primero di «Agrega escritorio».')
        else messages.push('Ese ambiente no está disponible en este plano.')
        if (room && args.view==='bedroom' && !selection()) messages.push('Di «Ver camas».')
      } else if (name==='setLighting') {
        messages.push(setLighting(args.lighting,args.minute))
      } else if (name==='readQuote') price=true
      else if (name==='simulateCredit') credit=args
      else {
        const restore = name==='restoreItem'
        const slot = args.slot ?? lastReplacement?.slot
        const selected = slot && knownItem(state,slot)
        if (restore && (!selected || !args.slot && selected.id!==lastReplacement?.id)) {
          messages.push('Selecciona la pieza que quieres restaurar.')
          if (args.lighting && !explicitLight) messages.push(setLighting(args.lighting))
          continue
        }
        const result = await run('items',name,restore?{slot}:args)
        if (!active()) return
        if (!result) messages.push('Las piezas propias y externas no están disponibles en esta visita.')
        else if (result.photoOpened) messages.push('Revisa la foto de tu mueble. El pedido no cambia.')
        else if (!result.ok) messages.push(rejection(result.reason))
        else {
          const next = read()
          const current = next.state.settings.customItems
          const mode = name==='placeOwnedItem'?'owned':'external'
          const changed = current.filter(item=>item.mode===mode && (args.itemId===undefined || item.id===args.itemId) &&
            !state.settings.customItems.some(old=>old.id===item.id && old.mode===item.mode && old.slot===item.slot))
          const applied = restore ? !knownItem(next.state,slot) : changed.length===1
          if (!applied || next.revision===revision) messages.push('El visor no confirmó el cambio de pieza.')
          else {
            lastReplacement = restore?null:changed[0]
            messages.push(restore?'Restauré la pieza de catálogo.':mode==='owned'?'Tu pieza queda fuera del cobro.':'Pieza externa en el borrador.')
            if (!next.state.quote.feasible) messages.push('Revisa las restricciones del plano.')
            price=true
          }
        }
        if (args.lighting && !explicitLight) messages.push(setLighting(args.lighting))
      }
      const current=read().revision
      await host.arrive?.()
      assertCurrent(current)
    }
    if (price || credit) {
      const {revision} = read()
      const result = await run('offers','readQuote',{})
      assertCurrent(revision)
      const q = result?.ok && publicQuote(result.data)
      if (!result) {
        if (!calls.some(c=>c.args.budgetClp || c.args.budgetDeltaClp) && calls.some(c=>c.name==='readQuote' || c.name==='simulateCredit')) {
          const {quote}=read().state
          const label=quote.unverified?'Productos estimados':'Productos'
          messages.push(label+' por $'+format(quote.total)+'. El subtotal no es el precio final. Faltan los servicios.')
        } else messages.push('Sin cotización de servicios.')
      }
      else if (!q) messages.push('No pude verificar la cotización vigente.')
      else {
        reference(limit,q)
        if (price || q.totalClp===null || !q.ufClp) messages.push(explainQuote(q,limit))
        if (credit && q.totalClp!==null && q.ufClp) {
          const extraUf = credit.extraUf ?? q.totalClp/q.ufClp
          if (!validCall({name:'simulateCredit',args:{extraUf}})) return 'Revisa el monto a financiar.'
          const simulation = await run('offers','simulateCredit',{extraUf})
          assertCurrent(revision)
          const {monthlyDeltaUf,totalDeltaUf} = simulation?.data || {}
          messages.push(simulation?.ok && quantity(monthlyDeltaUf) && quantity(totalDeltaUf)
            ? 'Simulación para '+format(extraUf)+' UF. '+format(monthlyDeltaUf)+' UF más al mes y '+format(totalDeltaUf)+' UF en total.'
            : 'No pude verificar la simulación de crédito.')
        }
      }
    }
    if (batch) {
      const {quote}=read().state
      const delta=quote.total-before.state.quote.total
      if (delta) messages.push('$'+format(Math.abs(delta))+(delta<0?' menos':' más')+' en productos.')
      if (quote.lines.some(line=>line.status!=='listed' && changes.some(c=>c.args.kind===line.kind)))
        messages.push('Precio y stock por confirmar.')
    }
    return messages.join(' ')
  }
}
