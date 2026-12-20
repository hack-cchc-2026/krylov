// El índice sirve para buscar. Cada recomendación a domicilio necesita una
// segunda lectura del producto y del calendario del vendedor en su carrito.
import {products, expanded, guestUnits, stores} from './shops.js'
import {evaluate,assess} from './quote.js'
import {marketStyles} from '../public/styles.js'
import {validDate} from '../engine/calendar.js'

const names={sofa:'Sofá',bed:'Cama',night:'Velador',dining:'Mesa de comedor',coffee:'Mesa de centro',
  chair:'Silla de comedor',rug:'Alfombra',desk:'Escritorio',office:'Silla de escritorio',console:'Rack',
  fridge:'Refrigerador',washer:'Lavadora',tv:'Televisor'}
const extras={'15548':'Espejo','1918671852':'Silla de escritorio','6197':'Silla plegable','38058':'Set de terraza'}
const normalize=s=>s.normalize('NFD').replace(/\p{Mark}/gu,'').toLowerCase().trim()
const category=p=>names[p.kind] || p.category || extras[p.sku] || 'Complemento'
export const family=p=>p.kind==='extra'?'extra-'+normalize(category(p)).replace(/\W+/g,'-'):p.kind
const byFamily=new Map(products.map(p=>[family(p),category(p)]))
const byId=new Map(expanded.filter(p=>p.kind!=='extra').map(p=>[p.sku,p]))
const prices=new Map()
export function confirmDiscovery(sku,price,checkedAt) {
  if(byId.has(sku) && Number.isSafeInteger(price) && price>0 && Date.parse(checkedAt)<=Date.now())
    prices.set(sku,{price,checkedAt})
}
// La sesión solo incorpora la ficha que el comprador decide probar. Nunca
// se dispara una consulta de cientos de productos al entrar en el visor.
export function discoveryRecord(sku){
  const item=byId.get(sku)
  if(!item)return null
  const info=prices.get(sku)
  const fresh=info && Date.now()-Date.parse(info.checkedAt)<900000
  const {evidence,...product}=item
  return {...product,guestDelivery:true,seller:item.seller || item.supplier,availability:fresh?'listed':'unknown',
    ...(fresh?info:{})}
}
const requireValid=(ok,msg='Revisa los filtros de búsqueda.')=>{
  if(!ok)throw Object.assign(new Error(msg),{status:400})
}
function filters(state,input){
  requireValid(input && typeof input==='object' && !Array.isArray(input))
  const {group='fridge',supplier='',style='',text='',sort='match',deadline=state.settings.deadline}=input
  requireValid(byFamily.has(group) && (typeof supplier==='string' && (supplier==='' || Object.hasOwn(stores,supplier))) &&
    (typeof style==='string' && (style==='' || Object.hasOwn(marketStyles,style))) && ['match','date','price'].includes(sort))
  requireValid(typeof text==='string' && text.length<=80)
  requireValid(typeof deadline==='string' && validDate(deadline) && deadline>=state.settings.keys && deadline<=state.settings.deadline,
    'Elige una fecha entre la entrega de llaves y el plazo de la propuesta.')
  const query={group,supplier,style,text:text.trim(),sort,deadline}
  for(const key of ['width','depth','height','cap','page']){
    const n=input[key]??0
    requireValid(typeof n==='number' && Number.isFinite(n) && n>=0 && (key==='cap'?Number.isSafeInteger(n) && n<1e10:
      key==='page'?Number.isInteger(n) && n<=products.length:n<=2000))
    query[key]=n
  }
  return query
}
export const batch=6
export function discover(state,input={}){
  const query=filters(state,input)
  const {settings,quote}=state
  const line=quote.lines.find(l=>l.kind===query.group)
  const extra=query.group.startsWith('extra-')
  const locked=!extra && settings.locks.includes(query.group)
  const active=extra || !!line && !locked
  const style=query.style || settings.style
  const parts=normalize(query.text).split(/\s+/).filter(Boolean)
  const candidates=[]
  const counts={size:0,price:0,style:0,excluded:0}
  const existing=new Map(state.catalog.map(p=>[p.sku,p]))
  for(const raw of products){
    if(!active || family(raw)!==query.group || query.supplier && raw.supplier!==query.supplier)continue
    const item=existing.get(raw.sku) || discoveryRecord(raw.sku) || raw
    const description=normalize([item.supplier,item.name,item.finish,item.reference,item.sku].join(' '))
    if(!parts.every(part=>description.includes(part)))continue
    if(item.status==='excluded' || state.excluded?.includes(item.sku)){counts.excluded++;continue}
    if(['width','height','depth'].some(axis=>query[axis] && !(item[axis]>0 && item[axis]<=query[axis]))){counts.size++;continue}
    const qty=line?.qty ?? guestUnits(item),subtotal=item.price*qty
    const total=extra?null:quote.total-line.subtotal+subtotal
    if(query.cap && subtotal>query.cap || !extra && total>settings.budget){counts.price++;continue}
    const match=assess([{...item,styles:raw.styles || []}],{...settings,style},state.today)[0]
    const compatible=!!raw.styles?.length && match.matches
    if(query.style && !compatible){counts.style++;continue}
    const inProposal=line?.sku===item.sku
    if(!extra){
      // Comprobación geométrica completa, incluido el rack, los cruces y el
      // plano cargado. La disponibilidad se comprueba después con la tienda.
      const trial={...settings,choices:{...settings.choices,[item.kind]:item.sku}}
      const catalog=state.catalog.filter(p=>p.sku!==item.sku).concat({...match,status:'listed'})
      const fixed=state.unit?.geometry && {placements:state.basePlacements ?? state.placements,
        missing:state.missing ?? [],kitchen:state.kitchen}
      if(!evaluate(trial,catalog,state.unit?.geometry,true,fixed).feasible){counts.size++;continue}
    }
    const {name,sku,kind,price,width,height,depth,image,finish,url,supplier,seller,checkedAt}=item
    candidates.push({name,sku,kind,price,width,height,depth,image,finish,url,supplier,seller:seller || supplier,
      checkedAt,qty,subtotal,compatible,inProposal,canCompare:!inProposal && !extra,total,
      rank:compatible?match.styleRank:5,local:match.local.level})
  }
  candidates.sort((a,b)=>(query.sort==='price'?a.price*a.qty-b.price*b.qty:0) ||
    a.rank-b.rank || (settings.priority==='near'?a.local-b.local:0) || a.price*a.qty-b.price*b.qty ||
    a.local-b.local || a.sku.localeCompare(b.sku))
  const itemCount=candidates.length
  const groups=[...byFamily].map(([id,title])=>({id,title,extra:id.startsWith('extra-')}))
    .sort((a,b)=>a.title.localeCompare(b.title,'es'))
  const suppliers=Object.keys(stores).sort()
  for(const group of groups)group.stores=[...new Set(products.filter(p=>family(p)===group.id).map(p=>p.supplier))]
  const pages=Math.ceil(itemCount/batch)
  const start=query.page*batch
  return {groups,suppliers,counts,query,style:marketStyles[style].title,locked,active,extra,pages,itemCount,
    total:products.length,storeCount:Object.keys(stores).length,items:candidates.slice(start,start+batch)}
}

// Solo se destaca un modelo que efectivamente se pueda despachar. El tope de
// la pieza incluye su envío, el presupuesto general sigue siendo de productos.
export function rankDelivery(rows,items,query){
  const productsById=new Map(items.map(p=>[p.sku,p]))
  const eligible=[]
  for(const row of rows){
    const item=productsById.get(row.sku)
    if(!item || !row.addressMatched || row.scope!=='address' || row.stock!=='destination' ||
        row.status!=='onTime' || row.date>query.deadline || !(Date.parse(row.expiresAt)>Date.now()) ||
        row.qty!==item.qty || row.subtotal!==item.price*item.qty || !Number.isSafeInteger(row.cost) ||
        row.cost<0 || row.delivered!==row.subtotal+row.cost)continue
    if(query.cap && row.delivered>query.cap){row.overCap=true;continue}
    eligible.push(row)
  }
  const price=(a,b)=>a.delivered-b.delivered
  const date=(a,b)=>a.date.localeCompare(b.date)
  const style=(a,b)=>productsById.get(a.sku).rank-productsById.get(b.sku).rank
  eligible.sort((a,b)=>(query.sort==='price'?price(a,b):query.sort==='date'?date(a,b):style(a,b)) ||
    style(a,b) || date(a,b) || price(a,b))
  for(const [i,row] of eligible.entries())row.position=i+1
  return eligible[0]?.sku || null
}
