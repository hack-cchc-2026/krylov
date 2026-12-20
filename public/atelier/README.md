# Referencias de interiorismo

La portada de HABITA muestra dos propuestas para Olivo 604. En **Cómo funciona** se compara la misma planta vacía y amoblada. Las fichas y el visor usan las miniaturas de `piezas/` y `thumbs/`. Las imágenes representan una composición del catálogo. Si se agota una pieza, la propuesta del visor puede cambiar al actualizar la disponibilidad.

En **Mis proyectos**, las tarjetas de una sola unidad se dibujan con el trazado y la selección de muebles guardados. La sala temporal usa el diseño de cada visita de ejemplo para Arrayán 604 y Olivo 604. En las demás unidades se muestra el diseño de la unidad y se mantienen separadas las visitas de compradores. Si no hay trazado propio, el visor usa Olivo 604 como referencia.

En `portada/`, `pilot-*` y `swap-*` contienen el living desde la misma cámara, con el sofá original y el alternativo. Hay una toma de 3264 × 2040 y una de 1616 × 1010 por variante. Las tomas de cocina y dormitorio miden 2088 × 1392 o 1062 × 708. En el segundo ambiente se compara la unidad sin muebles con las versiones con y sin escritorio. La planta de 1560 × 1200 conserva la paleta, el sofá y el puesto de trabajo. El fondo de Santiago es ilustrativo.

Los seis videos `portada/armado*.mp4` contienen 404 fotogramas de la secuencia de armado del visor, codificados a 60 fps a 1920 × 1200. Se conservan como recursos de presentación junto con `armado.webp`. La portada de V2 reproduce una sola película de la serie `propuesta` y usa `olivo.webp` como imagen inicial. Con movimiento reducido o ahorro de datos la reproducción es manual. Dentro del visor la animación se calcula en tiempo real con los productos elegidos.

Los muebles provienen de las fichas del catálogo. Los renders representan KIVIK de 190 cm, Galicia de 185 cm y Valestrini de 170 cm en un espacio de 210 cm. El escritorio ALEX de 100 cm o el MICKE de 105 cm se ubica en un ancho reservado de 110 cm. Estas medidas se aplican al ejemplo de Olivo 604. Los modelos 3D son aproximados.

El [plano de 65 m²](plano-ejemplo.png) se dibujó para el proyecto y usa el mismo trazador que las imágenes del comprador.

## Volver a generar la portada

Para la primera pantalla ejecuta `node tests/render-portada.js hero`. El generador guarda dos películas de 35,5 segundos y 2.130 fotogramas a 60 fps en `evidence/render-portada/portada/`. Ambas se codifican desde el mismo recorrido.

- `propuesta-4k.mp4` tiene 3840 × 2160 píxeles.
- `propuesta.mp4` tiene 1920 × 1080 píxeles. Es la versión para pantallas de hasta 720 px de ancho y la alternativa si falla la carga de 4K.

Los rótulos y las medidas de `public/inicio.html` siguen el reloj del video mediante `public/inicio.js`. Tras revisar el resultado, copia ambas películas en `public/atelier/portada/` y comprueba el recorrido con `pnpm portada`.

El edificio de 12 pisos y 96 departamentos ilustra la carga de inventario. Sofía y Diego son ejemplos de dos pedidos para el mismo Olivo 604. El generador comprueba los importes y las alternativas con el catálogo local antes de filmar. Cada alternativa corresponde a sustituir una referencia en la propuesta y volver a cotizar. Los precios son referenciales, sin despacho ni armado.

Desde la raíz del proyecto, `node tests/render-portada.js` abre el mismo motor del visor en Chrome con datos temporales y guarda el resultado en `evidence/render-portada`. Requiere el navegador de las pruebas y FFmpeg con libx264 en el PATH. Se puede indicar otra carpeta con `EVIDENCE` o hacer una sola pasada con el argumento `photos` o `movie`.

La pasada de fotos genera las imágenes del interior, las plantas transparentes y las ocho miniaturas de estilo. La de video incluye el póster. Revisar ambas carpetas de salida antes de copiar su contenido a `public/atelier/portada` y `public/atelier/thumbs`. Ejecutar `pnpm portada` para comprobar la película, el comparador y la entrada al visor. El generador usa el catálogo local en una carpeta temporal y no necesita credenciales de la sala.

## Imágenes de inspiración

Se generaron tres imágenes con ImageGen integrado para esta unidad. El punto de partida fue una captura propia de la geometría de Olivo 604, desde la cámara del living. Se reinterpretó la iluminación y se cambió el díptico por un lienzo, luego integrado en la escena mediante coordenadas de textura. Las variantes conservan la composición de Natural con cambios en los tapices, las mesas, las sillas y la alfombra.

| Archivo | Estilo | Referencias del catálogo que lo inspiran |
| --- | --- | --- |
| natural.webp | Natural | Duna, Río, Litoral y Ría |
| clay.webp | Arcilla | Greda, Sur, Valle y Nativa |
| olive.webp | Oliva | Prado, Cala, Litoral y Nativa |

Estas imágenes ilustran la intención de diseño. La perspectiva, la vista de Santiago y los detalles de terminación pueden diferir de la geometría. Se indica su origen en la vista de referencia. Al entrar al interior, mover la cámara, cambiar una pieza o comparar propuestas se usa Three.js con el catálogo y las medidas de la sesión. La decoración es referencial. Los tres archivos WebP de 1536 × 1024 se sirven localmente.
