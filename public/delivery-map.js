import { esc } from './ui.js'

// Las calles llegan proyectadas en metros desde el servidor local. La vía
// buscada conserva el color de la marca. Nunca se envían datos a un mapa.
const roadKey=text=>text.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
  .replace(/^(av\.?|avda\.?|avenida|calle)\s+/,'').trim()
export function neighborhood(streets,street) {
  if(!streets?.length)return ''
  const labels=[],paths=['','','']
  let address=''
  const key=roadKey(street)
  for(const [name,level,points] of streets) {
    const d='M'+points.map(([x,y])=>x+' '+y).join('L')
    const main=roadKey(name)===key
    if(main)address+=d
    else paths[level]+=d
    for(let i=1;i<points.length;i++){
      const [x0,y0]=points[i-1], [x1,y1]=points[i]
      const x=(x0+x1)/2,y=(y0+y1)/2
      if(Math.abs(x)>245 || Math.abs(y)>132 || Math.hypot(x,y)<65)continue
      let angle=Math.atan2(y1-y0,x1-x0)*180/Math.PI
      if(angle>90)angle-=180
      if(angle< -90)angle+=180
      const text=name.replace(/^Avenida /,'Av. ')
      const length=Math.hypot(x1-x0,y1-y0)
      if(length>50 && text.length<=25)labels.push({x,y,text,angle,weight:length+level*80+(main?800:0)})
    }
  }
  const chosen=[]
  for(const label of labels.sort((a,b)=>b.weight-a.weight)){
    if(chosen.some(l=>l.text===label.text || Math.hypot(l.x-label.x,l.y-label.y)<170))continue
    chosen.push(label)
    if(chosen.length===4)break
  }
  return '<svg role="img" aria-label="Punto de entrega aproximado, norte arriba" viewBox="-340 -152 680 304">'+
    paths.map((path,i)=>'<path d="'+path+'" stroke="#fffdf7" stroke-width="'+[8,13,18][i]+'"/>').join('')+
    '<path d="'+address+'" stroke="#abbbac" stroke-width="14"/>'+
    chosen.map(({x,y,text,angle})=>'<text transform="translate('+x+' '+y+') rotate('+angle+')" y="-8">'+esc(text)+'</text>').join('')+
    '<g fill="#a34223" stroke="#fff" stroke-width="4"><path d="M0 0 C-8 -9 -25 -27 -25 -41 A25 25 0 1 1 25 -41 C25 -27 8 -9 0 0Z"/><circle cy="-41" r="8" fill="#fff"/></g></svg>'+
    '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>'
}
