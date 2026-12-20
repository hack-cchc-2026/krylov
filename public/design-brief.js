import {icon,salesEnabled} from './ui.js'

export function storeBrief(target,text,forSales=false){
  sessionStorage.setItem(forSales?'habita.sales.intent':'habita.brief',JSON.stringify({target,text,time:Date.now()}))
}

export function salesIntent(id){
  try {
    const key='habita.sales.intent'
    const entry=JSON.parse(sessionStorage.getItem(key))
    sessionStorage.removeItem(key)
    if(entry?.target===id && typeof entry.text==='string' && entry.text.length<=1200 &&
      entry.time<=Date.now() && Date.now()-entry.time<300000)return entry.text
  } catch {}
  return ''
}

// El encargo solo viaja en la pestaña actual, nunca en un enlace compartido.
// Sin unidades cargadas no hay nada que diseñar: se invita a cargar un proyecto.
export function designBrief(host,{unit,remember}){
  const form=document.createElement('form')
  form.className='design-brief'
  form.autocomplete='off'
  form.innerHTML=`
    <textarea aria-label="Preferencias y presupuesto del comprador" rows="2" maxlength="1200" required
      placeholder="Describe el estilo, el uso y cuánto quieres gastar"></textarea>
    <div class="brief-footer">
      <span class="brief-target">${icon('plan')}<span></span></span>
      <button type="submit">Diseñar en 3D ${icon('arrow')}</button>
    </div>
    <small role="alert" hidden></small>`
  const load=document.createElement('a')
  load.className='brief-load'
  load.href='/unidades.html?nuevo=proyecto'
  load.innerHTML='Cargar proyecto '+icon('arrow')
  load.addEventListener('click',()=>remember?.())
  host.replaceChildren(unit?form:load)
  const field=form.querySelector('textarea')
  const target=form.querySelector('.brief-target')
  const title=target.querySelector('span')
  const error=form.querySelector('[role=alert]')
  title.textContent=unit?'Borrador':''
  const submit=form.querySelector('button')
  const forProject=target=>salesEnabled && target?.role==='inmobiliaria'
  let forSales=forProject(unit)
  function label(){
    submit.innerHTML=(forSales?'Nueva propuesta':'Diseñar en 3D')+' '+icon('arrow')
    if(unit && forSales)title.textContent='Por comprador'
  }
  label()
  let selector
  function showUnits(units){
    if(unit || selector || !units.length)return
    host.replaceChildren(form)
    selector=document.createElement('select')
    selector.setAttribute('aria-label','Elegir plano para el diseño')
    for(const u of units) selector.add(new Option(u.label+' · '+u.district,u.id))
    target.append(selector)
    target.insertAdjacentHTML('beforeend',icon('chevron'))
    const choose=()=>{
      const chosen=units[selector.selectedIndex]
      forSales=forProject(chosen)
      label()
      title.textContent=chosen.label
    }
    selector.onchange=choose
    choose()
  }
  field.oninput=()=>{
    field.setCustomValidity('')
    error.hidden=true
  }
  field.onkeydown=event=>{
    if(event.key==='Enter' && !event.shiftKey && !event.isComposing){
      event.preventDefault()
      form.requestSubmit()
    }
  }
  form.onsubmit=event=>{
    event.preventDefault()
    const text=field.value.trim()
    if(!text){
      field.setCustomValidity('Escribe cómo quieres amoblar el departamento.')
      return field.reportValidity()
    }
    const id=unit?.id || selector?.value
    if(!id)return
    const next=forSales?new URL('/ventas.html?unidad='+id+'&nueva=1',location.origin):
      new URL('/?s='+id+'&vista=planta',location.origin)
    try{
      storeBrief(id,text,forSales)
    }catch{
      error.hidden=false
      error.textContent='El navegador bloqueó el borrador. Abre el 3D y pega tu encargo en Conversar.'
      return
    }
    remember?.()
    if(!forSales)next.searchParams.set('encargo','1')
    location.assign(next)
  }
  return showUnits
}
