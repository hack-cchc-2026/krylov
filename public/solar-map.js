import {esc,icon} from './ui.js'
import {coordinates} from './destination.js'

const searchable=new Set(['Ñuñoa','Macul','La Reina','Providencia','Santiago','San Joaquín','Peñalolén','Las Condes'])
const symbol=path=>`<svg viewBox="0 0 24 24" aria-hidden="true" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`
const locate=symbol('<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/>')
const magnifier=symbol('<circle cx="10.5" cy="10.5" r="6.8"/><path d="m16 16 5 5"/>')
const round=n=>Number(n.toFixed(7))
const pair=({lat,lon})=>({lat,lon})
const fold=name=>name.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/^(av\.?|avda\.?|avenida|calle)\s+/,'').trim()
const partial='El mapa local solo incluye algunas calles. Puedes marcar el edificio o ingresar sus coordenadas.'

function panel(district){
  const search=searchable.has(district)
  const tip=district==='Antártica'?'Solo se comprueba el sector aproximado de la Antártica.':'Sin calles locales. Usa la cuadrícula, tu ubicación o las coordenadas.'
  return `<div class="solar-map-panel">
    <div class="map-tools">
      <div class="map-search" ${search?'':'hidden'}>${magnifier}
        <input data-place aria-label="Calle y número en ${esc(district)}" placeholder="Calle y número" maxlength="100" autocomplete="off" enterkeyhint="search">
        <button type="button" data-locate>Buscar</button>
      </div>
      <span class="map-limits" ${search?'hidden':''}>${tip}</span>
      <button type="button" data-gps aria-label="Usar mi ubicación" title="Usar mi ubicación">${locate}<span>Usar mi ubicación</span></button>
    </div>
    <div class="map-view">
      <canvas data-map tabindex="0" role="application" aria-label="Mapa de ${esc(district)}. Haz clic para marcar el edificio. Con el teclado usa las flechas para mover el punto y más o menos para cambiar el zoom."></canvas>
      <svg data-marker hidden aria-hidden="true" viewBox="0 0 34 44">
        <path d="M17 43C15 40 1 26 1 17a16 16 0 1 1 32 0c0 9-14 23-16 26Z" fill="#b54b28" stroke="#fffefa" stroke-width="1.7"/>
        <circle cx="17" cy="17" r="6" fill="#fffefa"/>
      </svg>
      <div class="map-north" aria-hidden="true">N<svg viewBox="0 0 18 20"><path fill="#193d33" d="M9 0 1 20l8-5 8 5Z"/><path fill="#86a091" d="M9 0v15l8 5Z"/></svg></div>
      <div class="map-actions">
        <button type="button" data-zoom-in aria-label="Acercar mapa">${icon('plus')}</button>
        <button type="button" data-zoom-out aria-label="Alejar mapa">${icon('minus')}</button>
      </div>
      <button type="button" data-recenter title="Volver al punto" aria-label="Volver al punto">${icon('home')}</button>
      <div class="map-credit"><a href="https://www.openstreetmap.org/copyright" rel="noopener noreferrer" target="_blank" hidden>© OpenStreetMap</a><span>SUBDERE</span></div>
    </div>
    <div class="map-foot">
      <div data-map-status role="status"></div>
      <button type="button" data-coordinates aria-expanded="false">Coordenadas ${icon('chevron')}</button>
    </div>
    <div class="map-coords" hidden>
      <label>Latitud<input data-lat name="latitude" inputmode="text" placeholder="−33.45423" maxlength="88" spellcheck="false"></label>
      <label>Longitud<input data-lon name="longitude" inputmode="text" placeholder="−70.59367" maxlength="88" spellcheck="false"></label>
    </div>
  </div>`
}

// Las calles llegan en metros relativos al centro de la consulta. Los mismos
// factores de proyección se usan para dibujar, arrastrar y leer el marcador.
function roads(ctx,streets,origin,mpp,w,h,font,highlight,pin) {
  const paths=[new Path2D(),new Path2D(),new Path2D(),new Path2D()]
  const names=[]
  for(const [name,level,points] of streets) {
    const rank=highlight && fold(name)===highlight?3:level
    const path=paths[rank]
    let previous
    for(const [east,south] of points){
      const x=origin.x+east/mpp,y=origin.y+south/mpp
      if(!previous)path.moveTo(x,y)
      else {
        path.lineTo(x,y)
        const mx=(x+previous.x)/2,my=(y+previous.y)/2
        const dx=x-previous.x,dy=y-previous.y,length=Math.hypot(dx,dy)
        if(length>25 && mx>20 && mx<w-20 && my>18 && my<h-22) {
          const text=name.replace(/^Avenida /,'Av. ')
          names.push({x:mx,y:my,text,rank,angle:Math.atan(dy/dx),weight:Math.min(length,140)+rank*120})
        }
      }
      previous={x,y}
    }
  }
  ctx.lineJoin=ctx.lineCap='round'
  const widths=[5,8,11,12].map(n=>n*Math.min(2,Math.max(.72,1/Math.sqrt(mpp))))
  for(const border of [true,false])paths.forEach((p,i)=>{
    ctx.lineWidth=widths[i]+(border?1.5:0)
    ctx.strokeStyle=border?'#ced2c5':['#fffdf7','#fffdf7','#fff3d4','#f4c89b'][i]
    ctx.stroke(p)
  })
  // Se colocan primero los ejes principales, evitando superponer nombres.
  const labels=pin?[{x:pin.x,y:pin.y-21,a:19,b:23}]:[]
  for(const {x,y,text,rank,angle} of names.sort((a,b)=>b.weight-a.weight)) {
    ctx.font=(rank?'630 12px ':'540 11px ')+font
    const r=ctx.measureText(text).width/2
    const a=Math.abs(Math.cos(angle))*r+9,b=Math.abs(Math.sin(angle))*r+9
    if(x-a<6 || x+a>w-6 || y-b<3 || y+b>h-15 || x+a>w-56 && y-b<136 || x-a<52 && y-b<64)continue
    if(x-a<108 && y+b>h-38 || x+a>w-125 && y+b>h-20)continue
    if(labels.some(l=>l.text===text || Math.abs(x-l.x)<a+l.a && Math.abs(y-l.y)<b+l.b))continue
    labels.push({x,y,a,b,text})
    ctx.save()
    ctx.translate(x,y)
    ctx.rotate(angle)
    ctx.strokeStyle='#fffdf4'
    ctx.lineWidth=3
    ctx.strokeText(text,0,0)
    ctx.fillStyle=rank===3?'#7c3820':rank?'#345144':'#5d6b5f'
    ctx.fillText(text,0,0)
    ctx.restore()
  }
}

// Fuera de la cobertura vial solo se dibujan referencias geográficas reales.
function grid(ctx,center,scale,mpp,w,h) {
  ctx.fillStyle='#61786c'
  ctx.strokeStyle='#3e685525'
  ctx.lineWidth=1
  ctx.beginPath()
  for(const horizontal of [true,false]) {
    const key=horizontal?'lat':'lon',span=horizontal?h:w
    const degrees=mpp/scale[key]
    const step=[.0005,.001,.002,.005,.01,.02,.05,.1].find(n=>n/degrees>76)??.2
    const start=Math.ceil((center[key]-span*degrees/2)/step)*step
    for(let n=start;n<center[key]+span*degrees/2;n+=step){
      const pixel=span/2+(horizontal?-1:1)*(n-center[key])/degrees
      if(horizontal){
        ctx.moveTo(0,pixel);ctx.lineTo(w,pixel)
        if(pixel>84 && pixel<h-25)ctx.fillText(n.toFixed(4)+'°',32,pixel-10)
      }else{
        ctx.moveTo(pixel,0);ctx.lineTo(pixel,h)
        if(pixel>80 && pixel<w-70)ctx.fillText(n.toFixed(4)+'°',pixel,16)
      }
    }
  }
  ctx.stroke()
}

export function mountSolarMap(host,{district,point,request,notify=()=>{}}) {
  host.innerHTML=panel(district)
  const get=selector=>host.querySelector(selector)
  const canvas=get('[data-map]'),ctx=canvas.getContext('2d')
  const marker=get('[data-marker]'),status=get('[data-map-status]')
  const address=get('[data-place]'),lookup=get('[data-locate]'),gps=get('[data-gps]')
  const lat=get('[data-lat]'),lon=get('[data-lon]'),toggle=get('[data-coordinates]')
  const zoomIn=get('[data-zoom-in]'),zoomOut=get('[data-zoom-out]')
  const font=getComputedStyle(canvas).fontFamily
  const hint='Toca el mapa para marcar el edificio. Arrastra para desplazarte.'
  let selected=point && pair(point),center=selected,municipality,sheet,road=''
  let mpp=1.3,drag,timer,revision=0,view=0,pending=false,destroyed=false
  function message(text,kind='') {
    status.textContent=text
    status.className=kind?'map-'+kind:''
  }
  function sync() {
    lat.value=selected?.lat??''
    lon.value=selected?.lon??''
  }
  function changed() {
    notify()
    clearTimeout(timer)
    revision++
    pending=gps.disabled=lookup.disabled=false
    road=''
  }
  // El callejero usa su propia proyección de Santiago. En la cuadrícula
  // geográfica la distancia entre meridianos depende de la latitud.
  function scale() {
    if(sheet?.streets.length)return sheet.scale
    const lat=sheet?.scale.lat??111200
    return {lat,lon:Math.max(1000,lat*Math.cos(center.lat*Math.PI/180))}
  }
  const screen=location=>({
    x:canvas.clientWidth/2+(location.lon-center.lon)*scale().lon/mpp,
    y:canvas.clientHeight/2+(center.lat-location.lat)*scale().lat/mpp
  })
  const from=(base,dx,dy)=>({lat:round(base.lat-dy*mpp/scale().lat),lon:round(base.lon+dx*mpp/scale().lon)})
  function draw() {
    const w=canvas.clientWidth,h=canvas.clientHeight
    if(!w || !h || destroyed)return
    const ratio=Math.min(devicePixelRatio,2.5)
    if(canvas.width!==Math.round(w*ratio) || canvas.height!==Math.round(h*ratio)) {
      canvas.width=Math.round(w*ratio)
      canvas.height=Math.round(h*ratio)
    }
    ctx.setTransform(ratio,0,0,ratio,0,0)
    ctx.clearRect(0,0,w,h)
    marker.toggleAttribute('hidden',!selected || !center)
    if(!center)return
    ctx.textAlign='center'
    ctx.textBaseline='middle'
    ctx.font='520 11px '+font
    const streets=sheet?.streets || []
    const pin=selected && screen(selected)
    if(streets.length)roads(ctx,streets,screen(sheet.point),mpp,w,h,font,road,pin)
    else grid(ctx,center,scale(),mpp,w,h)
    get('.map-credit a').hidden=!streets.length
    get('.map-credit span').hidden=!!streets.length || !municipality
    if(pin){
      marker.style.left=pin.x+'px'
      marker.style.top=pin.y+'px'
    }
    if(municipality && !streets.length) {
      const {x,y}=screen(municipality)
      ctx.fillStyle='#407264'
      ctx.beginPath();ctx.arc(x,y,5,0,2*Math.PI);ctx.fill()
      ctx.font='640 12px '+font
      ctx.lineWidth=4;ctx.strokeStyle='#e7e9df'
      const caption='Municipalidad de '+district
      ctx.strokeText(caption,x,y+17,w-110)
      ctx.fillText(caption,x,y+17,w-110)
    }
    const meters=[10,20,50,100,200].find(n=>n/mpp>=35)??200
    const length=meters/mpp
    ctx.fillStyle='#fffefac9'
    ctx.fillRect(8,h-34,length+12,27)
    ctx.font='610 11px '+font
    ctx.strokeStyle=ctx.fillStyle='#243d34'
    ctx.lineWidth=1.5
    ctx.fillText(meters+' m',14+length/2,h-24)
    ctx.beginPath()
    ctx.moveTo(14,h-17);ctx.lineTo(14,h-13);ctx.lineTo(14+length,h-13);ctx.lineTo(14+length,h-17)
    ctx.stroke()
    zoomIn.disabled=mpp<=.2
    zoomOut.disabled=mpp>=2
  }
  async function refresh(location) {
    const current=++view
    try {
      const result=await request({type:'solarMap',district,...location})
      if(destroyed || current!==view)return
      if(!location)municipality=result.point
      sheet=result
      center??=result.point??{lat:-63,lon:-70}
      if(!selected && searchable.has(district) && !result.streets.length)message(partial)
    } catch(error) {
      if(destroyed || current!==view)return
      if(!center || !selected || location===selected)message(error.message,'error')
      if(sheet?.point)center=sheet.point
    }
    draw()
  }
  function choose(coords,text,source,street='') {
    changed()
    road=fold(street)
    selected={lat:round(coords.lat),lon:round(coords.lon)}
    if(source!=='address')address.value=''
    sync()
    if(source!=='map'){
      center=selected
      mpp=source==='address'?1.25:.85
      if(source==='gps')refresh(center)
    }
    message(text,'chosen')
    draw()
  }
  function mark(coords) {
    choose(coords,'Punto marcado. Arrástralo para ajustar la ubicación.','map')
  }
  function zoom(factor) {
    mpp=Math.max(.2,Math.min(2,mpp*factor))
    draw()
  }
  zoomIn.onclick=()=>zoom(.66)
  zoomOut.onclick=()=>zoom(1/.66)
  get('[data-recenter]').onclick=()=>{
    center=selected??municipality
    mpp=1.3
    refresh(center)
    draw()
  }
  canvas.onpointerdown=e=>{
    if(e.button!==0 || !center || drag)return
    canvas.setPointerCapture(e.pointerId)
    const pin=selected && screen(selected)
    const onPin=pin && Math.abs(pin.x-e.offsetX)<18 && pin.y-e.offsetY>=0 && pin.y-e.offsetY<=43
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,center,pin:onPin && selected}
  }
  canvas.onpointermove=e=>{
    if(drag?.id!==e.pointerId)return
    const dx=drag.x-e.clientX,dy=drag.y-e.clientY
    if(!drag.moving && Math.hypot(dx,dy)<5)return
    drag.moving=true
    if(drag.pin){
      const next=from(drag.pin,-dx,-dy)
      const {x,y}=screen(next)
      if(x>8 && x<canvas.clientWidth-8 && y>14 && y<canvas.clientHeight-6)mark(next)
      return
    }
    center=from(drag.center,dx,dy)
    draw()
  }
  canvas.onpointerup=e=>{
    if(drag?.id!==e.pointerId)return
    if(drag.moving && !drag.pin)refresh(center)
    if(!drag.moving && !drag.pin){
      const rect=canvas.getBoundingClientRect()
      mark(from(center,e.clientX-rect.x-rect.width/2,e.clientY-rect.y-rect.height/2))
    }
    drag=null
  }
  canvas.onlostpointercapture=()=>{drag=null}
  canvas.onkeydown=e=>{
    if(!center)return
    const step=e.shiftKey?20:4
    const moves={ArrowUp:[0,-step],ArrowDown:[0,step],ArrowLeft:[-step,0],ArrowRight:[step,0],' ':[0,0],Enter:[0,0]}
    if(Object.hasOwn(moves,e.key)){
      e.preventDefault()
      const next=from(selected??center,...moves[e.key])
      const {x,y}=screen(next)
      if(x<25 || x>canvas.clientWidth-25 || y<50 || y>canvas.clientHeight-25) {
        center=next
        refresh(center)
      }
      mark(next)
    }else if(['+','=','-'].includes(e.key)){
      e.preventDefault()
      zoom(e.key==='-'?1/.66:.66)
    }
  }
  address.oninput=()=>{
    changed()
    selected=null
    sync()
    message(address.value.trim()?'Escribe la calle y el número y pulsa Buscar.':hint)
    draw()
  }
  address.onkeydown=e=>{
    if(e.key==='Enter'){e.preventDefault();lookup.click()}
  }
  lookup.onclick=async()=>{
    const parts=address.value.trim().match(/^(.+?)[,\s]+(?:n[º°.]*\s*|#\s*)?(\d{1,7}[a-z]?)$/i)
    if(!parts){
      message('Indica calle y número, sin incluir la comuna.','error')
      address.focus()
      return
    }
    changed()
    const current=revision
    pending=lookup.disabled=true
    message('Buscando en '+district+'…')
    try {
      const result=await request({type:'solarPoint',district,street:parts[1],number:parts[2]})
      if(current!==revision)return
      if(!result.point)throw new Error('No encontramos esa dirección. Marca el punto en el mapa o ingresa sus coordenadas.')
      view++
      sheet=result
      const hint=result.point.source==='municipality'?'Sede municipal · SUBDERE.':'Ubicación aproximada.'
      choose(result.point,hint+' Arrastra el punto para ajustarlo.','address',parts[1])
    } catch(e) {
      if(current===revision)message(e.message,'error')
    } finally {
      if(current===revision)pending=lookup.disabled=false
    }
  }
  gps.onclick=()=>{
    changed()
    selected=null
    address.value=''
    sync()
    draw()
    const current=revision
    pending=gps.disabled=true
    message('Buscando tu ubicación…')
    const fail=()=>{
      if(current!==revision)return
      pending=gps.disabled=false
      message('No pudimos ubicarte. Marca el edificio o ingresa sus coordenadas.','error')
    }
    if(!navigator.geolocation)return fail()
    try {
      navigator.geolocation.getCurrentPosition(({coords})=>{
        if(current!==revision)return
        choose({lat:coords.latitude,lon:coords.longitude},
          'Precisión aprox. '+Math.ceil(coords.accuracy)+' m. Confirma el punto del edificio.','gps')
      },fail,{enableHighAccuracy:true,timeout:12000,maximumAge:0})
    } catch {fail()}
  }
  toggle.onclick=()=>{
    const fields=get('.map-coords')
    fields.hidden=!fields.hidden
    toggle.setAttribute('aria-expanded',String(!fields.hidden))
    if(!fields.hidden)lat.focus()
  }
  lat.oninput=lon.oninput=e=>{
    changed()
    selected=null
    address.value=''
    // Al pegar un par de coordenadas, distribuirlo en los dos campos.
    try {
      const value=coordinates(e.target.value)
      lat.value=value.lat
      lon.value=value.lon
    } catch { /* Puede tratarse de una única coordenada. */ }
    try {
      selected=coordinates(lat.value+';'+lon.value)
      center=selected
      mpp=.85
      timer=setTimeout(()=>refresh(selected),240)
      message('Punto ubicado por coordenadas.','chosen')
    } catch {
      message('Completa la latitud y la longitud en grados decimales.')
    }
    draw()
  }
  function read(){
    if(pending)throw new Error('Espera a que termine la búsqueda o marca el punto en el mapa.')
    if(selected)return pair(selected)
    if(address.value.trim())throw new Error('Busca la dirección o marca el edificio en el mapa.')
    if(lat.value || lon.value)throw new Error('Revisa la latitud y la longitud. Usa grados decimales con signo negativo.')
    throw new Error('Marca el edificio en el mapa o indica su ubicación.')
  }
  const observer=new ResizeObserver(draw)
  observer.observe(canvas)
  sync()
  message(selected?'Ubicación guardada. Toca el mapa para ajustarla.':hint)
  refresh().then(()=>{
    if(!destroyed && point && !revision)refresh(selected)
  })
  return {read,destroy(){
    destroyed=true
    revision++
    clearTimeout(timer)
    observer.disconnect()
  }}
}
