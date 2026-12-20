// Host v1 local para las pruebas: implementa read, preview, subscribe y notify
// del acuerdo. El `patch` se acumula (choices por clave; customItems se reemplaza
// solo si viene). No programa respuestas: todo pasa por la API real.
import {mount} from '/offers/index.js'

const saleId=new URLSearchParams(location.search).get('s')
const subscribers=new Set()
let snapshot={saleId,unitId:null,version:0,revision:0,patch:{},state:null}
const api=async(body)=>{
  const response=await fetch('/api/'+saleId,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
  const data=await response.json()
  if(!response.ok)throw new Error(data.error)
  return data
}
async function load() {
  const state=await (await fetch('/api/'+saleId)).json()
  snapshot={...snapshot,unitId:state.unit?.id ?? null,version:state.version,state}
}
const emit=()=>{for(const fn of subscribers)fn(snapshot)}

const host={
  slot:document.getElementById('slot'),
  scene:document.getElementById('scene'),
  baseUrl:location.origin,
  read:()=>snapshot,
  async preview(delta={},revision) {
    const patch={...snapshot.patch}
    if(delta.choices)patch.choices={...(patch.choices ?? {}),...delta.choices}
    if(delta.customItems!==undefined)patch.customItems=delta.customItems
    for(const k of Object.keys(delta))if(!['choices','customItems'].includes(k))patch[k]=delta[k]
    const next=revision ?? snapshot.revision+1
    const state=await api({type:'preview',patch:{...patch,customItems:patch.customItems}})
    snapshot={...snapshot,patch,revision:next,state,version:state.version}
    emit()
    return snapshot
  },
  subscribe(fn){subscribers.add(fn);return()=>subscribers.delete(fn)},
  notify(text){
    const note=document.createElement('p')
    note.textContent=text
    document.getElementById('notices').append(note)
  }
}
await load()
window.__host=host
// Atajos para que las pruebas conduzcan la escena como lo haría el visor.
window.__scene={
  customItems:items=>host.preview({customItems:items}),
  choose:(kind,sku)=>host.preview({choices:{[kind]:sku}}),
  // Guarda la selección actual en la visita (como el botón del visor) y recarga el estado.
  async save(){
    await api({type:'configure',patch:{...snapshot.patch,choices:snapshot.patch.choices ?? snapshot.state.settings.choices},version:snapshot.version})
    snapshot={...snapshot,patch:{},revision:snapshot.revision+1}
    await load()
    emit()
  }
}
window.__offers=await mount(host)
window.__ready=true
