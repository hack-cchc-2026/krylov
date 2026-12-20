// El presupuesto afecta únicamente al filtro de bordes. Mantener los píxeles
// del lienzo y la exposición al iniciar un gesto evita un salto de nitidez.
// Seis cuadros lentos en una ventana corta distinguen la saturación sostenida
// de una pausa al cargar una textura, redimensionar o volver de otra pestaña.
export function motionQuality() {
  let previous=0, pressure=0, fallbackUntil=0
  return (now,moving)=>{
    const dt=now-previous
    if(!moving || !previous || dt>100)pressure=0
    else if(now>fallbackUntil)pressure=Math.max(0,pressure+(dt>24?1:-.45))
    previous=moving?now:0
    if(pressure>=6){
      pressure=0
      fallbackUntil=now+6000
    }
    return moving && now<fallbackUntil
  }
}

// Three reserva memoria de GPU al usar el destino. Ajustar también los que
// están inactivos libera el tamaño anterior sin reservar el nuevo por adelantado.
export function lightBuffers(owner, full, half) {
  let width, height, listening=false
  function release() {
    listening=false
    if (!owner.hidden) return
    for (const target of full) target.dispose()
    for (const target of half) target.dispose()
  }
  return (w,h)=>{
    // Al ocultar la pestaña se descartan solo los destinos transitorios.
    // La siguiente pasada los vuelve a escribir antes de leerlos.
    if (!listening && !owner.hidden) {
      owner.addEventListener('visibilitychange',release,{once:true})
      listening=true
    }
    if (width===w && height===h) return
    width=w
    height=h
    for (const target of full) target.setSize(w,h)
    for (const target of half) target.setSize(Math.ceil(w/2),Math.ceil(h/2))
  }
}
