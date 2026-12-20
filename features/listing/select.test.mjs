// Ensayo de la elección automática de foto con fichas o imágenes reales.
//   node features/listing/select.test.mjs <enlace de ficha o de imagen>…
// Requiere internet. Para una ficha, lee su galería y puntúa todas las fotos;
// para una lista de imágenes, las puntúa juntas. No usa modelos ni la clave de OpenAI.
import {fileURLToPath} from 'node:url'
import {readPage} from './read.js'
import {describeRanking, selectBest} from './select.mjs'

const imageFile = /\.(jpe?g|png|webp|avif|gif)(\?|$)/i

export async function run(urls, {log = console.log} = {}) {
  const pages = urls.filter(url => !imageFile.test(url))
  const images = urls.filter(url => imageFile.test(url))
  const jobs = [...pages.map(url => ({url, page: true})), ...(images.length ? [{url: 'imágenes sueltas', images}] : [])]
  const results = []
  for (const job of jobs) {
    const start = performance.now()
    try {
      let title = job.url, candidates = job.images
      if (job.page) {
        const page = await readPage(job.url, {env: {}})
        title = page.store + ' · ' + page.title
        candidates = page.images
      }
      const best = await selectBest(candidates)
      const ms = Math.round(performance.now() - start)
      log(describeRanking(title, best) + `\n  ${candidates.length} candidatas · ${ms} ms\n`)
      results.push({url: job.url, title, best: best.url, score: best.score, candidates: candidates.length, ms})
    } catch (error) {
      log(`${job.url}\n  No se pudo leer: ${error.message}\n`)
      results.push({url: job.url, error: error.message})
    }
  }
  return results
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const urls = process.argv.slice(2)
  if (!urls.length) {
    console.log('Uso: node features/listing/select.test.mjs <enlace de ficha o de imagen>…')
  } else {
    const results = await run(urls)
    process.exitCode = results.some(result => result.error) ? 1 : 0
  }
}
