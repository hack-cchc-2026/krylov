// Las comunas proceden de market/communes.json. Las reglas de horario
// de verano las aplica Intl en la fecha elegida, sin fijar desfases UTC.
// https://data.iana.org/time-zones/tzdb/zone1970.tab
const aysen = new Set(['Coyhaique','Lago Verde','Aysén','Cisnes','Guaitecas','Cochrane',"O'Higgins",'Tortel','Chile Chico','Río Ibáñez'])
const magallanes = new Set(['Punta Arenas','Laguna Blanca','Río Verde','San Gregorio','Cabo de Hornos','Antártica','Porvenir','Primavera','Timaukel','Natales','Torres del Paine'])

export function solarZone(district) {
  if (district==='Isla de Pascua') return 'Pacific/Easter'
  if (aysen.has(district)) return 'America/Coyhaique'
  if (magallanes.has(district)) return 'America/Punta_Arenas'
  return 'America/Santiago'
}
