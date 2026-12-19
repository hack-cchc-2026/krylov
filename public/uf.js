import { convertUF } from './uf-value.js'
import { icon, money } from './ui.js'

const santiago = new Intl.DateTimeFormat('en-CA', {timeZone:'America/Santiago'})
const displayDate = new Intl.DateTimeFormat('es-CL', {timeZone:'UTC', day:'numeric', month:'short', year:'numeric'})
const displayRate = new Intl.NumberFormat('es-CL', {minimumFractionDigits:2, maximumFractionDigits:2})

if (typeof customElements !== 'undefined') customElements.define('budget-uf', class extends HTMLElement {
  disconnectedCallback() {
    this.pending?.abort()
    this.mounted.abort()
  }
  connectedCallback() {
    this.mounted = new AbortController()
    const form = this.closest('form')
    const budget = form.elements.budget
    const prompt = 'Calcular en UF'
    this.innerHTML = '<details><summary>' + prompt + '</summary>' +
      '<div class="uf-row"><label class="brief-control">UF' +
      '<input inputmode="decimal" aria-label="Monto en UF" autocomplete="off" placeholder="Ej. 60" aria-describedby="uf-info"></label>' +
      '<button type="button" disabled>Usar monto</button></div>' +
      '<div id="uf-info" role="status"></div></details>'
    const details = this.querySelector('details')
    const summary = this.querySelector('summary')
    const input = this.querySelector('input')
    const apply = this.querySelector('button')
    const info = this.querySelector('#uf-info')
    let rate

    function refresh() {
      apply.disabled = true
      apply.textContent = 'Usar monto'
      if (!rate) return
      if (rate.date !== santiago.format(new Date())) {
        info.textContent = 'Cambió el día. Vuelve a abrir el cálculo para actualizar la UF.'
        return
      }
      const amount = convertUF(input.value, rate.cents)
      const invalid = amount === null && !!input.value
      input.setAttribute('aria-invalid', String(invalid))
      if (invalid) {
        info.textContent = 'Usa hasta dos decimales y un monto entre $1 y $9.999.999.999.'
        return
      }
      const link = document.createElement('a')
      link.href = rate.source
      link.rel = 'noopener noreferrer'
      link.target = '_blank'
      link.innerHTML = 'SII ' + icon('open')
      info.replaceChildren('1 UF = $' + displayRate.format(rate.cents / 100) + ' · ' + rate.label + ' · ', link)
      if (amount !== null) {
        apply.textContent = 'Usar ' + money(amount)
        apply.disabled = false
        return amount
      }
    }
    details.ontoggle = async () => {
      this.pending?.abort()
      if (!details.open) return
      rate = null
      refresh()
      info.textContent = 'Consultando la UF de hoy en el SII…'
      input.focus()
      input.select()
      this.scrollIntoView({block:'nearest'})
      const request = new AbortController()
      this.pending = request
      try {
        const response = await fetch('/api/indicators/uf', {signal:request.signal})
        if (!response.ok) throw new Error()
        const {source, date, cents} = await response.json()
        if (request.signal.aborted) return
        if (!Number.isSafeInteger(cents) || cents <= 0 || date !== santiago.format(new Date()) ||
            source !== 'https://www.sii.cl/valores_y_fechas/uf/uf' + date.slice(0,4) + '.htm') throw new Error()
        rate = {date, cents, source, label:displayDate.format(new Date(date + 'T12:00:00Z'))}
        refresh()
      } catch {
        if (!request.signal.aborted) info.textContent = 'UF sin verificar. Ingresa pesos o vuelve a abrir el cálculo.'
      }
    }
    input.oninput = event => {
      event.stopPropagation()
      refresh()
    }
    // Una cifra escrita en UF queda pendiente hasta aceptarla. Impide
    // guardar por error el monto anterior si se pulsa Crear propuesta.
    form.addEventListener('submit', event => {
      if (!details.open || !input.value.trim()) return
      event.preventDefault()
      event.stopPropagation()
      if (refresh()) {
        info.textContent = 'Usa el monto o cierra el cálculo para mantener el tope en pesos.'
        apply.focus()
      } else {
        input.focus()
      }
    }, {signal:this.mounted.signal})
    details.onkeydown = event => {
      if (event.key === 'Escape' && details.open) {
        event.preventDefault()
        event.stopPropagation()
        details.open = false
        summary.focus()
      } else if (event.target === input && event.key === 'Enter') {
        event.preventDefault()
        apply.click()
      }
    }
    budget.addEventListener('input', () => {
      summary.textContent = prompt
      details.open = false
      input.value = ''
    }, {signal:this.mounted.signal})
    apply.onclick = () => {
      const amount = refresh()
      if (!amount || !details.open) return
      const units = input.value.trim().replace('.', ',')
      budget.value = money(amount)
      budget.dispatchEvent(new Event('input', {bubbles:true}))
      summary.textContent = units + ' UF · SII ' + rate.label
      summary.focus()
    }
  }
})
