import regions from './regions.json' with { type:'json' }
import { today, validDate, dayAfter } from '../engine/calendar.js'

export const clean = text => String(text ?? '').normalize('NFD').replace(/\p{M}/gu,'')
  .toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()
export const regionOf = district => Object.keys(regions).find(key=>regions[key].includes(district))
const regionNames = {
  '01':'Tarapacá','02':'Antofagasta','03':'Atacama','04':'Coquimbo','05':'Valparaíso','06':'Higgins',
  '07':'Maule','08':'Biobío','09':'Araucanía','10':'Los Lagos','11':'Aysén','12':'Magallanes',
  '13':'Metropolitana','14':'Los Ríos','15':'Arica','16':'Ñuble',
}
export const regionName = district => regionNames[regionOf(district)]
const months='enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(' ')
const datePattern = /\b(\d{1,2})\s+(?:de\s+)?(ene(?:ro)?|feb(?:rero)?|mar(?:zo)?|abr(?:il)?|may(?:o)?|jun(?:io)?|jul(?:io)?|ago(?:sto)?|sep(?:tiembre)?|oct(?:ubre)?|nov(?:iembre)?|dic(?:iembre)?)(?:\s+(?:de\s+)?(20\d\d))?\b/i
export function calendarDate(text,now=today()){
  const words=clean(text)
  if (/\bpasado manana\b|\bentre\b|\bhoy y manana\b|\d\s*(?:al?|hasta)\s*\d/.test(words) ||
      /\d\s*[-–]\s*\d/.test(text)) return null
  const dates=[...words.matchAll(new RegExp(datePattern,'gi'))]
  const numeric=[...text.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(20\d\d)\b/g)]
  if(dates.length+numeric.length>1) return null
  if(!dates.length && !numeric.length) {
    if(/\bmanana\b/.test(words) && !/\b(?:la|de) manana\b/.test(words)) return dayAfter(now,1)
    if(/\bhoy\b/.test(words)) return now
    return null
  }
  const [,day,name,yearText]=dates[0] || numeric[0]
  const month=String(dates.length ? months.findIndex(m=>m.startsWith(name))+1 : name).padStart(2,'0')
  const year=yearText || (Number(now.slice(0,4)) + Number(month < now.slice(5,7)))
  const date=year+'-'+month+'-'+day.padStart(2,'0')
  return validDate(date) && date>=now && date<=dayAfter(now,180) ? date : null
}
export function amount(text) {
  const found=String(text).match(/\$\s*(?:\d{1,3}(?:\.\d{3})+|\d+)(?![\d.,])/g)
  if(found?.length!==1) return null
  const result=Number(found[0].replace(/\D/g,''))
  return Number.isSafeInteger(result) && result<1e10 ? result : null
}
// Solo una fila que incluya fecha y valor juntos representa una alternativa.
// No se combinan el precio de un día con la fecha o el turno de otro.
export function rosenSlots(body,district,now=today()) {
  const panel=body.split('Días y franjas horarias disponibles').at(1)?.split('*Esta tabla')[0]
  if(!panel || !clean(panel).startsWith('recibiras en '+clean(district)+' ')) return []
  const slots=[]
  for(const match of panel.matchAll(/^(\d{1,2} de [a-záéíóú]+)\s*\n(\$[\d.]+)\s*$/gim)) {
    const date=calendarDate(match[1],now),cost=amount(match[2])
    if(date && cost!==null) slots.push({date,cost})
  }
  return slots
}
export function sodimacSlot(body,district,now=today()) {
  const section=body.split(/En tienda\s+Env[ií]o\s+Retiro\s+/i).at(1)?.trim()
  if(!section || clean(section.split(',')[0])!==clean(district)) return null
  if (/No disponible para envío/i.test(section)) return {unavailable:true}
  const lines=section.split(/\n/).map(l=>l.trim()).filter(Boolean)
  const options=[]
  for(const [i,line] of lines.entries()){
    if(!/llega|recibe|entrega/i.test(line)) continue
    const date=calendarDate(line,now)
    const cost=amount(line) ?? amount(lines[i+1])
    if (date && cost!==null && !/desde|entre/i.test(line)) options.push({date,cost})
  }
  return options.length ? {options} : null
}
