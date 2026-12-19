import {catalogIntent,catalogAdvice,catalogFollowUp} from './catalog.js'
import { parse, normalize } from './local.js'
import { ufRequest } from './uf.js'
import { requestsShipping, shippingAdvice } from './shipping.js'
import { requestPlan } from './model.js'
import { compareProducts, compareWork, filterProduct, money, day } from './advice.js'
import { compareStyles, describeIntent, followUp, localAdvice, memory, paletteMatches, privateText, selectStyle, trustedAnswer } from './conversation.js'

function choose(state, kind, intent) {
  const line = state.quote.lines.find(item => item.kind === kind)
  if (!line) return
  const eligible = state.alternatives[kind]?.filter(item=>item.feasible &&
    (!state.market || state.catalog.find(p=>p.sku===item.sku)?.status==='listed'))
  if (intent.candidates) return eligible?.find(item=>intent.candidates.includes(item.sku))
  if (intent.sku) return eligible?.find(item => item.sku === intent.sku)
  if (state.market && intent==='other') return eligible?.[0]
  const width = sku => state.catalog.find(item => item.sku === sku).width
  const score = item => {
    if (intent === 'wide') return -width(item.sku)
    if (intent === 'narrow') return width(item.sku)
    if (intent === 'fast') return Date.parse(item.date)
    return item.total
  }
  const current = score({ ...state.quote, sku: line.sku })
  return eligible?.filter(item => item.sku !== line.sku
    && (intent === 'other' || score(item) < current))
    .sort((a, b) => score(a) - score(b) || a.total - b.total)[0]
}

function verify(patch, state) {
  const { budget, keys, deadline, locks, work, choices } = patch
  if (budget != null && (!Number.isSafeInteger(budget) || budget < 1 || budget > 9_999_999_999))
    throw new Error('Monto fuera de rango')
  for (const date of [keys, deadline]) {
    if (date == null) continue
    if (!/^\d{4}-\d\d-\d\d$/.test(date) || date < state.today || new Date(date).toISOString().slice(0, 10) !== date)
      throw new Error('Fecha inválida')
  }
  if (work != null && typeof work !== 'boolean') throw new Error('Opción inválida')
  for (const kind of locks ?? []) {
    if (!state.catalog.some(item => item.kind === kind)) throw new Error('Categoría desconocida')
  }
  const locked = state.market ? locks ?? state.settings.locks : [...state.settings.locks, ...(locks ?? [])]
  if (work === false && locked.some(kind => ['desk', 'office'].includes(kind)))
    throw new Error('Puesto de trabajo protegido')
  for (const [kind, sku] of Object.entries(choices ?? {})) {
    if (locked.includes(kind) || !state.catalog.some(item => item.kind === kind && item.sku === sku))
      throw new Error('Elección inválida')
  }
}

function simulate(state, preview, {patch, preferences, optimize, economize, filters, compare, work, style}) {
  let trial
  function evaluate() {
    verify(patch, state)
    trial = preview(structuredClone(patch))
  }
  const observations = []
  if (style && state.market) {
    patch.style=style.key
    observations.push('Estilo ' + style.title)
  } else if (style) {
    const protectedKinds = new Set([...state.settings.locks, ...(patch.locks ?? [])])
    const choices = Object.entries(style.choices).filter(([kind, sku]) =>
      !protectedKinds.has(kind) && !preferences[kind] && !filters[kind] && sku !== state.settings.choices[kind])
    if (choices.length) patch.choices = Object.fromEntries(choices)
    observations.push('Conjunto de muebles ' + style.title)
    if ([...protectedKinds].some(kind => style.choices[kind]) && !patch.locks)
      observations.push('Conservé las piezas protegidas')
  }
  if (state.market && patch.district) observations.push('Entrega en ' + patch.district)
  if (state.market && patch.priority) observations.push({near:'Preferir tiendas cercanas',price:'Preferir menor precio',style:'Preferir el estilo'}[patch.priority])
  evaluate()
  for (const [kind, intent] of Object.entries(preferences)) {
    if (patch.choices?.[kind] || filters[kind]) continue
    if (state.market && intent === 'fast') {
      observations.push('La fecha requiere confirmación del vendedor')
      continue
    }
    const current = trial.quote.lines.find(item => item.kind === kind)?.sku
    const currentName = trial.catalog.find(item => item.sku === current)?.name ?? 'esa pieza'
    const requested = trial.catalog.find(item => item.sku === intent.sku)
    if ((requested && requested.sku === current) || intent.candidates?.includes(current)) {
      observations.push('Ya elegiste ' + currentName)
      continue
    }
    if (trial.settings.locks.includes(kind) || !state.market && state.settings.locks.includes(kind)) {
      observations.push('Para cambiar ' + currentName + ', primero deja de conservar esta elección')
      continue
    }
    const replacement = choose(trial, kind, intent)?.sku
    if (!replacement) {
      const reason = requested && trial.alternatives[kind]?.find(item => item.sku === requested.sku)?.reasons?.[0]
      if (reason) {
        observations.push(reason.includes(requested.name) ? reason : 'Descarté ' + requested.name + '. ' + reason)
        if (trial.quote.feasible) observations.push('Se mantiene ' + currentName)
      } else observations.push('No encontré otro modelo compatible para ' + currentName)
      continue
    }
    patch.choices = { ...patch.choices, [kind]: replacement }
    evaluate()
  }
  // El ahorro debe respetar tanto las piezas protegidas como los cambios recién pedidos.
  const savings = trial.savings?.choices
  if (optimize && savings && !Object.keys(savings).some(kind => patch.choices?.[kind] || filters[kind])) {
    patch.choices = { ...patch.choices, ...savings }
    evaluate()
  } else if (economize && trial.quote.feasible && !patch.choices) {
    const deal = trial.quote.lines
      .filter(({kind}) => !filters[kind] && !trial.settings.locks.includes(kind) && !state.settings.locks.includes(kind))
      .map(({kind}) => ({kind, ...choose(trial, kind, 'cheap')})).filter(item => item.sku).sort((a, b) => a.total - b.total)[0]
    if (deal) {
      patch.choices = { [deal.kind]: deal.sku }
      evaluate()
    } else observations.push('No encontré una rebaja compatible')
  }
  const warnings = []
  for (const [kind, filter] of Object.entries(filters)) {
    const { sku, note, warning } = filterProduct(trial, kind, filter, preferences[kind]?.sku)
    if (warning) warnings.push(warning)
    else {
      if (sku !== trial.quote.lines.find(item => item.kind === kind)?.sku) {
        patch.choices = { ...patch.choices, [kind]: sku }
        evaluate()
      }
      observations.push(note)
    }
  }
  if (compare) observations.push(compareProducts(trial, compare))
  if (work === 'capacity') warnings.push('Esta planta tiene espacio para un solo escritorio. ¿Te sirve un puesto con silla?')
  if (style && !trial.quote.feasible) warnings.push(trial.quote.reasons[0])
  const question = work === 'compare' ? compareWork(trial, patch, preview) : null
  return {patch, trial, observations, warnings, question, compare, style, difference: trial.quote.total - state.quote.total}
}

function describe({patch, trial, observations, difference, warnings, question, compare, style}, general, budgetLabel) {
  const { total, date, feasible, reasons } = trial.quote
  const changes = []
  const product = sku => trial.catalog.find(item => item.sku === sku)?.name
  if (trial.market && patch.budget!=null) changes.push(budgetLabel || 'Tope de '+money(patch.budget))
  if ('work' in patch) changes.push(patch.work ? 'Con escritorio y silla' : 'Sin puesto de trabajo')
  if (patch.locks?.length) {
    const names = trial.quote.lines.filter(item => patch.locks.includes(item.kind)).map(item => product(item.sku))
    if (names.length) changes.push((names.length > 1 ? 'Se mantienen ' : 'Se mantiene ') + names.join(' y '))
  } else if (patch.locks) changes.push('Sin piezas protegidas')
  if (patch.choices && (!style || trial.market)) changes.push('Cambio sugerido a ' + Object.values(patch.choices).map(product).join(' y '))
  changes.push(...observations)
  if (warnings.length) return [...warnings, ...changes].join(' · ')
  if (compare && !Object.keys(patch).length && !question) return changes.join(' · ')
  if (!changes.length && !Object.keys(patch).length && !general && !question)
    return '¿Qué ajustamos? Puedes indicar un monto, una fecha o qué mueble conservar.'
  if (trial.market && patch.budget!=null && feasible && !question) {
    const margin=patch.budget-total
    const summary=margin>0?money(margin)+' bajo el tope':margin===0?'Justo en el tope':'Sobre el tope por '+money(-margin)
    return changes.join(' · ')+'\n'+money(total)+' en productos. '+summary+'. Entrega y montaje por confirmar.'
  }
  if (difference && feasible) changes.push((difference > 0 ? 'Sube ' : 'Baja ') + money(Math.abs(difference)))
  if (feasible) {
    if (!trial.market) changes.push(money(total) + ' con servicios para el ' + day(date))
    else if (!question && (!changes.length || style || patch.budget || patch.deadline || patch.keys || patch.district))
      changes.push(money(total) + ' en productos. Entrega y montaje por confirmar')
  }
  else if (!observations.some(note => note.includes(reasons[0])))
    changes.push(reasons[0] || 'Falta resolver una condición')
  if (question) changes.push(question)
  return changes.join(' · ')
}

// Función sin persistencia. El servidor valida de nuevo la versión al aplicar el borrador.
export async function interpret(text, state, mode, preview, turns=[], inspect, readUF) {
  if (typeof text !== 'string' || !text.trim() || text.length > 1200)
    return { mode: 'local', patch: {}, needsReview: true, message: 'Escribe un pedido de hasta 1.200 caracteres.' }
  if (state.market && privateText(text)) return {mode:'local',patch:{},sensitive:true,
    message:'Deja los datos personales y la dirección para el despacho. Aquí basta con tu comuna y tus preferencias.'}
  if (state.market && /\b(?:compra|compralo|comprame|paga|pagalo|confirma mi pedido|haz el pedido|reserva|reservalo|agrega al carrito)\b/.test(normalize(text)))
    return {mode:'local',patch:{},message:'Abre Pedidos para revisar la compra por tienda. El chat solo modifica el borrador.'}
  const uf=state.market && await ufRequest(text,state.today,readUF)
  if (uf?.message) return {mode:'local',patch:{},message:uf.message}
  if (uf) {
    mode='local'
    text=uf.text
  }
  const history=state.market?memory(turns):[]
  const local = parse(state.market?followUp(text,history):text, state)
  if (uf) local.patch.budget=uf.budget
  const intent=state.market?describeIntent(text,local,history):null
  if (state.market) {
    const brief=normalize(text)
    const words=' '+brief.replace(/[^a-z0-9]+/g,' ')+' '
    // Evita confundir un punto de retiro o un acabado canela con una comuna.
    const destination=state.districts.filter(d=>{
      const name=normalize(d).replace(/[^a-z0-9]+/g,' ')
      if (words.trim()===name || words.includes(' comuna de '+name+' ')) return true
      const contexts=['en','comuna','hacia','depto','departamento','destino','entrega']
      if (!['retiro','canela','primavera','navidad','nacimiento'].includes(name)) contexts.push('para','a')
      return contexts.some(prefix=>words.includes(' '+prefix+' '+name+' '))
    }).sort((a,b)=>b.length-a.length)[0]
    if (destination) local.patch.district=destination
    if (/cercani|mas cerca|cercan[ao]s?|misma comuna/.test(brief)) local.patch.priority='near'
    else if (/priori[cz].*precio|menor precio total/.test(brief)) local.patch.priority='price'
    else if (/priori[cz].*(estetica|estilo)/.test(brief)) local.patch.priority='style'
    if (local.patch.budget || local.style) local.optimize=true
    if (intent.comparison) return {mode:'local',patch:{},message:compareStyles(intent,preview)}
    const search=!uf && inspect && (!destination || destination===state.settings.district) &&
      (catalogIntent(text,local,state) || catalogFollowUp(text,turns.at(-1),state,local))
    if(search)return catalogAdvice(state,search)
    if (!uf && inspect && requestsShipping(text)) {
      try {
        return await shippingAdvice(text,local,intent.focus,preview,inspect)
      }catch(error){
        return {mode:'local',patch:{},message:error.status===400?error.message:'No pude confirmar las fechas. Vuelve a consultarlas desde Pedidos.'}
      }
    }
  }
  if (local.patch.work === false && state.settings.locks.some(kind => kind === 'desk' || kind === 'office'))
    return { mode: 'local', patch: {}, needsReview: true, message: 'El puesto está protegido. Libera el escritorio y la silla antes de retirarlo.' }
  const run = intent => simulate(state, preview, structuredClone(intent))
  const general = /arrendar|arriendo|amoblar|equipar|habilitar|cotiza|presupuesto|cu[aá]nto|cu[aá]ndo/i.test(text)
  if (state.market) {
    let engine='local', plan, advice='', fallback=''
    if (mode==='ai' && process.env.OPENAI_API_KEY) {
      try {
        plan=await requestPlan(text,state,local,run,history.filter(h=>h.mode==='ai'))
        advice=plan.advice
        engine='ai'
      } catch {
        // Los fallos de red o los borradores inválidos no llegan a la propuesta.
      }
    }
    try {
      // Las cifras y los ajustes económicos se resuelven con el cotizador.
      const matches=intent.action?paletteMatches(text):null
      const consultDevice=mode==='device' && (intent.action || !intent.factual && (intent.style || intent.focus))
      if (consultDevice) {
        try {
          const style=intent.action ? await selectStyle(text,history,matches) : local.style
          plan=run({...local,style,optimize:!!style || local.optimize})
          if (!intent.factual) advice=await localAdvice(text,history,intent,plan.trial)
          engine='device'
        } catch {
          plan=null
        }
      }
      if (!plan && (mode==='ai' || consultDevice)) fallback='Usé reglas locales para esta propuesta. '
      if (!plan && matches?.length===1) plan=run({...local,style:matches[0],optimize:true})
      plan??=run(local)
      const facts=trustedAnswer(text,intent,plan) ?? describe(plan,general,uf?.label)
      const design=advice && !plan.warnings.length && plan.trial.quote.feasible &&
        (intent.style || intent.focus || plan.style) && !plan.question && !plan.compare && !intent.factual
      const message=design && facts.startsWith('¿Qué ajustamos?')?advice:[design?advice:'',facts].filter(Boolean).join('\n')
      return {mode:engine,patch:plan.patch,message:fallback+message,focus:intent.focus,
        work:plan.question?.endsWith('?')?true:null,needsReview:!!plan.warnings.length}
    } catch {
      return {mode:'local',patch:{},needsReview:true,message:'Revisa el monto, las fechas o las piezas protegidas.'}
    }
  }
  // El contrato remoto no representa conjuntos, comparaciones, cantidades ni topes por pieza.
  // En esos casos se usa directamente el inventario y la agenda de esta sesión.
  const catalogQuery = local.style || local.patch.district || local.patch.priority || local.compare || typeof local.work === 'string' || Object.keys(local.filters).length
  if (!catalogQuery && mode === 'ai' && process.env.OPENAI_API_KEY) {
    try {
      const plan = await requestPlan(text, state, local, run)
      return { mode, patch: plan.patch, message: describe(plan, general) }
    } catch {
      // Una falla remota no cambia el pedido ni expone detalles internos al navegador.
    }
  }
  const fallback = !catalogQuery && mode === 'ai' ? 'IA no disponible. Usé reglas locales. ' : ''
  try {
    const plan = run(local)
    return { mode: 'local', patch: plan.patch, message: fallback + describe(plan, general), needsReview: !!plan.warnings.length }
  } catch {
    return { mode: 'local', patch: {}, needsReview: true, message: fallback + 'Revisa el monto, las fechas y los muebles protegidos antes de continuar.' }
  }
}
