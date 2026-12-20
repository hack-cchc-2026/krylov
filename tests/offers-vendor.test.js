import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {fileURLToPath} from 'node:url'

const file=path=>fileURLToPath(new URL(path,import.meta.url))
const hash=path=>createHash('sha256').update(readFileSync(file(path))).digest('hex')
const copies=[
  ['../public/offers/vendor/pdf.min.js','../node_modules/pdfjs-dist/build/pdf.min.mjs'],
  ['../public/offers/vendor/pdf.worker.min.js','../node_modules/pdfjs-dist/build/pdf.worker.min.mjs'],
  ['../public/offers/vendor/LICENSE','../node_modules/pdfjs-dist/LICENSE']
]

test('las copias de pdf.js servidas coinciden byte a byte con el paquete instalado',()=>{
  for(const [copy,source] of copies)assert.equal(hash(copy),hash(source),copy)
})

test('la versión de pdf.js está fijada y la licencia es Apache-2.0',()=>{
  const manifest=JSON.parse(readFileSync(file('../package.json'),'utf8'))
  assert.equal(manifest.dependencies['pdfjs-dist'],'6.5.438')
  const installed=JSON.parse(readFileSync(file('../node_modules/pdfjs-dist/package.json'),'utf8'))
  assert.equal(installed.version,'6.5.438')
  assert.equal(installed.license,'Apache-2.0')
  assert.match(readFileSync(file('../public/offers/vendor/LICENSE'),'utf8'),/Apache License\s+Version 2\.0/)
})

test('el servidor puede entregar las copias como JavaScript, no como .mjs',()=>{
  assert.ok(copies.slice(0,2).every(([copy])=>copy.endsWith('.js')))
})
