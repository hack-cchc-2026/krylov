# pdf.js (vendor)

Copia sin cambios de `pdfjs-dist@6.5.438` (Apache-2.0, Mozilla Foundation).

- `pdf.min.js` ← `node_modules/pdfjs-dist/build/pdf.min.mjs`
- `pdf.worker.min.js` ← `node_modules/pdfjs-dist/build/pdf.worker.min.mjs`
- `LICENSE` ← `node_modules/pdfjs-dist/LICENSE`

Se renombran a `.js` porque `server.js` no sirve `.mjs`. `tests/offers-vendor.test.js`
compara el hash sha256 de cada copia con el paquete instalado. Para actualizar,
cambia la versión exacta en `package.json`, vuelve a copiar y corre esa prueba.
