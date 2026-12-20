export async function mount(host){
  const panel=document.createElement('div')
  panel.dataset.testOffers=''
  panel.innerHTML='<output></output><button data-internal>Ficha interna</button>'+
    '<button data-order>Aprobar orden de prueba</button>'
  host.slot.append(panel)
  const output=panel.querySelector('output')
  const order=panel.querySelector('[data-order]')
  const update=()=>{
    const {state,revision,patch}=host.read()
    panel.dataset.revision=revision
    output.textContent=''
    order.disabled=!state.configured || !state.canUndo || Object.keys(patch).some(key=>key!=='customItems')
  }
  const unsubscribe=host.subscribe(update)
  update()
  async function request(name,args={}){
    const {version,patch,revision}=host.read()
    const response=await fetch(host.baseUrl+'/'+name,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({version,...(name==='order'?{}:{patch}),...args})})
    if(!response.ok || host.read().revision!==revision)return {ok:false,reason:'Revisa la versión vigente.'}
    const data=await response.json()
    output.textContent=JSON.stringify(data)
    return {ok:true,data}
  }
  panel.querySelector('[data-internal]').onclick=()=>request('internal')
  order.onclick=()=>request('order')
  return {
    async run(name,args){
      if(name==='readQuote' && !Object.keys(args).length ||
        name==='simulateCredit' && Object.keys(args).join()==='extraUf' && Number.isFinite(args.extraUf))
        return request(name,args)
      throw new Error('Acción económica fuera de v1')
    },
    destroy(){unsubscribe();panel.remove()}
  }
}
