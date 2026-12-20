# HABITA · Visita dirigida y voz

Desde **Mis proyectos**, abre una unidad con **Ver en 3D**. En el diseño de la unidad y en cada propuesta editable puedes hablar con HABITA, enfocar una habitación, cambiar la luz y probar muebles. Cada diseño conserva sus propios cambios. Explorar la unidad no crea una visita de comprador. Las condiciones comerciales y la cotización con servicios pertenecen a la propuesta de cada comprador. Guardar y autorizar son acciones independientes de la voz.

## Probar en un minuto

Con Node 24 o superior, pnpm 11.25.0 y Chrome disponible para `tests/browser.js`, ejecutar desde esta copia lo siguiente.

```sh
pnpm install --frozen-lockfile
node --test tests/host-contract.test.js
node tests/host-ui.js
```

El recorrido crea datos en un directorio temporal con puerto asignado por el sistema, los elimina al terminar y funciona sin claves. Se puede fijar `EVIDENCE` a una carpeta temporal para guardar capturas. La salida incluye los turnos, las piezas cobradas y la orden de prueba. Para revisar la interfaz a mano, iniciar una sala vacía con directorio propio.

```sh
PORT=4174 HABITA_DATA="$(mktemp -d)" pnpm start
```

Abrir [la sala local](http://127.0.0.1:4174/ventas.html), cargar un proyecto, elegir la unidad y abrir una visita. Al actualizar el visor, cerrar el turno anterior y recargar la pestaña. Los cambios de configuración del servidor requieren reiniciar el proceso.

## Guion corto de la visita

Para presentar, usar el [guion de un minuto](host-pitch.md). Pulsar **Hablar** y esperar a **Escuchando** antes de cada frase. No hay que mantener presionado el botón. Cada sugerencia también se puede pulsar para ejecutar la misma acción local sin abrir el micrófono ni llamar a Realtime.

La respuesta inicial es **Solo texto**. En **Más opciones → Respuesta** puedes usar **Voz local** o elegir una voz instalada. Se recuerda la preferencia en este navegador para esa dirección y puerto. Sin una voz local de español se mantiene el texto. Este selector solo cambia la lectura de la respuesta. **Hablar con HABITA** usa Realtime si está configurado o intenta reconocer la frase con el servicio de voz del navegador.

| Frase | Resultado que se puede mostrar |
| --- | --- |
| «Trabajo en casa, agrega escritorio y respeta 55 UF con servicios» | La cámara enfoca el escritorio y la silla si caben. El tope total queda separado del tope de productos. |
| «Genera una cotización con dos millones» | El visor prueba combinaciones y muestra el subtotal de productos, el saldo y un desglose desplegable. |
| «Baja el presupuesto de productos en treinta lucas» | Resta $30.000 al tope actual y vuelve a calcular. |
| «Acércate a la pieza con escritorio» | Busca la posición del puesto de trabajo en el plano de este borrador. |
| «Acércate más» o «Aléjate» | Cambia el encuadre actual. El selector permite elegir el ambiente, acercar, alejar o recuperar el encuadre base. |
| «Ver camas» o «Muestra las propuestas de cama» | Dormitorio y hasta tres modelos numerados del catálogo. |
| «Ver refrigeradores» y luego «Refrigerador uno» | La lista muestra precios y medidas. Se previsualiza la primera opción y se encuadra la pieza completa. |
| «Prueba el refrigerador más barato de hasta 60 centímetros de ancho» | La tienda limita los candidatos compatibles y el visor calcula la diferencia en pesos. |
| «¿Cuánto mide?» | Lee ancho, fondo y alto de la selección. |
| «Enfoca la segunda silla del comedor» | Apunta al segundo ejemplar físico de la categoría. |
| «Prueba la segunda» | Cambio del modelo en 3D. La numeración se conserva mientras la lista siga vigente. |
| «Vuelve a la anterior y muéstramela de noche» | Con la lista abierta, vuelve al modelo inicial si sigue disponible. Si se indica una posición de una pieza propia o externa, se delega al módulo de piezas. |
| «Ver planta» o «Recorrido» | Cambia la cámara. Para volver a la luz diurna, decir «De día». |

La lista usa el borrador actual. Descarta alternativas inviables, agotadas o excluidas. Las fichas sin precio vigente se identifican como pendientes de verificación. Se respeta cada pieza protegida o sustituida. Cuando la fecha objetivo ya pasó, el borrador comercial propone la fecha local de hoy y muestra un aviso. Revisarla en **Preferencias** antes de guardar. La voz nunca guarda ni emite.

Con **items**, tras preparar la captura y luego la ficha, probar «Usa mi silla», «Prueba el escritorio del enlace» y «Vuelve al anterior y muéstramelo de noche». Con **offers**, seguir con «¿Cuánto pago?» y «¿Y financiado?». Si faltan estos módulos, la visita mantiene el catálogo y los controles del visor sin inventar colocaciones ni totales.

Sin credencial de OpenAI, **Hablar** ofrece el respaldo de texto y dictado. En **Conversar** se puede escribir la misma frase o dictarla y pulsar enviar. Si se agota el tiempo de espera, volver a pulsar **Hablar**. Antes de reintentar, comprobar el permiso del micrófono y que el servidor se inició con acceso a Realtime.

## Qué puede decidir la voz

Las frases del guion son ejemplos. En cada turno se describen las [funciones disponibles](https://developers.openai.com/api/docs/guides/realtime-conversations#configure-callable-functions), los destinos del plano, la vista actual, las categorías en la cotización y las opciones visibles. El modelo puede proponer hasta cinco operaciones distintas en una respuesta. El visor valida los argumentos y resuelve las dependencias. Al pedir búsqueda y sustitución juntas, se combinan los criterios antes de elegir y se hace una sola previsualización del cambio de pieza. Al pedir una posición de una lista ya abierta, se comprueba que siga perteneciendo a la misma visita y versión, incluso si otro ajuste acaba de cerrar la lista.

El turno de voz usa una respuesta del modelo. El estado entre turnos vive en el visor. Las reglas de texto y dictado son un respaldo con un vocabulario más limitado. La voz no recibe la imagen del visor, la conversación anterior ni datos económicos internos. Tampoco puede agregar nuevas herramientas, guardar o autorizar.

### Operaciones sobre el borrador

| Herramienta | Decisión del modelo | Verificación local |
| --- | --- | --- |
| `findProducts` | Elige categoría, palabras de marca o modelo, precio máximo por unidad, límites de ancho, fondo y alto y orden. | Usa las alternativas factibles de la visita. Excluye piezas protegidas y sustituidas. Una selección anterior fuera del filtro se identifica para poder volver. |
| `replaceObject` | Elige una posición de la lista, el original o un criterio como menor precio. | Resuelve la referencia sin aceptar un SKU arbitrario. Para una búsqueda ambigua presenta la lista. Vuelve a calcular el borrador y comprueba el modelo y la diferencia de subtotal. |
| `focusObject` | Elige una categoría, un ejemplar físico y un acercamiento. | Calcula una cámara a partir de las medidas, las posiciones y el espacio visible con el panel abierto. Prueba ángulos de vista, verifica las esquinas proyectadas y penaliza obstáculos. Si falta una toma válida, lo informa. |
| `inspectScene` | Pide medidas, precio, diferencia, inventario de catálogo o funciones disponibles. | La respuesta se genera sobre el estado vigente sin cambiar la selección. |

El orden de precio se refiere a productos compatibles del catálogo cargado en la visita. Un valor con vigencia vencida sigue siendo referencial. El ahorro compara el subtotal anterior con el calculado por la tienda, incluida la cantidad de unidades. Una lista puede contener hasta tres modelos. La búsqueda por nombre se ejecuta en el navegador. Sin geometría, el enfoque de referencia solo admite el primer ejemplar de una categoría. El visor limita los acercamientos para evitar salir del encuadre.

La aplicación conserva el resultado verificado para la próxima pulsación. No hace una segunda consulta automática al proveedor para replantear una operación fallida. Si hacen falta datos, el ejecutivo puede aclararlos en otro turno.

El selector del visor incluye los ambientes conocidos y los recintos detectados al trazar el plano. Los dormitorios se numeran según la distribución de la unidad. Un recinto sin uso identificado conserva la etiqueta **Recinto** y su número. El escritorio y el segundo dormitorio pueden corresponder al mismo espacio con distancias distintas. El zoom es relativo al encuadre base y queda limitado por muros y muebles. Sin geometría se usan las tomas de referencia.

## Presupuesto de productos y total con servicios

Para una cotización en pesos sin otra indicación se asume un tope de productos. En el chat se puede escribir «Genera una cotización con 2MM». La búsqueda conserva la cantidad de piezas, respeta las protegidas y las sustituciones, comprueba la compatibilidad del televisor y su soporte y favorece precios vigentes y menos cambios. Con un primer cálculo fuera de presupuesto prueba hasta cuatro combinaciones alternativas mediante la misma previsualización del servidor. Solo se presenta el borrador resultante. Tanto el chat como la ficha del mueble admiten precios de referencia para diseñar. Si ninguna combinación probada cumple, el visor advierte que se excede el límite o hay restricciones.

Con servicios explícitos se compara el importe del borrador con el tope solicitado mediante `offers`. Se mantiene el presupuesto de productos. La falta de costos o confirmaciones impide informar un precio final. El valor y la fecha de UF deben proceder de la cotización. El simulador de crédito requiere el módulo económico.

## Elección técnica

| Opción | Latencia e interrupción | Control de cambios y coste de implementación |
| --- | --- | --- |
| Dictado, intérprete y síntesis | Hay que finalizar el dictado, revisar el campo y enviarlo. El reconocimiento depende del navegador. | Reutiliza el intérprete y su verificación del borrador. Es el respaldo más simple. |
| WebRTC, funciones y síntesis del navegador | El audio llega mientras se habla. La detección semántica delimita una frase. Cada clic inicia una conexión nueva. Se puede cancelar la solicitud o interrumpir la lectura. | Exige negociar SDP, controlar el canal de eventos y cancelar por turno. La aplicación decide qué se lee tras comprobar el resultado del visor. |

Se eligió la segunda opción para conversar. La [guía de WebRTC](https://developers.openai.com/api/docs/guides/realtime-webrtc) describe el intercambio de SDP en `/v1/realtime/calls`. El servidor solicita una [credencial efímera](https://developers.openai.com/api/reference/resources/realtime/subresources/client_secrets/methods/create) válida para iniciar una conexión durante 60 segundos. La sesión abierta puede durar más. El modelo predeterminado es [gpt-realtime-2.1](https://developers.openai.com/api/docs/models/gpt-realtime-2.1), sujeto al acceso del proyecto y al coste del proveedor.

Se desactivan las respuestas automáticas de [VAD](https://developers.openai.com/api/docs/guides/realtime-vad). Al confirmar el audio se pide una [respuesta fuera de la conversación](https://developers.openai.com/api/docs/guides/realtime-conversations) con una referencia a esa intervención y un identificador de turno. Cada `response.create` incluye las herramientas del visor cargado. Solo se usan llamadas completas de `response.done`. Se comprueban turno, identidad y argumentos. Una corrección en la misma frase debe conservar la intención final.

Al recibir `input_audio_buffer.committed` se detienen las pistas del micrófono antes de pedir la respuesta. El canal y la conexión se cierran antes de aplicar la acción. Se esperan hasta 25 segundos para conectar, 12 para empezar a hablar, 20 desde el inicio de la frase y 15 para recibir el resultado. **Cancelar** descarta el turno pendiente. **Interrumpir** corta la lectura. La escucha solo vuelve al pulsar **Hablar**. Cerrar la conexión evita turnos involuntarios, aunque cada petición mantiene su [coste de API](https://developers.openai.com/api/docs/models/gpt-realtime-2.1) y el tiempo de reconexión.

Se espera el cálculo y el repintado del visor. La respuesta queda en pantalla y en el chat de la visita. Si se solicita lectura, el navegador [sintetiza](https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesis/speak) una frase en español a partir de los resultados públicos. Solo se ofrecen voces con [localService](https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesisVoice/localService) activo. La elección automática prioriza español latinoamericano, mexicano, estadounidense y chileno, según disponibilidad. El timbre depende del equipo. El [dictado](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition) depende del servicio de reconocimiento del navegador. En ese modo hay que revisar y enviar el texto. El resto de los encargos escritos sigue el intérprete existente.

### Tiempo y consumo por petición

- Al pulsar **Hablar**, el navegador puede adelantar la conexión TLS mientras el servidor verifica la visita y solicita la credencial. El permiso de micrófono se pide después de validar la credencial. No hay escucha en espera entre turnos.
- Con el detector semántico en nivel medio, el visor solicita [detección rápida](https://developers.openai.com/api/docs/guides/realtime-vad) mediante `session.update`. Se mantienen desactivadas las respuestas automáticas. Una pausa prolongada puede cerrar la frase antes de una corrección.
- Si los tiempos de inicio y fin de audio del mismo turno abarcan como máximo tres segundos en GPT-Realtime-2 o 2.1, se pide [razonamiento mínimo](https://developers.openai.com/api/docs/guides/voice-prompting). Es una heurística para órdenes cortas. Con frases más largas, tiempos incompletos u otros modelos se conserva el nivel configurado en la sesión. Se siguen aceptando hasta cinco operaciones distintas y se valida todo el plan antes de aplicarlo.
- El contrato de transporte indica las categorías una sola vez, mantiene tipos y opciones y deja las expresiones regulares y límites detallados en el validador local. La voz usa los mismos encuadres del visor, con transición inmediata cuando el plano permite calcular la toma. La cámara manual conserva el recorrido animado.
- OpenAI recibe audio y devuelve llamadas de función en texto. La lectura local y el silencio tienen igual coste de API. Los botones de sugerencias y cámara evitan la petición de voz. Consultar las [tarifas del modelo](https://developers.openai.com/api/docs/models/gpt-realtime-2.1) y el [criterio de facturación](https://developers.openai.com/api/docs/guides/realtime-costs) antes de presupuestar una visita.

Medición puntual de la visita 604 en Chrome con WebRTC real, audio sintético en español, salida de texto y sin guardar el borrador. La conexión se mide desde el clic hasta **Escuchando**. La respuesta se mide desde el fin del audio hasta el resultado del visor, sin sumar la conexión ni el tiempo hablando. Los importes son estimaciones en USD según los tokens de `response.done`, sin caché. Se usaron 4, 32 y 24 USD por millón de tokens de entrada de texto, entrada de audio y salida de texto respectivamente.

| Petición | Conexión | Respuesta | Texto de entrada | Audio de entrada | Salida | USD |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Ver refrigeradores, versión previa | 2,36 s | 2,50 s | 1967 | 22 | 91 | 0,01076 |
| Ver refrigeradores, ajuste | 1,72 s | 1,75 s | 844 | 22 | 38 | 0,00499 |
| Refrigerador uno | 2,52 s | 1,93 s | 919 | 21 | 54 | 0,00564 |
| Escritorio y dos millones de pesos | 2,50 s | 2,13 s | 1348 | 63 | 57 | 0,00878 |
| Corrección de cocina a escritorio de noche | 1,63 s | 3,29 s | 1273 | 51 | 165 | 0,01068 |

Se midió una vez cada fila. La última prueba ya incluye el cambio de encuadre inmediato. Una primera prueba del generador de audio se agotó sin confirmar la frase ni solicitar respuesta. Las cifras dependen del equipo, red, pausas, modelo y opciones visibles. El ensayo valida esas órdenes, sin garantizar precisión equivalente para cualquier frase.

**Privacidad.** Al iniciar Realtime se envía el audio del micrófono a OpenAI. Evitar mencionar datos de contacto. La aplicación incluye categorías y cantidades, ambiente y foco, y para las opciones visibles incluye posición, estado de selección, medidas, precio unitario y vigencia. Se excluyen nombres de fichas, SKU, identificadores de visita, fotos, enlaces, historial, márgenes, contactos, direcciones y el resto del borrador. El historial de la pestaña conserva respuestas y texto por visita, sin grabaciones. Al salir se cierran canal, micrófono, síntesis y SSE, y se desmontan los módulos.

## Entorno y acceso

| Variable | Uso |
| --- | --- |
| `PORT`, `HABITA_DATA` | Puerto 4174 y directorio temporal exclusivo en la prueba manual. Las pruebas automáticas usan 0 y una carpeta nueva. |
| `HABITA_ORG_ID` | Identidad local resuelta por el proceso. El primer arranque comercial vincula la carpeta a esa organización en `host-org.json`. |
| `HABITA_STAFF_PIN` | Si se configura, al entrar se exige autenticación HTTP Basic con usuario `staff` en el equipo del ejecutivo. |
| `HABITA_ENSAYO` | El valor 1 aísla el catálogo de ensayo, sin ventas, módulos ni voz comercial. En modo comercial ventas queda activo por defecto y ya no depende de `HABITA_VENTAS`. |
| `OPENAI_API_KEY`, `HABITA_REALTIME_MODEL` | Clave permanente solo del servidor y selección opcional del modelo Realtime. El modo existente de interpretación de texto conserva `OPENAI_MODEL`. |
| `HABITA_LM_PORT`, `HABITA_LOCAL_MODEL` | Parámetros del intérprete local de texto. `tests/chat.js` usa reglas por defecto. Solo con `CHAT_RULES=0` solicita el LM local. |
| `BROWSER_PATH`, `BROWSER`, `EVIDENCE` | Selección opcional del navegador y directorio de evidencias de las pruebas. |

El servidor escucha solo en 127.0.0.1. Una entrada a la sala o biblioteca de proyectos emite una cookie de sesión HttpOnly y SameSite=Strict con nombre por puerto y token aleatorio del proceso. Las peticiones HTTP automatizadas deben conservar esa cookie. Se controla Host, origen de escrituras, procedencia de navegación y validez de proyecto, rol de la unidad, pertenencia y vínculo de la visita antes de acceder al diseño, SSE, voz o archivos de los módulos. Los registros previos sin organización se atribuyen a la única inmobiliaria del directorio. Una organización explícitamente distinta se excluye. El servidor ignora roles de URL como prueba de identidad.

**Alcance de protección.** Sin PIN se confía en quien puede abrir la sala en ese equipo. La cookie se renueva al reiniciar el proceso y no aísla a otros usuarios o procesos locales con acceso al mismo navegador o directorio. No hay cuentas individuales, identidad federada ni aislamiento multiempresa en un directorio. No se habilitó acceso desde el teléfono. Las pruebas cubren petición sin sesión, PIN, origen ajeno, Host incorrecto, unidad particular, organización ajena, visita inventada, SSE, credencial tardía y cuerpo binario intacto.

## Entradas v1

- El arranque busca únicamente `features/{items,offers}/http.js` y `public/{items,offers}/index.js`. Cada par ausente deja su bandera en falso. Un par incompleto o un error de importación del servidor impide arrancar. Un error al montar en el navegador se informa en su contenedor y en consola.
- `GET /api/habita/modules` devuelve los dos booleanos. `/api/visits/<saleId>/<key>/…` entrega a `handle(ctx)` el flujo original, el sufijo sin query, la visita y unidad resueltas, el actor de servidor, los almacenes, el directorio y la función JSON. Se conservan los límites de 24.576 caracteres y 1.048.576 para proyectos. En módulos hay un límite preliminar de 32 MiB cuando existe Content-Length. El dueño valida y limita el flujo completo, también con transferencia por fragmentos.
- Con `?s=<saleId>`, el servidor valida el acceso a la visita y añade `deferred`, la lista de módulos que pueden esperar a la primera consulta. La voz conserva todas las herramientas instaladas. Un módulo que dibuje piezas o controles desde el inicio se monta al entrar.
- `POST /api/units/<unitId>/voice` para el diseño de la unidad y `POST /api/visits/<saleId>/voice` para cada visita reciben únicamente la versión del diseño. Ambos verifican el acceso y la versión editable antes y después de obtener la credencial. Solo retornan `value` y `expires_at`. La ruta de unidad no habilita los módulos comerciales.
- Cada `mount(host)` tiene su contenedor estable fuera de `#app`, la escena y su API. `read()` expone una copia de `saleId, unitId, version, revision, patch, state`. La versión es la del diseño. La revisión invalida respuestas ante cambios locales, interrupciones y eventos. `preview(delta, revision)` mezcla elecciones por clave, mantiene las piezas salvo lista explícita y espera al cálculo y a `scene.display`. Una lista ausente en el cambio conserva las pertenencias de la propuesta. `subscribe` devuelve la baja. `destroy` libera cada montaje.
- Se mantienen `previewDesign`, `setView` y `setLighting`. Los eventos locales anteriores `showAlternatives` y `previewAlternative` se traducen a `findProducts` y `replaceObject`. El planificador y la cámara son internos de Rodrigo. La API de montaje, el borrador y las cinco llamadas de integración mantienen su forma v1.
- Las operaciones de piezas siguen entrando por `items.run` con `placeOwnedItem({itemId})`, `previewExternalItem({itemId})` y `restoreItem({slot})`. El módulo resuelve una única captura o ficha pendiente si falta el ID. El visor separa la luz de la restauración. `offers.run` recibe `readQuote({})` o `simulateCredit({extraUf})`. Se omiten las herramientas que necesitan módulos ausentes en cada solicitud. Sin `offers`, `readQuote` sigue disponible para informar el subtotal de productos y la falta de servicios.
- En `previewDesign`, `budgetClp` fija el tope de productos y `budgetDeltaClp` modifica el vigente en pesos. Se admite uno de los dos. El cálculo de la diferencia usa `settings.budget` en el visor. Los topes con servicios se expresan mediante `totalUf` o `totalClp`. En `setView`, `view` identifica el ambiente y `zoom` admite `in`, `out` o `reset`. Sin orientación solar la luz es una referencia visual que no asigna coordenadas al proyecto.

## Verificación de integración

```sh
node --test tests/*.test.js
node tests/host-ui.js
node tests/host-integrated.js
node tests/host-integrated.js --all
```

La prueba independiente usa el servidor y la escena reales. Los dobles viven en `tests/host/` y se instalan en una raíz temporal. El de piezas reproduce la sustitución de catálogo mediante geometría del visor. No evalúa la semejanza de una reconstrucción fotográfica. El de ofertas calcula con importes sintéticos y registra una orden local. Se controla el proveedor de voz y se miden dos cuadros después del cambio de la lista de instancias del lienzo. La cifra parte del evento de fin de frase simulado y excluye la red y el procesamiento real de audio. Para cámara y noche se comparan píxeles del área 3D.

Otra visita temporal del 604 usa los importes de referencia del catálogo con vigencia vencida. La prueba envía el texto de 2MM, comprueba la suma de las líneas y vuelve a abrir la visita sin guardar. A continuación inyecta los argumentos de voz, prueba un ajuste relativo y mide cambios de imagen al acercarse en cada destino. Este ejercicio verifica la aplicación de las operaciones. La interpretación de audio real requiere acceso al proveedor.

El recorrido también abre refrigeradores, combina búsqueda, posición y enfoque, verifica el modelo del lienzo y su variación de precio, consulta medidas, restaura y prueba el más económico. Con animaciones normales se compara el encuadre inicial del escritorio con el que queda una vez transcurrido el tiempo de transición. Se comprueban silencio inicial, lectura local, interrupción, preferencia al recargar y pérdida de voces instaladas. Las pruebas de geometría cubren las trece categorías del plano con tres proporciones de pantalla y cuatro niveles de zoom. La comparación se hace sobre las esquinas proyectadas con una cámara de Three.js.

En `--all` son obligatorios los dos módulos reales y sus ayudantes `tests/items/journey.js` y `tests/offers/journey.js`. Se llama a `open604`, `stageChair`, `stageDesk` y `checkOrder`. Solo se controlan los proveedores y los datos del ensayo. El caso debe conservar 15 piezas visibles con 14 por comprar tras colocar la silla, impedir el total definitivo con despacho externo pendiente, restaurar el escritorio, guardar por interfaz y comprobar la orden de $2.160.000, la privacidad y el aislamiento del 603. La comprobación comercial y de la vista interna corresponde a `checkOrder`. Esta rama sola debe fallar explícitamente al pedir `--all`.
