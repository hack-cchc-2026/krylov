import { validCall } from './commands.js'

// El modelo propone operaciones. Sus dependencias, la vigencia del borrador
// y la elección efectiva se resuelven en la visita, en un solo turno.
const aliases={previewAlternative:'replaceObject',showAlternatives:'findProducts'}
const phases=[
  'previewDesign','placeOwnedItem','previewExternalItem','restoreItem',
  'findProducts','replaceObject','focusObject','setView','setLighting','inspectScene','readQuote','simulateCredit',
]

export function planTurn(calls) {
  if (!Array.isArray(calls) || !calls.length || calls.length>5 || !calls.every(validCall)) return
  const products=calls.filter(({name})=>['findProducts','replaceObject','showAlternatives','previewAlternative','focusObject'].includes(name))
  // Una posición sin categoría depende de su búsqueda. Las acciones sobre
  // piezas distintas son pasos sucesivos, cada uno sobre el borrador anterior.
  const kinds=new Set(products.map(c=>c.args.kind).filter(Boolean))
  const independent=calls.length>1 && products.length<=1 && products.every(c=>c.args.kind && !c.args.position) &&
    calls.every(c=>products.includes(c) || c.name==='setLighting' || c.name==='previewDesign' && c.args.budgetClp)
  if (kinds.size>1 || independent) {
    if (products.some(c=>!c.args.kind) || products.some(c=>c.args.position && c.name==='replaceObject' &&
      products.some(d=>d.name==='findProducts') && !products.some(d=>d.name==='findProducts' && d.args.kind===c.args.kind))) return
    const steps=[],seen=new Set()
    for (let i=0;i<calls.length;) {
      const first=calls[i],kind=products.includes(first) && first.args.kind
      const key=kind || first.name
      if (seen.has(key)) return
      seen.add(key)
      let end=i+1
      while (kind && products.includes(calls[end]) && calls[end].args.kind===kind) end++
      const group=calls.slice(i,end)
      if (kind && group.every(c=>c.name==='focusObject') && products.some(c=>c.name==='findProducts')) return
      const step=planTurn(group)
      if (!step) return
      steps.push(...step)
      i=end
    }
    return steps
  }
  const actions=new Map()
  for (const {name,args} of calls) {
    const key=aliases[name] ?? name
    if (actions.has(key)) return
    if (key==='previewDesign' && !Object.keys(args).length && calls.length>1) continue
    actions.set(key,{...args})
  }
  const search=actions.get('findProducts')
  const replace=actions.get('replaceObject')
  if (search && replace) {
    // Al combinar una búsqueda y una elección, el número siempre se aplica
    // a esa misma búsqueda. Un conflicto requiere aclaración.
    if (Object.keys(search).some(k=>k in replace && replace[k]!==search[k])) return
    const combined={...search,...replace}
    if (!validCall({name:'replaceObject',args:combined})) return
    actions.set('replaceObject',combined)
    actions.delete('findProducts')
  }
  const product=actions.get('replaceObject') ?? search
  if (product) {
    const focus=actions.get('focusObject')
    if (focus?.kind && product.kind && focus.kind!==product.kind) return
    if (!product.kind && focus?.kind) product.kind=focus.kind
    // Una sola toma sobre el objeto evita que el salto a la habitación
    // sustituya su encuadre. Conservar el zoom y el ejemplar solicitados.
    if (focus?.instance) product.instance=focus.instance
    const zoom=focus?.zoom ?? actions.get('setView')?.zoom
    if (zoom) product.zoom=zoom
    actions.delete('focusObject')
    actions.delete('setView')
  } else if (actions.has('focusObject')) {
    const focus=actions.get('focusObject')
    focus.zoom??=actions.get('setView')?.zoom
    actions.delete('setView')
  }
  return phases.filter(name=>actions.has(name)).map(name=>({name,args:actions.get(name)}))
}
