// Referencia por volumen del pedido completo. Los mínimos regionales de IKEA
// no son una fecha, una tarifa al domicilio ni una prueba de stock.
import {listings} from '../market/catalog.js'
import {amount,clean,regionName} from './delivery.js'

const source='https://www.ikea.com/cl/es/customer-service/services/delivery/'
const catalog=new Map(listings.filter(i=>i.supplier==='IKEA Chile').map(i=>[i.sku,i.url]))
const ttl=300000

// Límites en cm³ y cm de las tres láminas oficiales, revisadas el 16-12-2026.
// El identificador de imagen cambia si la tienda sustituye la lámina.
// La zona de 0,33 a 0,66 m³ carece de tarifa base publicada.
const bands=[
  {size:'pequeño',min:0,max:180000,side:60,image:'147062c67d683140ba9facc1b731b96e'},
  {size:'mediano',min:180000,max:330000,side:240,image:'9d709285ae00314ab98d4e07e78ba991'},
  {size:'grande',min:660000,max:7500000,side:1200,image:'c70a13441eeb59b4c3ead638c3683893'},
]

function guide(html){
  const exclusions=html.split('Zonas donde aún no llegamos')[1]?.split('Precios de despacho')[0]
  const places=Array.from(exclusions?.matchAll(/<li>([^<]+)<\/li>/g) || [],m=>clean(m[1]))
  const days=[]
  const table=html.split('Regiones que incluye</th>')[1]?.split('</table>')[0]
  for(const row of table?.matchAll(/<tr><td>[^<]+<\/td><td>([^<]+)<\/td><td>Desde (\d{1,2}) días? hábil(?:es)?<\/td><\/tr>/gi) || [])
    days.push({regions:clean(row[1]),minimum:Number(row[2])})
  if(!places.length || days.length!==4)return null
  const images=Array.from(html.matchAll(/<img\b[^>]*\balt="([^"]*despacho desde [^"]*)"[^>]*\bsrc="([^"]+)"/gi))
  const rates=bands.map(band=>{
    const matches=images.filter(([,label,url])=>label.includes('volumen '+band.size+' en IKEA') &&
      url.startsWith('https://www.ikea.com/images/') && url.split('?')[0].endsWith('-'+band.image+'.png'))
    return matches.length===1 ? amount(matches[0][1]) : null
  })
  return {days,places,rates}
}

// Usamos el embalaje de la ficha pública, nunca el tamaño del mueble armado.
function packaging(html,sku){
  const products=[]
  for(const script of html.matchAll(/<script\b[^>]*type="text\/hydrate"[^>]*>([\s\S]*?)<\/script>/gi)){
    if(!script[1].includes('"packaging"'))continue
    const product=JSON.parse(script[1])?.[0]?.loaderData?.pageProps?.product
    if(product?.packaging)products.push(product)
  }
  const [product]=products
  if(products.length!==1 || product.itemNo!==sku.replaceAll('.','') || product.visibleItemNo!==sku ||
    product.currencyCode!=='CLP' || product.isServerOnlineSellable!==true)return null
  const {numberOfPackages,packages}=product.packaging
  if(!Array.isArray(packages) || !Number.isSafeInteger(numberOfPackages) || numberOfPackages<1)return null
  let count=0,maxSide=0,min=0,max=0
  for(const pack of packages){
    const quantity=pack.quantity?.value
    const groups=pack.measurementGroups
    if(!Array.isArray(groups) || !Number.isSafeInteger(quantity) || quantity<1)return null
    // Los conjuntos llevan una cabecera sin dimensiones junto a sus componentes.
    if(!groups.length && pack.itemNo!==product.itemNo)return null
    for(const {measurements} of groups){
      const values={}
      for(const {type,text,value} of measurements){
        if(type==='weight')continue
        if(!['length','width','height','diameter'].includes(type) || type in values ||
          !(value>0 && Number.isFinite(value)) || !/^\d+(?:[.,]\d+)? cm$/.test(text) ||
          Number(text.slice(0,-3).replace(',','.'))!==value)return null
        values[type]=value
      }
      const {length,width,height,diameter}=values
      if(!length || (diameter ? (width || height) : (!width || !height)))return null
      maxSide=Math.max(maxSide,...Object.values(values))
      // Un rollo se puede medir como cilindro o por su caja envolvente.
      // Solo se indica una tarifa cuando las dos medidas dan la misma clase.
      const volume=length*(diameter ? diameter**2 : width*height)*quantity
      max+=volume
      min+=diameter ? volume*Math.PI/4 : volume
      count+=quantity
    }
  }
  return count===numberOfPackages ? {min,max,maxSide,count} : null
}

// Se cachean exclusivamente dimensiones y tabla pública por URL de catálogo.
// Tanto la comuna como las cantidades se procesan en el equipo del comprador.
const cache=new Map()
async function read(url,parse,request){
  const now=Date.now()
  const cached=cache.get(url)
  if(request===fetch && cached?.expires>now)return cached.task
  const task=(async()=>{
    const response=await request(url,{redirect:'error',signal:AbortSignal.timeout(8000),
      headers:{Accept:'text/html','Accept-Language':'es-CL,es','Cache-Control':'no-cache'}})
    if(!response.ok || !response.headers.get('content-type')?.startsWith('text/html'))return null
    const chunks=[]
    let size=0
    for await(const chunk of response.body){
      size+=chunk.length
      if(size>4000000)return null
      chunks.push(chunk)
    }
    const data=parse(Buffer.concat(chunks).toString())
    return data && {data,at:now}
  })().catch(()=>null)
  if(request===fetch){
    cache.set(url,{task,expires:now+ttl})
    task.then(value=>{if(!value && cache.get(url)?.task===task)cache.delete(url)})
  }
  return task
}

export async function ikeaReference(lines,district,request=fetch){
  const region=regionName(district)
  if(!region || !Array.isArray(lines) || !lines.length || new Set(lines.map(l=>l?.sku)).size!==lines.length ||
    !lines.every(l=>l && catalog.has(l.sku) && (!l.url || catalog.get(l.sku)===l.url) &&
      (!l.supplier || l.supplier==='IKEA Chile') && Number.isSafeInteger(l.qty) && l.qty>0 && l.qty<=99))return null
  const schedule=await read(source,guide,request)
  if(!schedule)return null
  const {places,days,rates}=schedule.data
  if(places.includes(clean(district)) || places.includes('puerto '+clean(district)))return null
  const match=days.filter(row=>(' '+row.regions+' ').includes(' '+clean(region)+' '))
  if(match.length!==1 || !match[0].minimum)return null
  const items=await Promise.all(lines.map(l=>read(catalog.get(l.sku),html=>packaging(html,l.sku),request)))
  if(items.some(item=>!item))return null
  const checked=Math.min(schedule.at,...items.map(i=>i.at))
  if(checked+ttl<=Date.now())return null
  const sum=key=>items.reduce((n,item,i)=>n+item.data[key]*lines[i].qty,0)
  const min=sum('min'),max=sum('max'),side=Math.max(...items.map(i=>i.data.maxSide))
  const candidates=bands.filter(b=>min>=b.min && max<=b.max && side<=b.side)
  const band=candidates.length===1 ? candidates[0] : null
  const baseFrom=band && rates[bands.indexOf(band)]
  return {scope:'regional',source,checkedAt:new Date(checked).toISOString(),expiresAt:new Date(checked+ttl).toISOString(),
    minBusinessDays:match[0].minimum,baseFrom:baseFrom || null,size:baseFrom?band.size:null,
    volumeM3:Number((max/1e6).toFixed(6)),packages:sum('count')}
}
