// Promoción, relación comercial y crédito hipotético de una oferta. Funciones puras:
// no leen disco, red ni reloj (la fecha se inyecta). Ninguna emite pedidos.
//
// La relación comercial es una hipótesis de trabajo: el proveedor factura al comprador
// y la inmobiliaria recibe una comisión por venta completada. Lo cobrado de verdad se
// registra a mano en `collectedUf` y nunca se mezcla con la contribución proyectada.
import {validDate} from '../engine/calendar.js'

// Nombres para los motivos pendientes que lee el comprador (el `kind` crudo no se muestra).
export const kindNames={sofa:'sofá',bed:'cama',night:'veladores',rug:'alfombra',chair:'sillas',dining:'mesa de comedor',coffee:'mesa de centro',
  console:'rack',washer:'lavadora',fridge:'refrigerador',tv:'televisor',desk:'escritorio',office:'silla de escritorio'}
const list=new Intl.ListFormat('es-CL',{type:'conjunction'})
const describe=kinds=>list.format(kinds.map(k=>Object.hasOwn(kindNames,k)?kindNames[k]:String(k)))

const round2=n=>Math.round(n*100)/100
const round4=n=>Math.round(n*10000)/10000
const positive=n=>typeof n==='number' && Number.isFinite(n) && n>0
const kindsOf=quote=>new Set([
  ...quote.lines.map(l=>l.kind),
  ...(quote.external ?? []).map(l=>l.kind)
])

// La referencia solo permite hablar de ahorro si trae evidencia y cubre las mismas piezas
// y servicios que la oferta. Sin eso no se inventa una cifra: `savings` es null con su motivo.
export function comparePromotion({quote,reference,terms={}}) {
  const none=reason=>({savings:null,savingsUf:null,referenceUf:null,reason})
  if(!reference)return none('Sin evidencia: no hay una referencia comparable.')
  const evidence=reference.evidence
  if(!evidence || typeof evidence.source!=='string' || !evidence.source.trim() || !validDate(evidence.date) ||
    !Array.isArray(evidence.items) || !evidence.items.length || !Array.isArray(evidence.services))
    return none('Sin evidencia: la referencia necesita fuente, fecha, piezas y servicios.')
  if(!positive(quote.ufClp))return none('Falta el valor de la UF para comparar.')
  const referenceClp=positive(reference.totalClp)?reference.totalClp:positive(reference.totalUf)?reference.totalUf*quote.ufClp:null
  if(referenceClp===null)return none('La referencia no indica su total.')
  // Equivalencia de piezas: la referencia debe cubrir exactamente lo que la oferta compra.
  const bought=kindsOf(quote)
  const covered=new Set(evidence.items.map(i=>typeof i==='string'?i:i?.kind))
  const missing=[...bought].filter(k=>!covered.has(k))
  const extra=[...covered].filter(k=>!bought.has(k))
  if(missing.length || extra.length)
    return none('La referencia no equivale a la oferta.'+
      (missing.length?' Solo la oferta incluye '+describe(missing)+'.':'')+
      (extra.length?' Solo la referencia incluye '+describe(extra)+'.':''))
  if(quote.servicesClp+quote.externalClp>0 && !evidence.services.length)
    return none('La referencia no indica qué servicios incluye.')
  if(quote.totalClp===null)return none('Sin total confirmado: faltan costos o confirmaciones de la oferta.')
  const savingsUf=round2((referenceClp-quote.totalClp)/quote.ufClp)
  return {savings:savingsUf>0?savingsUf:0,savingsUf,referenceUf:round2(referenceClp/quote.ufClp),
    reason:savingsUf>0?'':'La oferta no es más barata que la referencia.',evidence:{source:evidence.source,date:evidence.date}}
}

// Comisión por venta completada (en UF fijas o como porcentaje del total) menos el costo variable.
export function relationship({quote,terms={}}) {
  const total=quote.totalUf
  const commissionUf=positive(terms.commissionUf)?terms.commissionUf
    :positive(terms.commissionPercent) && total!==null?round2(total*terms.commissionPercent/100):null
  const variableCostUf=typeof terms.variableCostUf==='number' && terms.variableCostUf>=0?terms.variableCostUf:null
  const projectedContributionUf=commissionUf!==null && variableCostUf!==null?round2(commissionUf-variableCostUf):null
  return {
    billing:'El proveedor factura al comprador',
    commissionUf,variableCostUf,projectedContributionUf,
    // Lo cobrado es otro dato: parte en cero y lo registra una persona.
    collectedUf:typeof terms.collectedUf==='number' && terms.collectedUf>=0?terms.collectedUf:0
  }
}

// Una oferta solo puede llegar al comprador o a una orden si cumple todas las condiciones.
export function gate({quote,terms={},today}) {
  const missing=[]
  const add=(code,label)=>missing.push({code,label})
  if(quote.pending.some(p=>['delivery','assembly'].includes(p.kind) && p.id.startsWith('seller:')))
    add('seller-costs','Faltan los costos de despacho y armado de algún vendedor.')
  if(!terms.agreement?.id || !validDate(terms.agreement?.fecha))add('agreement','Falta el convenio con su fecha.')
  if(quote.unverified>0)add('availability','La disponibilidad de las piezas no está verificada.')
  if(quote.lines.some(l=>l.status==='sold' || l.status==='excluded'))add('stock','Hay piezas sin stock o excluidas.')
  if(quote.pending.some(p=>p.kind==='external' || p.id.startsWith('external:')))add('external','Hay piezas externas sin confirmar o sin costo de despacho.')
  if(!validDate(terms.validUntil) || !validDate(today) || terms.validUntil<today)add('validity','La vigencia de la oferta venció o no está definida.')
  const {projectedContributionUf}=relationship({quote,terms})
  if(!positive(terms.minMarginUf) || projectedContributionUf===null || projectedContributionUf<terms.minMarginUf)
    add('margin','El margen mínimo no está definido o la contribución proyectada no lo alcanza.')
  return {allowed:!missing.length,missing}
}

// Crédito hipotético con amortización francesa sobre el monto adicional. Sin seguros
// ni gastos, y sujeto a evaluación del banco.
export function simulateCredit({extraUf,rateAnnual=0.045,months=300}={}) {
  if(!positive(extraUf) || extraUf>1e5)throw Object.assign(new Error('Indica un monto adicional positivo en UF.'),{status:400})
  if(!(rateAnnual>=0 && rateAnnual<=1) || !Number.isInteger(months) || months<1 || months>600)
    throw Object.assign(new Error('Revisa la tasa (0 a 100 %) y las cuotas (1 a 600).'),{status:400})
  const r=rateAnnual/12
  const monthly=r===0?extraUf/months:extraUf*r/(1-(1+r)**-months)
  return {
    monthlyDeltaUf:round4(monthly),
    totalDeltaUf:round4(monthly*months),
    assumptions:{rateAnnual,months,insurance:false,fees:false,note:'Hipotético, sujeto a evaluación del banco'}
  }
}

// Categorías de la Res. Ex. SII N.º 53 del 25-05-2021 para el destino habitacional:
// el inmueble debe contar con muebles suficientes para pernoctar y alimentarse. Es una
// referencia informativa para ordenar la evidencia; no certifica ni califica nada.
const categories=[
  {id:'sleep',title:'Pernoctar',need:'Una o más camas',kinds:['bed','night']},
  {id:'eat',title:'Alimentarse',need:'Mesa de comedor, sillas y refrigerador (más vajilla y horno o cocina)',kinds:['dining','chair','fridge']},
  {id:'office',title:'Oficina (destino oficina)',need:'Escritorio, silla, archivo, mesa de reuniones y apoyo para computador',kinds:['desk','office']}
]
export const multifamilyNote='Referencia informativa; no califica tributariamente el arriendo.'

export function multifamilySheet(quote,items=[]) {
  const names=new Map(items.map(i=>[i.sku,i]))
  const bought=[
    ...quote.lines.map(l=>({kind:l.kind,sku:l.sku,qty:l.qty,provider:names.get(l.sku)?.seller ?? names.get(l.sku)?.supplier ?? null,
      name:names.get(l.sku)?.name ?? null,state:l.status,origin:'catálogo'})),
    ...(quote.external ?? []).map(l=>({kind:l.kind,sku:null,qty:l.qty,provider:'Externo',name:null,
      state:l.status==='confirmed'?'confirmado':'por confirmar',origin:'externa'})),
    ...(quote.direct ?? []).map(l=>({kind:l.kind,sku:null,qty:l.qty,provider:'Comprador',name:null,
      state:l.status==='confirmed'?'confirmado':'por confirmar',origin:'directa'}))
  ]
  const placed=new Set()
  const groups=categories.map(c=>{
    const rows=bought.filter(b=>c.kinds.includes(b.kind))
    rows.forEach(r=>placed.add(r))
    return {id:c.id,title:c.title,need:c.need,items:rows,
      evidence:rows.length?'Con evidencia en esta propuesta':'Sin evidencia en esta propuesta'}
  })
  const other=bought.filter(b=>!placed.has(b))
  if(other.length)groups.push({id:'other',title:'Otro equipamiento',need:'No figura entre las categorías de la resolución',
    items:other,evidence:'Con evidencia en esta propuesta'})
  return {source:'Res. Ex. SII N.º 53 del 25-05-2021',note:multifamilyNote,certifies:false,groups}
}
