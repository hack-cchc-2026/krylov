// Contratos sintéticos con dimensiones de prueba y los identificadores de
// las láminas de volumen revisadas. Ningún caso llega al sitio de IKEA.
import test from 'node:test'
import assert from 'node:assert/strict'
import {ikeaReference} from '../checkout/ikea-public.js'
import {listings} from '../market/catalog.js'

const line=sku=>({...listings.find(i=>i.sku===sku),qty:1})
const sofa=line('194.828.19'),chair=line('004.572.35'),rug=line('202.035.63')
const guideUrl='https://www.ikea.com/cl/es/customer-service/services/delivery/'
const images=['147062c67d683140ba9facc1b731b96e','9d709285ae00314ab98d4e07e78ba991','c70a13441eeb59b4c3ead638c3683893']
const guide='<h3>Zonas donde aún no llegamos</h3><li>Tocopilla</li><li>Puerto Natales</li><h2>Precios de despacho</h2>'+
  ['pequeño','mediano','grande'].map((label,i)=>
    '<img alt="precio de despacho desde $'+[3,4,7][i]+'.000 para productos con volumen '+label+' en IKEA." src="https://www.ikea.com/images/mock-'+images[i]+'.png">').join('')+
  '<table><th>Regiones que incluye</th>'+['Metropolitana de Santiago','Valparaíso, O’Higgins y Maule','Coquimbo, Ñuble','Arica y Parinacota, Antofagasta'].map((label,i)=>
    '<tr><td>Zona</td><td>'+label+'</td><td>Desde '+(i===0?'1 día hábil':(2*i+1)+' días hábiles')+'</td></tr>').join('')+'</table>'
const box=(width,height,length)=>({width,height,length})
function page({sku},groups,numberOfPackages=groups.length){
  const itemNo=sku.replaceAll('.','')
  const measurementGroups=groups.map(g=>({measurements:Object.entries(g).map(([type,value])=>({type,text:value+' cm',value}))}))
  const packaging={numberOfPackages,packages:[{itemNo,quantity:{value:1},measurementGroups}]}
  const product={currencyCode:'CLP',itemNo,visibleItemNo:sku,isServerOnlineSellable:true,packaging}
  return '<script type="text/hydrate">'+JSON.stringify([{loaderData:{pageProps:{product}}}])+'</script>'
}
const html=text=>new Response(text,{headers:{'content-type':'text/html; charset=utf-8'}})
const read=(item,source=guide)=>async url=>html(url===guideUrl?source:item)
const quote=(dimensions,district='Ñuñoa',source=guide)=>ikeaReference([sofa],district,read(page(sofa,[dimensions]),source))

test('IKEA suma embalajes y cantidades, sin enviar comuna ni cantidades a la fuente pública',async()=>{
  const pages=new Map([[guideUrl,guide],[sofa.url,page(sofa,[box(94,55,143),box(53,50,92),box(37,11,57)])],
    [chair.url,page(chair,[box(68,13,82)])],[rug.url,page(rug,[{diameter:14,length:162}])]])
  const requests=[]
  const ref=await ikeaReference([sofa,{...chair,qty:2},rug],'Ñuñoa',async(url,options)=>{
    requests.push([url,options])
    return html(pages.get(url))
  })
  assert.equal(requests.length,pages.size)
  for(const [url,options] of requests){
    assert.ok(pages.has(url))
    assert.equal(options.redirect,'error')
    assert.equal(options.body,undefined)
    assert.doesNotMatch(JSON.stringify(options.headers),/uñoa|usuario|cookies?|authorization/i)
  }
  assert.equal(ref.packages,6)
  assert.equal(ref.volumeM3,1.183037)
  assert.equal(ref.size,'grande')
  assert.equal(ref.baseFrom,7000)
  assert.equal(ref.minBusinessDays,1)
  assert.equal(ref.scope,'regional')
  assert.equal(ref.source,guideUrl)
  assert.equal(Date.parse(ref.expiresAt)-Date.parse(ref.checkedAt),300000)
  for(const key of ['cost','date','stockVerified','addressMatched','subtotal'])assert.ok(!(key in ref))
})

test('IKEA conserva el mínimo regional sin interpolar volumen, extrapolar un lado o adivinar el embalaje de un rollo',async()=>{
  for(const dimensions of [box(100,50,100),box(120,20,30),box(1201,25,31),box(60,60,50),{diameter:50,length:80}]){
    const ref=await quote(dimensions,'Rancagua')
    assert.equal(ref.minBusinessDays,3)
    assert.equal(ref.baseFrom,null)
    assert.equal(ref.size,null)
  }
  assert.equal((await quote(box(50,50,50),'Chillán')).baseFrom,3000)
  const medium=await quote(box(50,50,85),'Arica')
  assert.equal(medium.baseFrom,4000)
  assert.equal(medium.minBusinessDays,7)
  assert.equal((await quote(box(50,50,85),'Arica',guide.replace(images[1],'revisada'))).baseFrom,null)
})

test('IKEA omite referencias con zonas excluidas, etiquetas incompatibles o embalajes incompletos',async()=>{
  for(const district of ['Tocopilla','Natales','Comuna inexistente'])assert.equal(await quote(box(50,50,50),district),null)
  const valid=page(sofa,[box(50,50,50)])
  for(const text of [page(sofa,[box(50,50,50)],2),valid.replace('50 cm','50 mm'),page(chair,[box(50,50,50)]),
    valid+valid,valid.replace('CLP','USD'),valid.replaceAll('50 cm','45 cm'),page(sofa,[{length:85,width:6}]),'']){
    assert.equal(await ikeaReference([sofa],'Ñuñoa',read(text)),null)
  }
  assert.equal(await ikeaReference([sofa,chair],'Ñuñoa',read(valid)),null)
  assert.equal(await ikeaReference([sofa],'Ñuñoa',async()=>{throw new Error('sin red')}),null)
})

test('IKEA restringe la consulta al catálogo de la tienda y a un pedido coherente',async()=>{
  let calls=0
  for(const lines of [[],[sofa,sofa],[{...chair,url:sofa.url}],[{...sofa,qty:1.5}],[{...sofa,qty:0}],
    [{...sofa,supplier:'Otra'}],[{sku:'999.999.99',qty:1}]]){
    assert.equal(await ikeaReference(lines,'Ñuñoa',async()=>{calls++}),null)
  }
  assert.equal(calls,0)
})
