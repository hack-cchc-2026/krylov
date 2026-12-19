import { marketStyles } from '../public/styles.js'
import { adviceOnly } from './conversation.js'

const instructions = [
  'Interpreta en español de Chile el encargo de arriendo de este comprador.',
  'Solo puedes simular borradores y elegir uno para su revisión. Nunca puedes aprobar ni cursar pedidos.',
  'En cada simulación indica todos los cambios que solicitó respecto al estado inicial.',
  'Usa null o listas vacías para requisitos sin cambios. No alteres montos ni fechas para ganar viabilidad.',
  'budget son CLP, keys la entrega de llaves y deadline la fecha límite de montaje, ambas AAAA-MM-DD.',
  'work incluye escritorio y silla, keep protege categorías, products elige SKU y save busca ahorro.',
  'Respeta las referencias que pidió el comprador. Elige solo piezas activas que quepan y con stock suficiente.',
  'Observa el costo global, fecha, factibilidad y alternativas de cada simulación antes de elegir.',
  'Prueba otra combinación si hace falta. Conserva lo ajeno al pedido. Si nada cumple, deja visible el bloqueo.',
].join(' ')

function tool(name, description, properties) {
  return {
    name, description, type: 'function', strict: true,
    parameters: { type: 'object', properties, required: Object.keys(properties), additionalProperties: false },
  }
}

function draft(args, {settings, catalog, stock, quote, market}, local) {
  if (!Array.isArray(args.products) || !Array.isArray(args.keep) || typeof args.save !== 'boolean')
    throw new Error('Simulación incompleta')
  const patch = structuredClone(local.patch)
  // El modelo no puede aflojar restricciones sin un cambio explícito reconocido.
  if (!market) {
    if (args.budget != null && args.budget < settings.budget) patch.budget ??= args.budget
    if (args.deadline && args.deadline < settings.deadline) patch.deadline ??= args.deadline
    if (args.keys && args.keys > settings.keys) patch.keys ??= args.keys
    if (args.keep.length) patch.locks = [...new Set([...(patch.locks ?? settings.locks), ...args.keep])]
  }
  if (args.work != null && typeof local.work!=='string') patch.work ??= args.work
  let style=local.style
  if (market && args.style && !style) {
    if (!Object.hasOwn(marketStyles,args.style)) throw new Error('Estilo desconocido')
    if (args.style!==settings.style) style={key:args.style,title:marketStyles[args.style].title}
  }
  for (const sku of args.products) {
    const item = catalog.find(product => product.sku === sku)
    if (!item || patch.choices?.[item.kind]) throw new Error('Selección desconocida o repetida')
    const quantity = quote.lines.find(line => line.kind === item.kind)?.qty ?? 1
    if (market ? item.status!=='listed' : !(stock[sku] >= quantity)) throw new Error('Stock insuficiente')
    const requested = local.preferences[item.kind]?.sku
    if (requested && requested !== sku) throw new Error('El comprador pidió otro modelo')
    if (market && local.preferences[item.kind]?.candidates && !local.preferences[item.kind].candidates.includes(sku))
      throw new Error('Acabado incompatible')
    if (settings.choices[item.kind] === sku) continue
    patch.choices = { ...patch.choices, [item.kind]: sku }
  }
  return {...local, patch, style, optimize: local.optimize || args.save === true}
}

// No se propagan datos de pedido, imágenes, enlaces ni direcciones. El modelo
// ve un catálogo acotado, las referencias de selección y los costos calculados.
function designContext(text,state,local,history) {
  const {budget,keys,deadline,style,priority,choices,work,locks}=state.settings
  return {text,history,today:state.today,settings:{budget,keys,deadline,style,priority,choices,work,locks},
    styles:Object.fromEntries(Object.entries(marketStyles).map(([k,v])=>[k,v.description])),
    catalog:state.catalog.map(({sku,kind,name,width,price,status,finish,local})=>
      ({sku,kind,name,width,price,status,finish,near:local.level})),
    total:state.quote.total,constraints:{budget:local.patch.budget,preferences:local.preferences,
      work:local.work,locks:local.patch.locks,filters:local.filters,style:local.style}}
}
export async function requestPlan(text, state, local, simulate, history=[]) {
  const {today, settings, quote, stock, catalog} = state
  const list = values => ({type: 'array', items: {type: 'string', enum: [...new Set(values)]}})
  const preview = tool('preview', 'Recalcular una propuesta completa desde el pedido inicial.', {
    ...(state.market ? {style:{type:['string','null'],enum:[...Object.keys(marketStyles),null]}} : {}),
    budget: {type: ['integer', 'null']}, keys: {type: ['string', 'null']},
    deadline: {type: ['string', 'null']}, work: {type: ['boolean', 'null']},
    keep: list(catalog.map(item => item.kind)), products: list(catalog.map(item => item.sku)),
    save: {type: 'boolean'},
  })
  const select = tool('select', 'Elegir una simulación para revisión del comprador.', {
    index: {type: 'integer'},...(state.market?{advice:{type:'string'}}:{}),
  })
  const context=state.market?designContext(text,state,local,history):{text,today,settings,quote,stock,catalog,local}
  const input = [{role:'user',content:JSON.stringify(context)}]
  const plans = []
  const signal = AbortSignal.timeout(12_000)
  for (let step = 0; step < 4; step++) {
    const tools = !plans.length ? [preview] : step === 3 ? [select] : [preview, select]
    const response = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST', signal, redirect: 'error',
      headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + process.env.OPENAI_API_KEY},
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || 'gpt-5.4-mini',
        store: false, include: ['reasoning.encrypted_content'],
        instructions:state.market?instructions+' Usa el historial como contexto, sin copiar cambios de mensajes anteriores. '+
          'Elige style si piden otra ambientación. Mantén style en null para cambios de una sola pieza. '+
          'Los importes cubren productos, la fecha es una meta y listed indica publicación en línea. '+
          'Al elegir, responde en advice con una sola frase en español sobre combinaciones estéticas sin cifras, marcas ni información comercial.':instructions,
        input, tools, tool_choice: 'required', parallel_tool_calls: false,
      }),
    })
    if (!response.ok) throw new Error('Modelo no disponible')
    const {output} = await response.json()
    const calls = output.filter(item => item.type === 'function_call')
    const [call] = calls
    if (calls.length !== 1 || !tools.some(tool => tool.name === call.name)) throw new Error('Herramienta inválida')
    const args = JSON.parse(call.arguments)
    if (call.name === 'select') {
      if (!Number.isInteger(args.index) || !plans[args.index]) throw new Error('Falta la simulación')
      const plan = plans[args.index]
      // Se puede comparar una configuración inviable para corregirla en el
      // turno siguiente, pero no ofrecer un reemplazo inviable al comprador.
      if (plan.patch.choices && !plan.trial.quote.feasible) throw new Error('Reemplazo inviable')
      return state.market ? {...plan,advice:adviceOnly(args.advice,plan.trial)} : plan
    }
    let result
    try {
      const plan = simulate(draft(args, state, local))
      const {quote, alternatives, savings} = plan.trial
      if (args.products.some(sku => !quote.lines.some(line => line.sku === sku)))
        throw new Error('Referencia ausente en la vivienda')
      const summary=state.market?{lines:quote.lines,total:quote.total,feasible:quote.feasible,reasons:quote.reasons}:quote
      result = { index: plans.push(plan) - 1, patch: plan.patch, quote:summary, alternatives, savings }
    } catch {
      result = {error: 'Revisa el stock, las referencias, las fechas y los muebles protegidos.'}
    }
    input.push(...output, {type: 'function_call_output', call_id: call.call_id, output: JSON.stringify(result)})
  }
  throw new Error('Falta elegir un borrador')
}
