// No se envía el resultado del visor a un servicio de lectura en la nube.
// La preferencia solo identifica una voz instalada, nunca la visita.
const preference='habita.playback'
const priority=voice=>{
  const locale=voice.lang.toLowerCase().replace('_','-')
  const index=['es-419','es-mx','es-us','es-cl','es'].indexOf(locale)
  return index===-1?5:index
}

export function playback(select) {
  const synth=window.speechSynthesis
  let preferred='', voices=[]
  try { preferred=localStorage.getItem(preference) || '' } catch { /* Navegación privada. */ }
  function refresh() {
    voices=(synth?.getVoices?.() ?? [])
      .filter(v=>v.localService && /^es(?:[-_]|$)/i.test(v.lang) && v.voiceURI)
      .sort((a,b)=>priority(a)-priority(b))
    voices=[...new Map(voices.map(v=>[v.voiceURI,v])).values()]
    const options=voices.map(v=>new Option(v.name+' · '+v.lang,v.voiceURI))
    if (voices.length) options.unshift(new Option('Voz local','auto'))
    select.replaceChildren(new Option('Solo texto',''),...options)
    select.disabled=!voices.length || !window.SpeechSynthesisUtterance
    select.value=options.some(o=>o.value===preferred)?preferred:''
    select.title=select.disabled?'Sin voz local en español. Las respuestas se muestran en pantalla.':
      'Voz local elige español latino si está instalado. También puedes elegir una voz específica.'
  }
  select.onchange=()=>{
    preferred=select.value
    try { localStorage.setItem(preference,preferred) } catch { /* Se conserva en esta visita. */ }
  }
  synth?.addEventListener?.('voiceschanged',refresh)
  refresh()
  return {
    line(text) {
      if (select.disabled || !select.value) return
      const voice=select.value==='auto'?voices[0]:voices.find(v=>v.voiceURI===select.value)
      if (!voice) return
      const line=new SpeechSynthesisUtterance(text)
      line.voice=voice
      line.lang=voice.lang
      return line
    },
    destroy() {
      select.onchange=null
      synth?.removeEventListener?.('voiceschanged',refresh)
    },
  }
}
