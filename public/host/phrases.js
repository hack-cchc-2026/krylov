import {categories} from './alternatives.js'

// Normalizar los importes solo cuando se pide un presupuesto. Un número
// largo sin ese contexto sigue protegido por el filtro de datos personales.
export function budgetCommand(words) {
  const match=words.match(/^(?:(?:ajusta\w*|baja\w*|sube\w*|deja\w*|fija\w*|pon\w*|cambia\w*|establece\w*|quiero|tengo) )?(?:(?:un|mi|el) )?(?:presupuesto|tope|limite)(?: de productos)?(?: a| en| de| hasta| por)? (.+?)(?: pesos| clp)?( con servicios)?[.,]?$/)
  if (!match) return
  // El reconocimiento puede mezclar texto y cifras en el mismo importe.
  const parts=match[1].match(/^(?:(un|\d+(?:[.,]\d{1,2})?) millon(?:es)?(?: |$))?(?:(\d{1,3}(?:[., ]\d{3})+|\d+)(?: (mil|lucas?))?)?$/)
  if (!parts) return
  const millions=parts[1]==='un'?1:Number(parts[1]?.replace(',','.') || 0)
  const rest=Number(parts[2]?.replace(/[., ]/g,'') || 0)*(parts[3]?1000:1)
  if (millions && rest>=1e6) return
  const amount=Math.round(millions*1e6)+rest
  if (Number.isSafeInteger(amount) && amount>0 && amount<1e10)
    return {name:'previewDesign',args:{[match[2]?'totalClp':'budgetClp']:amount}}
}

export function solarCommand(source) {
  const clean=source.replace(/[.,!?¿¡]/g,'').trim()
  if (/^(?:(?:pon\w*|muestra\w*|ver|quiero ver|cambia\w*|ajusta\w*|simula\w*|lleva\w*) )?(?:la luz )?(?:a |de |del )?(?:el |la |al )?(?:atardecer|puesta (?:de|del) sol|ocaso)$/.test(clean)) return {lighting:'sunset'}
  const match=clean.match(/^(?:(?:pon\w*|muestra\w*|ver|cambia\w*|ajusta\w*|simula\w*|lleva\w*) )?(?:la (?:luz|hora) )?(?:a |para )?(?:las? )?(\d{1,2})(?:\s*:\s*(\d{2})| (?:y )?(media|cuarto|\d{2}))?(?: horas?| hrs?)?(?: (am|pm|de la tarde|de la manana|de la noche))?$/)
  if (!match || !/(?::|\b(?:las|hora|horas|hrs?|am|pm|tarde|noche|manana)\b)/.test(clean)) return
  const [,h,m,extra,period]=match
  const hour=Number(h)
  const minutes=Number(m ?? ({media:30,cuarto:15})[extra] ?? extra ?? 0)
  if (hour>23 || minutes>59 || period && (hour<1 || hour>12)) return
  const local=period ? hour%12+(/pm|tarde|noche/.test(period)?12:0) : hour
  return {lighting:'time',minute:local*60+minutes}
}

// Permitir una inserción, omisión o errata en un adjetivo de precio.
// No se aplica a nombres, importes, negaciones ni posiciones.
function similar(word,base) {
  if (word===base) return true
  if (base.length<5 || Math.abs(word.length-base.length)>1) return false
  let i=0
  while (word[i]===base[i]) i++
  return word.slice(i+Number(word.length>=base.length))===base.slice(i+Number(word.length<=base.length))
}

export function productRequests(words) {
  if (/\b(?:no|sin|si|pero|excepto|presupuesto|conserva|propia|enlace|foto|despacho|hasta)\b/.test(words)) return
  const parts=words.replace(/[.,]$/,'').split(/\s*(?:,?\s+y\s+|\s+luego\s+|\s+despues\s+|,\s*)/).filter(Boolean)
  let verb
  const calls=[]
  for (let part of parts) {
    part=part.replace(/^(?:(?:despues|luego|primero|tambien|ahora|por favor) )+/,'').trim()
    const key=Object.keys(categories).find(key=>categories[key][2].test(part))
    const kind=key || (/\bmesas?\b/.test(part)?'coffee':undefined)
    const rest=part.replace(key?categories[key][2]:/\bmesas?\b/,'').replace(/\s+/g,' ').trim()
    const tokens=rest.split(' ').filter(token=>token && !/^(?:un[ao]?s?|las?|los?|el|que|me|hay|del|catalogo)$/.test(token))
    if (/^(?:pon(?:me)?|prueba(?:me)?|cambia(?:me)?|elige|usa|coloca|selecciona|recomienda(?:me)?|recomiendas|muestra(?:me)?|ver|ve[ar]|quiero|busca(?:me)?)$/.test(tokens[0]))
      verb=tokens.shift()
    if (verb==='quiero' && tokens[0]==='ver') tokens.shift()
    if (!verb) return
    let sort
    if (tokens.length===2 && tokens[0]==='mas') {
      const word=tokens[1].replace(/[oa]s?$/,'')
      if (similar(word,'barat') || similar(word,'economic')) sort='cheapest'
      else if (word==='car' || word==='costos') sort='expensive'
      else return
    } else if (tokens.length) return
    if (!kind && !sort) return
    const args=kind?{kind}:{}
    if (sort) args.sort=sort
    if (verb.startsWith('recomiend')) calls.push({name:'findProducts',args:{...args,recommend:true}})
    else if (sort) calls.push({name:/^(?:ver|busca|muestra|quiero)/.test(verb)?'findProducts':'replaceObject',args})
    else if (/^(?:ver|ve[ar]|quiero|muestra)/.test(verb)) calls.push({name:'showAlternatives',args})
    else return
  }
  return calls.length && calls.length<=5 ? calls : undefined
}
