import { normalize } from './local.js'
import { convertUF } from '../public/uf-value.js'
import { money } from './advice.js'

const clarify = {message:'Para fijar el tope de todos los productos, escribe «Presupuesto de 60 UF» o usa Preferencias → Calcular en UF.'}
const unavailable = {message:'No pude verificar la UF de hoy en el SII. Conservé el presupuesto. Puedes reintentar en Preferencias → Calcular en UF.'}

// Solo se convierte un presupuesto global explícito. Retirar las cifras de
// la frase evita que el lector de pesos interprete otra vez el monto en UF.
export async function ufRequest(text, today, readUF) {
  const source = normalize(text).replace(/(?<![a-z])(?:u\.?\s*fs?\.?|unidades? de fomento)(?![a-z])/g, ' UF ')
  if (!source.includes('UF')) return
  const request = source.replace(/\s+/g, ' ').replace(/\s+([,.;!?])/g, '$1').trim()
  const amount = request.match(/(?:\b(\d+(?:[.,]\d+)?) UF\b|\bUF (\d+(?:[.,]\d+)?)\b)/)
  const units = amount?.[1] ?? amount?.[2]
  const rest = amount ? request.replace(amount[0], '#') : request
  const rateOnly = !units && /^¿?(?:(?:(?:a|en) cuanto esta|cuanto vale|valor de|valor|cual es(?: el valor de)?) (?:la )?)?UF(?: (?:de )?hoy)?[?.!]*$/.test(request)
  const query = /\b(cuant[oa]s?|equivale[n]?|conversion|convierte|calcula)\b/.test(rest)
  if (!rateOnly) {
    if (!amount || /\d|UF|\$|[-+−] *#|\b(?:millones?|mil|ayer|manana|mensual|arriendo|dividendo|renta|despacho|envio|armado|por pieza|cada|reduce|aumenta|suma|agrega al presupuesto|menos|mas|no)\b/.test(rest)) return clarify
    const budget = /^(?:#|(?:tengo|cuento con|dispongo de|hasta|quiero gastar|puedo gastar|quiero invertir) (?:hasta )?#)(?:[.,!]|$| para (?:amoblar|equipar|habilitar|todo)| con | y | en total)/.test(rest)
      || /\b(?:presupuesto|tope|limite)(?: (?:total|general|maximo))?(?: de| en| es| es de| hasta| de hasta|:)? #|# de presupuesto/.test(rest)
    const restricted = /[?¿]|\bpara (?!(?:amoblar|equipar|habilitar|todo|(?:un|una|el|la|mi) (?:departamento|unidad|depto))\b)|# (?:por|en|x) (?!total\b)|\b(?:por|en) (?:un|una|el|la|mi) (?!departamento|unidad|depto)/.test(rest)
    if (!query && (!budget || restricted)) return clarify
  }

  let rate
  try {
    // Al SII solo se le pide la tabla anual pública, sin texto ni montos.
    rate = await readUF()
  } catch {
    return unavailable
  }
  if (rate?.date !== today || !Number.isSafeInteger(rate.cents) || rate.cents <= 0) return unavailable
  const label = new Intl.DateTimeFormat('es-CL', {timeZone:'UTC',day:'numeric',month:'short',year:'numeric'})
    .format(new Date(today + 'T12:00:00Z'))
  const sourceLabel = 'SII · ' + label
  if (rateOnly) return {message:'1 UF = $' + (rate.cents / 100).toLocaleString('es-CL',{minimumFractionDigits:2}) + ' · ' + sourceLabel}
  const budget = convertUF(units, rate.cents)
  if (!budget) return clarify
  const equivalent = units.replace('.', ',') + ' UF ≈ ' + money(budget) + ' CLP · ' + sourceLabel
  if (query) return {message:equivalent}
  return {budget, label:'Tope de ' + equivalent, text:rest.replace('#','').replace(/\bhoy\b/g, '')}
}
