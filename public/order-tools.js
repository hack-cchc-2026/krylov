// Los enlaces conservan su orden en la cascada aunque se activen en distinto orden.
const styles=new Map()
function stylesheet(name) {
  if(!styles.has(name)){
    const link=document.querySelector('link[data-tool="'+name+'"]')
    styles.set(name,new Promise((resolve,reject)=>{
      link.onload=resolve
      link.onerror=()=>{
        styles.delete(name)
        link.removeAttribute('href')
        reject(new Error('No se pudo cargar '+name+'.css'))
      }
      link.href='/'+name+'.css'
    }))
  }
  return styles.get(name)
}

export async function loadTool(name) {
  const sheets=[name]
  if(name==='checkout' || name==='logistics')sheets.push('destination')
  if(name==='checkout')sheets.push('logistics')
  const [tool]=await Promise.all([import('./'+name+'.js'),...sheets.map(stylesheet)])
  return tool
}

// Un módulo se vincula una sola vez al visor. Al cambiar de panel se desmontan
// los controles y se cancelan las consultas que pertenecían al panel anterior.
export function orderTools(app,state,call,toast) {
  let delivery,carts,cartReady
  async function open(action) {
    const slot=app.querySelector('[data-delivery]')
    if(!slot)return
    const section=slot.querySelector('details')
    section.setAttribute('aria-busy','true')
    try {
      const tool=await loadTool('logistics')
      if(!slot.isConnected)return
      delivery??=tool.bindDelivery(app,state,call,toast)
      delivery.mount(slot)
      action?.(delivery)
    } catch (error) {
      console.error(error)
      if(slot.isConnected)toast('No se pudo abrir el despacho. Vuelve a intentarlo.')
    } finally {
      section.removeAttribute('aria-busy')
    }
  }

  async function mountCarts(slot) {
    try {
      const tool=await loadTool('checkout')
      if(!slot.isConnected)return
      carts??=tool.bindCarts(app,state,call,toast)
      carts(slot)
    } catch (error) {
      console.error(error)
      if(slot.isConnected)toast('No se pudieron cargar los carritos. Vuelve a abrir Pedidos.')
    }
  }

  function render(review) {
    const route=review ? app.querySelector('[data-delivery]') : null
    const cart=review ? app.querySelector('[data-carts]') : null
    if(delivery)delivery.mount(route)
    else if(route) {
      // Un carrito ya preparado puede emitir avisos de despacho automáticamente.
      if(cart)open()
      else route.querySelector('details').addEventListener('toggle',event=>{
        if(event.target.open && !delivery)open()
      })
    }
    if(carts)carts(cart)
    else if(cart)cartReady=mountCarts(cart)
  }

  async function showStores() {
    const panel=app.querySelector('.order-scroll')
    await cartReady
    panel?.querySelector('[data-cart=start],[data-action=prepare]')?.scrollIntoView({block:'nearest'})
  }

  return {render,open,showStores,comparison:sku=>delivery?.comparison(sku)}
}
