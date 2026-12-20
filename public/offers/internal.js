// Vista interna de offers: margen, comisión, costos y cobro real. Solo para el ejecutivo.
//
// Se carga con import() cuando el ejecutivo la pide con el botón «Vista interna»; no se
// importa desde index.js al inicio, no se imprime y no está expuesta a la voz (`run`).
// El servidor responde 403 si quien pide no es `staff`: aquí solo se muestra ese mensaje.

const esc=v=>String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const money=n=>n===null || n===undefined?'—':'$'+Math.round(n).toLocaleString('es-CL')
const ufText=n=>n===null || n===undefined?'—':n.toLocaleString('es-CL',{minimumFractionDigits:0,maximumFractionDigits:2})+' UF'
const date=v=>/^\d{4}-\d{2}-\d{2}/.test(v ?? '')?v.slice(0,10).split('-').reverse().join('-'):'—'

// Campos simples que el ejecutivo puede cambiar aquí. El resto de las condiciones
// (referencia, convenio, costos por vendedor) se conserva tal como está.
const fields=[
  ['commissionUf','Comisión (UF)'],['variableCostUf','Costo variable (UF)'],['minMarginUf','Margen mínimo (UF)'],
  ['collectedUf','Cobrado de verdad (UF)']
]

export async function openInternal({request,onChange}) {
  const dialog=document.createElement('dialog')
  dialog.className='offers-internal'
  dialog.setAttribute('aria-label','Vista interna de la oferta')
  document.body.append(dialog)
  let closed=false
  const state={data:null,error:'',notice:''}

  async function load() {
    try {
      state.data=await request('internal')
      state.error=''
    } catch(error) {
      state.data=null
      state.error=error.message
    }
    draw()
  }
  function draw() {
    if(closed)return
    const d=state.data
    const rel=d?.relationship,terms=d?.terms
    dialog.innerHTML=`<h2>Vista interna</h2>
      <p>Solo para el ejecutivo. No se imprime ni se lee en voz alta.</p>
      ${state.error?`<p class="offers-error" role="alert" data-field="internal-error">${esc(state.error)}</p>`:''}
      ${state.notice?`<p class="offers-notice" role="status">${esc(state.notice)}</p>`:''}
      ${d?`<h3>Relación comercial</h3><p>${esc(rel.billing)}.</p>
      <dl data-field="internal-relationship">
        <dt>Comisión proyectada</dt><dd data-field="internal-commission">${ufText(rel.commissionUf)}</dd>
        <dt>Costo variable</dt><dd>${ufText(rel.variableCostUf)}</dd>
        <dt>Contribución proyectada</dt><dd data-field="internal-contribution">${ufText(rel.projectedContributionUf)}</dd>
        <dt>Margen mínimo exigido</dt><dd>${ufText(terms.minMarginUf)}</dd>
        <dt>Cobrado de verdad (registrado a mano)</dt><dd data-field="internal-collected">${ufText(rel.collectedUf)}</dd>
      </dl>
      <h3>Compuerta de la orden</h3>
      ${d.gate.allowed?'<p data-field="internal-gate">Cumple todas las condiciones.</p>'
        :`<ul data-field="internal-gate">${d.gate.missing.map(m=>`<li>${esc(m.label)}</li>`).join('')}</ul>`}
      <h3>Costos por vendedor</h3>
      <dl>${Object.entries(terms.sellers ?? {}).map(([name,c])=>`<dt>${esc(name)}</dt><dd>despacho ${money(c.deliveryClp)} · armado ${money(c.assemblyClp)}</dd>`).join('') || '<dt>Sin costos cargados</dt><dd></dd>'}</dl>
      <h3>Convenio y vigencia</h3>
      <dl><dt>Convenio</dt><dd>${terms.agreement?esc(terms.agreement.id)+' · '+date(terms.agreement.fecha):'Falta'}</dd>
        <dt>Vigente hasta</dt><dd>${date(terms.validUntil)}</dd></dl>
      <h3>Editar condiciones</h3>
      <form data-field="internal-form">${fields.map(([key,label])=>`<label>${label}<input name="${key}" inputmode="decimal" autocomplete="off" value="${terms[key] ?? ''}"></label>`).join('')}
        <label>Vigente hasta<input name="validUntil" type="date" value="${esc(terms.validUntil ?? '')}"></label>
        <div class="offers-row-actions"><button type="submit" class="is-primary" data-action="internal-save">Guardar condiciones</button></div></form>
      <h3>Historial</h3>
      <ul>${(d.history ?? []).slice(-8).reverse().map(h=>`<li>${esc(h.type)} · ${esc(String(h.at).replace('T',' ').slice(0,16))}</li>`).join('') || '<li>Sin movimientos</li>'}</ul>`:''}
      <div class="offers-row-actions"><button type="button" data-action="internal-close">Cerrar</button></div>`
  }
  dialog.addEventListener('click',event=>{
    if(event.target.closest?.('[data-action=internal-close]'))close()
  })
  dialog.addEventListener('close',()=>close())
  dialog.addEventListener('submit',async event=>{
    event.preventDefault()
    const form=new FormData(event.target)
    try {
      // Las condiciones se reemplazan completas: se parte de las actuales y se cambian solo los campos simples.
      const next={...state.data.terms}
      const version=next.termsVersion
      delete next.termsVersion
      for(const [key] of fields) {
        const raw=String(form.get(key) ?? '').trim().replace(',','.')
        if(raw==='')delete next[key]
        else {
          const value=Number(raw)
          if(!Number.isFinite(value) || value<0)throw new Error('Revisa el valor de '+key+'.')
          next[key]=value
        }
      }
      const valid=String(form.get('validUntil') ?? '')
      if(valid)next.validUntil=valid
      await request('terms',{method:'PUT',body:{version,...next}})
      state.notice='Condiciones guardadas.'
      state.error=''
      await load()
      onChange?.()
    } catch(error) {
      state.error=error.message
      draw()
    }
  })
  function close() {
    if(closed)return
    closed=true
    if(dialog.open)dialog.close()
    dialog.remove()
  }
  dialog.showModal?.()
  if(!dialog.open)dialog.setAttribute('open','')
  draw()
  await load()
  return {close,element:dialog}
}
