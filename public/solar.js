// Posición geocéntrica según Meeus, con las correcciones que emplea NOAA.
// El acimut se mide en sentido horario desde el norte geográfico. En la
// planta, la derecha es +X y el borde inferior +Z. La cámara es independiente.
const rad = Math.PI/180
const sin = x => Math.sin(x*rad)
const cos = x => Math.cos(x*rad)
const turn = x => ((x % 360) + 360) % 360
const minute = 60000

export function sunAt({lat,lon,north},time) {
  const days = Number(time)/86400000 - 10957.5
  const t = days/36525
  const mean = turn(280.46646+t*(36000.76983+t*.0003032))
  const anomaly = turn(357.52911+t*(35999.05029-.0001537*t))
  const e = .016708634 - t*(.000042037+.0000001267*t)
  const center = (1.914602-t*(.004817+t*.000014))*sin(anomaly)
    + (.019993-.000101*t)*sin(2*anomaly) + .000289*sin(3*anomaly)
  const omega = 125.04-1934.136*t
  const longitude = mean + center - .00569 - .00478*sin(omega)
  const tilt = 23+(26+(21.448-t*(46.815+t*(.00059-.001813*t)))/60)/60 + .00256*cos(omega)
  const dec = Math.asin(sin(tilt)*sin(longitude))/rad
  const a = Math.tan(rad*tilt/2)**2
  const correction = (a*sin(2*mean) - 2*e*sin(anomaly) + 4*e*a*sin(anomaly)*cos(2*mean)
    - .5*a*a*sin(4*mean) - 1.25*e*e*sin(2*anomaly))/rad
  const hour = turn((Number(time)/minute%1440)/4 + lon + correction) - 180
  const up = sin(lat)*sin(dec) + cos(lat)*cos(dec)*cos(hour)
  const altitude = Math.asin(Math.min(1,Math.max(-1,up)))/rad
  const east = -cos(dec)*sin(hour)
  const pole = cos(lat)*sin(dec) - sin(lat)*cos(dec)*cos(hour)
  const azimuth = turn(Math.atan2(east,pole)/rad)
  const bearing = turn(azimuth+north)
  return {altitude,azimuth,bearing,x:sin(bearing)*cos(altitude),y:up,z:-cos(bearing)*cos(altitude)}
}

const formats = new Map()
function formatter(zone) {
  if (!formats.has(zone)) {
    const options={timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hourCycle:'h23',hour:'2-digit',minute:'2-digit'}
    try { formats.set(zone,new Intl.DateTimeFormat('en-CA',options)) }
    catch (error) {
      if (zone!=='America/Coyhaique') throw error
      // Navegadores con tzdata anterior a marzo de 2025, para fechas de 2026 en adelante.
      formats.set(zone,formatter('America/Punta_Arenas'))
    }
  }
  return formats.get(zone)
}
export function localTime(zone,time=Date.now()) {
  const {year,month,day,hour,minute}=Object.fromEntries(formatter(zone).formatToParts(time).map(p=>[p.type,p.value]))
  return {date:year+'-'+month+'-'+day,clock:hour+':'+minute,minutes:60*Number(hour)+Number(minute)}
}

// Buscar los extremos del día civil en vez de asumir 24 h. En Chile hay
// días de 23 y de 25 h. La barra recorre instantes reales y consecutivos.
function dayStart(zone,midnight) {
  const date = new Date(midnight).toISOString().slice(0,10)
  let low = midnight/minute-1, high=low+12*60
  while(high-low>1){
    const mid=Math.floor((low+high)/2)
    if(localTime(zone,mid*minute).date<date)low=mid
    else high=mid
  }
  return high*minute
}
export function solarDay(site,date) {
  const epoch = Date.parse(date+'T00:00:00Z')
  if (!Number.isFinite(epoch) || new Date(epoch).toISOString().slice(0,10)!==date) throw Error('Fecha no válida')
  const start = dayStart(site.zone,epoch)
  const end = dayStart(site.zone,epoch+86400000)
  const length = (end-start)/minute
  const stamp = i=>start+i*minute
  const local = i=>localTime(site.zone,stamp(i))
  // Primer y último contacto del borde solar con un horizonte despejado.
  const daylight = i=>sunAt(site,stamp(i)).altitude >= -.833
  function crossing(lo,hi) {
    const before = daylight(lo)
    if (before===daylight(hi)) return null
    for(let i=0;i<18;i++) {
      const t=(hi+lo)/2
      if(daylight(t)===before)lo=t
      else hi=t
    }
    return Math.round((hi+lo)/2)
  }
  const rise=crossing(0,length/2),set=crossing(length/2,length)
  const offsets = new Set([0,Math.floor(length/2),length-1].map(i=>i-local(i).minutes))
  function atClock(minutes) {
    const instant = Array.from(offsets,d=>minutes+d).find(i=>i>=0 && i<length && local(i).minutes===minutes)
    if (instant!==undefined) return instant
    // Un salto de hora omite una hora civil. Avanzar a la siguiente disponible.
    for(let i=0;i<length;i++) if (local(i).minutes>=minutes) return i
    return length-1
  }
  return {date,start,end,length,stamp,local,rise,set,atClock}
}
