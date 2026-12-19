import {marketStyles} from '../public/styles.js'
import {normalize} from './local.js'
import {products,listing,stores} from '../market/shops.js'
import {discover,family} from '../market/discovery.js'
import {dayAfter} from '../engine/calendar.js'

const kinds=[
  ['fridge',/\b(refris?|refrigerador(?:es)?|neveras?)\b/],
  ['washer',/\b(lavadoras?|lavaseca(?:doras?)?)\b/],
  ['tv',/\b(televisor(?:es)?|tv|tele)\b/],['night',/\bvelador(?:es)?\b/],
  ['coffee',/\bmesas? (?:de )?(cafe|centro)\b/],['dining',/\bmesas? (?:de )?comedor\b/],
  ['office',/\bsillas? (?:de )?(oficina|escritorio)\b/],
  ['sofa',/\b(sofas?|sillones?|futon)\b/],['desk',/\bescritorios?\b/],
  ['rug',/\balfombras?\b/],['chair',/\bsillas? (?:de )?comedor\b/],['console',/\bracks?\b/],
]
const norm=word=>normalize(word).replace(/[^a-z0-9]+/g,' ').trim()
const money=n=>'$'+n.toLocaleString('es-CL')
const number=s=>Number(s.replace(',','.'))
export function catalogIntent(text,local,state){
  const t=normalize(text)
  if(!/\b(busca(?:me|r)?|encuentra(?:me)?|alternativas?|muestrame|cotiza(?:me)?|opciones|catalogo|comparame)\b/.test(t) ||
    /\b(no (?:me )?(?:busques|cambies|consultes)|sin cambiar|no quiero|no cotices|mi presupuesto total)\b/.test(t))return
  const extra=products.filter(p=>p.kind==='extra' && p.category && norm(p.category).length>3)
    .sort((a,b)=>b.category.length-a.category.length).find(p=>norm(t).includes(norm(p.category)))
  const store=Object.keys(stores).find(s=>(' '+norm(t)+' ').includes(' '+norm(s)+' '))
  const kind=kinds.find(([,regex])=>regex.test(t))?.[0]
  const available=p=>!store || store===p.supplier
  const group=kind && products.some(p=>p.kind===kind && available(p))?kind:
    kind==='office'?'extra-silla-de-escritorio':extra?family(extra):undefined
  if(!group || !products.some(p=>family(p)===group))return
  const query={group}
  if(store)query.supplier=store
  if(local.style)query.style=local.style.key
  else{
    const style=Object.keys(marketStyles).find(k=>(' '+norm(t)+' ').includes(' '+norm(marketStyles[k].title)+' '))
    if(style)query.style=style
  }
  const code=t.match(/\b(?:modelo|sku)\s+([a-z0-9-]*\d[a-z0-9-]*)\b/)
  const color=t.match(/\b(blanc[oa]s?|negr[oa]s?|gris(?:es)?|beige|roble|nogal|inoxidable|platead[oa]s?|grafito|cafe|terracota)\b/)
  if(code)query.text=code[1]
  else if(color && !(color[0]==='cafe' && group==='coffee'))query.text=color[0].replace(/([oa])s?$/,'').replace(/^gris(?:es)?$/,'gris')
  const cap=t.match(/(?:\$|\b)(\d{1,3}(?:[. ]\d{3})+|\d{5,9}|\d{1,3}\s*(?:mil\b|lucas?\b|k\b))/)
  if(cap)query.cap=Number(cap[1].replace(/\D/g,''))*(/[a-z]/.test(cap[1])?1000:1)
  else if(local.filters[group]?.price)query.cap=local.filters[group].price
  for(const m of t.matchAll(/\b(\d+(?:[.,]\d+)?)\s*(mm|cm|m|centimetros?|metros?)\b(?:\s+(?:de\s+)?(ancho|alto|altura|profundidad|fondo))?/g)){
    const axis=m[3] || t.slice(0,m.index).match(/(ancho|altura|alto|fondo|profundidad)(?: maximo)?(?: de)?\s*$/)?.[1]
    const key=({alto:'height',altura:'height',fondo:'depth',profundidad:'depth'})[axis] || 'width'
    query[key]=Math.round(number(m[1])*(m[2]==='mm'?0.1:m[2].startsWith('m')?100:1)*100)/100
  }
  if(local.patch.deadline)query.deadline=/\bantes del?\b/.test(t)?dayAfter(local.patch.deadline,-1):local.patch.deadline
  if(/barat|economi|menor precio|ahorr/.test(t))query.sort='price'
  else if(/rapido|antes|pronto|primero|urgente/.test(t))query.sort='date'
  return query
}

// Los modelos de lenguaje nunca reciben la dirección. El chat consulta la
// ficha pública, y deja el permiso para coordinar el despacho en un paso aparte.
export function catalogFollowUp(text,last,state,local){
  const value=normalize(text)
  if(!last?.search || !/^(?:y |pero |ahora |mejor |solo |prefiero |con |por |hasta |mas |de |que |en )/.test(value) ||
      /\b(no |sin |presupuesto general|presupuesto total|bloquea|conserva)/.test(value))return
  const previous=last.search
  if(!previous.group || !products.some(p=>family(p)===previous.group))return
  const sample=products.find(p=>family(p)===previous.group)
  const name=sample.category || ({fridge:'refrigerador',washer:'lavadora',tv:'televisor',night:'velador',coffee:'mesa de centro',
    sofa:'sofá',chair:'sillas de comedor',dining:'mesa de comedor',desk:'escritorio',console:'rack',rug:'alfombra'})[sample.kind]
  const next=name && catalogIntent('Busca '+name+' '+text,local,state)
  if(!next || next.group!==previous.group || Object.keys(next).length<2)return
  const query={...next}
  for(const key of ['style','supplier','cap','width','depth','height','deadline','sort','text'])
    if(!Object.hasOwn(next,key) && previous[key]!=null)query[key]=previous[key]
  return query
}

export async function catalogAdvice(state,query,read=listing){
  const answer={mode:'local',patch:{},focus:query.group,search:query}
  let result
  try{result=discover(state,query)}
  catch(error){return {mode:'local',patch:{},message:error.message}}
  if(result.locked)return {...answer,message:'Esta pieza está protegida. Libérala antes de buscar un reemplazo.'}
  if(!result.active)return {...answer,message:'Activa el puesto de trabajo en Preferencias para probar esta pieza.'}
  if(!result.items.length)return {...answer,message:'No hay coincidencias con esos filtros. Prueba otro acabado, medida o precio en el catálogo.'}
  const checked=await Promise.all(result.items.map(async p=>{
    try{
      const offer=await read(products.find(item=>item.sku===p.sku),fetch,AbortSignal.timeout(7000))
      if(offer?.maxUnits>=p.qty && !offer.sold && offer.price===p.price)return p
    }catch{ /* Una tienda sin respuesta no invalida las demás. */ }
  }))
  const available=checked.filter(Boolean)
  if(!available.length)return {...answer,message:'No pude confirmar precio y stock de estos modelos. Revisa otras opciones del catálogo.'}
  const first=available.find(p=>!p.inProposal) || available[0]
  const dimensions=first.width?' · '+[first.width,first.depth,first.height].map(n=>n??'–').join(' × ')+' cm':''
  const limit=query.cap?' Tope con envío '+money(query.cap)+'.':''
  return {...answer,message:(available.length===1?'Una opción':available.length+' opciones')+' con stock web. '+
    first.name+' en '+first.supplier+dimensions+' · '+money(first.price*first.qty)+(first.qty>1?' por '+first.qty:'')+
    (first.compatible?' · combina con '+result.style:'')+'.'+limit+' Falta verificar el despacho a tu dirección.'}
}
