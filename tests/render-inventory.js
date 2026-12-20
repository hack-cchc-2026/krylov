// Proyección sobre la fachada ilustrativa de Olivo. Las coordenadas siguen
// el borde de cada losa, en píxeles de la foto original de 1672 × 941.
export function drawInventory(ctx,t) {
  const ease=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x)}
  const line=(path,progress,width,color,fill)=>{
    if(progress<=0)return
    ctx.save()
    ctx.beginPath()
    let length=0
    for(const [i,[x,y]] of path.entries()) {
      if(!i)ctx.moveTo(x,y)
      else {
        length+=Math.hypot(x-path[i-1][0],y-path[i-1][1])
        ctx.lineTo(x,y)
      }
    }
    if(fill) {
      ctx.fillStyle=fill
      ctx.fill()
    }
    ctx.setLineDash([length*progress,length+1])
    ctx.strokeStyle=color
    ctx.lineWidth=width
    ctx.lineJoin='round'
    ctx.stroke()
    ctx.restore()
  }
  // Lectura ascendente de la fachada y selección de la unidad de esquina.
  const slabs=[[881,921,901],[794,814,804],[705,705,707],[613,598,611],
    [525,489,525],[435,382,434],[349,274,344],[286,151,258]]
  ctx.save()
  for(const [i,[left,corner,right]] of slabs.entries()) {
    const age=t-i*.095
    ctx.globalAlpha=.63*(1-ease((age-.49)/.85))
    line([[851,left],[1325,corner],[1341,corner+1],[1491,right]],ease(age/.62),1.65,'#ffedbd')
  }
  ctx.restore()
  const focus=ease((t-.64)/.74)
  const balcony=[[1047,511],[1326,489],[1344,490],[1485,523],[1485,609],[1341,598],[1326,598],[1047,607],[1047,511]]
  ctx.save()
  ctx.shadowBlur=21
  ctx.shadowColor='#ffbd62'
  ctx.globalAlpha=focus
  line(balcony,focus,2.25,'#fff8d6','rgba(246,169,66,.18)')
  ctx.restore()
  line([[1192,499],[1192,425],[1236,381]],ease((t-1.28)/.52),1.6,'#fff6d9')
  ctx.globalAlpha=ease((t-1.35)/.28)
  ctx.fillStyle='#fff6df'
  ctx.beginPath()
  ctx.arc(1192,499,5,0,Math.PI*2)
  ctx.fill()
  ctx.globalAlpha=ease((t-1.62)/.37)
  ctx.beginPath()
  ctx.roundRect(1226,352,103,55,28)
  ctx.fill()
  ctx.fillStyle='#142b25'
  ctx.font='600 29px "Instrument Sans", sans-serif'
  ctx.textAlign='center'
  ctx.fillText('604',1277,390)
}
