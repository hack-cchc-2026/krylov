import { mergePatch } from './commands.js'

// Un montaje por visita. El elemento de cada módulo vive fuera de #app.
export function createHost({scene,snapshot,show,notify,autoSave=()=>false,commit,restore,remove}) {
  let revision = 0, closed = false
  const subscribers = new Set()
  const modules = new Map()
  const deferred = new Set()
  const loading = new Map()
  const initial = snapshot().state
  const saleId = initial.id
  const unitDesign = !!initial.unit && !initial.sale && initial.unit.id===saleId
  function read() {
    const {patch,state} = snapshot()
    const {settings,quote} = state
    return structuredClone({
      saleId, unitId:state.unit.id, version:state.version, revision,
      patch,
      state:{...state,settings:{customItems:[],...settings},quote:{externalLines:[],...quote}},
    })
  }
  function change() {
    revision++
    if (closed) return
    for (const fn of subscribers) {
      try { fn(read()) } catch (error) { report('la actualización',error) }
    }
  }
  function report(key,error) {
    console.error('Integración de HABITA',key,error)
    notify('Error en '+key+'. Revisa la integración del módulo.')
  }
  function check(expected) {
    if (closed || expected!==revision || snapshot().state.id!==saleId)
      throw new Error('Cambió el borrador. Repite el ajuste.')
  }
  async function simulate(delta,expected,{estimate=false,compact=false,palette=false}) {
    check(expected)
    const {patch,state} = snapshot()
    const combined = mergePatch(patch,delta)
    if (delta.style && !delta.choices) {
      // Al elegir otra paleta solo sobreviven las sustituciones protegidas.
      const locks=combined.locks ?? state.settings.locks
      for (const kind of Object.keys(combined.choices)) if (!locks.includes(kind)) delete combined.choices[kind]
      if (!Object.keys(combined.choices).length) delete combined.choices
    }
    const result=await show(combined,()=>check(expected),estimate,compact,palette)
    check(expected)
    if (snapshot().state.version!==state.version) throw new Error('Cambió la propuesta.')
    change()
    return estimate?{...read(),lowest:result?.lowest}:read()
  }
  const preview=(delta,expected,compact=false)=>simulate(delta,expected,{compact})
  const estimate=(delta,expected)=>simulate(delta,expected,{estimate:true})
  const choose=(delta,expected)=>simulate(delta,expected,{
    compact:!!delta.style,palette:!!delta.style && Object.keys(delta).length===1,
  })
  // La simulación debe terminar sobre la versión original. Solo una decisión
  // del comprador puede promover su resultado a la versión siguiente.
  async function accept(expected) {
    check(expected)
    if (!autoSave()) return read()
    const {patch,state}=snapshot()
    await commit(patch,state)
    check(expected)
    change()
    return read()
  }
  async function apply(delta,expected,compact=false) {
    check(expected)
    if (unitDesign) return preview(delta,expected,compact)
    if (!autoSave()) throw new Error('Esta propuesta no admite cambios.')
    await commit(mergePatch(snapshot().patch,delta))
    check(expected)
    change()
    return read()
  }
  function discard(before,expected) {
    check(expected)
    if (before.saleId!==saleId || before.version!==snapshot().state.version) return
    restore(before)
    change()
  }
  async function removeFurniture(index,expected) {
    check(expected)
    if (!autoSave()) throw new Error('Esta propuesta no admite cambios.')
    if (!await remove(index)) return null
    change()
    return read()
  }
  function subscribe(fn) {
    if (closed) throw new Error('Visita cerrada.')
    subscribers.add(fn)
    return ()=>subscribers.delete(fn)
  }
  async function mount(key) {
    const slot = document.getElementById('host-'+key)
    const subscriptions = new Set()
    function listen(fn) {
      const off=subscribe(fn)
      subscriptions.add(off)
      return ()=>{off(); subscriptions.delete(off)}
    }
    try {
      const feature = await import('/'+key+'/index.js')
      if (closed) return
      const api = await feature.mount({slot,scene,baseUrl:'/api/visits/'+saleId+'/'+key,read,preview,
        autoSave,apply,discard,removeFurniture,
        subscribe:listen,notify,deferred:deferred.has(key)})
      if (!api || typeof api.run!=='function' || typeof api.destroy!=='function')
        throw new Error('El módulo no implementa run y destroy.')
      if (closed) api.destroy()
      else {
        modules.set(key,api)
        deferred.delete(key)
      }
    } catch (error) {
      for (const off of subscriptions) off()
      if (closed) return
      slot.textContent='Error al abrir '+key+'.'
      report(key,error)
    }
  }
  const ready = (async()=>{
    // El diseño de una unidad admite voz y cámara sin cargar módulos de una venta.
    if (unitDesign) return
    try {
      const response = await fetch('/api/habita/modules?s='+saleId,{cache:'no-store'})
      if (!response.ok) throw new Error('No se pudo leer la lista de módulos.')
      const available = await response.json()
      const keys = ['items','offers']
      if (keys.some(key=>typeof available[key]!=='boolean')) throw new Error('Lista de módulos inválida.')
      if (closed) return
      const installed=keys.filter(key=>available[key])
      for (const key of installed) if (available.deferred?.includes(key)) deferred.add(key)
      await Promise.all(installed.filter(key=>!deferred.has(key)).map(mount))
    } catch (error) { report('la carga de módulos',error) }
  })()
  // Una pregunta por voz y el primer clic pueden llegar durante la misma descarga.
  async function load(key) {
    await ready
    if (closed) return
    if (deferred.has(key)) {
      if (!loading.has(key)) loading.set(key,mount(key).finally(()=>loading.delete(key)))
      await loading.get(key)
    }
    return modules.get(key)
  }
  async function run(key,name,args) {
    const expected=revision
    const module=await load(key)
    check(expected)
    if (!module) return
    try {
      const result = await module.run(name,args)
      if (typeof result?.ok!=='boolean') throw new Error('Respuesta inválida de '+key)
      return result
    } catch (error) {
      if (!closed) report(key,error)
      throw error
    }
  }
  function destroy() {
    closed=true
    subscribers.clear()
    for (const [key,api] of modules) {
      try { api.destroy() } catch (error) { report(key,error) }
    }
    modules.clear()
    deferred.clear()
  }
  return {read,preview,estimate,choose,accept,autoSave,apply,discard,removeFurniture,change,subscribe,run,destroy,ready,unitDesign,load,
    has:key=>modules.has(key) || deferred.has(key),
    photoOnly:()=>modules.get('items')?.photoOnly===true}
}
