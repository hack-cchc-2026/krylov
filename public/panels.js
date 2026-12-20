import { preferences, marketFacts } from './shop.js'
import { categories, optionsFor } from './host/alternatives.js'
import { marketStyles, styles } from './styles.js'
import { deliveryComparison, delayReview } from './delivery-summary.js'
import { btn, esc, icon, delta, day, money, product, schedule, orders, shortage, ref, linkedRepair } from './ui.js'
const close = btn('home', '', 'close', 'round', 'Cerrar y volver a la unidad')
const head = (kicker, title) =>
  `<div class="row"><small class="kicker">${kicker}</small>${close}</div><h2>${title}</h2>`
const action = (name, text, disabled = false) =>
  btn(name, text + ' ' + icon('arrow'), '', 'primary wide', '', disabled)
const facts = `<details><summary>¿Qué queda incluido?</summary>
<p>La entrega base incluye cocina con horno y encimera, baño y cortinas. La cotización cubre los productos de la lista, despacho e instalación. La decoración es referencial.</p>
<p>Quedan fuera menaje, artículos personales, internet y la gestión del arriendo.</p></details>`
export function previewPrice(draft) {
  if (!draft) return ''
  const { quote: q } = draft
  const conditions=draft.sale ? (q.unverified?'Precios por verificar':'Sin servicios') : esc(draft.settings.district)
  if(draft.market)return `<div class="preview-price" aria-live="polite"><span>Productos · ${conditions}</span><b>${money(q.total)}</b>
    ${draft.omitted?.length?'<small>Queda fuera de la propuesta · '+esc(draft.omitted.join(', '))+'.</small>':''}
    ${q.feasible?'':'<small class="danger">'+esc(q.reasons[0])+'</small>'}</div>`
  return `<div class="preview-price" aria-live="polite"><b>${money(q.total)}</b><span>${'Instalación · ' + day(q.date)}</span>
    ${q.feasible ? '' : `<small class="danger">${q.reasons[0]}</small>`}</div>`
}
// El mismo input de pesos alimenta la cotización al escribir o ajustar el
// tope. Los límites proceden de la validación de la propuesta comercial.
if(typeof customElements!=='undefined')customElements.define('budget-control',class extends HTMLElement {
  connectedCallback() {
    const field=this.querySelector('input')
    const [less,more]=this.querySelectorAll('button')
    const value=()=>Number(field.value.replace(/\D/g,''))
    const step=100000
    const update=event=>{
      const amount=value()
      // Al retocar un dígito intermedio, el formateo a CLP puede insertar
      // separadores. Conserva los dígitos a la derecha del cursor.
      if(event?.isTrusted && field.selectionStart<field.value.length && amount>0){
        const after=field.value.slice(field.selectionStart).replace(/\D/g,'').length
        field.value=money(amount)
        let index=field.value.length
        for(let rest=after;index>1 && rest;){
          if(/\d/.test(field.value[--index]))rest--
        }
        field.setSelectionRange(index,index)
      }
      less.disabled=amount<=step
      more.disabled=amount+step>=1e10
      field.setCustomValidity(amount>0 && amount<1e10?'':'Indica un monto de hasta 10 dígitos en pesos.')
    }
    const move=n=>{
      field.value=money(value()+n*step)
      field.dispatchEvent(new Event('input',{bubbles:true}))
    }
    less.onclick=()=>move(-1)
    more.onclick=()=>move(1)
    field.oninput=update
    field.onkeydown=e=>{
      if(!['ArrowUp','ArrowDown'].includes(e.key))return
      e.preventDefault()
      e.stopPropagation()
      const button=e.key==='ArrowUp'?more:less
      if(!button.disabled)button.click()
    }
    update()
  }
})

if(typeof customElements!=='undefined')customElements.define('brief-dates',class extends HTMLElement {
  connectedCallback() {
    const keys=this.querySelector('[name=keys]')
    const deadline=this.querySelector('[name=deadline]')
    const today=this.dataset.today
    const sync=()=>{deadline.min=keys.value>today?keys.value:today}
    keys.oninput=sync
    sync()
  }
})

function marketLimits(s,data) {
  const date=(name,label,min)=>`<label>${label}<span class="brief-control brief-date">
    <input name="${name}" type="date" required min="${min}" value="${esc(data[name])}">${icon('calendar')}
  </span></label>`
  return `<div class="budget-label"><label for="budget">Tope de productos en CLP</label>
    ${btn('style:exact','Usar subtotal','','exact','Fijar el subtotal como límite')}</div>
    <budget-control class="brief-control">
      <button type="button" aria-label="Restar $100.000" title="Restar $100.000">${icon('minus')}</button>
      <input id="budget" name="budget" inputmode="numeric" required autocomplete="off" maxlength="15" value="${money(data.budget)}">
      <button type="button" aria-label="Sumar $100.000" title="Sumar $100.000">${icon('plus')}</button>
    </budget-control>
    <budget-uf></budget-uf>
    <brief-dates class="fields brief-dates" data-today="${s.today}">
      ${date('keys','Entrega de llaves',s.settings.keys<s.today?s.settings.keys:s.today)}
      ${date('deadline','Fecha objetivo',s.today)}
    </brief-dates>
    <label class="toggle work-toggle">${icon('desk')}<span>Escritorio y silla</span>
      <input type="checkbox" role="switch" name="work" ${data.work?'checked':''}></label>`
}
const providers={device:'IA local',ai:'OpenAI',local:'Reglas locales'}
function estimatePanel(editor) {
  if (!editor.estimate || editor.options || !editor.preview) return ''
  const {quote,settings,catalog}=editor.preview
  const difference=settings.budget-quote.total
  const pending=quote.lines.some(line=>line.status!=='listed')
  return `<section class="catalog-estimate" aria-label="Cotización de productos">
    <small>Borrador · Solo productos${pending?' · Precios por verificar':''}</small>
    <div><b>${money(quote.total)}</b> de ${money(settings.budget)}</div>
    <span>${difference<0?'Sobre el tope por ':'Disponible para productos '}${money(Math.abs(difference))}</span>
    <details><summary>Ver ${quote.units} productos</summary>
      ${quote.lines.map(line=>`<div><span>${line.qty} × ${esc(catalog.find(p=>p.sku===line.sku)?.name)}</span>
        <b>${money(line.subtotal)}</b></div>`).join('')}
    </details></section>`
}
function comparison(editor) {
  const models=optionsFor(editor.preview,editor.options)
  if (!models.length) return ''
  const label=categories[editor.options.kind][0]
  const qty=editor.preview.quote.lines.find(row=>row.kind===editor.options.kind)?.qty ?? 1
  const visible=models.filter(model=>!model.returnOnly).length
  const count=editor.options.count
  const badge=count>visible?'<small>'+visible+' de '+count+'</small>':''
  return '<section class="chat-options"><h3>Opciones de '+label+badge+'</h3>'+
    models.map((item,i)=>{
      const size=[item.width,item.depth,item.height].map(n=>n.toLocaleString('es-CL')).join(' × ')+' cm'
      const price=money(item.price*qty)+(qty===2?' el par':qty>1?' por '+qty:'')
      const pending=item.status==='listed'?'':' · Precio por verificar'
      const suggested=i===0 && editor.options.criteria?.sort==='recommended'
      const state=item.selected?'En 3D':item.initial?'Volver al original':'Probar'
      const image=item.image?'<img alt="" referrerpolicy="no-referrer" src="'+esc(item.image)+'">':''
      const photo='<span class="option-photo" aria-hidden="true">'+icon(item.kind==='tv'?'console':item.kind)+image+'</span>'
      // El encabezado ya indica la categoría. Conservar el nombre completo
      // para quienes navegan directamente de un botón a otro.
      const prefix=item.name.toLowerCase().startsWith(label+' ')?label.length+1:0
      const name=prefix?'<span class="option-kind">'+esc(item.name.slice(0,prefix))+'</span>'+esc(item.name.slice(prefix)):esc(item.name)
      return '<button type="button" '+(suggested?'class="suggested" ':'')+'data-action="tryOption:'+(i+1)+'" aria-pressed="'+item.selected+'" '+
        (editor.thinking?'disabled':'')+'>'+photo+'<b>'+(i+1)+'</b><span class="option-copy">'+name+
        '<small>'+size+'</small><small><em>'+price+'</em>'+(item.returnOnly?' · Fuera del filtro':pending)+'</small></span><strong>'+state+'</strong></button>'
    }).join('')+'</section>'
}
function conversation(editor,data,today) {
  const {history=[],thinking,mode,text}=editor
  const target=new Date(today+'T12:00:00Z')
  target.setUTCDate(target.getUTCDate()+6)
  const deadline=editor.started || editor.patch.deadline || data.keys>today?new Date(data.deadline+'T12:00:00Z'):target
  const due=deadline.toLocaleDateString('es-CL',{timeZone:'UTC',day:'numeric',month:'long'})
  const suggestions=['Si la cama no llega para el '+due+', busca otra','Busca un refrigerador de hasta 60 cm por menos de $350.000','Estilo Japandi, con escritorio y presupuesto de 60 UF']
  const {guided}=editor
  const log=history.toReversed().map((turn,i)=>
    turn.mode==='voice' ? '<div class="voice-reply"><small>'+icon('mic')+' HABITA · Voz</small><p class="reply">'+esc(turn.a)+'</p></div>' :
    '<div><p class="asked">'+esc(turn.q)+'</p>'+
    ((!i && !thinking && delayReview(editor.delay)) || deliveryComparison(turn.comparison) || '<p class="reply'+(turn.warning?' warning':'')+'">'+esc(turn.a)+'</p>'+
    '<small>'+esc(!i && editor.search?'Catálogo de tiendas':turn.logistics?'Consulta de despacho':providers[turn.mode] || providers.local)+'</small>')+'</div>')
  const turns=guided && log.length>1?log[0]+'<details class="chat-history"><summary>Conversación anterior</summary>'+log.slice(1).join('')+'</details>':log.join('')
  const list=comparison(editor)
  return '<div class="conversation">'+(guided?'<div class="chat-scroll">':'')+estimatePanel(editor)+
    (history.length || thinking ?
      '<div class="chat-log" role="log" aria-label="Conversación" aria-live="polite">'+
      (thinking?'<div><p class="asked">'+esc(text)+'</p><p role="status">'+(text.includes('Si la cama no llega')?'Consultando fechas y precios en tiendas…':'Revisando la propuesta…')+'</p></div>':'')+
      turns+'</div>'
      : '<div class="chat-start"><h2>¿Qué ajustamos?</h2>'+
        suggestions.map((sample,i)=>btn('suggest:'+i,'<span>'+sample+'</span>'+icon('open'),['calendar','fridge','desk'][i],'chat-tip')).join('')+'</div>')+
    list+(guided?'</div>':'')+
    '<div class="chat-info"><span class="chat-tone" style="background-image:url(/atelier/thumbs/'+data.style+'.webp)"></span><span>'+marketStyles[data.style].title+' · Hasta '+money(data.budget)+'</span>'+
      (history.length?btn('clearChat','Borrar chat','','','Borrar conversación sin cambiar la selección',thinking):'')+'</div>'+
    '<div class="field chat-field"><textarea name="brief" aria-label="Describe tu encargo" maxlength="1200" rows="'+(guided?1:2)+'" placeholder="Escribe un cambio…" '+
    (thinking?'disabled':'')+'>'+(thinking?'':esc(text))+'</textarea><div class="row">'+
    '<span class="chat-model"><select name="mode" aria-label="Modo del agente" '+(thinking?'disabled':'')+'>'+
      Object.entries(providers).map(([id,label])=>'<option value="'+id+'" '+(mode===id?'selected':'')+'>'+label+'</option>').join('')+
    '</select>'+icon('chevron')+'</span>'+btn('mic',guided?'Dictar':'','mic',guided?'chat-dictate':'round','Dictar y revisar',thinking)+btn('read','','arrow','round primary','Enviar mensaje',thinking)+'</div>'+
    '</div><small class="chat-privacy">'+(mode==='ai'?'OpenAI recibe tu consulta y los turnos en línea. Evita datos personales.':'Usa solo tu comuna, sin datos personales.')+'</small></div>'
}
export function settingsPanel(s, editor) {
  const { patch, message, mode, text, thinking, preview } = editor
  const data = { ...s.settings, ...patch }
  const choices = { ...s.settings.choices, ...preview?.settings?.choices, ...patch.choices }
  const names = keys => keys.map(key => product(s, choices[key]).name.split(' ·')[0]).join(', ')
  const changes = Object.keys(patch.choices || {}).filter(k => choices[k] !== s.settings.choices[k])
  const chat=s.market && editor.chat
  const control=(id,label,graphic,active)=>'<button type="button" data-action="'+id+'" aria-pressed="'+active+'" '+(thinking?'disabled':'')+'>'+icon(graphic)+label+'</button>'
  const fold=editor.guided?btn('fold','Ver en grande','full','fold-editor'):''
  const nav=s.market?'<div class="row brief-header"><small class="kicker">'+esc(s.unit?.label || 'Olivo 604')+'</small>'+fold+close+'</div>'+
    '<div class="editor-nav">'+control('preferences','Preferencias','tune',!chat)+control('chat','Conversar','chat',chat)+'</div>':head('Olivo 604', 'Requisitos del cliente')
  return (
    nav +
    `
    <form id="request" ${s.market?'class="market-brief"':''}>
    ${chat?conversation(editor,data,s.today):''}
    <div class="brief-options" ${chat?'hidden':''}>
    <div class="styles${s.market?' palettes':''}">${Object.entries(s.market?marketStyles:styles).map(([key, style]) => {
      const active = s.market ? key === data.style : Object.entries(style.choices).every(([kind, sku]) => data.locks.includes(kind) || choices[kind] === sku)
      return `<button type="button" aria-pressed="${active}" data-action="style:${key}" class="${key}">
        <span ${s.market?'style="background-image:url(/atelier/thumbs/'+key+'.webp)"':''}>${s.market&&active?icon('check'):''}</span>${style.title}</button>`
    }).join('')}</div>
    ${s.market ? preferences(s,data) : `
    <div class="field">
      <textarea name="brief" aria-label="Describe tu encargo" maxlength="1200" rows="2" placeholder="Ej. Tengo tres millones y necesito un escritorio.">${esc(text)}</textarea>
      <div class="row">
        <select name="mode" aria-label="Modo del agente">
          <option value="local">Reglas locales</option><option value="ai" ${mode === 'ai' ? 'selected' : ''}>IA en línea</option>
        </select>
        ${btn('mic', '', 'mic', 'round', 'Dictar y revisar')}
        ${btn('read', thinking ? 'Consultando…' : 'Interpretar', '', 'soft', '', thinking)}
      </div>
    </div>
    ${message ? `<p role="status" class="response ${editor.needsReview ? 'warning' : ''}">${esc(message)}</p>` : ''}`}
    ${s.market?marketLimits(s,data):`
    <div class="budget-label"><label for="budget">Presupuesto total</label>
      ${btn('style:exact', 'Usar total y fecha', '', 'exact', 'Usar el total y la fecha estimada como límites')}</div>
    <input id="budget" name="budget" inputmode="numeric" required value="${money(data.budget)}">
    <div class="fields">
      <label>Entrega de llaves<input name="keys" type="date" required min="${s.settings.keys < s.today ? s.settings.keys : s.today}" value="${data.keys}"></label>
      <label>Fecha límite<input name="deadline" type="date" required min="${s.today}" value="${data.deadline}"></label>
    </div>
    <label class="toggle"><input type="checkbox" name="work" ${data.work ? 'checked' : ''}>Escritorio y silla para teletrabajo</label>`}
    ${data.locks.length ? '<p><b>Conservar</b> · ' + names(data.locks) + '</p>' : ''}
    ${changes.length ? '<details><summary>' + changes.length + ' modelos propuestos</summary><p>' + names(changes) + '</p></details>' : ''}
    ${s.market ? marketFacts : facts}
    </div>
    ${editor.needsReview && message ? '<label class="toggle acknowledge"><input type="checkbox" name="acknowledged" required>Continuar con los valores actuales</label>' : ''}
    <div class="submit-row">
      ${editor.guided && s.settings.deadline<s.today && data.deadline===s.today?
        '<small class="draft-deadline">Fecha vencida. Simulando al '+day(s.today)+'. Revisa la fecha en Preferencias antes de guardar.</small>':''}
      ${previewPrice(preview)}${chat && editor.search && !thinking?
      btn('chatCatalog',(s.sale?'Guardar y comparar':editor.started?'Verificar entregas':'Crear propuesta y comparar')+icon('arrow'),'','primary wide'):
      `<button class="primary wide" type="submit" ${thinking ? 'disabled' : ''}>${s.sale ? (editor.started ? 'Guardar cambios' : 'Guardar propuesta') : editor.started ? 'Aplicar cambios' : 'Crear propuesta'} ${icon('arrow')}</button>`}</div>
    </form>`
  )
}
export function review(s) {
  const { quote: q, settings: p, approved: a } = s
  const margin = p.budget - q.total
  return (
    head(ref(s), a ? 'Propuesta autorizada' : 'Tu cotización') +
    `
    <p>Olivo 604 · 42,6 m² · Arriendo amoblado</p>
    <div class="printed">HABITA · Simulación · ${q.feasible ? 'Entrega estimada' : 'Fecha por validar'} · ${day(q.date, true)}</div>
    <div class="total">${money(q.total)}</div>
    <p>${money(Math.abs(margin))} ${margin >= 0 ? 'disponibles del' : 'sobre el'} presupuesto de ${money(p.budget)}</p>
    <div class="status ${q.feasible ? '' : 'warning'}">${a ? 'Pedidos recibidos · entrega pendiente' : q.feasible ? 'Stock disponible · fecha dentro del plazo' : q.reasons.join(' ')}</div>
    ${!a && !q.feasible ? btn('resolve', 'Ver soluciones', 'arrow', 'soft wide') : ''}
    ${a ? btn('conditions', 'Ver pedidos y agenda ↓', '', 'soft wide') : q.feasible ? btn('conditions', 'Ver fecha y condiciones ↓', '', 'soft wide') : ''}
    <h3>Equipamiento · ${s.placements.length} piezas</h3>
    ${q.lines
      .map((line) => {
        const item = product(s, line.sku)
        return `<button data-action="pick:${line.kind}" class="line ${shortage(s, line) ? 'danger' : ''}">
        <div>${line.qty} × ${item.name} ${p.locks.includes(line.kind) ? icon('lock') : ''}
        <small>${item.sku} · ${item.supplier} · ${money(item.price)} c/u</small></div>
        <b>${money(line.subtotal)}</b></button>`
      })
      .join('')}
    <div class="row sub"><span>Productos</span><b>${money(q.products)}</b></div>
    ${q.schedule.map((e) => `<div class="row"><span>Despacho · ${e.supplier}</span><b>${money(e.fee)}</b></div>`).join('')}
    <div class="row"><span>Armado e instalación</span><b>${money(q.assembly)}</b></div>
    <div class="row sub"><strong>Total con IVA</strong><strong>${money(q.total)}</strong></div>
    ${facts}
    <div class="printed sheet">HABITA · Olivo 604 · ${ref(s)} · Simulación</div>
    <h3 id="conditions">${q.feasible ? 'Entrega equipada estimada' : 'Fecha por validar'} · ${day(q.date, true)}</h3>
    <p>Solicitada a más tardar el ${day(p.deadline, true)}.</p>
    ${schedule(s)}
    ${
      a
        ? orders(s) + action('print', 'Imprimir o guardar PDF')
        : `<p>Propuesta simulada, sujeta a stock y agenda al autorizar. La aprobación genera pedidos de demostración sin cobro ni reservas reales.</p>
    ${action('approve', 'Autorizar ' + money(q.total), !q.feasible)}`
    }`
  )
}
// La miniatura usa las mismas huellas en centímetros que la vista 3D.
function destinations(s) {
  const footprints = s.placements.map(({ kind, x, z, angle }) => {
    const p = product(s, s.settings.choices[kind])
    const index = s.quote.schedule.findIndex(row => row.supplier === p.supplier)
    return `<rect data-batch="${index}" transform="translate(${x * 100} ${z * 100}) rotate(${-angle})"
      x="${-p.width / 2}" y="${-p.depth / 2}" rx="7" width="${p.width}" height="${p.depth}"
      fill-opacity="${kind === 'rug' ? .24 : 1}"><title>${p.name} · ${p.supplier}</title></rect>`
  })
  return `<svg class="plan" aria-label="Destino de cada entrega en la unidad" viewBox="-393 -293 786 586">
    <path d="M-380 -280H380V280H-380ZM-100 -280V180M-380 -48H-100M15 -280V-210H380"
      stroke="#708277" fill="none" stroke-width="10"/>${footprints.join('')}</svg>`
}
export function deliveries(s) {
  return (
    head('Programación · ' + ref(s), 'Entregas') +
    `
    <div class="destinations">${destinations(s)}<p>Elige un despacho para ver qué piezas llegan y dónde se instalan.</p></div>
    ${s.quote.schedule
      .map(
        (row, i) => `<button class="line" data-action="supplier:${i}"><div><b><span class="batch-dot" data-batch="${i}">${i + 1}</span> ${row.supplier}</b>
      <small>${day(row.date)} · ${row.time} · ${money(row.fee)}</small></div>${icon('eye')}</button>`,
      )
      .join('')}
    <h3>Montaje · ${day(s.quote.date)}</h3>
    ${s.quote.feasible ? '' : '<p class="status warning">' + s.quote.reasons.join(' ') + '</p>' + btn('resolve', 'Resolver ahora', 'arrow', 'soft wide')}
    <p>14:00–18:00 · ${s.quote.driver}</p>
    ${action('home', 'Volver a la unidad')}`
  )
}
function repairOffer(s, index) {
  const plans = s.repairs?.length ? s.repairs : s.repair ? [s.repair] : []
  if (!plans.length) return ''
  const { choices, date, total } = plans[index]
  const name = code => product(s, code).name.split(' ·')[0]
  const rows = Object.entries(choices).map(([key, sku]) =>
    btn('inspect:' + key, name(s.settings.choices[key]) + ' → ' + name(sku) +
      (s.settings.locks.includes(key) ? ' · protegida' : ''), 'eye', 'line'))
  const labels = { dining: 'el comedor', coffee: 'la mesa de centro', bed: 'la cama', sofa: 'el sofá', night: 'los veladores', chair: 'las sillas', rug: 'la alfombra' }
  const options = plans.length < 2 ? '' : `<div class="plans">${plans.map((plan, i) => {
    const kept = Object.keys(plans[1-i].choices).find(k => !plan.choices[k] && labels[k])
    const label = kept ? 'Conservar ' + labels[kept] : 'Opción ' + (i + 1)
    return `<button type="button" data-action="plan:${i}" aria-pressed="${i === index}">
      ${label}<b>${money(plan.total)}</b><small>${day(plan.date)}</small></button>`
  }).join('')}</div>`
  return `<section class="solution"><h3>${options ? '¿Qué prefieres?' : 'Dentro de tu presupuesto'}</h3>${options}
    ${rows.join('')}
    <p>${result(date, s.quote.date)} <b>${delta(total - s.quote.total)}</b> en total.</p>
    ${action('repair', 'Aceptar ' + (rows.length === 1 ? 'cambio' : rows.length + ' cambios') + ' por ' + money(total))}</section>`
}
export function issue(s, index) {
  const { quote: q, savings } = s
  return (
    head('Propuesta pendiente', q.total > s.settings.budget ? 'Fuera de presupuesto' : 'Revisar entrega') +
    `
    <p class="status warning">${q.reasons.join(' ')}</p>
    <div class="total">${money(q.total)}</div><p>Primera fecha con stock disponible · ${day(q.date, true)}</p>
    <p>${q.driver}</p>
    ${repairOffer(s, index)}
    ${
      savings
        ? `<h3>Para respetar tu presupuesto</h3>
    <p>Reemplazar por ${Object.values(savings.choices)
      .map((sku) => product(s, sku).name)
      .join(', ')}.</p>
    ${action('save', 'Aceptar por ' + money(savings.total))}`
        : ''
    }
    ${btn('edit', 'Ajustar condiciones', 'tune', 'soft wide')}
    ${btn('review', 'Revisar detalle', 'plan', 'wide')}`
  )
}
function result(date, prev) {
  return date === prev ? 'Se mantiene el ' + day(date) + '.' : 'Del ' + day(prev) + ' al ' + day(date) + '.'
}
export function detail(s, kind, sku, after, index) {
  const line = s.quote.lines.find((l) => l.kind === kind)
  const locked = s.settings.locks.includes(kind)
  const current = product(s, line.sku)
  const out = shortage(s, line)
  const alt = s.alternatives[kind].find((a) => a.sku === sku)
  const bundle = linkedRepair(s, kind, sku, index)
  const item = alt ? product(s, sku) : current
  const shown = after ? item : current
  const size = (p) => p.width + ' × ' + p.depth + ' × ' + p.height + ' cm'
  const q = s.quote
  const [width, depth] = s.limits[kind]
  const available = s.stock[item.sku] >= line.qty
  const later = out && s.later && bundle && after
    ? `<section class="later">
        <h3>¿Puedes esperar al ${day(s.later.date)}?</h3>
        <p>${Object.values(s.later.choices).map(code => product(s, code).name.split(' ·')[0]).join(', ')}. Total con servicios <b>${money(s.later.total)}</b>.</p>
        <p>Ampliar el plazo mantiene tu selección.</p>
        ${action('extend', 'Ampliar plazo al ' + day(s.later.date))}
      </section>` : ''
  const fits = item.width <= width && item.depth <= depth
  const cost = alt?.total - q.total
  const allow = alt?.feasible && !bundle
  const variants = s.alternatives[kind]
  const exhausted = out && !variants.some(a => {
    const p = product(s, a.sku)
    return s.stock[p.sku] >= line.qty && p.width <= width && p.depth <= depth && p.height <= (s.limits[kind][2] ?? 240)
  })
  return (
    head(
      out ? 'Stock agotado · v' + s.version : 'Equipamiento · ' + line.qty + ' un.',
      shown.name.split(' ·')[0],
    ) +
    `
    ${out ? `<p class="status warning">${locked ? 'Bloqueada para conservar. ' : ''}${current.name.split(' ·')[0]} sin stock.</p>` : ''}
    ${exhausted ? '<p class="danger">No queda un modelo que quepa y tenga stock.</p>' : ''}
    ${out && bundle && !s.later && after ? `<p>${alt.total > s.settings.budget
      ? 'Solo con ' + item.name.split(' ·')[0] + ' te pasas en ' + money(alt.total - s.settings.budget) + '.'
      : 'Un solo cambio no alcanza.'}</p>` : ''}
    ${later}
    ${alt ? '<details class="spec-sheet"><summary>Ver ficha técnica</summary>' : ''}
    <div class="row"><span>${shown.supplier} · ${shown.sku}</span><strong>${money(shown.price)} c/u</strong></div>
    <p>${size(shown)} · ${s.approved ? 'Pedido emitido' : s.stock[shown.sku] + ' en stock'}<br>Espacio útil de ${width} × ${depth} cm · armado ${money(shown.assembly)} c/u</p>
    ${alt ? '</details>' : ''}
    ${
      alt
        ? `<div class="switch">${btn('before', 'Original', '', '' + (!after ? 'active' : ''))}${btn('after', 'Alternativa', '', after ? 'active' : '')}</div>
      ${bundle ? '' : `<h3>${item.name.split(' ·')[0]} ${fits ? 'cabe' : 'no cabe'} · ${cost === 0 ? 'Mismo total' : delta(cost)}</h3>
      <p>${result(alt.date, q.date)} Total con servicios <b>${money(alt.total)}</b>.</p>
      ${alt.delivery === q.delivery && alt.assembly === q.assembly ? '' : `<p>Despachos ${money(alt.delivery)} · Armado ${money(alt.assembly)}</p>`}
      ${alt.feasible ? '' : `<p class="danger">${alt.reasons.join(' ')}</p>`}`}
      ${after ? (allow ? action('accept', locked ? 'Aceptar y conservar el nuevo' : 'Aceptar cambio') : bundle ? repairOffer(s, index) : '') : action('after', 'Volver a la alternativa')}
      ${!bundle && (s.repair || s.later) ? btn('resolve', s.later ? 'Ver primera fecha viable' : 'Ver combinación viable', 'layers', 'soft wide') : ''}
      ${btn('reject', out || bundle ? 'Decidir más tarde' : 'Mantener el original', '', 'wide')}
      ${!bundle && !allow && available && fits ? btn('edit', 'Modificar tope o fecha', 'tune', 'soft wide') : ''}`
        : !s.approved
          ? btn('lock', locked ? 'Dejar de conservar' : 'Conservar esta elección', 'lock', 'soft wide') + (out ? repairOffer(s, index) : '')
          : ''
    }
    ${
      !s.approved
        ? `<h3>Otros modelos</h3>
      ${variants
        .map(
          (a) => `<button class="line ${a.sku === sku ? 'selected' : ''}" data-action="compare:${a.sku}">
        <div>${product(s, a.sku).name}<small>${a.feasible ? day(a.date) + ' · ' + delta(a.total - q.total) : a.reasons[0]}</small></div>
        <b>${money(a.total)}</b></button>`,
        )
        .join('')}`
        : ''
    }
    ${btn('review', 'Ver cotización', 'plan', 'wide')}`
  )
}
