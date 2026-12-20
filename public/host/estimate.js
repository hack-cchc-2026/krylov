import { budgetPlans } from './budget.js'

const money=n=>'$'+n.toLocaleString('es-CL')

// Ningún candidato intermedio se dibuja ni se guarda. La tienda vuelve a
// calcular medidas, cantidades, disponibilidad y subtotal para cada intento.
export async function estimateCatalog(patch,calculate) {
  const initial=await calculate(patch)
  const budget=initial.settings.budget
  if (initial.quote.feasible) return {draft:initial,patch}
  let lowest
  for (const choices of budgetPlans(initial,budget)) {
    if (!Object.keys(choices).length) continue
    const proposed={...patch,choices:{...patch.choices,...choices}}
    const candidate=await calculate(proposed)
    if (candidate.settings.budget!==budget ||
        Object.entries(choices).some(([kind,sku])=>candidate.settings.choices[kind]!==sku)) continue
    if (candidate.quote.feasible && candidate.quote.total<=budget)
      return {draft:candidate,patch:proposed}
    if (candidate.quote.total>budget && candidate.quote.total<initial.quote.total &&
        (!lowest || candidate.quote.total<lowest)) lowest=candidate.quote.total
  }
  return {draft:initial,patch,lowest}
}

export function estimateText({quote,settings},lowest) {
  const budget=settings.budget
  const pending=quote.lines.some(line=>line.status!=='listed')
  const label=pending?'Productos estimados':'Productos'
  if (!quote.feasible) {
    const extra=(lowest || quote.total)-budget
    if (extra>0) return 'Sin combinación confirmada por '+money(budget)+'. '+label+' en la prueba por '+money(lowest || quote.total)+'.'
    return 'No encontré una combinación compatible. Revisa los límites del plano.'
  }
  return label+' por '+money(quote.total)+' de '+money(budget)+'.'+(pending?' Precios por verificar.':'')
}
