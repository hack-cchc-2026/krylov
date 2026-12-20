// Animación breve entre guardar un lote por pisos y ver la lista: los niveles
// caen y se apilan sobre la maqueta del edificio. Es solo presentación; las
// unidades ya están guardadas cuando empieza.
const visibleLevels=10
const drop=380
const crownTime=300
const hold=250

// Tiempos en ms. Los pisos entran de abajo hacia arriba y la azotea cierra el
// edificio. El conjunto queda por debajo de 1,5 s aunque el lote sea enorme.
export function schedule(count) {
  const levels=Math.max(1,Math.min(visibleLevels,Math.floor(count)||1))
  const perFloor=Math.min(160,900/levels)
  const crownAt=Math.round((levels-1)*perFloor+drop-80)
  return {levels,perFloor:Math.round(perFloor),drop,crownAt,total:crownAt+crownTime}
}

const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches

export async function construction(main,units) {
  if(reduced())return
  const {facade}=await import('./unit-building.js')
  const floors=[...Map.groupBy(units,u=>Number(u.floor))].sort(([a],[b])=>a-b)
  const shown=floors.slice(-visibleLevels)
  const time=schedule(shown.length)
  const first=units[0]
  main.innerHTML=`<section class="constructing" role="status" aria-live="polite">
    <div class="constructing-head"><h2></h2><p></p></div>
    <div class="tower" aria-hidden="true"></div>
    <div class="constructing-foot"><b></b><button type="button" class="skip">Omitir</button></div>
  </section>`
  const section=main.querySelector('.constructing')
  section.querySelector('h2').textContent=first.project || (units.length+' unidades')
  section.querySelector('p').textContent=[first.district,floors.length+(floors.length===1?' piso':' pisos'),units.length+' unidades'].filter(Boolean).join(' · ')
  const tower=section.querySelector('.tower')
  tower.innerHTML=facade(shown)
  const label=section.querySelector('b')
  const timers=[]
  const levels=[...tower.querySelectorAll('.level')]
  levels.forEach((level,i)=>{
    level.style.setProperty('--delay',Math.round(i*time.perFloor)+'ms')
    // El número avanza sobre el total del lote, aunque la maqueta dibuje solo diez niveles.
    const ordinal=Math.round((i+1)*floors.length/levels.length)
    timers.push(setTimeout(()=>{label.textContent='Construyendo piso '+ordinal+' de '+floors.length+'…'},i*time.perFloor))
  })
  label.textContent='Construyendo piso 1 de '+floors.length+'…'
  const crown=tower.querySelector('.crown')
  crown.style.setProperty('--delay',time.crownAt+'ms')
  section.dataset.state='building'
  const skip=section.querySelector('.skip')
  skip.focus({preventScroll:true})

  await new Promise(resolve=>{
    function finish() {
      timers.forEach(clearTimeout)
      document.removeEventListener('keydown',onKey)
      removeEventListener('pagehide',finish)
      section.removeEventListener('click',finish)
      resolve()
    }
    const onKey=event=>{if(event.key==='Escape' || event.key==='Enter')finish()}
    document.addEventListener('keydown',onKey)
    addEventListener('pagehide',finish)
    section.addEventListener('click',finish)
    crown.addEventListener('animationend',()=>{
      section.dataset.state='done'
      label.textContent='Proyecto listo · '+units.length+' unidades'
      skip.hidden=true
      timers.push(setTimeout(finish,hold))
    },{once:true})
    // Respaldo si el navegador no emite animationend (pestaña oculta, etc.).
    timers.push(setTimeout(finish,time.total+hold+400))
  })
}
