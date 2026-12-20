// Elige automáticamente la foto de la ficha donde el producto aparece más
// aislado: fondo blanco o uniforme, un solo objeto, completo y sin recortes.
// Es un cálculo por píxel con sharp, sin modelos ni servicios externos.
import sharp from 'sharp'
import {downloader} from './download.js'

// size: lado de la miniatura de análisis. band: grosor del borde que se toma
// como fondo. tol: distancia de color al fondo para ser primer plano. white:
// canal mínimo de un píxel blanco. minArea: manchas menores se ignoran como ruido.
// w: pesos de cada criterio. tieGap: diferencia bajo la cual hay empate.
export const CFG = {
  size: 256, band: 0.05, tol: 30, white: 235, minArea: 16,
  w: {W: 0.30, U: 0.20, D: 0.25, T: 0.15, A: 0.10}, tieGap: 0.05,
}

const formats = ['jpeg', 'png', 'webp', 'avif', 'gif', 'heif']
const maxPixels = 40_000_000

/**
 * Puntaje de aislamiento entre 0 y 1.
 * W: proporción del borde que es blanco.
 * U: proporción del borde parecida al color mediano del borde (fondo uniforme).
 * D: el objeto mayor concentra el primer plano (un solo objeto).
 * T: el objeto mayor no toca los lados del encuadre (no está recortado).
 * A: el objeto ocupa entre el 10 % y el 60 % del encuadre.
 * Se estira a un cuadrado (fit fill) a propósito: rellenar con blanco para
 * conservar la proporción inventaría un borde blanco y favorecería W.
 */
export async function isolationScore(buffer, c = CFG) {
  return (await isolationDetails(buffer, c)).score
}

// Igual que isolationScore, con el valor de cada criterio entre 0 y 1.
export async function isolationDetails(buffer, c = CFG) {
  const {size, tol} = c
  const {data} = await sharp(buffer, {limitInputPixels: maxPixels}).rotate().flatten({background: '#ffffff'})
    .resize(size, size, {fit: 'fill'}).removeAlpha().toColourspace('srgb').raw()
    .toBuffer({resolveWithObject: true})
  const n = size * size
  const b = Math.max(2, Math.round(size * c.band))
  const isBorder = (x, y) => x < b || y < b || x >= size - b || y >= size - b

  // W: borde blanco. El color mediano del borde se toma como fondo.
  const rs = [], gs = [], bs = []
  let white = 0
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    if (!isBorder(x, y)) continue
    const i = (y * size + x) * 3
    rs.push(data[i])
    gs.push(data[i + 1])
    bs.push(data[i + 2])
    if (Math.min(data[i], data[i + 1], data[i + 2]) > c.white) white++
  }
  const median = values => values.sort((p, q) => p - q)[values.length >> 1]
  const bg = [median(rs), median(gs), median(bs)]
  const W = white / rs.length

  // Máscara de primer plano. U: borde uniforme.
  const fg = new Uint8Array(n)
  let uniform = 0
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const p = y * size + x, i = p * 3
    const distance = Math.hypot(data[i] - bg[0], data[i + 1] - bg[1], data[i + 2] - bg[2])
    if (distance > tol) fg[p] = 1
    else if (isBorder(x, y)) uniform++
  }
  const U = uniform / rs.length

  // Componentes conexas con 4 vecinos, recorridas con una pila fija.
  const seen = new Uint8Array(n), stack = new Int32Array(n)
  let total = 0, best = 0, box = null
  const visit = (r, stackTop) => {
    if (fg[r] && !seen[r]) {
      seen[r] = 1
      stack[stackTop++] = r
    }
    return stackTop
  }
  for (let p = 0; p < n; p++) {
    if (!fg[p] || seen[p]) continue
    let top = 0, area = 0, x0 = size, y0 = size, x1 = 0, y1 = 0
    stack[top++] = p
    seen[p] = 1
    while (top) {
      const q = stack[--top], x = q % size, y = (q / size) | 0
      area++
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
      if (x > 0) top = visit(q - 1, top)
      if (x < size - 1) top = visit(q + 1, top)
      if (y > 0) top = visit(q - size, top)
      if (y < size - 1) top = visit(q + size, top)
    }
    if (area < c.minArea) continue
    total += area
    if (area > best) {
      best = area
      box = [x0, y0, x1, y1]
    }
  }
  if (!best || !total) return {score: 0, W, U, D: 0, T: 1, A: 0}

  const D = best / total
  const T = ((box[0] === 0) + (box[1] === 0) + (box[2] === size - 1) + (box[3] === size - 1)) / 4
  const a = best / n
  const A = Math.max(0, Math.min(1, a / 0.10, (0.85 - a) / 0.25))
  const w = c.w
  return {score: w.W * W + w.U * U + w.D * D + w.T * (1 - T) + w.A * A, W, U, D, T, A}
}

const round = value => Math.round(value * 1000) / 1000
const pixels = ({width = 0, height = 0}) => width * height

/**
 * Ordena imágenes ya descargadas, de mayor a menor puntaje.
 * entries: [{url, preview, width, height}] con width y height de la imagen original.
 * Si las dos mejores difieren en menos de CFG.tieGap, gana la de mayor
 * resolución original, salvo que se pase tieBreaker.
 *
 * tieBreaker es un gancho a futuro: función async (candidatas) => url. Aún no
 * se conecta. Aquí podría enchufarse el detector YOLO11s-seg de
 * features/photo/focus.mjs (detect(), clases silla, sofá, cama y mesa) para
 * preferir la imagen con una sola detección y mayor confianza. Ese detector
 * pertenece al módulo de fotos: el lector no importa focus.mjs ni onnxruntime-node.
 */
export async function rankImages(entries, {tieBreaker, config = CFG} = {}) {
  const scored = await Promise.all(entries.map(async entry => {
    try {
      const {score, ...criteria} = await isolationDetails(entry.preview, config)
      const parts = Object.fromEntries(Object.entries(criteria).map(([key, value]) => [key, round(value)]))
      return {url: entry.url, score: round(score), parts, width: entry.width, height: entry.height}
    } catch {
      return null
    }
  }))
  const ranking = scored.filter(Boolean).sort((p, q) => q.score - p.score || pixels(q) - pixels(p))
  if (!ranking.length) return {url: null, score: 0, ranking}
  let winner = ranking[0]
  const tied = ranking.filter(entry => ranking[0].score - entry.score < config.tieGap)
  if (tied.length > 1) {
    const chosen = tieBreaker ? await tieBreaker(tied) : null
    winner = tied.find(entry => entry.url === chosen) ||
      tied.reduce((p, q) => pixels(q) > pixels(p) ? q : p)
  }
  return {url: winner.url, score: winner.score, ranking}
}

/**
 * Descarga las URL en paralelo (8 s por imagen), ignora las que fallen o no
 * sean imágenes, y devuelve {url, score, ranking}. La descarga pasa por la
 * lista cerrada de CDN del lector: una URL fuera de la lista se ignora.
 */
export async function selectBest(urls, {tieBreaker, download = downloader(), timeout = 8000, config = CFG} = {}) {
  const loaded = await Promise.all(urls.map(async url => {
    try {
      const {body} = await download(url, {accept: 'image/webp,image/jpeg,image/png;q=0.9', limit: 10 * 1024 * 1024,
        kind: 'image', timeout})
      const meta = await sharp(body, {limitInputPixels: maxPixels}).metadata()
      if (!formats.includes(meta.format)) return null
      return {url, preview: body, width: meta.width, height: meta.height}
    } catch {
      return null
    }
  }))
  return rankImages(loaded.filter(Boolean), {tieBreaker, config})
}

// Una línea por imagen para el registro del servidor.
export function describeRanking(title, {url, ranking}) {
  return [`Imagen elegida para ${title || 'la ficha'}:`,
    ...ranking.map((entry, i) => `  ${i + 1}. ${entry.score.toFixed(3)} ${entry.width}×${entry.height} ${entry.url}${entry.url === url ? '  ← elegida' : ''}`),
  ].join('\n')
}
