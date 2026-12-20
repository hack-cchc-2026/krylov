import { categories, optionsFor, propose } from './alternatives.js'
import { productsText } from './product-detail.js'

const money=n=>'$'+n.toLocaleString('es-CL')
const label=kind=>categories[kind][0]
const change=(delta,estimated)=>{
  if (!Number.isSafeInteger(delta)) return ''
  if (!delta) return ' Mismo subtotal de productos.'
  return ' '+(delta<0?'Ahorras ':'Sube ')+money(Math.abs(delta))+' en productos'+(estimated?' según referencia.':'.')
}
const measurements=item=>[item.width,item.depth,item.height].every(n=>Number.isFinite(n)&&n>0)
  ? [item.width,item.depth,item.height].map(n=>n.toLocaleString('es-CL')).join(' por ')+' cm de ancho, fondo y alto.'
  : 'Medidas por confirmar.'

function describe(state,list,kind,{position,detail}) {
  if (detail==='inventory' || !kind && !position) {
    const inventory=state.quote.lines.filter(line=>Object.hasOwn(categories,line.kind))
      .map(line=>line.qty+' × '+label(line.kind))
    return 'Catálogo en el borrador. '+inventory.join(', ')+'.'
  }
  const line=state.quote.lines.find(entry=>entry.kind===kind)
  if (!line) return 'Esa categoría no está en la cotización de productos.'
  const current=state.catalog.find(item=>item.sku===line.sku)
  const options=optionsFor(state,list)
  const chosen=position?options[position-1]:current
  if (!chosen || !current) return 'Revisa las opciones de la lista actual.'
  const baseline=chosen.sku===current.sku?options.find(model=>model.initial):current
  const pending=chosen.status!=='listed'
  const diff=baseline && baseline.sku!==chosen.sku?
    change((chosen.price-baseline.price)*line.qty,pending || baseline.status!=='listed'):''
  const title=position?'Opción '+position+'. ':label(kind)+'. '
  if (detail==='measurements') return title+measurements(chosen)
  if (detail==='difference' && !diff) return 'Elige otra opción para comparar con la actual.'
  const price=!Number.isSafeInteger(chosen.price)?'Precio pendiente. ':line.qty>1?
    productsText({...line,subtotal:chosen.price*line.qty})+'. ':money(chosen.price)+' por unidad. '
  return title+price+(detail==='difference'?'':measurements(chosen))+diff+(pending?' Precio por verificar.':'')
}

// El índice se resuelve sobre una lista estable de esta visita. Solo la
// tienda fija el SKU, la factibilidad, las cantidades y el subtotal finales.
export async function catalogAction({name,args},host,assertCurrent,initialList) {
  const {read,preview,selection,showOptions,focusObject,camera}=host
  const {revision,state}=read()
  const visible=selection() ?? initialList
  const {kind:explicit,position,original,another,instance,zoom,recommend,...criteria}=args
  const kind=explicit ?? visible?.kind ?? (!position && !original ? camera?.().focus : undefined)
  const same=visible && visible.kind===kind ? visible : null
  if (name==='inspectScene') {
    if (args.detail==='availability') return [
      host.photoOnly?.()?'Puedes agregar un mueble desde una foto o el enlace de un producto sin modificar el pedido.':
      host.has('items')?'Piezas propias y externas disponibles.':'Sin piezas propias ni externas.',
      host.has('offers')?'Servicios y crédito disponibles.':'Sin servicios ni crédito.',
    ].join(' ')
    return describe(state,same,kind,args)
  }
  if (!kind) return 'Pide primero la lista o indica el mueble.'
  const frame=()=>focusObject?.(kind,zoom,instance)
  if (name==='focusObject') {
    if (!frame()) return 'No encontré una toma de esa pieza en el plano.'
    if (visible && !same) showOptions(null)
    return 'Enfoqué '+label(kind)+'.'
  }
  const filtered=Object.keys(criteria).length>0
  if (original && !same) return 'Abre la comparación que quieres restaurar.'
  if (position && visible && !same && !filtered) return 'El número no corresponde a la categoría abierta. Pide su lista.'
  const list=same && !filtered && name==='replaceObject' ? same : propose(state,kind,recommend?{sort:'recommended',...criteria}:criteria)
  if (list.reason) {
    if (visible) showOptions(null)
    return list.reason
  }
  const options=optionsFor(state,list)
  if (!options.length || position && !options[position-1]) return 'Pide primero la lista vigente y elige una posición disponible.'
  const matches=options.filter(option=>!option.returnOnly)
  const other=another && options.findIndex(model=>!model.selected && !model.returnOnly)+1
  if (another && !other) return 'No hay otro modelo compatible en esta lista.'
  const index=original ? list.skus.indexOf(list.original)+1 : other || position ||
    (criteria.sort && criteria.sort!=='recommended' || filtered && matches.length===1 ? 1 : undefined)
  if (name==='findProducts' || index===undefined) {
    showOptions(list)
    const count=matches.length
    const total=list.count ?? count
    let result=total===1?'Encontré un modelo compatible.':total+' opciones de '+label(kind)+'.'
    if (count<total) result='Encontré '+total+' modelos compatibles.'
    if (matches.some(item=>item.status!=='listed')) result+=matches.every(item=>item.status!=='listed')?
      ' Precios de referencia. La tienda aún no confirma el stock.':
      ' Los precios de referencia y su stock están por confirmar.'
    else result+=' Prueba por número.'
    if (recommend) {
      const model=matches[0]
      const width=model.width.toLocaleString('es-CL')
      result='Te recomiendo '+model.name+'. Sus '+width+' cm de ancho caben en el espacio previsto. '+
        money(model.price)+(model.status==='listed'?' por unidad.':' de referencia. Stock por confirmar.')+
        (model.selected?' Ya está en tu propuesta.':'')
    }
    return result+(frame()===false?' No pude encuadrar la pieza.':'')
  }
  const option=options[index-1]
  if (!option) return 'El modelo original ya no está disponible.'
  const compact=host.quickTrial?.()
  const {sku}=option
  let delta=0,line
  if (host.arrive) {
    showOptions(list,compact)
    frame()
    await host.arrive()
    assertCurrent(revision)
  }
  if (!option.selected) {
    const next=await preview({choices:{[kind]:sku}},revision,compact)
    assertCurrent(next.revision)
    if (!next.state.quote.feasible || next.state.settings.choices[kind]!==sku ||
        !optionsFor(next.state,list)[index-1]?.selected)
      return 'Revisa las opciones disponibles en el borrador.'
    delta=next.state.quote.total-state.quote.total
    line=next.state.quote.lines.find(row=>row.kind===kind)
    host.rememberTrial?.(kind,state,next.state)
  }
  showOptions(list,compact)
  const framed=host.arrive?camera?.().focus===kind:frame()
  if (host.batch && framed!==false) {
    const item=line || state.quote.lines.find(row=>row.kind===kind)
    const name=label(kind)
    return (item.qty>1?item.qty+' × '+name:name[0].toUpperCase()+name.slice(1))+' · '+money(item.subtotal)+
      (option.selected?' (sin cambio).':'.')
  }
  const pending=option.status!=='listed' || state.quote.lines.some(line=>line.kind===kind && line.status==='unknown')
  const difference=option.selected?' Ya estaba elegida.':line?.qty>1?' '+productsText(line,delta)+'.':change(delta,pending)
  if (criteria.sort && ['cheapest','expensive'].includes(criteria.sort)) {
    const rank=criteria.sort==='cheapest'?'menor':'mayor'
    return option.name+' · '+money(option.price)+'. Es el '+rank+' precio compatible.'+
      (option.selected?' Ya estaba en 3D.':change(delta,pending))+(pending?' Precio y stock por verificar.':'')
  }
  if (compact && line && framed!==false)
    return productsText(line,delta)+'.'+(pending?' Precio y stock por confirmar.':'')
  const result='Opción '+index+' en 3D.'+difference+(pending?' Precio por verificar.':'')
  return result+(framed===false?' No pude encuadrar la pieza.':'')
}
