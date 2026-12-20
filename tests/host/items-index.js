// Fichas controladas. Solo en el doble se usa la forma de catálogo para representar la pieza.
export async function mount(host){
  const {slot,scene}=host
  const pending=new Map()
  const panel=document.createElement('div')
  panel.dataset.testItems=''
  panel.innerHTML='<label>Silla<input type="file" accept="image/webp"></label><button data-wide>Ancha</button>'+
    '<button data-desk>Enlace</button><output></output>'
  Object.assign(panel.style,{position:'fixed',left:'12px',top:'40vh',width:'min(320px,94vw)',
    overflowWrap:'anywhere',background:'#fff'})
  slot.append(panel)
  async function stage(path,body){
    const response=await fetch(host.baseUrl+path,{method:'POST',body})
    if(!response.ok)throw new Error('Falló la carga de ensayo')
    const {item}=await response.json()
    pending.set(item.id,item)
    panel.querySelector('output').textContent=item.kind
    panel.dataset.staged=item.id
  }
  panel.querySelector('input').onchange=e=>stage('/capture',e.target.files[0])
  panel.querySelector('[data-wide]').onclick=()=>stage('/wide','ancha')
  panel.querySelector('[data-desk]').onclick=()=>stage('/desk','https://tienda.invalid/escritorio')

  let frame
  function update(){
    const {revision,state}=host.read()
    panel.dataset.revision=revision
    const items=state.settings.customItems??[]
    panel.dataset.slots=items.map(item=>item.slot).join(' ')
    // La tienda base dibuja solo líneas de catálogo. La copia visual jamás se cotiza.
    cancelAnimationFrame(frame)
    if(!items.length)return
    frame=requestAnimationFrame(()=>{
      const visual=structuredClone(state)
      visual.settings.customItems=[]
      for(const {kind,width,depth,height} of items){
        const sku=visual.settings.choices[kind]
        const name=kind==='office'?'Silla de la visita':'Escritorio del enlace'
        Object.assign(visual.catalog.find(item=>item.sku===sku),{name,width,depth,height})
        visual.quote.lines.push({kind,sku})
      }
      scene.display(visual,true)
    })
  }
  const unsubscribe=host.subscribe(update)
  update()
  return {
    async run(name,args){
      const {state,revision}=host.read()
      const current=state.settings.customItems??[]
      let next
      if(name==='restoreItem' && Object.keys(args).join()==='slot'){
        next=current.filter(item=>item.slot!==args.slot)
        if(current.length===next.length)return {ok:false,reason:'Elige una posición sustituida.'}
      }else{
        const mode={placeOwnedItem:'owned',previewExternalItem:'external'}[name]
        if(!mode || Object.keys(args).some(key=>key!=='itemId'))throw new Error('Acción de piezas fuera de v1')
        const options=[...pending.values()].filter(item=>item.mode===mode && (!args.itemId || item.id===args.itemId))
        if(options.length!==1)return {ok:false,reason:'Selecciona una sola pieza pendiente.'}
        const [item]=options
        const [width,depth]=state.limits[item.kind]
        if(!state.settings.work || item.width>width || item.depth>depth)
          return {ok:false,reason:'La pieza no cabe en la posición elegida.'}
        next=[...current.filter(other=>other.slot!==item.slot),item]
      }
      const result=await host.preview({customItems:next},revision)
      if(result.revision===revision || result.saleId!==state.id)throw new Error('No cambió el borrador de la visita')
      if(name!=='restoreItem')pending.delete(next.at(-1).id)
      return {ok:true,data:{slot:args.slot??next.at(-1).slot}}
    },
    destroy(){unsubscribe();cancelAnimationFrame(frame);panel.remove()}
  }
}
