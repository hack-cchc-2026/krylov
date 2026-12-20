import {esc,icon} from './ui.js'
import {solarZone} from './solar-zone.js'
import {localTime} from './solar.js'
import {mountSolarMap} from './solar-map.js'
import {angleText,readAngle,facadeNorth,direction,bearingText,edgeNames,
  compassGraphic,markCompass,solarMoments,lightCard} from './solar-diagram.js'
import {readPlan,viewPlan} from './unit-plan.js'

const sunIcon='<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round"><circle cx="12" cy="12" r="4.7"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5"/></svg>'
const quantity=n=>n+(n===1?' unidad':' unidades')
const labelSite=solar=>solar?'N '+bearingText(solar.north):'Opcional'
export function solarButton(solar,multi=false,rows) {
  const count=rows?.filter(u=>u.solar).length
  const hint=rows?count?count+' de '+rows.length:'Configurar':
    multi?solar?'Todo el tramo · '+labelSite(solar):'Todo el tramo':labelSite(solar)
  return `<button type="button" class="site-trigger" aria-haspopup="dialog" data-site>
    ${sunIcon}<span>Orientación solar</span><small>${hint}</small>${icon('chevron')}</button>`
}

async function request(data) {
  const response=await fetch('/api/properties',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
  const result=await response.json().catch(()=>null)
  if(!response.ok || !result)throw new Error(result?.error || 'No fue posible verificar el punto en HABITA.')
  return result
}

export function commonPoint(rows) {
  const points=rows.map(u=>u.solar).filter(Boolean)
  const first=points[0]
  return points.every(p=>p.lat===first.lat && p.lon===first.lon)?first:undefined
}

// Los grupos se construyen con las unidades efectivas, incluidas las
// excepciones de numeración y los pisos incompletos tras la revisión.
export function solarGroups(rows) {
  const groups=[{label:'Todo el edificio',rows}]
  function add(category,groupBy,name) {
    const subsets=Map.groupBy(rows,groupBy)
    for(const [key,subset] of subsets) {
      if((!key && key!==0) || subset.length===rows.length || (category==='Terminación' && subset.length<2))continue
      groups.push({category,label:name+key,rows:subset})
    }
  }
  add('Tipología',row=>row.layout,'')
  add('Piso',row=>row.floor,'Piso ')
  add('Terminación',row=>row.unit.match(/\d{2}$/)?.[0],'Terminación ')
  add('Unidad',row=>row.unit,'Unidad ')
  return groups
}

const labels=['Ubicación','Orientación','Luz natural']
function navigation(step) {
  return labels.map((label,i)=>`<li ${i===step?'aria-current="step"':''} class="${i<=step?'solar-done':''}">
    <span>${i<step?icon('check'):i+1}</span>${label}</li>`).join('')
}
const ids=(rows)=>rows.map(u=>u.unit).join(', ')
function scopeList(groups,index) {
  const options=groups.map(({label,rows,category},i)=>{
    const suffix=category==='Unidad'?'':' · '+quantity(rows.length)
    return `<option value="${i}" ${i===index?'selected':''}>${esc(label)}${suffix}</option>`
  })
  const grouped=Map.groupBy(groups.keys(),i=>groups[i].category)
  return `<label class="solar-scope">Aplicar a
    <select data-scope>${[...grouped].map(([category,list])=>category?
      `<optgroup label="${category}">${list.map(i=>options[i]).join('')}</optgroup>`:options[0]).join('')}</select></label>`
}

const edges=['Arriba','Derecha','Abajo','Izquierda']
const choices=kind=>edges.map((text,i)=>`<button type="button" data-${kind}="${90*i}" aria-pressed="false">
  <span style="transform:rotate(${90*i-90}deg)">${icon('arrow')}</span>${text}</button>`).join('')
const cardinal=Array.from({length:8},(_,i)=>{
  const text=direction(i*45)
  return `<option value="${i*45}">${text[0].toUpperCase()+text.slice(1)}</option>`
}).join('')

// Un alta y una revisión solo devuelven un borrador. La gestión del edificio
// y el visor guardan al confirmar. Cerrar sin aplicar devuelve undefined.
export function editSolarSite({unit,district=unit?.district,solar=unit?.solar,geometry=unit?.geometry,
  image,mirror=unit?.plan?.mirror,rows,total=1,persist=false,point,canRemove=false,imageFor}={}) {
  const dialog=document.createElement('dialog')
  dialog.className='site-editor'
  dialog.setAttribute('aria-labelledby','site-title')
  const zone=solarZone(district)
  const groups=rows?solarGroups(rows):null
  if(groups && !persist)groups[0].label='Toda la carga'
  const location=solar || (rows && commonPoint(rows)) || point
  let coords=location?{lat:location.lat,lon:location.lon}:null
  let step=coords?1:0,scope=0,selected=rows,plan=geometry,planImage=image,reflection=mirror
  let north=solar?.north??null,edge=null,facing=null,method='north',date=localTime(zone).date
  let map,busy=false,result,objectURL,renderId=0,showOriginal=false,lastNorth=north
  let reference=unit
  function selectGroup(i) {
    scope=i
    selected=groups[i].rows
    reference=selected.find(row=>row.geometry) || selected[0]
    plan=reference.geometry
    planImage=imageFor?.(reference)
    reflection=reference.plan?.mirror
    const orientation=selected.find(row=>row.solar)?.solar
    north=selected.every(row=>!row.solar || row.solar.north===orientation?.north)?orientation?.north??null:null
    lastNorth=north
    method='north'
    edge=facing=null
  }
  if(rows)selectGroup(0)
  dialog.innerHTML=`<form autocomplete="off" novalidate>
    <div class="site-heading"><div class="solar-title">${sunIcon}Orientación solar <span>${esc(district)}</span></div>
      <button type="button" aria-label="Cerrar" data-close>${icon('close')}</button></div>
    <ol class="solar-progress" aria-label="Pasos de orientación solar"></ol>
    <h2 tabindex="-1" id="site-title"></h2>
    <div class="solar-body"></div>
    <div class="site-error" role="alert" hidden></div>
    <div class="site-footer">
      <button type="button" data-back></button>
      <button type="button" aria-label="Quitar orientación" data-remove hidden>Quitar<span>orientación</span></button>
      <button type="submit"></button>
    </div></form>`
  document.body.append(dialog)
  const get=selector=>dialog.querySelector(selector)
  const body=get('.solar-body'),form=get('form'),submit=get('[type=submit]'),back=get('[data-back]')
  const error=get('.site-error'),remove=get('[data-remove]')
  const hideError=()=>{error.hidden=true}
  function fail(message) {
    error.hidden=false
    error.textContent=message
    error.scrollIntoView({block:'nearest'})
  }
  function cleanup() {
    renderId++
    map?.destroy()
    map=null
    if(objectURL)URL.revokeObjectURL(objectURL)
    objectURL=null
  }
  const affected=()=>selected?.length??total
  function caption() {
    if(selected)return esc(groups[scope].label)+' · '+quantity(affected())
    if(total>1)return 'Todo el tramo · '+quantity(total)
    return unit?.label?esc(unit.label):'Esta unidad'
  }
  const site=()=>({...coords,north,zone})
  function showCompass() {
    const svg=get('.site-compass')
    const before=method==='north' && showOriginal && !!objectURL
    markCompass(svg,plan,north,method==='facade'?edge:null,before)
    const toggle=get('[data-original]')
    toggle.hidden=!objectURL || !plan || method!=='north'
    get('[data-zoom-sheet]').hidden=!before
    toggle.textContent=before?'Ver trazado':'Ver original'
    get('.solar-source').textContent=(before?'Lámina original':plan?'Plano de la unidad':'Esquema sin trazado')+
      (rows?' · '+reference.unit:'')
    for(const button of dialog.querySelectorAll('[data-angle]'))
      button.setAttribute('aria-pressed',north===+button.dataset.angle)
    for(const button of dialog.querySelectorAll('[data-edge]'))
      button.setAttribute('aria-pressed',edge===+button.dataset.edge)
    get('[data-tip]').textContent=method==='facade'?
      (edge===null?'Elige el lado de la terraza.':facing===null?'Elige hacia dónde mira.':'Terraza '+edgeNames[edge/90]+' · Norte '+bearingText(north)):
      (north===null?'Elige una dirección para continuar.':'Norte '+bearingText(north)+' · '+angleText(north))
  }
  function orient() {
    const facade=method==='facade'
    body.innerHTML=`<div class="solar-orient-head">${groups?scopeList(groups,scope):total>1?`<strong>${caption()}</strong>`:''}
      <button type="button" data-location aria-label="Cambiar ubicación" title="Cambiar ubicación">${icon('edit')}<span>Cambiar ubicación</span></button></div>
    <section class="solar-orient">
      <figure class="solar-board"><div data-graphic>${compassGraphic(plan)}</div>
        <figcaption><span class="solar-source"></span><button type="button" data-zoom-sheet hidden>Ampliar</button>
          <button type="button" data-original hidden></button></figcaption></figure>
      <div class="solar-method">
        <div class="solar-switch" role="group" aria-label="Referencia para orientar">
          <button type="button" data-mode="north" aria-pressed="${!facade}">Veo la N</button>
          <button type="button" data-mode="facade" aria-pressed="${facade}">Por la terraza</button>
        </div>
        <div data-via-north ${facade?'hidden':''}>
          <p>Toca la brújula donde apunta la N de tu plano o elige una flecha. Arrastra para ajustar.</p>
          <div class="solar-edges">${choices('angle')}</div>
          <details class="solar-precise"><summary>Ángulo exacto</summary>
            <label>Grados desde arriba, en sentido horario
              <input name="angle" aria-label="Ángulo del norte" inputmode="decimal" maxlength="6" placeholder="0° a 360°" value="${north??''}"></label></details>
        </div>
        <div data-via-facade ${facade?'':'hidden'}>
          <p>¿En qué lado del plano está la terraza o el ventanal? Toca el borde o elige una flecha.</p>
          <div class="solar-edges">${choices('edge')}</div>
          <label>¿Hacia dónde mira?
            <select data-facing><option value="">Elegir orientación</option>${cardinal}</select></label>
        </div>
        <output data-tip aria-live="polite"></output>
        ${reflection && reflection!=='none'?'<p class="solar-mirror">Plano en espejo. Comprueba el norte sobre la distribución reflejada.</p>':''}
        ${total>1&&!rows?'<p class="solar-mirror">En la revisión podrás ajustar cada tipología, piso o unidad.</p>':''}
      </div>
    </section>`
    if(groups)get('[data-scope]').onchange=e=>{selectGroup(+e.target.value);render()}
    get('[data-location]').onclick=()=>{step=0;render()}
    const angle=get('[name=angle]'),dropdown=get('[data-facing]')
    dropdown.value=facing??''
    function change(value,typing=false) {
      hideError()
      if(method==='facade') {
        edge=value
        north=edge!=null && facing!=null?facadeNorth(edge,facing):null
      } else north=lastNorth=value
      if(!typing)angle.value=north??''
      showCompass()
    }
    angle.oninput=()=>change(readAngle(angle.value),true)
    dropdown.onchange=()=>{facing=dropdown.value===''?null:+dropdown.value;change(edge)}
    for(const button of dialog.querySelectorAll('[data-angle],[data-edge]'))
      button.onclick=()=>change(Number(button.dataset.edge??button.dataset.angle))
    for(const button of dialog.querySelectorAll('[data-mode]'))button.onclick=()=>{
      if(method===button.dataset.mode)return
      method=button.dataset.mode
      if(method==='facade')north=edge!=null && facing!=null?facadeNorth(edge,facing):null
      else north=lastNorth
      hideError()
      get('[data-via-facade]').hidden=method!=='facade'
      get('[data-via-north]').hidden=method!=='north'
      for(const other of dialog.querySelectorAll('[data-mode]'))other.setAttribute('aria-pressed',button===other)
      angle.value=north??''
      showCompass()
    }
    const board=get('[data-graphic]')
    function pointAt(event) {
      const svg=get('.site-compass')
      const {x,y}=new DOMPoint(event.clientX,event.clientY).matrixTransform(svg.getScreenCTM().inverse())
      if(Math.hypot(x,y)<7)return
      if(method==='facade'){
        const relativeX=x/(plan?.width||8),relativeY=y/(plan?.depth||5.8)
        change(Math.abs(relativeX)>Math.abs(relativeY)?x>0?90:270:y>0?180:0)
      }else change((Math.round(Math.atan2(x,-y)*180/Math.PI)+360)%360)
    }
    board.onpointerdown=e=>{if(e.button===0){board.setPointerCapture(e.pointerId);pointAt(e)}}
    board.onpointermove=e=>{if(board.hasPointerCapture(e.pointerId))pointAt(e)}
    get('[data-original]').onclick=()=>{showOriginal=!showOriginal;showCompass()}
    showCompass()
    const version=renderId
    if(!reflection || reflection==='none'){
      Promise.resolve(planImage || (reference?.id && readPlan(reference.id))).then(file=>{
        if(!file || version!==renderId)return
        objectURL=URL.createObjectURL(file)
        get('[data-zoom-sheet]').onclick=()=>viewPlan(file,'Plano original')
        board.innerHTML=compassGraphic(plan,objectURL)
        showOriginal=true
        showCompass()
      }).catch(()=>{/* El trazado guardado sigue disponible en otros navegadores. */})
    }
  }
  function compare() {
    const siteValue=site()
    const last=selected||[]
    const overrides=last.filter(({solar:s})=>s && (s.lat!==coords.lat || s.lon!==coords.lon || s.north!==north)).length
    const examples=selected && [...Map.groupBy(selected.filter(u=>u.geometry),
      u=>u.layout+':'+(u.plan?.mirror||'none')).values()].map(group=>group[0])
    const warning=overrides?' · '+(overrides===1?'Se reemplaza 1 orientación':'Se reemplazan '+overrides+' orientaciones'):''
    body.innerHTML=`<div class="solar-check-head">
      <div><strong>${caption()}</strong><p>Norte ${bearingText(north)} · ${angleText(north)}${method==='facade'?' · Aproximado por terraza':''}</p></div>
      <label>Fecha local<input data-date type="date" min="2026-01-01" max="2099-12-31" value="${date}"></label>
    </div>
    ${examples?.length>1?`<label class="solar-example">Vista previa
      <select data-preview>${examples.map((u,i)=>`<option value="${i}">${esc(u.layout)} · Unidad ${esc(u.unit)}</option>`).join('')}</select></label>`:''}
    <div class="solar-comparison"></div>
    <p class="solar-caveat"></p>
    ${selected?`<details class="solar-affected"><summary>Ver ${quantity(affected())}${warning}</summary>
      <p>${esc(ids(selected))}</p></details>`:''}`
    const dateInput=get('[data-date]'),selector=get('[data-preview]')
    function paint() {
      hideError()
      const ref=selector?examples[+selector.value].geometry:plan
      const stage=get('.solar-comparison')
      submit.disabled=!dateInput.value || !dateInput.validity.valid
      if(submit.disabled) {
        stage.replaceChildren()
        return fail('Elige una fecha entre 2026 y 2099.')
      }
      date=dateInput.value
      stage.innerHTML=solarMoments(siteValue,date).map((sun,i)=>lightCard(ref,siteValue,sun,i,
        method==='facade' && ref===plan?edge:null)).join('')
      get('.solar-caveat').textContent=ref?'Sombras aproximadas de los muros a cielo despejado. No se consideran los edificios vecinos.':
        'Sin trazado propio se muestra la dirección del sol en un esquema.'
    }
    if(selector)selector.onchange=paint
    dateInput.oninput=paint
    paint()
  }
  function render() {
    cleanup()
    hideError()
    dialog.dataset.solarStep=String(step+1)
    get('.solar-progress').innerHTML=navigation(step)
    const title=get('#site-title')
    title.textContent=['¿Dónde está el edificio?','¿Dónde está el norte?','¿Cómo llega el sol?'][step]
    back.innerHTML=step===0?'Ahora no':icon('arrow')+' Atrás'
    remove.hidden=step!==1 || !(selected?selected.some(u=>u.solar):solar||canRemove)
    const save=unit?.id || persist?'Guardar':'Aplicar'
    const label=step===0?'Continuar':step===1?'Comparar luz':affected()>1?save+' en '+quantity(affected()):save+' orientación'
    submit.innerHTML=label+icon(step===2?'check':'arrow')
    submit.disabled=false
    if(step===0) {
      body.innerHTML='<div class="solar-map-host"></div>'
      map=mountSolarMap(body.firstElementChild,{district,point:coords,request,notify:hideError})
    } else if(step===1)orient()
    else compare()
    dialog.scrollTop=0
    title.focus({preventScroll:true})
  }
  async function run(action) {
    if(busy)return
    busy=true
    submit.disabled=true
    body.inert=true
    try{await action()} catch(e){fail(e.message)}
    finally{busy=false;submit.disabled=false;body.inert=false}
  }
  async function save(value) {
    if(rows) {
      if(persist)await request({type:'applySolar',projectOf:rows[0].id,ids:selected.map(u=>u.id),solar:value})
      result={rows:selected,solar:value}
    } else if(unit?.id) {
      const {units}=await request({type:'update',id:unit.id,solar:value})
      result=units[0].solar??null
    } else result=value
    dialog.close()
  }
  get('[data-close]').onclick=()=>{if(!busy)dialog.close()}
  dialog.oncancel=e=>{if(busy)e.preventDefault()}
  back.onclick=()=>{if(!busy){if(!step)return dialog.close();step--;render()}}
  remove.onclick=()=>{
    if(busy)return
    if(rows || total>1){
      const group=rows?groups[scope].label:'Todo el tramo'
      if(!window.confirm(`¿Quitar la orientación de ${group} (${quantity(affected())})?`))return
    }
    run(()=>save(null))
  }
  form.onsubmit=event=>{
    event.preventDefault()
    if(step===0) {
      let next
      try{next=map.read()}catch(e){return fail(e.message)}
      return run(async()=>{
        const {solar:checked}=await request({type:'solarPoint',district,solar:{lat:next.lat,lon:next.lon,north:0}})
        coords={lat:checked.lat,lon:checked.lon}
        step=1
        render()
      })
    }
    if(step===1) {
      if(north===null)return fail(method==='north'?'Indica el norte con una flecha o toca el plano.':'Elige el lado de la terraza y hacia dónde mira.')
      step=2
      return render()
    }
    if(!submit.disabled)run(()=>save(site()))
  }
  return new Promise(resolve=>{
    dialog.onclose=()=>{cleanup();dialog.remove();resolve(result)}
    dialog.showModal()
    render()
  })
}
