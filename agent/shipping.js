import { dayAfter } from '../engine/calendar.js'
import { normalize } from './local.js'

const clp=value=>'$'+value.toLocaleString('es-CL')
const date=value=>new Intl.DateTimeFormat('es-CL',{timeZone:'UTC',day:'numeric',month:'short'})
  .format(new Date(value+'T12:00:00Z')).replaceAll('.','')

export function requestsShipping(text) {
  const value=normalize(text)
  if(/no (consultes|revises|busques)|sin (consultar|revisar|buscar)/.test(value))return false
  return /\b(?:llegan?|llegue[n]?|llegaria[n]?|despach[a-z]*|retras[a-z]*|a tiempo|fuera de plazo|sin stock|envio|demora|atras[a-z]*|fecha de entrega)\b/.test(value)
}

export async function shippingAdvice(text,local,focus,preview,inspect) {
  // La fecha que el comprador pide es un límite, jamás una promesa del modelo.
  const patch={...local.patch}
  if(local.style) patch.style=local.style.key
  if(patch.deadline && /\bantes del?\b/.test(normalize(text))) patch.deadline=dayAfter(patch.deadline,-1)
  const draft=preview(patch)
  const kind=draft.quote.lines.some(l=>l.kind===focus)?focus:undefined
  const report=await inspect(draft,kind)
  const info=report.rows
  const problems=info.filter(r=>!['unknown','onTime'].includes(r.status))
  const name=sku=>draft.catalog.find(i=>i.sku===sku)
  const first=problems[0] || info.find(row=>row.date) || info[0]
  const notes=[]
  if(first){
    const description={late:'fuera del plazo',early:'antes de las llaves',conflict:'la tienda informa dos resultados distintos',
      unknown:'sin fecha publicada',stock:'faltan unidades',price:'cambió el precio',coverage:'sin despacho',onTime:'dentro del plazo'}
    notes.push(name(first.sku).name+' · '+(first.date?date(first.date)+' · '+clp(first.cost)+' de envío · ':'')+description[first.status]+'.')
  }
  const hints=Object.entries(report.changes)
  // Una pregunta informativa conserva el borrador. El cliente pide el
  // cambio con un verbo explícito y aún tiene que aplicar la propuesta.
  const apply=/\b(busca(?:me)?|reemplaza|sustituye|cambia|cambial[oa]|propon(?:me)?|ajusta|resuelve|adelanta)\b/.test(normalize(text)) &&
    !/\b(no (?:me )?(?:cambies|sustituyas|reemplaces)|sin cambiar|solo (?:quiero )?(?:saber|consultar))\b/.test(normalize(text))
  const offer=({sku,date,subtotal,cost,calendarAt})=>({name:name(sku).name,date,subtotal,cost,calendarAt})
  let comparison,delay
  for(const [key,sku] of hints){
    const row=info.find(row=>row.kind===key)
    const chosen=row.options.find(o=>o.sku===sku)
    const item=name(sku)
    const original=name(row.sku)
    const difference=item.depth-original.depth
    const size=item.width+' × '+item.depth+' cm'+
      (key==='bed' && difference?' ('+Math.abs(difference)+' cm más '+(difference<0?'corta':'larga')+')':'')
    // Solo comparamos dos fechas de la misma consulta y con idéntica cobertura.
    if(info.length===1 && row.status==='late' && chosen.status==='onTime' &&
       row.scope==='district' && chosen.scope==='district'){
      comparison={from:offer(row),to:offer(chosen),deadline:draft.settings.deadline,
        district:draft.settings.district,expiresAt:report.expiresAt,checkedAt:report.checkedAt,
        note:(apply?'En tu borrador':'Alternativa')+' · '+size}
    }
    notes.push((apply?'En el borrador':'Alternativa')+' · '+item.name+' de '+size+
      ' · '+date(chosen.date)+' · '+clp(chosen.subtotal)+' + '+clp(chosen.cost)+' de despacho.')
  }
  if(apply && hints.length) {
    patch.choices=report.changes
    notes.push('Productos '+clp(preview(patch).quote.total)+'.')
  }
  if(first?.locked && problems.length) notes.push('La pieza está protegida. Libérala para buscar reemplazo.')
  else if(problems.length>hints.length){
    // Al agotarse los cupos, una fecha tardía nunca se convierte en una
    // sustitución automática. Solo el comprador puede explorar otro plazo.
    const other=first.options.filter(o=>o.status==='late' && o.scope===first.scope &&
      (o.date<first.date || o.date===first.date && o.subtotal+o.cost<first.subtotal+first.cost))
      .sort((a,b)=>a.date.localeCompare(b.date) || (a.subtotal+a.cost)-(b.subtotal+b.cost))[0]
    if(info.length===1 && first.status==='late' && first.scope==='district' && apply && !hints.length){
      const deadline=draft.settings.deadline
      const best=other || first
      const days=(Date.parse(best.date)-Date.parse(deadline))/86400000
      const delta=best.subtotal-first.subtotal
      const item=name(best.sku)
      const difference=item.depth-name(first.sku).depth
      const size=item.width+' × '+item.depth+' cm'+(first.kind==='bed' && difference?
        ' ('+Math.abs(difference)+' cm más '+(difference<0?'corta':'larga')+')':'')
      delay={district:draft.settings.district,deadline,days,checkedAt:report.checkedAt,expiresAt:report.expiresAt,
        from:offer(first),to:offer(best),kind:first.kind,original:first.sku,sku:best.sku,
        size,delta,version:draft.version}
      notes.push('Sin reemplazo a tiempo. Primer despacho publicado el '+date(best.date)+
        ', '+days+(days===1?' día':' días')+' tarde. Se mantiene tu plazo.')
      if(other)notes.push(item.name+' · '+size+' · '+clp(best.subtotal)+' + '+clp(best.cost)+' de despacho.')
    }
    else if(other && other.date<first.date) notes.push(name(other.sku).name+' adelanta la entrega al '+date(other.date)+', todavía fuera del plazo.')
    else notes.push('Hay piezas sin reemplazo con fecha compatible.')
  }
  if(!kind && info.some(r=>r.status==='unknown')) notes.push(info.filter(r=>r.status==='unknown').length+' referencias sin fecha.')
  notes.push('Consulta por comuna en '+draft.settings.district+'. Verifica el domicilio en Pedidos.')
  return {mode:'local',message:notes.join(' '),patch,focus:hints[0]?.[0] || first?.kind,logistics:true,comparison,delay}
}
