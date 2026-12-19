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
