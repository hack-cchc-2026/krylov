import { styles, marketStyles } from '../public/styles.js'

// Una petición solo modifica los requisitos que menciona. El motor evalúa el conjunto.
export const normalize = text => text.toLowerCase().normalize('NFD').replace(/\p{Mark}/gu, '')

const numbers = {
  un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5,
  seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12,
  trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19,
  veinte: 20, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60,
  setenta: 70, ochenta: 80, noventa: 90, cien: 100, ciento: 100,
  doscientos: 200, trescientos: 300, cuatrocientos: 400, quinientos: 500,
  seiscientos: 600, setecientos: 700, ochocientos: 800, novecientos: 900,
}

function numericWords(text) {
  return text
    .replace(/\bveinti(un[ao]?|dos|tres|cuatro|cinco|seis|siete|ocho|nueve)\b/g, (_, unit) => 20 + numbers[unit])
    .replace(/\b[a-z]+\b/g, word => {
      const key = word.replace(/ientas$/, 'ientos')
      return Object.hasOwn(numbers, key) ? numbers[key] : word
    })
    .replace(/\b(\d{1,3})k\b/g, '$1 mil')
    .replace(/\b([1-9]00) ([1-9]0)\b/g, (_, a, b) => +a + +b)
    .replace(/\b([1-9]\d?0) y ([1-9])\b/g, (_, a, b) => +a + +b)
}

function amount(match) {
  const [, millions, half, thousands, small, raw] = match
  return millions
    ? Math.round(+millions.replace(',', '.') * 1_000_000) + (half ? 500_000 : (thousands || 0) * 1000)
    : small ? +small * 1000 : +raw.replace(/\D/g, '')
}

function adjustBudget(current, clp, before, after) {
  if (/\b(a|hasta|de)\s*\$?\s*$/.test(before)) return clp
  if (/\b(sube|subelo|subamos|aumenta|aumentemos|suma|sumale|incrementa)\b/.test(before)
    || /^\s*(?:pesos\s*)?(mas|adicionales|extra)\b/.test(after)) return current + clp
  if (/\b(baja|bajalo|bajemos|reduce|reducelo|resta|restale)\b/.test(before)
    || /^\s*(?:pesos\s*)?menos\b/.test(after)) return current - clp
  return clp
}

// Un monto asociado a una pieza se prueba contra su precio unitario en esta
// consulta. Solo un monto global puede cambiar el presupuesto de la vivienda.
function readValues(text, settings, catalog) {
  const filters = {}
  let budget
  const money = /\b(?:(\d+(?:[.,]\d+)?)\s*(?:millones|millon|palos?)(?:\s+(?:y\s+)?(?:(medio)|(\d{1,3})\s*(?:mil|lucas?)))?|(\d{1,3})\s*(?:mil|lucas?)|(\d{1,3}(?:[. ,]\d{3}){1,3}|\d{5,10}))\b/g
  const measure = /\b(\d+(?:[.,]\d+)?)\s*(mm|milimetros?|cm|centimetros?|m|metros?)\b(?!²)/g
  const clauses = numericWords(text)
    .replace(/(^|[,.;!?])([^,.;!?\d]+),\s+(?=(?:con )?(?:maximo|hasta|no mas de) )/g, '$1$2 ')
    .replace(/\by (?=\d{1,3} (?:mil|lucas?) (?:para|por|en) (?:el|la|cada) )/g, ', ')
    .split(/[,.;!?](?!\d)|\s+(?:pero|y|e)\s+(?!(?:medio|\d{1,3} (?:mil|lucas?))\b)/)
  for (const clause of clauses) {
    const kinds = [...kindsIn(clause, catalog)]
    const kind = kinds.length === 1 ? kinds[0] : null
    const clean = clause.replace(measure, (raw, value, unit) => {
      if (!kind && /^\d{1,2}(?:[.,]\d+)?mm?$/.test(raw) && !/de (?:alto|ancho|fondo|largo)/.test(clause))
        return value + ' millones'
      if (kind && !/\b(alto|altura|fondo|profundidad|largo)\b/.test(clause)) {
        const factor = /^(mm|milimetro)/.test(unit) ? 0.1 : unit.startsWith('c') ? 1 : 100
        const dimension = factor === 0.1 ? value.replace(/\.(?=\d{3}$)/, '') : value
        const width = Number((Number(dimension.replace(',', '.')) * factor).toFixed(3))
        const maximum = /\b(maximo|hasta|a lo mas|no mas de|tengo|hay|cabe)\b/.test(clause)
        filters[kind] = { ...filters[kind], width, maximum }
      }
      return ''
    })
    for (const match of clean.matchAll(money)) {
      const before = clean.slice(0, match.index)
      const after = clean.slice(match.index + match[0].length)
      // El canon mensual que espera recibir un inversionista no financia los muebles.
      if (/^\s*(?:pesos )?(?:al mes|mensual(?:es)?|por mes)\b/.test(after)
        || /\b(?:arrendar(?:lo)?|arriendo|renta|dividendo)\s+(?:en|por|de|a)\s*\$?\s*$/.test(before)) continue
      const price = amount(match)
      const forItem = /^\s*(?:pesos\s+)?(?:para|por|en|cada)\s+/.test(after) && kindsIn(after, catalog).size
      // En «sin escritorio, hasta 3 millones» el tope corresponde al departamento.
      const excludedDesk = kind === 'desk' && workIntent(before) === false
      const afterItem = !excludedDesk && kindsIn(before, catalog).size && !/\b(presupuesto|en total|para todo|tengo|cuento con)\b/.test(before)
      if (kind && (forItem || afterItem)) filters[kind] = { ...filters[kind], price }
      else budget = adjustBudget(settings.budget, price, before, after)
    }
  }
  return { budget, filters }
}

const weekdays = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado']
const months = 'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(' ')
const addDays = (iso, days) => new Date(Date.parse(iso) + days * 86400000).toISOString().slice(0, 10)

function dateOf(text, today, base) {
  const date = text.match(/\b(\d{4})-(\d\d)-(\d\d)\b/)
  if (date) return date[0]
  const day = text.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{4}|\d{2}))?\b/)
    ?? text.match(new RegExp('\\b(\\d{1,2}) (?:de )?(' + months.join('|') + ')(?: (?:de )?(\\d{4}))?\\b'))
  if (day && (+day[2] || months.includes(day[2]))) {
    const month = +day[2] || months.indexOf(day[2]) + 1
    const suffix = '-' + [month, day[1]].map(n => String(n).padStart(2, '0')).join('-')
    const year = day[3]?.padStart(4, '20') || +today.slice(0, 4) + Number(suffix < today.slice(4))
    return year + suffix
  }
  const relative = text.match(/\b(\d{1,3}|[a-z]+) (dias?|semanas?)(?: (mas|despues|antes))?\b/)
  if (relative) {
    const count = numbers[relative[1]] ?? +relative[1]
    if (Number.isInteger(count)) {
      const length = relative[2].startsWith('semana') ? 7 : 1
      const earlier = relative[3] === 'antes' || /\b(adelanta|adelantar|anticipa|anticipar)\b/.test(text)
      const adjust = earlier || relative[3] || /\b(aplaza|posterga|atrasa|extiende|puedo esperar)\b/.test(text)
      return addDays(adjust ? base : today, count * length * (earlier ? -1 : 1))
    }
  }
  for (const [index, name] of weekdays.entries()) {
    if (new RegExp('\\b' + name + '\\b').test(text)) {
      const now = new Date(today).getUTCDay()
      if (/proxima semana|semana (?:que viene|siguiente)/.test(text))
        return addDays(today, 7 + (index || 7) - (now || 7))
      const delta = (index - now + 7) % 7
      return addDays(today, delta || (text.includes('proximo') ? 7 : 0))
    }
  }
  if (/\bpasado manana\b/.test(text)) return addDays(today, 2)
  if (/\bmanana\b/.test(text.replace(/\bla manana\b/g, ''))) return addDays(today, 1)
  if (/\bhoy\b/.test(text)) return today
}

const pieces = [
  ['office', /\bsilla (de |del )?(trabajo|escritorio|oficina)\b/g],
  ['coffee', /\bmesa (de |del )?(centro|cafe)\b/g],
  ['sofa', /\b(sofa|sillon|futon)\b/g], ['bed', /\b(cama|colchon)\b/g],
  ['chair', /\bsillas?(?: (?:de|del) comedor)?\b/g], ['dining', /\b(mesa|comedor)\b/g],
  ['fridge', /\b(refri|refrigerador|nevera)\b/g], ['washer', /\b(lavadora|lavaseca)\b/g],
  ['desk', /\bescritorios?\b/g], ['console', /\b(televisor|tele|tv|rack)\b/g],
  ['night', /\b(velador(?:es)?|lamparas?)\b/g], ['rug', /\balfombra\b/g],
]

function kindsIn(text, catalog) {
  const codes = new Set(text.split(/[^a-z0-9-]+/))
  const result = new Set(catalog.filter(item => codes.has(normalize(item.sku))).map(item => item.kind))
  for (const [kind, pattern] of pieces) {
    if (text.match(pattern)) {
      result.add(kind)
      text = text.replace(pattern, '')
    }
  }
  // Permite contestar «prefiero Greda» tras comparar dos modelos. El nombre
  // aislado debe ser único y no puede desplazar una categoría explícita.
  if (!result.size) {
    const reply = text.trim().match(/^(?:(?:elijo|elige|quiero|prefiero|me gusta(?: mas)?|me quedo con) (?:el |la )?)?([a-z]+)$/)
    if (reply) {
      // «Prefiero roble» describe un acabado aunque un único velador
      // termine en esa palabra. Una categoría explícita sí admite el filtro.
      const named = catalog.filter(item => modelName(item) === reply[1] &&
        !normalize(item.finish || '').split(/[^a-z0-9]+/).includes(reply[1]))
      if (named.length === 1) result.add(named[0].kind)
    }
  }
  return result
}

const modelName = item => normalize(item.name).split(' · ')[0].split(' ').at(-1)

// Los nombres y terminaciones se obtienen del catálogo de esta sesión. La misma
// palabra puede ser el modelo de un sofá y el color de una alfombra.
function preference(clause, catalog, kind) {
  if (/\b(no quiero|no necesito|no me gusta|evita|descarta|quita)\b/.test(clause) || /^\s*sin\b/.test(clause)) return
  const variants = catalog.filter(item => item.kind === kind)
  const target = /\b(cambia|sustituye|reemplaza)\b/.test(clause)
    ? clause.split(/ por /).at(-1)
    : clause.split(/ en (?:vez|lugar) de /)[0]
  const words = new Set(target.split(/[^a-z0-9-]+/))
  const named = variants.filter(item => {
    if (item.finish) return clause.includes(normalize(item.sku)) || [item.finish, item.name].some(value=>normalize(value).split(/[^a-z0-9]+/)
      .some(word=>word.length>=4 && !['sofa','cama','mesa','silla','lavadora','velador','alfombra','escritorio','rack','refrigerador','centro','plazas','cuerpos','smart'].includes(word) && words.has(word)))
    const [model, finish] = normalize(item.name).split(' · ')
    const label = model.split(' ').at(-1)
    return words.has(normalize(item.sku)) || words.has(label) || (finish && (words.has(finish) || words.has(finish + 's')))
  })
  if (named.length === 1) return {sku: named[0].sku}
  if (named.length && named[0].finish) return { candidates:named.map(item=>item.sku) }
  if (/barat|economi|menor precio|mas accesible|menos car/.test(clause)) return 'cheap'
  if (/angost|estrech|pequen|compact|chic/.test(clause)) return 'narrow'
  if (/mas (anch|grand|ampli)/.test(clause)) return 'wide'
  if (/mas (rapido|pronto)|llegue antes/.test(clause)) return 'fast'
  if (/\b(cambia|reemplaza|sustituye|otra|otro|diferente|distint[ao])\b/.test(clause)) return 'other'
}

function comparison(text, catalog) {
  if (!/\b(?:recomiend\w+|compar[ae]\w*|conviene\w*|mejor|entre|versus|vs|o|diferencia\w*)\b/.test(text)) return
  const words = new Set(text.split(/[^a-z0-9-]+/))
  const possible = kindsIn(text, catalog)
  const matches = catalog.filter(item => {
    return (!possible.size || possible.has(item.kind)) && (words.has(modelName(item)) || words.has(normalize(item.sku)))
  })
  const [first, second] = matches
  if (matches.length === 2 && first.kind === second.kind) return matches.map(item => item.sku)
}

// «Sofá oliva» describe una pieza. «Estilo Oliva» selecciona un conjunto.
// Retirar el nombre del conjunto evita interpretar además una terminación.
const names = Object.entries(marketStyles).flatMap(([key,style]) =>
  [...new Set([key,style.title,...style.aliases].map(normalize))].map(alias=>({key,title:style.title,alias})))
  .sort((a,b)=>b.alias.length-a.alias.length)

export function styleMentions(text) {
  // Prioriza frases completas y evita cambiar la paleta por «sofá terracota».
  const found=[]
  const source=normalize(text)
  for (const {alias,key,title} of names) {
    const index=source.search(new RegExp('\\b'+alias.replace(/[ -]/g,'[ -]')+'\\b'))
    if (index===-1 || found.some(m=>index>=m.index && index<m.index+m.length)) continue
    const before=source.slice(0,index).split(/[,.;!?]|\b(?:pero|en cambio|mejor)\b/).at(-1)
    if (/\b(?:no quiero|no me gusta|no uses|sin|evita|descarta|quita|en vez de)\b[^,;]*$/.test(before)) continue
    const explicit=/\b(estilo|paleta|decoracion|ambiente|tema|conjunto|coleccion|combinacion|diseno)\b/.test(before)
      || !kindsIn(source,[]).size && /\b(?:compar\w*|versus|vs|entre|diferencia\w*|o)\b/.test(source)
    if (!explicit && kindsIn(source.slice(0,index),[]).size && /\b(?:uno|una|otro|otra|en|de|color)\s*$/.test(before)) continue
    if (!explicit && (kindsIn(before,[]).size || /\b(?:madera|muebles?|acabado|tono|color|luz|pared|tapiz|terminacion)\s*$/.test(before))) continue
    if (!explicit && ['natural','costa','tierra','oliva','arcilla'].includes(alias) &&
        !/^(?:(?:quiero|prefiero|me gusta|elijo|prueba|cambia a|vuelve a|mejor|hazlo|usa|elige|deja) (?:el )?)?$/.test(before.trimStart())) continue
    found.push({key,title,index,length:alias.length})
  }
  return found.sort((a,b)=>a.index-b.index)
}
function readStyle(text, market) {
  if (market) {
    const matches=styleMentions(text)
    if (matches.length!==1) return {text}
    const {key,title,index,length}=matches[0]
    return {text:text.slice(0,index)+text.slice(index+length),style:{key,title}}
  }
  const explicit = [...text.matchAll(/\b(?:estilo|conjunto|coleccion|combinacion)(?: de muebles)? ([a-z]+)\b/g)]
    .filter(match => !/\b(no|sin|evita|descarta)\b[^,.;!?]*$/.test(text.slice(0, match.index)))
  const match = explicit.at(-1)
    ?? text.match(/^(?:(?:quiero|prefiero|elijo|me gusta|prueba|cambia a|vuelve a) (?:el )?)?([a-z]+)(?=$|[,.!]| (?:sin|con|y|pero) )/)
  if (!match || explicit.length > 1 && /\b(?:o|vs|versus|compar[ae]\w*)\b/.test(text)) return { text }
  const style = Object.values(styles).find(item => normalize(item.title) === match[1])
  return style ? { text: text.replace(match[0], ''), style } : { text }
}

// Una duda o un pedido para dos personas no equivale a agregar un puesto.
function workIntent(segment) {
  const match = segment.match(/\b(?:teletrabaj\w*|home[ -]?office|escritorios?|oficina|trabaj(?:o|a|ar|e|an|en|are|ara) (?:en|desde) (?:mi |la |su )?casa|para trabajar|(?:puesto|rincon|espacio|lugar|zona|area|sector)s? (?:de|para) trabajo)\b/)
  if (!match) return
  const before = segment.slice(0, match.index)
  if (/\b(no (?:me )?(?:cambies|quites|saques|muevas|toques)|sin (?:tocar|cambiar))\b/.test(before)) return
  if (/\b(sin|quita|elimina|saca|retira|borra|descarta|dejo de|nunca|tampoco|no|cero|0)\b(?:\s+(?:el|la|un|una|mas|ya|ningun|poner|incluir|agregar|puesto|lugar|rincon|espacio|de|para|quiero|necesito|deseo|voy|vamos|va|a|pienso|suelo|me|hace|falta|tener|agregues|incluyas|uso|planeo|hacer|hare|haremos|hago|que|pongas))*\s*$/.test(before)
      || /\btrabajo en (?:la |una )?oficina\b/.test(segment)) return false
  if (/\b(segundo|[2-9]|\d{2,}|dos|tres|cuatro|cinco|varios) (?:escritorios?|puestos?(?: de trabajo)?|personas?)\b/.test(segment)) return 'capacity'
  if (/\b(quiza|quizas|puede que|tal vez|a lo mejor|posiblemente|podria|si (?:agrego|incluyo|pongo|trabaja|teletrabajo)|no se si|cuanto|cuesta|conviene|cabe|caben|duda|es necesario|vale la pena)\b/.test(segment)) return 'compare'
  return true
}

export function parse(text, {today, settings, catalog = [], market}) {
  const normalized = normalize(text.replace(/\b(\d{1,2}(?:[.,]\d+)?)(?:\s*MM|M)\b(?!²)/g, '$1 millones'))
  const request = readStyle(normalized.replace(/\s+/g, ' ').trim(), market)
  text = request.text
  const patch = {}
  const { budget, filters } = readValues(text, settings, catalog)
  if (budget !== undefined) patch.budget = budget
  for (const clause of text.split(/[,.;!?](?!\d)|\s+(?:y|pero)\s+|\s+(?=con (?:las )?llaves|(?:lo |la )?necesito|para (?:amoblar|arrendar|habilitar))/)) {
    const field = clause.includes('llave') ? 'keys' : 'deadline'
    const date = dateOf(clause, today, settings[field])
    if (date) patch[field] = date
  }

  const locks = new Set(settings.locks)
  const preferences = {}
  const compare = comparison(text, catalog)
  let work
  // En «libera el sofá y cámbialo» el verbo final conserva la categoría.
  if (market) text=text.replace(/\b(libera|desbloquea|puedes cambiar)\s+([^,.;!?]+?)\s+y\s+(?:cambial[oa]|reemplazal[oa]|sustituyel[oa])\b/g,
    '$1 $2, cambia $2')
  for (const segment of text.split(/[,.;!?](?!\d)|\s+(?:y|e|pero)\s+(?!(?:el|la|las|los)\s)/)) {
    if (work !== 'capacity') work = workIntent(segment) ?? work
    const keep = /\b(conserva|conservo|conservar|mantener|manten|mantengo|fija|bloquea|respeta|deja igual|no (?:me )?(?:cambies|toques|muevas|reemplaces|quites)|sin (?:tocar|cambiar|modificar)|me quedo con)\b/.test(segment)
    const unlock = /\b(desbloquea|libera|no conserves|puedes cambiar)\b/.test(segment)
    for (const item of kindsIn(segment, catalog)) {
      if (compare && catalog.some(p => p.kind === item && compare.includes(p.sku))) continue
      const target = item==='console' && /\b(televisor|tele|tv)\b/.test(segment) && !/\brack\b/.test(segment) &&
        catalog.some(p=>p.kind==='tv') ? 'tv' : item
      const choice = preference(segment, catalog, target)
      if (unlock) locks.delete(target)
      else if (choice?.sku && segment.includes('me quedo con') && settings.choices?.[target] !== choice.sku)
        preferences[target] = choice
      else if (keep) locks.add(target)
      else if (choice) preferences[target] = choice
    }
  }
  if (typeof work === 'boolean') patch.work = work
  else if (work) {
    delete preferences.desk
    delete preferences.office
  }
  if (String([...locks]) !== String(settings.locks)) patch.locks = [...locks]
  const economize = !compare && !Object.keys(preferences).length && /\b(ahorrar?|abarata|economiza|(?:gasta|gastar|pagar) menos|reduce el (?:costo|total))\b/.test(text)
  const optimize = !compare && (economize || /(?:manten|respet|mismo|sin (?:subir|pasar|exceder|aumentar|salir)|dentro de).{0,28}(presupuesto|tope|limite|lo acordado)/.test(text))
  const intent={patch, preferences, optimize, economize, filters, compare, work, style: request.style}
  if (market) intent.focus=Object.keys(preferences).at(-1) || Object.keys(filters).at(-1) || [...kindsIn(text,catalog)].at(-1)
  return intent
}
