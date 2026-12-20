# Rendimiento de HABITA V2 · Fase 3

Se comparó el visor con una copia limpia de la [fase 2](rendimiento-fase-2.md), commit `2e86c24`. En Olivo, la primera vista amoblada apareció unos 380 ms antes con la red simulada. La mayor diferencia se observó en la duración de las tareas que bloquean la interfaz y en la cantidad de geometría que recibe la GPU.

## Comparación en Chromium

| Medición | Fase 2 | Fase 3 | Reducción |
|---|---:|---:|---:|
| Primer cuadro visible de Olivo a 10 Mbps, mediana de tres entradas | 5,057 s | 4,675 s | 7,6 % |
| Primer cuadro visible en local, mediana de tres entradas | 1,150 s | 1,091 s | 5,1 % |
| Primer dibujo WebGL con perfilador y red simulada | 5,009 s | 4,647 s | 7,2 % |
| Tarea más larga en ese arranque | 631 ms | 224 ms | 64,5 % |
| Geometría enviada a WebGL al abrir Olivo | 44,44 MB | 24,55 MB | 44,8 % |
| Geometría enviada a WebGL al abrir Arrayán en planta | 21,66 MB | 15,23 MB | 29,7 % |
| Texturas de la maqueta del editor | 2,83 MB (9) | 1,86 MB (6) | 34,4 % |
| Datos recibidos al abrir Olivo sin caché, incluido el estado | 4.609.537 B | 4.603.869 B | 0,1 % |
| Datos recibidos al volver a abrir Olivo, incluido el estado | 52.049 B | 52.049 B | Sin cambio |

Olivo mantuvo 96 entradas de recursos y Arrayán 87. El visor amoblado aún usa los once mapas completos. En una red lenta el peso de las texturas sigue limitando la primera apertura. La mejora de red de la maqueta corresponde específicamente a la revisión del plano en el editor.

## Decisiones

1. **Carga de acabados.** La construcción del recinto se intercala con la descarga y la preparación de las texturas. Los materiales comparten una sola textura por mapa y los seis acabados estructurales se cargan en la GPU a medida que están listos. El recorrido conserva los originales desde el primer cuadro visible. En una prueba se retuvo el mapa de relieve del lino y se comprobó que el piso ya se preparaba mientras seguía visible la pantalla de carga.
2. **Maqueta del editor.** Se omiten el panorama de los Andes, la lámina del cuadro y el relieve de roble. Esa vista solo representa la estructura. Al recorrer el departamento siguen disponibles los tres mapas.
3. **Geometría.** Los elementos fijos comparten vértices y reutilizan las plantillas de carpintería. Se conserva el orden de los triángulos, las normales, las coordenadas de textura y los colores. En los visillos se conserva la representación original porque cambiarla alteraba levemente la interpolación de la transparencia. El visor cede el hilo entre etapas de construcción.
4. **Resolución y memoria temporal.** Se mantiene la densidad del lienzo durante el movimiento. Se adaptan los búferes intermedios al redimensionar y se liberan los transitorios al ocultar la pestaña. Se omiten cuatro lecturas del filtro de iluminación cuyo peso es cero. La prioridad fue mantener la nitidez de la imagen.

## Fluidez y fidelidad

Se repitió tres veces la prueba de movimiento sin cambiar sus seis maniobras ni sus comprobaciones. La tabla indica cuadros por segundo, según los envíos de dibujo del visor.

| Maniobra | Fase 2, tres recorridos | Fase 3, tres recorridos | Mediana, antes y después |
|---|---:|---:|---:|
| Caminar | 61 / 61 / 61 | 60 / 60 / 60 | 61 → 60 |
| Sala de estar | 60 / 60 / 60 | 60 / 60 / 60 | 60 → 60 |
| Cocina | 60 / 60 / 60 | 60 / 60 / 60 | 60 → 60 |
| Dormitorio | 59 / 59 / 59 | 57 / 59 / 59 | 59 → 59 |
| Volver al interior | 59 / 59 / 60 | 57 / 59 / 60 | 59 → 59 |
| Girar | 60 / 60 / 60 | 60 / 60 / 60 | 60 → 60 |

- En ambas versiones se observaron 108 dibujos en 1,8 s de giro y cero dibujos adicionales en un segundo de reposo. El video de portada completó el ciclo en 3840 × 2160 sin esperas después de arrancar. En los primeros 2 s se mantuvieron 7,47 MB de video en escritorio y 3,08 MB a 390 px.
- Las capturas de Olivo, Arrayán y la maqueta del editor coincidieron byte a byte con la misma cámara y hora. También coincidieron las de la selección de sofá y los diez recortes de despacho, tiendas, domicilio y carritos a 1440 y 390 px. Las 15 comparaciones controladas fueron idénticas. Las tomas con movimiento temporizado, texto dinámico o luz solar en tiempo real pueden diferir.
- Se simuló la ocultación de la pestaña, se cambió el tamaño y se restauró la vista. El navegador liberó cuatro texturas, cuatro objetos de framebuffer y dos renderbuffers por ocultación. La imagen al volver coincidió byte a byte con la inicial a densidades 1 y 2. El giro mantuvo 1308 × 1222 y 1602 × 1497 píxeles respectivamente, sin errores WebGL.

## Método y límites

- Se usó Chromium con Metal en un Apple M3, servidores locales, datos temporales y ventanas de 1440 × 900, 1600 × 900 para movimiento y 390 × 844 para el diseño estrecho. Se mantuvo el perfil de la fase 2 con 1.250.000 bytes/s de bajada, 625.000 de subida y 80 ms de latencia. La simulación de ancho de pantalla no permite estimar la velocidad de un teléfono físico.
- El primer dibujo del perfil original y el primer dibujo visible se midieron en series separadas. Para este último se alternaron las versiones en contextos nuevos y se verificó que el lienzo fuera visible y ya no estuviera la pantalla de carga. Las tres entradas con red simulada tardaron 5.038, 5.102 y 5.057 ms frente a 4.675, 4.696 y 4.673 ms. Son muestras locales.
- Los datos de red suman `Network.dataReceived.encodedDataLength` y los 51.987 bytes del evento de sesión. No incluyen todas las cabeceras ni el tráfico de otros procesos. Se usaron MB decimales.
- Los bytes de geometría son la suma de los datos de vértices e índices entregados a `bufferData` durante el arranque. Se contaron 633 llamadas en Olivo antes y 726 después, y 638 y 647 en Arrayán. Son más envíos de menor tamaño. La cifra no mide memoria residente total. En una verificación separada de la habitación fija de Olivo y la decoración de sus dos mesas, los arreglos pasaron de 35.974.680 a 16.075.720 bytes (55,3 % menos). Se compararon los atributos expandidos de los mismos 330.888 triángulos en 95 mallas. Esta medición se solapa con la de WebGL.
- Pasaron las 392 pruebas automáticas originales y cinco nuevas. Se conservaron intactos los archivos de prueba anteriores. En ambos puntos de comparación pasaron los recorridos de `performance.js`, `visita-ui.js` y `portada.js`. Se volvió a comprobar la apertura con la conexión de eventos interrumpida. Con la fase 3 se ejecutaron además `scene-loading-ui.js`, `order-tools-ui.js`, `offers-loading-ui.js`, `offers-ui.js` y `host-ui.js`. La voz se simuló y las pruebas comerciales usaron datos de ensayo, sin realizar compras.
