import { day, esc, icon, money } from './ui.js'

export const clock=new Intl.DateTimeFormat('es-CL',{timeZone:'America/Santiago',timeStyle:'short',hour12:false})
export const calendarClock=new Intl.DateTimeFormat('es-CL',{timeZone:'America/Santiago',timeStyle:'medium',hour12:false})

export function impact(from,to) {
  const days=(Date.parse(from.date)-Date.parse(to.date))/86400000
  const cost=to.subtotal-from.subtotal
  return '<div class="delivery-gain">'+days+(days===1?' día':' días')+' antes <span>'+
    (cost?money(Math.abs(cost))+(cost>0?' más':' menos'):'Mismo precio')+'</span></div>'
}

export function delayReview(delay) {
  if(!delay)return ''
  const {days,deadline,from,to,delta,size,district,expiresAt}=delay
  const same=delay.original===delay.sku
  const expired=Date.now()>=Date.parse(expiresAt)
  return '<section class="delivery-result reply delay-review" aria-label="Plazo sin resolver">'+
    '<small>'+esc(district)+' · Plazo '+day(deadline)+' · '+clock.format(new Date(delay.checkedAt))+'</small>'+
    '<div class="delivery-dates"><div><span>Fuera de plazo</span><strong>'+days+(days===1?' día':' días')+
    ' tarde</strong><b>'+esc(from.name)+'</b>'+day(from.date)+' · '+money(from.subtotal)+'</div>'+
    '<div><span>Primera fecha disponible</span><strong>'+day(to.date)+'</strong><b>'+esc(to.name)+'</b>'+
    money(to.subtotal)+'</div></div>'+
    (same?'':'<p>'+esc(size)+(delta?' · '+money(Math.abs(delta))+(delta<0?' menos':' más'):'')+'</p>')+
    '<small>Envío por comuna '+money(to.cost)+'. Confirma el domicilio en Pedidos.</small>'+
    (expired?'<small>Lectura vencida. Vuelve a consultar.</small>':
    '<button type="button" data-action="later">Probar '+(same?'otro plazo':'alternativa')+' · '+day(to.date)+icon('arrow')+'</button>')+'</section>'
}

export function deliveryComparison(snapshot) {
  if(!snapshot)return ''
  const {from,to,deadline,district,checkedAt,expiresAt,note}=snapshot
  if(![from?.date,to?.date,deadline].every(v=>/^\d{4}-\d\d-\d\d$/.test(v) && Number.isFinite(Date.parse(v))) ||
     ![checkedAt,expiresAt].every(v=>typeof v==='string' && Number.isFinite(Date.parse(v))) ||
     ![from.cost,to.cost,from.subtotal,to.subtotal].every(Number.isSafeInteger))return ''
  const expired=Date.now()>=Date.parse(expiresAt)
  const part=(item,label)=>'<div><span>'+label+'</span><strong>'+day(item.date)+'</strong>'+
    '<b>'+esc(item.name)+'</b>'+money(item.subtotal)+
    (typeof item.calendarAt==='string' && Number.isFinite(Date.parse(item.calendarAt))?
      '<small>Lectura '+calendarClock.format(new Date(item.calendarAt))+'</small>':'')+
    (from.cost!==to.cost?'<small>Envío '+money(item.cost)+'</small>':'')+'</div>'
  return '<section class="delivery-result reply" aria-label="Comparación de despacho por comuna">'+
    '<small>'+esc(district)+' · Plazo '+day(deadline)+' · Consulta '+clock.format(new Date(checkedAt))+'</small>'+
    '<div class="delivery-dates">'+part(from,'Fuera de plazo')+part(to,'En plazo')+'</div>'+
    impact(from,to)+'<p>'+esc(note)+'</p>'+
    '<small>'+(from.cost===to.cost?'Envío '+money(to.cost)+' en ambos casos. ':'')+
    'Fecha por comuna. '+(expired?'Consulta vencida. Vuelve a verificar en Pedidos.':'Confirma el domicilio en Pedidos.')+'</small></section>'
}
