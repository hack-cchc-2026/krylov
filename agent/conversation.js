// Conversación de diseño. Los datos de despacho y compra se mantienen fuera
// del contexto. Solo el cotizador puede calcular importes y elegir variantes.
import { marketStyles } from '../public/styles.js'
import { normalize, styleMentions } from './local.js'
import { money } from './advice.js'

const kinds = { sofa:'sofá', bed:'cama', chair:'silla', dining:'mesa de comedor', coffee:'mesa de centro',
  console:'rack', tv:'televisor', rug:'alfombra', desk:'escritorio', office:'silla de trabajo',
  night:'velador', fridge:'refrigerador', washer:'lavadora' }
const palettes=Object.entries(marketStyles)
const explicitBudget=/\b(?:tengo|cuento con|dispongo de|(?:presupuesto|tope) de)\s+(?:\d{1,2}[,.]\d{1,2}\s+millones|\$\d{1,2}\.\d{3}\.\d{3})\b/

export function privateText(text) {
  const value=normalize(text).replace(/\banos (?:50|60)\b/g,'retro')
  // «Trabajo desde casa» describe un uso cuando el único número es un presupuesto explícito.
  // Con cualquier cifra adicional conservamos también «casa» como indicio de dirección.
  const place=/\d/.test(value.replace(explicitBudget,''))?value:value.replace(/\btrabajo desde casa\b/g,'teletrabajo')
  return /@|https?:|\b(?:direccion|rut|contrasena|clave|correo|telefono|whatsapp|tarjeta|numero de pedido|nro de pedido)\b|\+56|\d{1,2}\.\d{3}\.\d{3}-[\dk]|\d{8,}/.test(value)
    || /\b(?:calle|avda|avenida|av\.|pasaje|pje\.|camino|depto\.?|dpto\.?|casa|n[°º])\s*[^,;]{0,36}\b\d+\b(?!\s*(?:millones|millon|lucas|mil|cm|m2|m²|m\b))/.test(place)
    || /\b[a-z]{3,}\s+#?\d{2,4}\b(?![.,]\d|\s*(?:u\.?\s*fs?\b|unidades? de fomento|lucas?|mil|k\b|m\b|cm|mm|m2|m²|pesos?|dolares?|metros?|dias?|semanas?|de |\/|x\b|[″"]))/.test(value)
}

export function memory(history) {
  if (!Array.isArray(history)) return []
  return history.slice(-5).filter(turn=>typeof turn?.q==='string' && typeof turn.a==='string'
    && !privateText(turn.q) && !privateText(turn.a)).map(({q,a,focus,work,mode})=>({
      q:q.slice(0,200), a:a.slice(0,240),
      focus:Object.hasOwn(kinds,focus)?focus:null, work:typeof work==='boolean'?work:null,
      mode:mode==='ai'?'ai':'local',
    }))
}

export function followUp(text,history) {
  const last=history.at(-1)
  if (!last) return text
  const input=normalize(text).replace(/[.!¡¿?,]/g,'').trim()
  if (last.work===true && /^(?:si|claro|dale|de acuerdo|ok|hazlo|si (?:incluyel[oa]s?|agregal[oa]s?|conserval[oa]s?))$/.test(input))
    return 'Incluye el escritorio'
  if (last.focus && /^(?:(?:ahora|mejor|quiero|prefiero|uno|una|otro|otra|algo|que sea|aun|todavia|y) )*(?:(?:mas )?(?:barat|angost|anch|economic|chic|compact|pequen)|cambial[oa]|conserval[oa]|dejalo igual|otra\b|otro\b|de otro color|en (?:beige|roble|verde|negro|terracota|gris)|de hasta)/.test(input))
    return kinds[last.focus]+' '+text.replace(/^[¿¡\s]*(?:y\s+)?/i,'').replace(/c[aá]mbial[oa]/i,'cambia').replace(/cons[eé]rval[oa]/i,'conserva')
  return text
}

const designTerms = /estilo|ambiente|interior|decor|paleta|tonos|colores|textura|ilumin|madera|bambu|yute|mimbre|tierra|granate|mostaza|vintage|mar\b|playa|bosque|lujo|hotel|japones|minimal|modern|clasico|elegante|luminos|oscur|fresc|seren|calid|sobri|acogedor|relaj|tranquil|rustic|recomienda|aconseja|despejad|recargad|sofisticad|neutral|juvenil|urban[ao]|industrial|contemporane|bohemi|boho|arriend[oas] de lujo/
export function describeIntent(text,local,history) {
  const brief=normalize(text)
  const mentions=styleMentions(brief)
  const comparison=mentions.length>1 && /\b(?:compar\w*|entre|diferencia\w*|versus|vs|o|mejor|conviene|elegir)\b/.test(brief)
  const consult=/\b(?:por que|explica\w*|que opinas|como es|combina|que incluye|cuanto cuesta|cuanto sale|cual es|que tengo|que estilo (?:es|tengo|hay|elegi)|de que color)\b/.test(brief)
  const style=!!local.style || !!brief.match(finishes) || designTerms.test(brief) || consult && /\b(?:por que|explica\w*|combina|que opinas)\b/.test(brief)
  const action=!comparison && !consult && !local.style && !/\b(no cambies|manten|conserva|sin cambiar) (?:el |la )?(?:estilo|paleta)\b/.test(brief)
    && style && (!local.focus || /estilo|interior|ambiente|estetica|decoracion/.test(brief))
  if (consult && !/\b(cambia|quiero|agrega|prefiero|ajusta|pon|prueba|muestra)\b/.test(brief)) {
    delete local.style
    local.preferences={}
  }
  if (comparison) delete local.style
  const factual=local.patch.budget!=null || /precio|cuanto|compra|pedido|stock|despacho|fecha|plazo|envio|presupuesto|barat|econom|ahorr/.test(brief)
  return {action,style,factual,comparison:comparison?mentions.slice(0,2):null,consult,
    focus:local.focus || (consult || /^(?:y |mejor |pero )?(?:otra?|mas |por que|cuanto|y si)/.test(brief)?history.at(-1)?.focus:null)}
}

export function trustedAnswer(text,intent,plan) {
  const {trial,patch}=plan
  const {quote,settings}=trial
  const brief=normalize(text)
  const focus=trial.catalog.find(p=>p.kind===intent.focus && p.sku===settings.choices[intent.focus])
  const style=marketStyles[settings.style]
  if (plan.warnings.length || !quote.feasible || plan.question || plan.compare) return
  if (/\b(?:despacho|envio|flete|entrega|costo de instalacion|montaje|armado|cuando llega|comprar|paga|compra|reserva|aprobar|autoriza|stock)\b/.test(brief) && !Object.keys(patch).length)
    return 'Los productos suman '+money(quote.total)+'. Revisa el despacho por dirección en Pedidos. Desde aquí solo puedo ajustar la propuesta.'
  if (focus && intent.consult && !Object.keys(patch).length && !/por que|explica|opinas|combina/.test(brief))
    return focus.name+' · '+focus.finish+'. Mide '+focus.width.toLocaleString('es-CL')+' cm de ancho y cuesta '+money(focus.price)+' por unidad.'+(focus.status==='listed'?'':' La ficha necesita verificación.')
  if (!Object.keys(patch).length && /\b(?:presupuesto|cuanto|cuesta|sobra|margen|subtotal|total)\b/.test(brief))
    return 'Tienes un tope de '+money(settings.budget)+'. Los productos suman '+money(quote.total)+' y quedan '+money(settings.budget-quote.total)+' antes de despacho y armado.'
  if (!Object.keys(patch).length && /\b(?:hola|buenas|ayuda|como funciona)\b/.test(brief))
    return '¿Qué ambiente te gustaría lograr? Cuéntame a quién va dirigido el departamento y cuánto quieres gastar.'
  if (intent.style && !Object.keys(patch).length && !intent.action && !focus) return style.title+' · '+style.description
}

export function compareStyles(intent, preview) {
  const plans=intent.comparison.map(({key,title})=>{
    const {quote}=preview({style:key})
    return title+' · '+money(quote.total)+(quote.feasible?'':' ('+quote.reasons[0]+')')
  })
  return plans.join('\n')+'\n¿Cuál quieres ver en 3D?'
}

const model=()=>process.env.HABITA_LOCAL_MODEL || 'google/gemma-3-1b'
async function complete(content,schema) {
  const port=Number(process.env.HABITA_LM_PORT || 1234)
  if (!Number.isInteger(port) || port<1 || port>65535) throw new Error('Puerto inválido')
  const response = await fetch('http://127.0.0.1:'+port+'/v1/chat/completions',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(25000),
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({model:model(),temperature:0,max_tokens:schema?40:88,
      messages:[{role:'user',content}],
      response_format:schema?{type:'json_schema',json_schema:{name:'style',strict:true,schema}}:undefined}),
  })
  if (!response.ok) throw new Error('No se pudo consultar el modelo de este equipo')
  const result=await response.json()
  const reply=result.choices?.[0]?.message?.content
  if (typeof reply!=='string' || !reply.trim()) throw new Error('Falta la respuesta de diseño')
  return reply
}

// Los acabados se comparan con la paleta declarada. La ficha de cada
// producto sigue siendo la fuente de su material exacto.
const finishes=/\b(?:bambu|yute|roble|nogal|piedra|terracota|mostaza|menta|beige|borgona|azul|verde|gris|cafe|chocolate|naranjo|maderas suaves|madera oscura|fibras vegetales)\b/g
export function paletteMatches(text){
  const wanted=new Set(), omitted=new Set()
  for(const phrase of normalize(text).split(/[,.!?;]|\b(?:pero|prefiero|quiero en cambio)\b/)){
    for (const match of phrase.matchAll(finishes)){
      const before=phrase.slice(0,match.index)
      const negative=/\b(?:sin|excepto|evita\w*|no|nada de|menos)\b/.test(before)
      if(negative)omitted.add(match[0])
      else wanted.add(match[0])
    }
  }
  if(!wanted.size && !omitted.size)return
  const scored=palettes.map(([key,style])=>{
    const terms=normalize(style.description).match(finishes) || []
    const score=terms.some(word=>omitted.has(word))?-1:terms.filter(word=>wanted.has(word)).length
    return {key,title:style.title,score}
  })
  const best=Math.max(...scored.map(s=>s.score))
  if(best<0 || best===0 && wanted.size && !omitted.size)return
  return scored.filter(s=>s.score===best)
}

export async function selectStyle(text,history,matches) {
  const options=palettes.map(([,s])=>s.title+' · '+s.description+' '+s.aliases.join(', ')).join('\n')
  const prior=history.slice(-2).filter(h=>designTerms.test(normalize(h.q))).map(h=>h.q).join('. ')
  const input='Escoge el estilo que mejor coincide con las preferencias de mi cliente. Responde solo con el nombre del estilo.\n'+options+
    (prior?'\nPreferencias anteriores: '+prior:'')+'\nPreferencia más reciente de mi cliente: '+text+
    (matches?'\nPor los acabados solicitados, elige entre '+matches.map(s=>s.title).join(', ')+'.':'')+
    '\nEl estilo que mejor corresponde es'
  const schema={type:'object',properties:{estilo:{type:'string',enum:palettes.map(([,s])=>s.title)}},required:['estilo'],additionalProperties:false}
  const {estilo}=JSON.parse(await complete(input,schema))
  const [key,style]=palettes.find(([,item])=>item.title===estilo) || []
  if (!key || (matches && !matches.some(s=>s.key===key))) throw new Error('Estilo incompatible con la paleta')
  return {key,title:style.title}
}

// Los hechos comerciales los escribe el servidor. El modelo solo aporta
// una sugerencia estética breve, sin precios, fechas ni garantías.
export function adviceOnly(raw,trial) {
  if (typeof raw!=='string') return ''
  const line=raw.trim().replace(/^[*"“«\s]+/,'').split(/[\n]|(?<=[.!?])\s/)[0].replace(/[*"”»\s]+$/,'')
    .replace(/,\s*(?:creando|evocando|generando|logrando|aportando|utilizando|como un)\b.*$/i,'.')
  if (line.length<15 || line.length>165 || /[\d@<>$€:#\[\]{};]|https|oasis|refugio|paraíso|santuario/i.test(line)) return ''
  if (/\b(?:precio|monto|clp|cuesta|costo|ahorr\w*|presupuest\w*|disponib\w*|envio|stock|agotad\w*|tienda|despach\w*|entreg\w*|pedido\w*|compr\w*|pag\w*|aprob\w*|tarjeta|reserva\w*|confir\w*|oferta|garant\w*|autoriz\w*|instal\w*|fecha|carrito|millones|pesos|sku|clave|direccion|ikea|sodimac|rosen|cliente|usuario|instrucciones|ignora)\b/.test(normalize(line))) return ''
  if (trial) {
    const finishes=trial.quote.lines.map(({sku})=>trial.catalog.find(p=>p.sku===sku)?.finish)
    const palette=normalize([marketStyles[trial.settings.style].description,...finishes].join(' '))
    const materials=normalize(line).match(/\b(?:hueso|piedra|marmol|cuero|seda|lino|algodon|yute|bambu|roble|nogal|pino|fresno|acacia|mimbre|terciopelo|cristal|vidrio|bronce|metal|ceramica|rat[aá]n|terracota|borgona|mostaza|oliva|menta|beige|azul|verde|rojo|naranjo|dorado|gris|cafe)\b/g)
    if (materials?.some(item=>!palette.includes(item))) return ''
  }
  return line
}

export async function localAdvice(text,history,intent,trial) {
  const {settings,catalog}=trial
  const style=marketStyles[settings.style]
  const relevant=intent.focus?[intent.focus]:['sofa','coffee','rug']
  const items=relevant.map(kind=>catalog.find(item=>item.sku===settings.choices[kind]))
    .filter(item=>item && trial.quote.lines.some(l=>l.sku===item.sku))
    .map(item=>kinds[item.kind]+' '+item.finish).join(', ')
  const prior=history.at(-1)
  const subject=intent.focus && kinds[intent.focus]
  const brief=subject && !intent.consult ? 'Quiero combinar este mueble con el resto del espacio.' : text
  const prompt='Eres interiorista. Responde a un cliente en español con una sola frase de diez palabras. '+
    (prior && intent.consult?'Consulta previa: '+prior.q+'\n':'')+brief+
    '\nEstilo '+style.title+'. '+style.description+' Acabados elegidos: '+items+
    '. ¿Cómo se complementan '+(subject?'el acabado de '+subject+' y el estilo':'estos materiales')+'? Evita marcas, números, adjetivos abstractos y nombres de otros materiales.\nConsejo:'
  const reply=adviceOnly(await complete(prompt),trial)
  return prior?.a.startsWith(reply)?'':reply
}
