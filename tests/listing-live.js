// Ensayo voluntario con fichas reales. Requiere internet y no se ejecuta con
// `pnpm test`. Sin argumentos usa una ficha de cada fuente probada.
//   node tests/listing-live.js [enlace…]
import {readListing} from '../features/listing/read.js'

const samples = [
  'https://www.mimbral.cl/mesa-de-centro-almendra-mc2226-tecnomobili/p',
  'https://www.dimarsa.cl/sofa-2-cuerpos-cic-oslo-cafe-1295530/p',
  'https://www.sodimac.cl/sodimac-cl/articulo/146557307/mesa-de-tv-50-rubi-natural-beige-120x64x36-cm/146557308',
  'https://www.ikea.com/cl/es/p/kivik-sofa-2-cuerpos-tresund-beige-claro-s19482819/',
  'https://www.ikea.com/cl/es/p/borgeby-mesa-de-centro-chapa-abedul-70389356/',
  'https://www.ikea.com/cl/es/p/malm-cama-estructural-con-4-cajones-blanco-s99931611/',
  'https://www.rosen.cl/cama-europea-classique-2-plazas-150-x-200-cm.html',
  'https://www.lider.cl/ip/living-y-sala-de-estar/sofa-cama-milan-un-cuerpo-en-lino-beige/00045022560690',
]
const urls = process.argv.slice(2).length ? process.argv.slice(2) : samples
let failed = 0
for (const url of urls) {
  const started = Date.now()
  try {
    const result = await readListing(url)
    const dims = Object.entries(result.dimensions)
      .map(([axis, d]) => `${axis} ${d ? d.value + ' cm (' + d.source + ', ' + d.confidence + ')' : '—'}`).join(' · ')
    console.log(`\n${result.store} · ${result.adapter} · ${result.title} · ${Date.now() - started} ms`)
    console.log('  medidas:', dims)
    console.log(`  fotos útiles: ${result.images.useful.length} · descartadas: ${result.images.discarded.length} · ${result.images.method}`)
    for (const image of result.images.discarded) console.log('   −', image.label + ':', image.reason)
    for (const note of result.notes) console.log('  nota:', note)
  } catch (error) {
    failed++
    console.log(`\n${url}\n  error ${error.status ?? ''}: ${error.message}`)
  }
}
process.exitCode = failed ? 1 : 0
