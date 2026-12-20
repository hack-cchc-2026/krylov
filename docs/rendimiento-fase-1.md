# Rendimiento de HABITA V2 · Fase 1

Comparación con `HABITA_V2` en `fc003f6`. La fase 1 cambia la entrega de archivos al navegador. Se mantienen la resolución, los materiales, el motor 3D, la reproducción automática y los dos archivos de video originales.

## Resultados en Chromium

| Medición | Antes | Después | Reducción |
|---|---:|---:|---:|
| Video de portada 4K, primeros 2 s | 27,00 MB | 7,47 MB | 72 % |
| Video de portada a 390 px, primeros 2 s | 8,39 MB | 3,08 MB | 63 % |
| Olivo 3D sin caché, datos de red | 7,32 MB | 4,66 MB | 36 % |
| Olivo 3D al repetir la visita, datos de red | 7,32 MB | 0,055 MB | 99 % |
| Primer dibujo de Olivo a 10 Mbps y 80 ms de latencia | 7,39 s | 5,42 s | 27 % |
| Giro en Olivo durante 1,8 s | 108 cuadros | 108 cuadros | Sin cambio |
| Dibujos adicionales en 1 s de reposo | 0 | 0 | Sin cambio |

Mediciones puntuales en un Mac Apple M3 con Metal y servidor local. El ancho de 390 px simula el tamaño de una pantalla, no la potencia de un teléfono. Se usaron MB decimales. La medición de video cuenta únicamente los datos del MP4 recibidos en la ventana de observación. La descarga completa conserva el tamaño original. La portada en escritorio, con los demás recursos incluidos, recibió 8,73 MB de contenido decodificado en esos dos segundos frente a 28,26 MB.

Para el visor se sumó `Network.dataReceived.encodedDataLength` durante la navegación y los 5 s posteriores a la carga. Es una medida de los datos registrados por Chromium para la página. No incluye todas las cabeceras, la actividad de otros procesos o el flujo de eventos de sesión, medido por separado (51.987 bytes de estado en ambos casos). La segunda apertura dio 114 respuestas 304. Se siguen validando los archivos con el servidor. El tamaño de los recursos ya descomprimidos y reutilizados desde caché no equivale a los bytes que se enviaron por red.

## Método de comparación

1. Abrir una sala temporal con `showcase()` y `createHostServer()` y usar el Chromium del proyecto con una ventana de 1440 × 900. Visitar portada, proyectos, ventas, Arrayán en planta y dos veces el mismo Olivo en 3D. Medir también la portada a 390 × 844 y Olivo por separado en un contexto nuevo.
2. Para el perfil de red, limpiar la caché y fijar 1.250.000 bytes/s de bajada, 625.000 de subida y 80 ms de latencia. Medir desde el inicio de la navegación hasta el primer dibujo de pantalla completa en el canvas del visor. Este indicador no mide la disponibilidad de todos los controles.
3. Usar `pnpm fluidez` para medir seis movimientos a 1600 × 900. El ensayo anterior fallaba con HTTP 401 al intentar configurar una sesión inexistente. Para obtener ambas series se usó una visita válida a Olivo con la cookie de la portada. Se conservaron las comprobaciones de cuadros, reposo, WebGL y errores.
4. Ejecutar `pnpm test`, `pnpm test:visita` y `pnpm portada`. Comparar capturas con la misma cámara. La captura PNG del visor de Olivo en reposo fue idéntica byte a byte. Las capturas de recorridos con movimientos temporizados pueden diferir según el instante y la posición de la cámara.

## Cambios y límites

- El servidor usa validación condicional privada para los recursos estáticos y gzip para texto a partir de 1 KiB cuando el navegador lo admite. Los documentos HTML y los datos de sesión mantienen sus reglas de privacidad.
- El visor, el editor y el worker utilizan la distribución minificada de la misma versión de Three.js.
- Las solicitudes de video identificadas por el navegador reciben un adelanto inicial y luego un caudal superior al máximo de codificación. Los saltos de reproducción conservan los rangos HTTP. Un cliente que omita la cabecera de destino sigue recibiendo el flujo normal.
- El visor sigue cargando las texturas iniciales y construyendo la escena completa. Esta fase no aborda la preparación de muebles, el trabajo del hilo principal ni la carga diferida de los paneles.

## Verificación

Pasaron las 388 pruebas automáticas y los recorridos de portada, visita y fluidez. En las seis maniobras de Olivo se observaron 58–60 cuadros por segundo antes y 60 después, sin errores WebGL ni dibujos en reposo. En una comprobación adicional, la reproducción automática a 3840 × 2160 completó el ciclo de 35,5 s y volvió al inicio sin eventos de espera después del arranque. El primer intento de esta comprobación se bloqueó al crear la página de Chromium y se repitió en un navegador nuevo.
