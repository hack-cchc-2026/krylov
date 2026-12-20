// Sala temporal para recorrer la misma planta en los dos sentidos. El PNG
// de prueba pasa por el trazador normal y los productos son del catálogo.
import {randomUUID} from 'node:crypto'
import {showcase} from '../features/host/showcase.js'
import {createHostServer} from '../features/host/server.js'
import {createPortfolio} from '../property/index.js'
import {createSales} from '../property/sales.js'
import {createMarketStore} from '../market/store.js'
import {tracedKitchen} from './separate-kitchen.js'

const options=await showcase()
const portfolio=createPortfolio(options.dataDir)
const sales=createSales(options.dataDir,portfolio)
const store=createMarketStore(options.dataDir,undefined,undefined,portfolio.get,sales)
const geometry=await tracedKitchen()
const visits=[]
for(const [i,mirror] of ['none','x'].entries()) {
  const {units:[unit]}=portfolio.act({
    type:'create',role:'inmobiliaria',project:'Cocina separada',district:'Ñuñoa',
    units:[{unit:'70'+(i+1),floor:7,bedrooms:2,bathrooms:1,area:70}],geometry:{...geometry,mirror}
  })
  const {sale:{id}}=sales.act({type:'create',unitId:unit.id,alias:'Recorrido',requestId:randomUUID()})
  const {version}=store.get(id)
  await store.act(id,{type:'configure',version,patch:{work:true}})
  visits.push([i?'Espejo':'Cocina separada',id])
}
const server=await createHostServer(options)
server.listen(0,'127.0.0.1',()=>{
  const base='http://127.0.0.1:'+server.address().port
  console.log('HABITA · Sala temporal · Plano sintético de 70 m²')
  console.log('Abre primero la sala · '+base+'/ventas.html')
  for(const [name,id] of [...visits,['Arrayán',options.cover.tour],['Olivo',options.cover.pilot]])
    console.log(name+' · '+base+'/?s='+id+'&vista=planta')
})
