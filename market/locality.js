import {directStore} from './shops.js'
import municipalities from './communes.json' with {type:'json'}

// Directorios consultados el 15 de diciembre de 2026. Un punto de referencia
// por comuna y cadena. La presencia no garantiza retiro de bultos, despacho
// desde esa sucursal ni existencias. Se excluyen los centros de distribución.
const ikea = 'https://www.ikea.com/cl/es/customer-service/services/delivery/'
const sodimac = 'https://www.sodimac.cl/static/bases/csh/bases-construyendo-suenos-hogar-2026.pdf'
const rosen = 'https://www.rosen.cl/soportes-auditoria'

const stores = {
  'IKEA Chile': {
    source: ikea,
    branches: {
      'Las Condes': 'Parque Arauco · Kennedy 5601', Cerrillos: 'Plaza Oeste · Américo Vespucio 1501',
    },
    // Solo puntos que IKEA identifica expresamente en su directorio.
    pickup: {
      Quilicura: 'Sodimac Quilicura', Huechuraba: 'Sodimac Huechuraba', Independencia: 'Falabella Independencia',
      Santiago: 'Falabella Puente', 'Estación Central': 'Sodimac Estación Central', 'San Miguel': 'Sodimac San Miguel',
      'La Florida': 'Falabella Plaza Vespucio', 'Puente Alto': 'Sodimac Puente Alto', Peñalolén: 'Sodimac Quilín',
      'El Bosque': 'Sodimac El Bosque', 'San Bernardo': 'Sodimac San Bernardo', Providencia: 'Falabella Costanera Center',
      Ñuñoa: 'Sodimac Ñuñoa', 'La Reina': 'Sodimac La Reina', Maipú: 'Falabella Arauco Maipú',
      Melipilla: 'Falabella Melipilla', Talagante: 'Sodimac Talagante',
      Arica: 'Falabella Arica', Iquique: 'Falabella Iquique', 'Alto Hospicio': 'Sodimac Alto Hospicio',
      Antofagasta: 'Falabella Antofagasta', Calama: 'Falabella Calama', Copiapó: 'Sodimac Copiapó',
      Vallenar: 'Sodimac Vallenar', 'La Serena': 'Falabella La Serena', Coquimbo: 'Sodimac Coquimbo',
      Ovalle: 'Falabella Ovalle', Puchuncaví: 'Sodimac Maitencillo', 'La Calera': 'Falabella La Calera',
      'San Felipe': 'Falabella San Felipe', Quillota: 'Sodimac Quillota', Quilpué: 'Falabella Quilpué',
      'Viña del Mar': 'Falabella Viña del Mar', Valparaíso: 'Falabella Valparaíso', 'San Antonio': 'Sodimac San Antonio',
      Rancagua: 'Falabella Rancagua', 'San Fernando': 'Falabella San Fernando', 'Santa Cruz': 'Sodimac Santa Cruz',
      Curicó: 'Falabella Curicó', Talca: 'Falabella Talca', Linares: 'Sodimac Linares', Chillán: 'Sodimac Chillán',
      Concepción: 'Falabella Concepción', Talcahuano: 'Falabella Plaza El Trébol', Hualpén: 'Sodimac Autopista Talcahuano',
      Coronel: 'Sodimac Coronel', 'Los Ángeles': 'Falabella Los Ángeles', Angol: 'Falabella Express Angol',
      Temuco: 'Falabella Temuco', Pucón: 'Falabella Pucón', Villarrica: 'Sodimac Villarrica II',
      Valdivia: 'Falabella Valdivia', Osorno: 'Falabella Osorno', 'Puerto Montt': 'Falabella Puerto Montt',
      Castro: 'Falabella Mall Castro', Coyhaique: 'Sodimac Coyhaique', 'Punta Arenas': 'Falabella Punta Arenas',
    },
  },
  Sodimac: {
    source: sodimac + '#page=8',
    branches: {
      Arica: 'Santa María 2985', Iquique: 'Héroes de la Concepción 2311', 'Alto Hospicio': 'Los Aromos 2780',
      Antofagasta: 'Pedro Aguirre Cerda 10578', Calama: 'Balmaceda 3398', Copiapó: 'Los Carrera 4723',
      Vallenar: 'Huasco 175', 'La Serena': 'Balmaceda 2885', Coquimbo: 'Ruta 5 Norte 849',
      Ovalle: 'Prolongación Benavente 1075', Puchuncaví: 'Maitencillo · Marbella, local 1',
      'Viña del Mar': '15 Norte 961', Valparaíso: 'Constructor · Yungay 2516',
      'La Calera': 'Prolongación J. J. Pérez 12010', 'San Felipe': 'Tocornal 2810', Quilpué: 'Freire 1351',
      Quillota: 'Ramón Freire 1551', 'San Antonio': '21 de Mayo 950',
      'San Miguel': 'Gran Avenida José Miguel Carrera 5508', 'Lo Barnechea': 'Constructor · Las Condes 12422',
      'San Bernardo': 'Jorge Alessandri Rodríguez 20040', Ñuñoa: 'Américo Vespucio Sur 925',
      'Las Condes': 'Kennedy 5601', Huechuraba: 'Américo Vespucio 1737', 'La Reina': 'Jorge Alessandri 1347',
      'Estación Central': 'San Francisco de Borja 402', 'El Bosque': 'Gran Avenida José Miguel Carrera 10375',
      'Puente Alto': 'Concha y Toro 1315', Maipú: 'Pajaritos 4444', 'La Florida': 'Américo Vespucio 7310',
      Cerrillos: 'Américo Vespucio 1501', Melipilla: 'Vicuña Mackenna 1415', Quilicura: 'Manuel A. Matta 581',
      Talagante: 'Libertador Bernardo O’Higgins 2337', Independencia: 'Echeverría 985', Peñalolén: 'Altos del Parque 5800',
      Rancagua: 'Albert Einstein 297', 'San Fernando': 'Libertador B. O’Higgins 0450', 'Santa Cruz': 'Rafael Casanova 412',
      Curicó: 'Carlos Condell 1192', Talca: 'Circunvalación, 2 Norte 3344', Linares: 'León Bustos 0376',
      Chillán: 'Ecuador 599', 'Los Ángeles': 'Alemania 850', Concepción: 'Los Carrera Poniente 301',
      Talcahuano: 'Mallplaza Trébol · Jorge Alessandri 3177', Hualpén: 'Autopista Concepción–Talcahuano 9200',
      Coronel: 'Carlos Prat 0901', Angol: 'Bernardo O’Higgins 1744', Temuco: 'Caupolicán 0457',
      Villarrica: 'Saturnino Epulef, km 0,1', Valdivia: 'Picarte 3349', Osorno: 'René Soriano 2619',
      'Puerto Montt': 'Presidente Ibáñez 650', Castro: 'Ruta 5 Norte 2456, Ten Ten', Coyhaique: 'Ogana 869',
      'Punta Arenas': 'Eduardo Frei Montalva 01400',
    },
  },
  'Rosen Chile': {
    source: rosen,
    branches: {
      'Las Condes': 'Kennedy 5413', Vitacura: 'Nueva Costanera 3403', Providencia: 'Andrés Bello 2447',
      Ñuñoa: 'Outlet · Irarrázaval 1700', Maipú: 'Outlet · Lo Espejo 943',
      Huechuraba: 'Outlet · Américo Vespucio 1789', Quilicura: 'Outlet · San Ignacio 300',
      'La Florida': 'Outlet · Av. La Florida 8988', 'San Joaquín': 'Outlet · Carlos Valdovinos 200',
      'La Serena': 'Outlet · Ruta 5 Norte con Regimiento Arica', 'Viña del Mar': 'Libertad 1348',
      Concepción: 'Outlet · Freire 368', 'San Pedro de la Paz': 'Outlet · Portal de San Pedro 4850',
      Talcahuano: 'Jorge Alessandri 3177', Temuco: 'Alemania 671', Valdivia: 'Outlet · Ramón Picarte 2641',
      'Puerto Montt': 'Juan de Soler Manfredini 131',
    },
  },
}

// Se enlaza la página del anexo que identifica la sucursal. Dos directorios
// agrupan locales bajo la ciudad de Concepción. Para la comuna exacta se
// usa la dirección publicada por cada centro comercial.
const page = (number, names) => Object.fromEntries(names.map(name => [name, sodimac + '#page=' + number]))
const localSources = {
  Sodimac: {
    ...page(7, ['Arica', 'Iquique', 'Alto Hospicio', 'Antofagasta', 'Calama']),
    ...page(9, ['Rancagua', 'San Fernando', 'Santa Cruz', 'Curicó', 'Talca', 'Linares', 'Chillán', 'Los Ángeles',
      'Concepción', 'Hualpén', 'Coronel', 'Angol', 'Temuco', 'Villarrica', 'Valdivia', 'Osorno', 'Puerto Montt',
      'Castro', 'Coyhaique', 'Punta Arenas']),
    Talcahuano: 'https://www.mallplaza.com/cl/trebol/tiendas',
  },
  'Rosen Chile': { 'San Pedro de la Paz': 'https://www.araucopremiumoutletsanpedro.cl/tiendas/rosen' },
}

export const districts = Object.keys(municipalities).sort((a,b) => a.localeCompare(b, 'es-CL'))

// SUBDERE publica los municipios. La distancia entre edificios consistoriales
// permite ordenar comunas, sin estimar el recorrido de despacho a una vivienda.
function distance([lat1,lon1],[lat2,lon2]) {
  const rad = Math.PI / 180
  const a = Math.sin((lat2-lat1)*rad/2)**2 +
    Math.cos(lat1*rad)*Math.cos(lat2*rad)*Math.sin((lon2-lon1)*rad/2)**2
  return 12742 * Math.asin(Math.sqrt(a))
}
const locations = new Map()
function closest(supplier,district) {
  const store=stores[supplier]
  const origin=municipalities[district]
  if (!origin) return {level:2,text:'Consultar cobertura en '+district,source:store.source}
  const areas=[...Object.keys(store.branches),...Object.keys(store.pickup || {})]
  const [area,km]=areas.map(d=>[d,distance(origin,municipalities[d])]).sort((a,b)=>a[1]-b[1])[0]
  if (km>50) return {level:2,text:'Consultar cobertura en '+district,source:store.source}
  const branch=store.branches[area]
  const address=branch || store.pickup[area]
  const source=localSources[supplier]?.[area] || store.source
  const text=(branch?'Tienda en ':'Punto de retiro en ')+area
  if (area===district) return {level:branch?0:1,address,source,text}
  const approxKm=Math.round(km)
  return {level:2,address,source,text:text+' · '+approxKm+' km entre municipios',approxKm}
}

export function nearby(item, district) {
  if (directStore(item.supplier) && (!item.seller || item.seller===item.supplier)) return {level:2,text:'Tienda en línea · Consultar despacho en '+district,source:item.url}
  if (item.seller && item.seller.toLowerCase() !== item.supplier.toLowerCase())
    return { level:3, text:'Vendedor externo · despacho por consultar', source:item.url }
  const key=item.supplier+'|'+district
  if (!locations.has(key)) locations.set(key,closest(item.supplier,district))
  return locations.get(key)
}
