// La lista se numera una vez. Cambiar de modelo en el visor no debe cambiar
// el significado de «la segunda» en el próximo turno.
export const categories = {
  bed:['cama','bedroom',/\bcamas?\b/],
  night:['velador','bedroom',/\b(?:velador(?:es)?|mesas? de noche)\b/],
  sofa:['sofá','inside',/\b(?:sofas?|sillon(?:es)?)\b/],
  coffee:['mesa de centro','inside',/\bmesas? de centro\b/],
  dining:['mesa de comedor','living',/\bmesas? (?:de )?comedor\b/],
  office:['silla de escritorio','workspace',/\bsillas? de (?:oficina|escritorio)\b/],
  chair:['silla de comedor','living',/\bsillas?\b/],
  desk:['escritorio','workspace',/\bescritorios?\b/],
  rug:['alfombra','inside',/\balfombras?\b/],
  console:['rack','inside',/\bracks?\b/],
  tv:['televisor','inside',/\b(?:tv|televisor(?:es)?)\b/],
  fridge:['refrigerador','kitchen',/\b(?:refrigerador(?:es)?|refris?)\b/],
  washer:['lavadora','kitchen',/\blavadoras?\b/],
}

export function catalogCommand(words) {
  const kind=Object.keys(categories).find(key=>categories[key][2].test(words))
  // El respaldo escrito trata el nombre como categoría, sin duplicar
  // reglas de selección para cada tipo de mueble.
  const choice=kind?words.replace(categories[kind][2],'').replace(/\s+/g,' ').trim():words
  // Solo las peticiones de medidas y precio sin tienda, fecha ni despacho
  // se resuelven con la lista del visor. El resto sigue por el agente de tienda.
  const limits=kind && choice.match(/^(?:busca(?:me|r)?|muestra(?:me)?|encuentra|ver)(?: un| una| unos| unas)?(?: de)? hasta (\d+(?:[.,]\d+)?)\s*(?:cm|centimetros?)(?: de ancho)?[,]? (?:por |y )?(menos de|hasta) (\d+(?:[., ]\d{3})*)(?: (mil|lucas?))?(?: pesos)?[.,]?$/)
  if (limits) {
    const maxWidthCm=Number(limits[1].replace(',','.'))
    const price=Number(limits[3].replace(/\D/g,''))*(limits[4]?1000:1)
    if (price>1 && maxWidthCm>0) return {name:'findProducts',args:{kind,maxWidthCm,
      maxUnitClp:price-(limits[2]==='menos de'?1:0),sort:'cheapest'}}
  }
  if (/^(?:cuanto (?:cuesta|vale|sale)|que precio tiene)[.,]?$/.test(choice))
    return {name:'inspectScene',args:{...(kind?{kind}:{}),detail:'price'}}
  if (/^(?:cuanto mide|que medidas tiene)[.,]?$/.test(choice))
    return {name:'inspectScene',args:{...(kind?{kind}:{}),detail:'measurements'}}
  if (/^(?:prueba|pon|usa|elige) (?:el |la )?mas (?:barat[oa]|economic[oa])[.,]?$/.test(choice))
    return {name:'replaceObject',args:{...(kind?{kind}:{}),sort:'cheapest'}}
  if (/^(?:prueba|probar|pon|muestra) otr[oa][.,]?$/.test(choice))
    return {name:'replaceObject',args:{...(kind?{kind}:{}),another:true}}
  const ordinal=choice.match(/^(?:(?:prueba|pon|usa|muestra(?:me)?|quiero ver|elige) )?(?:la |el )?(?:opcion )?(primer[ao]?|segund[ao]|tercer[ao]?|uno|dos|tres|[123])(?: opcion)?[.,]?$/)
  if (ordinal) {
    const position=['prim','seg','ter'].findIndex(prefix=>ordinal[1].startsWith(prefix))+1 ||
      ({uno:1,dos:2,tres:3})[ordinal[1]] || Number(ordinal[1])
    return kind ? {name:'replaceObject',args:{kind,position}} : {name:'previewAlternative',args:{position}}
  }
  if (!kind || /\b(?:si |hasta|menos|mas|barat\w*|llega\w*|despacho|precio|cm|uf|sin|quita|agrega|trabaj\w*)\b|\d/.test(words)) return
  if (/\b(?:opciones|propuestas|alternativas|modelos|otras?|comparar|compara)\b/.test(words) ||
      /^(?:(?:ver|quiero ver|muestra(?:me)?|ensena(?:me)?) (?:las? |los? )?)?(?:camas?|sofas?|escritorios?|sillas?|veladores|refrigeradores|lavadoras?|alfombras?)[.,]?$/.test(words))
    return {name:'showAlternatives',args:{kind}}
}

export { searchProducts as propose, resolveProducts as optionsFor } from './products.js'
