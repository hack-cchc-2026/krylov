# Recursos locales de la cotización

Se cargan al pulsar el botón de descarga. No hay llamadas a tiendas ni a un servicio de generación de PDF.

- `jspdf.umd.min.js` es la copia de `dist/jspdf.umd.min.js` del paquete `jspdf@4.2.1` obtenido con `npm pack jspdf@4.2.1 --ignore-scripts`. Conserva la licencia MIT en la cabecera.
- `instrument.js` incluye dos versiones estáticas de Instrument Sans a partir del WOFF2 latino de `@fontsource-variable/instrument-sans@5.3.1`. El PDF incrusta los glifos utilizados. La licencia se conserva en `OFL`.

Para regenerar la fuente desde la raíz del repositorio con FontTools y Brotli, ejecuta `uv run public/quote/vendor/fonts.py`. Para verificar la descarga y la lectura del archivo usa `pnpm test:cotizacion`. El visor no requiere Python.
