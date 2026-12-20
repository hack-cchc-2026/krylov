# Pruebas de ofertas y pedidos

Desde una copia limpia ejecuta `pnpm install --frozen-lockfile` con Node 24 y pnpm 11.25.0. Los recorridos de la interfaz inician su propio servidor de HABITA. Para mostrar la versión actual, sigue el [guion de sala](demo.md).

| Comando | Qué comprueba o produce |
| --- | --- |
| `pnpm test` | Comprueba localmente las reglas de selección, encaje, presupuesto y sustituciones, los ocho estilos, el agente, las sesiones y los controles de compra. Las pruebas del canal autorizado usan respuestas en memoria. Incluye las del motor anterior. |
| `pnpm tiendas:domicilio` | Prueba con red y Chromium el envío a Av. Irarrázaval 3550, Ñuñoa, en doce carritos de invitado. Comprueba el punto, las cantidades, la tarifa, la fecha, el cambio al 3D, cuatro tamaños de pantalla y que no se altere la propuesta. Los prestadores pueden cambiar o dejar de ofrecer entrega. Evidencias en `evidence/tiendas-chile/` o `EVIDENCE`. |
| `pnpm sin-cuenta` | Abre carritos temporales reales en IKEA, Rosen y Sodimac con la propuesta Natural. Comprueba cantidades y subtotales a cuatro anchos y, si Rosen muestra una incidencia, revisa camas alternativas por comuna. Omite calle, número, identificación y compra. Guarda resultados en `evidence/sin-cuenta/comercios/` o `EVIDENCE`. |
| `pnpm tiendas:local` | Reproduce en HTML local los formularios de IKEA y Rosen, el bloqueo de la pantalla de pago y la lectura de un resumen. No requiere red. Para la prueba de invitado real revisa el [alcance y los permisos](carritos.md#pruebas-reproducibles). |
| `pnpm menu` | Prueba el menú en cinco anchos y la exclusión reversible en Pedidos. Usa `HABITA_MENU_PRICES=1` para incluir fichas web. |
| `pnpm uf` | Comprueba el valor del SII, la entrada en UF y el tope guardado en pesos. |
| `pnpm nitidez` | Mide los búferes de imagen y los intervalos de presentación en movimiento a escalas 1× y 2×. Compara el primer cuadro del gesto con la imagen en reposo en planta, interior y baño. |
| `pnpm cambios` | Cronometra la aplicación de estilos y productos con las propuestas recibidas. Separa la preparación de las mallas del primer dibujo. |
| `pnpm sol` | Recorre la portada, el armado y el visor, verifica ocho tamaños, cambios de hora y la orientación al editar y reabrir el plano de 65 m². |
| `pnpm sol:unidades` | Prueba el mapa, el GPS emulado, las coordenadas, la brújula, la terraza, la comparación estacional y las ediciones individuales y por grupo. |
| `pnpm sol:3d` | Mide el movimiento de la luz y comprueba los renders de la referencia y de una planta importada. Ejecutar sin otras pruebas gráficas en paralelo. |
| `pnpm portada` | Comprueba la película de Inicio en 4K y Full HD, las medidas, la búsqueda por tienda, los estilos del visor y los accesos a las unidades. Guarda capturas en `evidence/portada/`. |
| `pnpm experiencia` | Comprueba los formularios y el acceso a la cotización en trece tamaños de pantalla con un catálogo local. Compara los subtotales y enlaces, prueba las tiendas desplegables y comprueba la restauración de la vista al imprimir. |
| `pnpm test:proyectos` | Ejecuta `tests/unidades.js`, `tests/project-cover-ui.js` y `tests/unit-thumbnail-ui.js`. Comprueba el asistente, el cambio y la eliminación de fotos, la maqueta predeterminada y las vistas 3D vacías y con diseños guardados. |
| `pnpm unidades` | Prueba las dos formas de carga, la asignación de planos por tipología, las correcciones de unidades, los filtros y el regreso desde el visor en una sala temporal. Guarda capturas en `evidence/unidades/`. |
| `pnpm planos` | Carga una planta de 65 m². Comprueba correcciones de muro, escala, asignación de dormitorio, recintos, estilos, carga por pisos, recortes, páginas de PDF y réplicas. Con `CHECK_LOGISTICS=1` prueba una fecha real por comuna y el borrador de la sustitución. |
| `pnpm domicilio` | Prueba el formulario de ubicación con un punto público, GPS emulado y el rechazo de coordenadas fuera de la comuna antes de consultar el comercio. |
| `pnpm logistica` | Consulta en línea la entrega de una cama Rosen para Ñuñoa y el refrigerador Mademsa en la sede municipal. Compara Pedidos y Conversar, prueba el cambio si hay una alternativa a tiempo y revisa el ancho móvil. La consulta de Mademsa usa un carrito temporal. Guarda capturas y `consulta.json` en `evidence/logistica/`. |
| `pnpm direccion` | Ubica Av. Irarrázaval 3550 en el mapa y prueba cuatro modelos con entrega a domicilio. Verifica la primera fecha común, compara en 3D y cambia de refrigerador en una sesión aislada. Con `RECORD=1` guarda un video. |
| `pnpm carritos:direccion` | Abre los carritos de la propuesta, envía el punto municipal solo a Mademsa y Electrolux, comprueba el importe con envío y retira la dirección de ambos carros. |
| `pnpm fluidez` | Mide los fotogramas del recorrido con el catálogo comercial a 1600 × 900, el percentil 95 de duración y el peor cuadro. Verifica que el visor deje de dibujar al reposar. |
| `pnpm panorama` | Compara la planta y el interior antes y después de amoblar, verifica el encuadre, la transición y el giro de cámara, recorre los [ocho estilos](estilos.md) y prueba tamaños de teléfono y escritorio. Guarda capturas y `verificacion.json` en `evidence/panorama/`. |
| `pnpm chat` | Requiere el [modelo local activo](agente.md). Prueba una conversación de cuatro turnos, cambios de mobiliario, presupuesto, piezas protegidas y persistencia del chat en la pestaña. Guarda capturas y `chat.json` en `evidence/chat/`. Usa `CHAT_RULES=1 pnpm chat` para probar solo reglas. |
| `pnpm ofertas` | Consulta directamente las fichas del catálogo chileno. Imprime código, vendedor, nombre, precio, estado, hora de consulta y enlace. Si alguna ficha carece de precio y venta web verificados, el comando termina con un código de error. No modifica las sesiones. |
| `pnpm pedidos` | Crea una propuesta de Olivo 604 en una sala temporal con precios y disponibilidad simulados. Comprueba el guardado de estilos, las preferencias de entrega, el cambio de sofá, la agrupación por vendedor, la preparación, el PDF, el ancho móvil y la sustitución ante una restricción de entrega. Guarda las capturas, `prueba.json` y `Olivo-604.pdf` en `evidence/pedidos/` o en la ruta de `EVIDENCE`. |
| `pnpm test:cotizacion` | Descarga los PDF de Arrayán 604 desde el visor con carritos simulados. Comprueba productos, enlaces, vendedores, costos y privacidad sin conectarse a las tiendas. Con `EVIDENCE` conserva los archivos en la carpeta indicada. |
| `pnpm carritos` | **Agrega productos reales en carritos anónimos** de IKEA Chile, Rosen Chile y Sodimac. Usa el estilo Natural en Ñuñoa. Contrasta las cantidades con la propuesta y exige un subtotal por portal. Guarda `carritos.json` y capturas en `evidence/transaccion/`. |
| `pnpm carritos:ui` | Abre carritos reales de invitado desde la vista doble y revisa la privacidad de las acciones del comprador, la recarga y el ancho móvil. |
| `pnpm despacho` | Compara la comuna y el domicilio de la Municipalidad de Ñuñoa para cuatro modelos. **Agrega cada modelo a un carrito real de invitado** de Mademsa o Electrolux y verifica el stock y el total con despacho. |

Los recorridos requieren Chromium con WebGL 2. Indica la ruta completa del ejecutable en `BROWSER_PATH` o selecciona `BROWSER=chrome` o `BROWSER=msedge`. En Mac también se reconoce Chrome for Testing instalado por Playwright. Las pruebas comerciales pueden consultar las fichas por internet. Los recorridos del agente y la preparación de pedidos desactivan la clave de OpenAI.

Usa `EVIDENCE` para cambiar la carpeta de salida de los recorridos que lo admiten. Con el codificador de Playwright instalado, `RECORD=1 pnpm pedidos` guarda `pedidos.webm` y `RECORD=1 pnpm panorama` guarda `panorama.webm`.

## Qué verifica una prueba con tiendas reales

El recorrido de [carritos](carritos.md) se detiene antes del pago, sin ingresar datos personales ni pedir una tarifa por calle. Revisa en el resultado las diferencias de precio y las contradicciones de despacho incluso si se agregaron todas las piezas. Si cambia una ficha, revisa URL, variante, vendedor y precio público en CLP. Si el comercio no responde o la oferta es ambigua, conserva el estado por verificar. Consulta los [criterios de lectura y selección](oferta.md).

Una [consulta de entrega](logistica.md) puede responder sin cobertura. En ese caso una tarifa de la comuna debe quedar como referencia. Para probar la lectura asistida por domicilio, el comprador debe seleccionar su dirección en la tienda y solicitar la lectura desde HABITA. Comprueba que la fecha y el costo correspondan a ese domicilio. Si hay varias opciones o faltan datos, debe quedar pendiente. El [canal comercial autorizado](canal.md) se prueba en memoria con `node --test tests/partner.test.js`. Validar una integración comercial real requiere el servicio y las credenciales del comercio.

## Regresiones con catálogo ficticio

Los siguientes comandos activan `HABITA_ENSAYO=1` internamente y aíslan sus datos. Las pruebas bloquean las solicitudes del navegador fuera del servidor local y desactivan la clave de IA. Guardan los resultados en `evidence/` o en la ruta de `EVIDENCE`, excluidos de Git. La grabación requiere el codificador de Playwright. Si falta, ejecuta `node node_modules/playwright-core/cli.js install ffmpeg` antes de grabar.

| Comando | Qué comprueba o produce |
| --- | --- |
| `pnpm walk` | Recorre los cuatro ambientes, compara tres estilos y sustituye el sofá en el interior 3D. Con `RECORD=1 pnpm walk` guarda también el video. |
| `pnpm rehearse` | Tres ventas consecutivas con reinicio, dos ventanas, comparación visual, tiempos, PDF y recarga. Usa el puerto 4219 o `TEST_PORT`. |
| `pnpm explore` | Movimiento reducido, doce categorías, dos faltantes simultáneos, bloqueo total de una categoría, reposición y recepción en vivo. |
| `pnpm jury` | Prueba la vista doble, el comparador, cotizaciones previas, dos decisiones del sofá, ampliación del plazo y autorización móvil. |
| `pnpm showroom` | Ocho tamaños, estilos, consulta de una pieza, montaje posterior al plazo, stock antes de crear la propuesta y acceso del proveedor en otra ventana. |
| `pnpm record` | Graba el recorrido con datos ficticios en WebM con las dos vistas lado a lado. Marca los clics y usa una sesión independiente. |

## Archivo de resultados del ensayo ficticio

Las mediciones, precios, plazos y autorizaciones que siguen corresponden a las pruebas históricas del simulador. La oferta chilena y los pedidos preparados se comprueban con los comandos de la primera tabla.

### Interior 3D · 15 de diciembre de 2026

En una instalación limpia del prototipo previo pasaron 61 pruebas de Node. Se verificaron el apoyo y las medidas de los 32 modelos y se muestrearon 306 trayectos entre ambientes, fichas y pasillo. Los cinco ensayos de navegador terminaron sin errores de consola con datos locales.

En [el interior](http://127.0.0.1:4173/?vista=3d), observa la sombra del olivo sobre la pared al acercarte y el reflejo del sofá en la pantalla del televisor al girar. Al cambiar un mueble se recalcula la luz indirecta. Durante el movimiento se mantienen las sombras suaves y los reflejos. Al detenerte se suavizan los bordes con muestras adicionales. La luz indirecta y los reflejos de la cocina son aproximaciones. Las referencias ilustrativas solo se usan para presentar estilos.

En Chrome para pruebas con Metal en Apple M3, a 1600 × 900, `pnpm walk` registró entre 35 y 50 dibujos finales de WebGL por segundo en siete tramos de movimiento. Se cuentan los envíos al lienzo. La frecuencia visible depende de la pantalla y el equipo. Al volver a Natural después de Arcilla y Oliva, la diferencia media en el recorte central del living fue de 0,00 sobre 255. Se comprobó la aceptación de Greda en lugar de Duna, la permanencia en el living y la selección guardada. El ensayo excluye imágenes superpuestas de la galería.

### Sala de ventas · 15 de diciembre de 2026

Se comprobó la portada entre 320 × 568 y 1920 × 1080. Cada estilo actualizó el interior y la cotización sin generar pedidos. Natural costó $2.731.000 y Arcilla $2.696.000 con montaje el jueves 17. Oliva costó $2.693.000 con montaje el lunes 21. Se tuvo que ampliar el plazo para ofrecer Oliva dentro de las condiciones. También se verificó el traspaso de Arcilla de la portada a la vista doble manteniendo al proveedor en espera.

### Tres cambios de disponibilidad

Las fechas de abajo son de diciembre de 2026 en Santiago. La segunda prueba incluía teletrabajo, cama protegida, tope de $3.200.000 y dos semanas más de plazo.

| Faltante | Total anterior | Total aceptado | Entrega equipada | Comparación visible | Pedidos |
| --- | ---: | ---: | --- | ---: | ---: |
| Sofá Duna | $2.731.000 | $2.761.000 | Jueves 17 | 215 ms | 3 |
| Cama Alba | $2.955.000 | $2.896.000 | Del jueves 17 al lunes 21 | 135 ms | 3 |
| Mesa Círculo | $2.731.000 | $2.699.000 | Jueves 17 | 126 ms | 3 |

El tiempo de comparación va desde iniciar el clic en **Agotar** hasta mostrar la alternativa y su precio. La cámara termina de acercarse después. El arranque hasta la ficha de entrada y dos ciclos de dibujo fue de 1267 ms. En Chrome for Testing 148 sin ventana, con Metal en Apple M3, se midieron entre 49 y 57 ciclos de animación por segundo con `requestAnimationFrame` durante la transformación. El percentil 95 fue de 19 a 34 ms según el ensayo, con una pausa máxima de 183 ms. Al interrumpir la cámara se registraron 42 ciclos por segundo y un máximo de 35 ms. Son mediciones del navegador, no de la frecuencia de presentación física de la pantalla. Se revisaron 1366 × 768, 1920 × 1080 y proveedor a 360 y 390 px de ancho. Hay que repetir la medición con el equipo y el proyector de la sala.

En la vista doble se verificó la previsualización de los conjuntos y el límite exacto con y sin escritorio. Se autorizaron por separado las [dos combinaciones del sofá](cobertura.md), por $2.724.000 y $2.729.000, sin cambiar el jueves. Con la cama agotada y un tope de $2.731.000 se amplió únicamente el plazo al viernes, se verificó que la elección y el presupuesto se mantenían y después se aceptó el arreglo por $2.718.000. En un teléfono emulado de 390 × 844 se alternaron las dos vistas, se agotó el sofá, se aceptó el reemplazo y se autorizaron tres pedidos. La vista doble también se ensayó a 1017 × 623.

Se verificó la copia de dos páginas contra las diez líneas y doce instancias aprobadas. El control independiente del sofá dio $2.900.000 iniciales y $2.930.000 con C. Al reducir el tope, C exige $30.000 adicionales y B requiere dos días más por $2.860.000. Se rechazaron versiones vencidas y se probó el reintento sin duplicar pedidos.

La denegación del micrófono y las respuestas del modelo se simularon. Falta validar dictado físico y una sesión con credenciales autorizadas. El recorrido por escrito con reglas locales funciona sin esos servicios.


## Comprobar el recorrido 3D

En [Olivo 604](http://127.0.0.1:4173/?vista=3d&ambiente=piloto), gira, cambia entre Natural y Arcilla y recorre los ambientes con las flechas. En el baño comprueba el reflejo del espejo al girar. En la cocina alterna entre vacío y amoblado. Vuelve a la planta y al interior. El baño de Olivo se ofrece únicamente en la planta de referencia.

- La resolución se elige según pantalla y densidad, con un objetivo de hasta 2,4 millones de píxeles en alta densidad. No se reduce al empezar a mover la cámara. El visor usa cuatro muestras por píxel cuando la GPU lo permite. Tras varios cuadros por encima de 24 ms, filtra los bordes en movimiento y vuelve a probar cuatro muestras al cabo de seis segundos. En reposo se integran 12 exposiciones para suavizar bordes y ajustar el foco.
- Un worker local anticipa alternativas del catálogo. Si la pieza aún no está preparada o el navegador restringe los workers, el visor construye el modelo al elegirlo. En ese caso el primer cambio puede tardar más.
- Ejecuta las mediciones por separado, sin otra carga gráfica. Los tiempos de dibujo se miden en WebGL, sin sumar la consulta al servidor ni la presentación física del monitor. Usa los archivos JSON en las carpetas de evidencia para ver el dispositivo, la resolución y los peores intervalos. El montaje de presentación tiene cámaras y edición propias.
