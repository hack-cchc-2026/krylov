import { createHost } from './mount.js'
import { createActions } from './actions.js'
import { visitCommands, voiceTools } from './commands.js'
import { connectVoice } from './rtc.js'
import { listen } from './listen.js'
import { playback } from './playback.js'
import { zoomLevels } from './rooms.js'
import { categories } from './alternatives.js'
import { ownFurniture } from '../catalog-finder.js'
import { photoModels } from '../photo/collection.js'

const paint = ()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))

export function startVisit(viewer) {
  const host = createHost(viewer)
  let unitEditor
  const controls = document.querySelector('#voice')
  const start = controls.querySelector('#voice-start')
  const settings=document.querySelector('#visit-settings')
  const consent=document.querySelector('#voice-consent')
  const undo=controls.querySelector('#trial-undo')
  const status=controls.querySelector('#voice-status')
  const output=controls.querySelector('#voice-output')
  const quick=controls.querySelector('#voice-quick')
  const field=quick.querySelector('input')
  const caption=controls.querySelector('.voice-caption')
  const local=document.documentElement.hasAttribute('data-local-voice')
  const noticeKey='habita.voice-notice.v2.'+(local?'device':'online')
  if (local) {
    const privacy='El micrófono se activa para una frase. Este Mac procesa el audio sin guardarlo ni enviarlo a internet.'
    consent.querySelector('#voice-privacy').textContent=privacy
    settings.querySelector('#voice-settings-privacy').textContent=privacy
  }
  const wave=start.querySelector('.wave')
  for (let i=0;i<17;i++) {
    const bar=document.createElement('i')
    bar.style.height=(5+Math.sin(i*Math.PI/16)*23)+'px'
    bar.style.animationDelay=(-i*.117)+'s'
    wave.append(bar)
  }
  const speaker=playback(settings.querySelector('#voice-playback'))
  const detail=controls.querySelector('#voice-reference')
  const camera=settings.querySelector('#voice-camera')
  const room=settings.querySelector('#voice-room')
  let permission=false
  try { permission=sessionStorage.getItem(noticeKey)==='seen' } catch { /* Solo en memoria. */ }
  let session, connectionHint, generation=0, atSpeech, limit, utterance, destroyed=false, dictation=false
  const reference = (cap,quote)=>{
    limit=cap
    detail.textContent = [
      cap?'Tope con servicios · '+(cap.unit==='CLP'?'$':'')+cap.value.toLocaleString('es-CL')+(cap.unit==='UF'?' UF':''):'',
      quote?.ufClp?'1 UF = $'+quote.ufClp.toLocaleString('es-CL')+' · '+quote.ufDate:'',
    ].filter(Boolean).join('   /   ')
  }
  const progress=controls.querySelector('#voice-step')
  function step(index,total,kind) {
    const name=categories[kind]?.[0] || 'producto'
    progress.textContent=index+' de '+total+' · '+name[0].toUpperCase()+name.slice(1)
  }
  const actions = createActions({...viewer,...host,reference,step})
  function syncCamera() {
    const {rooms,current,zoom,focus}=viewer.camera()
    camera.hidden=!rooms.some(([key])=>key===current)
    room.replaceChildren(...rooms.map(([key,label])=>new Option(label,key,false,key===current)))
    if (focus) {
      const title=categories[focus][0]
      const option=new Option(title[0].toUpperCase()+title.slice(1),'object',false,true)
      option.disabled=true
      room.add(option)
      room.value='object'
    }
    camera.querySelector('[data-zoom=reset]').textContent=Math.round(zoom*100)+' %'
    camera.querySelector('[data-zoom=in]').disabled=zoom>=zoomLevels.at(-1)
    camera.querySelector('[data-zoom=out]').disabled=zoom<=zoomLevels[0]
  }
  const cameraAction=args=>shortcut(null,[{name:'setView',args}])
  room.onchange=()=>cameraAction({view:room.value})
  for (const button of camera.querySelectorAll('button'))
    button.onclick=()=>cameraAction({view:'current',zoom:button.dataset.zoom})
  function mode(value='idle') {
    const label={idle:'Hablar con HABITA',connecting:'Conectando',listen:'Escuchando',
      working:'Actualizando',speaking:'Respondiendo'}[value]
    start.dataset.mode=value
    if (value!=='listen') wave.style.removeProperty('--level')
    status.textContent=label
    start.setAttribute('aria-label',value==='idle'?label:label+'. Pulsa para cancelar')
  }
  async function syncFurniture(container) {
    if (!container || !viewer.editable()) return
    await host.ready
    if (destroyed || !container.isConnected || !host.photoOnly() || !viewer.editable()) return
    const state=viewer.snapshot().state
    const models=photoModels(state.settings)
    if (!state.sale || !models.length || container.querySelector('[data-action=focusPhoto]')) return
    // La lista completa se abre en Agregar un mueble y en el catálogo.
    if(models.length>1 && container.closest('#unit-menu'))return
    container.insertAdjacentHTML('afterbegin',models.map((model,i)=>
      ownFurniture(model,viewer.scene.photoModel(i)?.item,i)).join(''))
  }
  function syncPhoto() {
    const available=host.photoOnly() && viewer.autoSave() && viewer.available()
    for (const button of document.querySelectorAll('#app [data-action=photo]')) button.hidden=!available
    return available
  }
  function syncMenu(menu) {
    settings.hidden=!menu || !viewer.available()
    const links=menu?.querySelector('.menu-links')
    host.ready.then(()=>{
      if (destroyed) return
      if (syncPhoto() && links?.isConnected) syncFurniture(links)
    })
    if (menu) {
      const offers=menu.querySelector('[data-action=offers]')
      if (offers) host.ready.then(()=>{offers.hidden=!host.has('offers')})
      const light=settings.querySelector('[data-action=lighting]')
      light.textContent=document.querySelector('#daylight')?.dataset.lighting==='night'?'De día':'De noche'
      menu.querySelector('.view-options').before(settings)
    } else document.body.append(settings)
  }
  async function openOffers() {
    const dialog=document.querySelector('#offer-dialog')
    const slot=dialog.querySelector('#host-offers')
    const pending=document.createElement('p')
    pending.setAttribute('role','status')
    pending.textContent='Cargando cotización…'
    if (!slot.firstElementChild) slot.replaceChildren(pending)
    dialog.showModal()
    const offers=await host.load('offers')
    pending.remove()
    if (!destroyed && dialog.open) offers?.open?.()
  }
  function result(text='',inChat=false) {
    quick.hidden=caption.hidden=true
    output.textContent=text
    output.toggleAttribute('data-chat',inChat)
    output.hidden=inChat && !document.body.classList.contains('visit-folded')
  }
  function problem(message) {
    result(message)
    quick.hidden=caption.hidden=false
    caption.querySelector('strong').textContent=/permiso|micrófono/i.test(message)?'Revisa el micrófono':
      /conexión|disponible/i.test(message)?'Voz no disponible':'Inténtalo de nuevo'
  }
  function dismiss() {
    result()
    start.focus({preventScroll:true})
  }
  controls.querySelector('#voice-dismiss').onclick=dismiss
  quick.onsubmit=async event=>{
    event.preventDefault()
    const text=field.value.trim()
    if (!text || !viewer.available()) return
    const calls=visitCommands(text,viewer.camera().rooms)
    if (!calls) {
      problem('Prueba «Ver camas», «De noche» o «Prueba otro sofá».')
      field.select()
      return
    }
    field.value=''
    start.focus({preventScroll:true})
    await shortcut(text,calls)
  }
  function trial(title) {
    undo.hidden=!title
    controls.querySelector('#trial-label').textContent=title || ''
  }
  undo.onclick=()=>viewer.undoTrial()
  // Terminar normalmente conserva la revisión y la cotización recién calculadas.
  function finish() {
    connectionHint?.remove()
    connectionHint=null
    session?.close()
    session=null
    dictation=false
    mode()
    refresh()
  }
  function stop() {
    generation++
    viewer.cancelMotion()
    progress.textContent=''
    if (utterance) {
      utterance=null
      window.speechSynthesis?.cancel()
    }
    const pending=!!session
    finish()
    if (pending) host.change()
  }
  function invalidate() {
    const pending=!!session
    stop()
    result()
    reference(limit)
    if (!pending) host.change()
  }
  function reply(answer,question) {
    result(answer,viewer.reply(answer,question))
  }
  function speak(text) {
    reply(text)
    const line=speaker.line(text)
    if (!line) return
    utterance=line
    line.onend=line.onerror=()=>{
      if (line!==utterance) return
      utterance=null
      mode()
    }
    mode('speaking')
    try { speechSynthesis.speak(line) } catch { line.onerror() }
  }
  async function apply(calls,voice) {
    const key=++generation
    const active=()=>key===generation
    if (voice) mode('working')
    let answer
    try {
      if (!viewer.available() || voice && atSpeech!==host.read().revision) throw new Error('Borrador en edición')
      answer=await actions(calls,active,voice)
      const revision=host.read().revision
      await paint()
      if (revision!==host.read().revision) answer=undefined
    } catch (error) {
      if (!active()) return
      answer='Revisa la selección y la versión del borrador antes de continuar.'
      viewer.notify(error.message)
    } finally {
      if (active()) progress.textContent=''
      if (voice && active()) finish()
    }
    if (!active() || !answer) return
    if (voice) speak(answer)
    return answer
  }
  async function shortcut(text,calls=visitCommands(text,viewer.camera().rooms)) {
    if (!calls || !viewer.available()) {
      syncCamera()
      return
    }
    viewer.stopDictation()
    invalidate()
    const answer=await apply(calls,false)
    if (!answer) return
    if (!text) {
      syncCamera()
      const target=calls[0].args.view
      if (target && target!=='current' && viewer.camera().current!==target || calls[0].name==='findProducts' && !viewer.selection()) viewer.notify(answer)
      return
    }
    reply(answer,text)
  }
  function cancel() {
    if (!session && !utterance && !progress.textContent) return false
    invalidate()
    start.focus({preventScroll:true})
    return true
  }
  function escape(event) {
    if (event.key!=='Escape' || event.composedPath().some(el=>el.matches?.('dialog:not(#voice-consent)'))) return
    if (consent.open) consent.close()
    else if (!cancel()) {
      if (quick.hidden) return
      dismiss()
    }
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  document.addEventListener('keydown',escape,true)
  consent.querySelector('#voice-cancel').onclick=()=>consent.close()
  consent.querySelector('#voice-write').onclick=()=>{
    consent.close()
    viewer.fallback()
  }
  consent.querySelector('#voice-allow').onclick=()=>{
    permission=true
    try { sessionStorage.setItem(noticeKey,'seen') } catch { /* Solo en memoria. */ }
    consent.close()
    start.focus({preventScroll:true})
    begin()
  }
  function activate(write=false) {
    if (cancel() || !viewer.available()) return
    dictation=write
    if (!permission) {
      consent.querySelector('#voice-title').textContent=write?'Dictar un mensaje':'Hablar con HABITA'
      consent.querySelector('#voice-intro').textContent=write?
        'Dicta una frase y revísala antes de enviarla. No se aplicará ningún cambio al dictar.':
        'Di «prueba otro sofá» y verás el cambio en 3D. Puedes cancelar con el mismo botón o con Escape.'
      consent.showModal()
      consent.querySelector('#voice-allow').focus()
      return
    }
    begin()
  }
  start.onclick=()=>activate()
  function begin() {
    if (destroyed || session || !viewer.available()) return
    const write=dictation
    invalidate()
    viewer.stopDictation()
    const {saleId,version}=host.read()
    const target={saleId,version,unitDesign:host.unitDesign}
    mode('connecting')
    function onError(error) {
      stop()
      problem(error.message)
    }
    function listenHere() {
      connectionHint?.remove()
      connectionHint=null
      atSpeech=host.read().revision
      session=listen({
        ...target,local,dictation:write,rooms:viewer.camera().rooms,
        ready(){mode('listen')},
        level(value){wave.style.setProperty('--level',String(.58+value*.68))},
        processing(){mode('working')},
        onError,onTurn:calls=>apply(calls,true),
        onText(text) {
          finish()
          viewer.dictated(text)
        },
      })
    }
    if (local || write) return listenHere()
    // Durante la petición de credencial se puede adelantar DNS y TLS.
    // Solo se inicia tras el clic y no contiene datos de la visita.
    const link=connectionHint=document.createElement('link')
    link.rel='preconnect'
    link.href='https://api.openai.com'
    link.crossOrigin='anonymous'
    document.head.append(link)
    session=connectVoice({
      ...target,
      capabilities:()=>{
        const {state}=viewer.snapshot()
        return voiceTools({...viewer.camera(),state,work:state.settings.work,
          selection:viewer.selection(),items:host.has('items') && !host.photoOnly(),offers:host.has('offers')})
      },
      ready(){ mode('listen') },
      interrupt(){
        host.change()
        atSpeech=host.read().revision
      },
      processing(){ mode('working') },
      onTurn:calls=>apply(calls,true),
      onError,onUnavailable:listenHere,
    })
  }
  function refresh() {
    syncPhoto()
    controls.classList.toggle('reduced',viewer.scene.reduced)
    output.hidden=output.hasAttribute('data-chat') && !!document.querySelector('body:not(.visit-folded) .chat-log')
    controls.hidden=destroyed || !viewer.editable() || !session && !utterance && !viewer.available()
    if (controls.hidden && consent.open) consent.close()
  }
  refresh()
  return {
    invalidate,refresh,stop,shortcut,syncCamera,syncMenu,openOffers,trial,result,reply,change:host.change,fallback:viewer.fallback,dictate:()=>activate(true),
    openPhoto:()=>host.run('items','openPhoto',{}),
    async moveFurniture(index) {
      if(!host.unitDesign)return host.run('items','moveFurniture',{index})
      // El diseño base comparte el editor sin habilitar la carga de fotos
      // ni las API comerciales reservadas para propuestas.
      const {mountEditor}=await import('../photo/editor.js')
      if(destroyed || !viewer.available())return
      unitEditor??=mountEditor({...host,scene:viewer.scene,notify:viewer.notify,slot:document.getElementById('host-items')})
      unitEditor.open(index)
    },
    syncFurniture,focusPhoto:photoIndex=>host.run('items','focusPhoto',{photoIndex}),
    revision:()=>host.read().revision,
    compareTotal:totalClp=>apply([{name:'previewDesign',args:{totalClp}}],false),
    async text(question) {
      const calls=visitCommands(question,viewer.camera().rooms)
      if (!calls) return null
      invalidate()
      return apply(calls,false)
    },
    destroy() {
      destroyed=true
      stop()
      document.removeEventListener('keydown',escape,true)
      speaker.destroy()
      unitEditor?.destroy()
      host.destroy()
      room.onchange=null
      for (const button of camera.querySelectorAll('button')) button.onclick=null
      controls.hidden=true
    },
  }
}
