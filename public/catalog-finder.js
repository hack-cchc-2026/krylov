import {esc,icon,money,day} from './ui.js'
import {marketStyles} from './styles.js'

const options=(items,key)=>items.map(([id,name])=>`<option value="${esc(id)}" ${key===id?'selected':''}>${esc(name)}</option>`).join('')
const dimensions=p=>[p.width,p.depth,p.height].map(n=>n?.toLocaleString('es-CL') || '–').join(' × ')+' cm'
const field=(name,label,placeholder,value='',type='text',extra='')=>
  `<label>${label}<input type="${type}" name="${name}" placeholder="${placeholder}" value="${esc(String(value || ''))}" ${extra}></label>`
const sizes=[['width','Ancho'],['depth','Fondo'],['height','Alto']]
const symbols={Silla:'chair',Sillón:'sofa',Sofá:'sofa',Mesa:'dining','Mesa de centro':'coffee',Cama:'bed',Lavadora:'washer'}

// El mueble de la visita tiene un acceso propio. Queda fuera de los filtros,
// los contadores y las casillas de productos que se cotizan en las tiendas.
export function ownFurniture(model,item,index=0) {
  const size=model.transform || item
  const measures=size && sizes.map(([key])=>size[key].toLocaleString('es-CL',{maximumFractionDigits:1})).join(' × ')+' cm'
  return `<button type="button" class="own-furniture" data-action="focusPhoto" data-photo-index="${index}">
    ${icon(symbols[model.target] || 'photo')}
    <span><small>Mi mueble${model.source?' · De '+esc(model.source.store):''}</small><b>${esc(model.name)}</b>${measures?`<small class="own-size">${measures}</small>`:''}</span>
    <strong>${item?'Ver en 3D':'Ajustar'}</strong>${icon('chevron')}
  </button>`
}

const groupOptions=(groups,extra,key)=>options(groups.filter(g=>g.extra===extra).map(g=>[g.id,g.title+(g.extra?' · aparte':'')]),key)
function filters({groups,query:q,suppliers,storeCount,total},state){
  const {keys,deadline}=state.settings
  const all=options([['','Todas'],...suppliers.map(s=>[s,s])],q.supplier)
  const styles=options([['','Afinidad con mi estilo'],...Object.entries(marketStyles).map(([k,s])=>[k,s.title])],q.style)
  const priority=options([['match','Mejor combinación'],['price','Menor costo con envío'],['date','Primera entrega']],q.sort)
  const active=[q.width && 'Ancho ≤ '+q.width+' cm',q.depth && 'Fondo ≤ '+q.depth+' cm',q.height && 'Alto ≤ '+q.height+' cm',q.style && marketStyles[q.style].title,q.text,q.cap && money(q.cap),q.deadline!==deadline && day(q.deadline),q.sort!=='match' && (q.sort==='date'?'Primera entrega':'Menor costo')].filter(Boolean)
  const available=groups.filter(g=>!q.supplier || g.stores.includes(q.supplier))
  return `<form class="catalog-form" autocomplete="off">
    <div class="guest-line"><b>${total} productos · ${storeCount} tiendas</b><small>${esc(state.settings.district)}</small></div>
    <div class="catalog-grid">
      <label>Producto<select name="group"><optgroup label="Para el 3D">${groupOptions(available,false,q.group)}</optgroup><optgroup label="Complementos · sin 3D">${groupOptions(available,true,q.group)}</optgroup></select></label>
      <label>Tienda<select name="supplier">${all}</select></label>
    </div>
    <details class="catalog-limits">
      <summary>${icon('tune')} <span>${active.length?esc(active.join(' · ')):'Estilo, medidas y precio'}</span> ${icon('chevron')}</summary>
      <label>Estilo<select name="style">${styles}</select></label>
      ${field('text','Acabado, marca o modelo','Ej. roble',q.text,'search','maxlength="80"')}
      <div class="catalog-grid sizes">${sizes.map(([key,label])=>field(key,label+' · cm','Máx.',q[key],'text','inputmode="decimal" maxlength="6"')).join('')}</div>
      <div class="catalog-grid">
        ${field('cap','Tope con envío','Sin tope',q.cap?money(q.cap):'','text','inputmode="numeric" maxlength="15"')}
        ${field('deadline','Recibir hasta','',q.deadline,'date','required min="'+keys+'" max="'+deadline+'"')}
      </div>
      <label>Priorizar<select name="sort">${priority}</select></label>
      <div class="guest-line"><button type="button" data-find="reset">Limpiar filtros</button><button type="submit" data-find="apply">Ver resultados ${icon('arrow')}</button></div>
    </details>
  </form>`
}
function entry(i,style){
  return `<label class="guest-choice catalog-option">
    <input type="checkbox" autocomplete="off" name="guestSku" value="${esc(i.sku)}">
    <span>
      <small>${esc(i.supplier)}${i.inProposal?' · En tu propuesta':''}</small>
      <b>${esc(i.name)}</b>
      ${i.width?'<small>'+dimensions(i)+'</small>':''}
      <small>${esc(i.finish || '')}${i.compatible?' · '+esc(style):''}</small>
      <strong>${money(i.qty*i.price)}${i.qty>1?' por '+i.qty:''}</strong>
    </span>
    <img alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" src="${i.kind==='extra'?esc(i.image):'/atelier/piezas/'+encodeURIComponent(i.sku)+'.webp'}">
  </label>`
}
function renderList({items,query,locked,active,extra,counts,style,itemCount,pages},state){
  if(!items.length){
    const message=locked?'Libera esta pieza para ver reemplazos.':!active?'Activa el puesto de trabajo en Preferencias.':
      'Sin coincidencias. Revisa los filtros o prueba otra tienda.'
    const why=[counts.size && counts.size+' por espacio',counts.price && counts.price+' por precio',counts.style && counts.style+' por estilo'].filter(Boolean)
    return `<p role="status">${message}</p><small>${why.length?'Fuera de la selección · '+why.join(' · '):''}</small>`
  }
  return `<small class="catalog-context">${extra?'Se cotizan aparte, sin vista 3D.':'Caben en '+(state.unit?.geometry?'tu plano':'Olivo 604')+' y respetan el presupuesto de '+money(state.settings.budget)+'.'}
    Objetivo · ${day(query.deadline)}. Elige qué modelos verificar.</small>
    <div class="guest-line"><b>${itemCount} ${itemCount===1?'resultado':'resultados'}</b>
    <button type="button" data-find="all">Marcar ${items.length} visibles</button></div>
    ${items.map(i=>entry(i,style)).join('')}
    ${pages>1?`<div class="catalog-pages guest-line">
      <button type="button" data-find="prev" ${query.page?'':'disabled'}>Anterior</button>
      <span>${query.page+1} / ${pages}</span>
      <button type="button" data-find="next" ${query.page+1<pages?'':'disabled'}>Siguiente</button></div>`:''}`
}
export function bindFinder(el,state,api,onChange,initial={}){
  let id=0,query
  const action=key=>el.querySelector('[data-find="'+key+'"]')
  const list=()=>el.querySelector('.catalog-list')
  function select(){
    const all=el.querySelectorAll('[name=guestSku]')
    if(all.length)action('all').textContent=[...all].every(i=>i.checked)?'Desmarcar':'Marcar '+all.length+' visibles'
  }
  async function search(next,move=false){
    const token=++id
    onChange([],next)
    if(list())list().textContent='Buscando…'
    else el.textContent='Buscando en las tiendas…'
    try{
      const data=await api('discover',{search:next})
      if(id!==token)return
      query=data.query
      el.innerHTML=filters(data,state)+'<div class="catalog-list">'+renderList(data,state)+'</div>'
      const form=el.querySelector('form')
      if(move){
        el.querySelector('details').open=false
        el.scrollIntoView({block:'start'})
      }
      onChange(data.items,query)
      form.oninput=e=>{
        if(e.target.name==='cap'){
          const value=Number(e.target.value.replace(/[^0-9]/g,''))
          e.target.value=value?money(value):''
        }
        list().innerHTML='<small>Aplica los filtros para actualizar la selección.</small>'
        form.querySelector('details').open=true
        onChange([],query)
      }
      form.onchange=e=>{
        if(['group','supplier'].includes(e.target.name)){
          const group=form.elements.group.value
          const supplier=form.elements.supplier.value
          if(e.target.name==='group')search({group,supplier})
          else if(supplier && !data.groups.find(g=>g.id===group).stores.includes(supplier)){
            const possible=data.groups.filter(g=>g.stores.includes(supplier))
            const next=possible.find(g=>!g.extra) || possible[0]
            search({group:next.id,supplier})
          } else submit()
        }
      }
      const submit=()=>{
        const input=Object.fromEntries(new FormData(form))
        for (const [key] of sizes){
          const val=input[key].trim().replace(',','.')
          if(val && (!/^\d+(?:\.\d+)?$/.test(val) || +val<=0 || +val>2000)){
            list().innerHTML='<small role="alert">Escribe una medida en centímetros mayor que cero.</small>'
            form.elements[key].focus()
            return
          }
          input[key]=Number(val)
        }
        input.cap=Number(input.cap.replace(/[^0-9]/g,''))
        search(input,true)
      }
      form.onsubmit=e=>{e.preventDefault();e.stopPropagation();submit()}
      action('reset').onclick=()=>search({group:query.group},true)
      if(!data.items.length)return
      list().onchange=select
      action('all').onclick=()=>{
        const mark=!!list().querySelector('input:not(:checked)')
        for(const check of list().querySelectorAll('input'))check.checked=mark
        select()
        onChange(data.items,query)
      }
      for(const [key,n] of [['prev',-1],['next',1]]){
        if(action(key))action(key).onclick=()=>search({...query,page:query.page+n},true)
      }
    }catch(e){
      if(id!==token)return
      const node=list() || el
      node.innerHTML='<small role="alert">'+esc(e.message)+'</small><div class="guest-line"><button type="button" data-find="reset">Restablecer búsqueda</button></div>'
      action('reset').onclick=()=>search({})
    }
  }
  search(initial)
  return ()=>{id++}
}
