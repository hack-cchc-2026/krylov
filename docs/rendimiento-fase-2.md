# Rendimiento de HABITA V2 · Fase 2

Se comparó el resultado con una copia limpia de la [fase 1](rendimiento-fase-1.md), commit `01cf12b`, en el mismo equipo. Se conservaron los recursos gráficos, la resolución de dibujo, los materiales, las sombras y ambos videos de portada.

## Resultados en Chromium

| Medición | Fase 1 | Fase 2 |
|---|---:|---:|
| Recursos registrados al entrar a Olivo en 3D | 116 | 96 |
| Recursos registrados al entrar a Arrayán en planta | 107 | 87 |
| Olivo sin caché, incluidos los datos de sesión | 4.709.930 B | 4.609.537 B |
| Olivo en una segunda visita, incluidos los datos de sesión | 106.958 B | 52.049 B |
| Copias del estado completo al entrar | 2 | 1 |
| Consultas de cotización y resumen al entrar sin propuesta guardada | 2 | 0 |
| Modelos enviados al worker al entrar en el ensayo de sofás | 42 | 0 |
| Primer dibujo WebGL a 10 Mbps y 80 ms de latencia | 5,448 s | 5,078 s |
| Primer dibujo visible con esa red, mediana de tres entradas | 6,160 s | 5,058 s |
| Primer dibujo visible en local, mediana de tres entradas | 1,164 s | 1,133 s |
| Cuadros en 1,8 s de giro | 108 | 109 |
| Cuadros por segundo en seis maniobras | 57–61 | 59–60 |
| Dibujos adicionales en 1 s de reposo | 0 | 0 |

Con la red simulada, Olivo se vio 1,10 s antes en la mediana de las tres pruebas (18 %). En local, la diferencia de 31 ms es pequeña frente a la variación entre ejecuciones. El visor de Olivo pidió un 17 % menos de recursos. Los datos de red medidos bajaron un 2,1 % sin caché y un 51,3 % al repetir la visita. Las texturas originales siguen representando gran parte de la primera descarga. La portada mantuvo 7,47 MB de video 4K y 3,08 MB a 390 px durante los primeros 2 s.

El tiempo hasta el primer dibujo requiere contexto. En la serie local después de visitar Arrayán, el primer dibujo de Olivo pasó de 738 a 1.134 ms. En la fase 1, el navegador ya dibujaba detrás de «Preparando el departamento…». La fase 2 espera a tener la escena y omite esos cuadros ocultos. Por eso se midió por separado cuándo el visor podía verse. La tarea más larga al iniciar con la red simulada pasó de 632 a 644 ms. La construcción del recinto aún ocupa el hilo principal.

## Qué cambia

- **Pedidos y despacho.** El resumen, el chat y el acceso a despacho conservan sus estilos al entrar. Los controles de tiendas, catálogo, dirección y carritos se cargan al usarlos, también desde enlaces directos. Al salir de Pedidos se detiene el sondeo de carritos. La primera apertura de una herramienta puede tardar lo que demore su descarga.
- **Cotización.** Una visita sin propuesta guardada carga el módulo al solicitarlo desde el menú o por voz. El panel cerrado deja de recalcular. Al abrirlo se lee de nuevo la propuesta vigente. Si ya hay una propuesta guardada se recupera el resumen para poder imprimirlo.
- **Mobiliario.** La ficha y la conversación preparan hasta tres alternativas visibles. Al cambiar de ficha se cancela el trabajo pendiente y se liberan los datos de las opciones descartadas. Las mallas se construyen al elegir una pieza. Si el worker no está listo se usa el modelo generado en la ventana. En la prueba de tres sofás solo dos precisaron preparación adicional.
- **Sesión.** El primer evento aporta el plano y el estado. Si falla la conexión o supera cinco segundos se hace una lectura HTTP. La pestaña que guarda recibe la respuesta completa sin duplicarla por eventos. Las demás pestañas y las reconexiones conservan sus actualizaciones. Se mantienen los controles de versión y acceso.
- **Arranque 3D.** Solo el visor adelanta la descarga de la escena, Three.js y los dos mapas de madera requeridos. Cuando el navegador lo admite, puede procesar otros eventos entre la construcción del recinto y el amoblado.

## Cómo se comprobó

1. Se usó Chromium con Metal en un Apple M3, con servidores locales y datos temporales. Se repitieron las rutas, ventanas de observación y perfiles de red de la fase 1. El recorrido de red usó 1440 × 900 y la portada estrecha 390 × 844. La prueba de fluidez usó 1600 × 900.
2. La tabla suma los cuerpos de respuesta registrados por `Network.dataReceived.encodedDataLength` y los 51.987 bytes del evento de estado de Olivo, medido aparte. Con la convención de la fase 1, que excluía ese evento, se midieron 4.657.943 y 4.557.550 bytes sin caché, y 54.971 y 62 bytes con caché. En la segunda entrada hubo 114 y 95 respuestas 304. El conteo excluye las cabeceras y el tráfico de otros procesos. Tampoco mide la memoria residente.
3. Se mantuvo la medición original del primer dibujo de pantalla completa en WebGL. En una serie adicional se alternaron tres visitas por versión y perfil, cada una en un contexto nuevo. Se registró el primer dibujo con el lienzo visible y sin la pantalla de carga. El tiempo mide el envío del cuadro al motor gráfico. La disponibilidad de todos los controles puede variar. Se simularon 1.250.000 bytes/s de bajada, 625.000 de subida y 80 ms de latencia.
4. Se ejecutaron las pruebas existentes sin modificar sus archivos ni sus criterios. Se usaron datos locales de tiendas y voz simulada. No se cursaron compras.

## Verificación

- Pasaron 388 pruebas automáticas en la fase 1 y 392 en la fase 2. Las cuatro nuevas cubren la sincronización entre clientes, el montaje de cotizaciones y la preparación y transferencia de muebles.
- En las dos versiones pasaron `node tests/performance.js`, `node tests/visita-ui.js` y `node tests/portada.js`. No hubo errores WebGL. El video de 3840 × 2160 volvió a empezar sin esperas después del arranque.
- En la fase 2 también pasaron `node tests/order-tools-ui.js`, `node tests/offers-loading-ui.js` y `node tests/offers-ui.js`. Los siete recorridos de `node tests/host-ui.js` pasaron con las distintas combinaciones de módulos de ensayo. Se comprobó la consulta por voz, el cierre y la reapertura, la impresión de una propuesta guardada y el acceso directo al catálogo. Con el flujo de eventos bloqueado y sin `crypto.randomUUID` el visor se abrió con una lectura HTTP de respaldo.
- Las capturas de Olivo en reposo fueron idénticas byte a byte. En la comparación del sofá, la luz solar y el reloj variaron entre las 16:02 y las 16:09. Al repetir con la misma hora en ambos navegadores, las imágenes coincidieron byte a byte. Los recorridos temporizados pueden mostrar cuadros distintos por el instante en que se toma la captura.
- Se compararon el resumen de despacho, tiendas, selectores por producto, domicilio y carritos a 1440 y 390 px. Nueve capturas coincidieron byte a byte. En la de selectores a 1440 px, 12 de 69.930 valores RGB variaron una unidad sobre 255, sin cambios de tamaño.
