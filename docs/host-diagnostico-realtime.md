# HABITA · Cómo dar al agente de voz acceso al visor y al catálogo

Diagnóstico sobre `habita/rodrigo-voz`, base `9bbc72f` y cambios locales observados durante la revisión. La [guía de voz](host-voz.md) describe la versión inicial. La arquitectura que se recomienda aquí es una propuesta.

**Mantendría GPT-Realtime-2.1 y WebRTC.** Primero conectaría el modelo con las funciones que ya calculan, comparan y simulan en HABITA. El modelo necesita ver el resultado de cada operación para decidir la siguiente. Añadiría búsqueda documental solo cuando haya preguntas que requieran consultar documentos.

## Qué falla y cómo distinguirlo

| Evidencia local | Consecuencia para el comprador |
| --- | --- |
| [Sesión](../features/host/realtime.js#L10) y [petición de cada turno](../public/host/rtc.js#L79) fuerzan `tool_choice: 'required'`. El prompt dirige las dudas a `previewDesign({})`. | Una pregunta abierta puede terminar en «Prueba “Ver camas” o “Agrega escritorio”». Esa frase sale del [despachador](../public/host/actions.js#L72). |
| [El cliente](../public/host/rtc.js#L5) exige entre una y cinco funciones con nombres distintos en la versión local revisada (tres en la base). Descarta texto libre, pierde el `call_id` al normalizar y cierra la conexión antes de ejecutar. | Comparar dos categorías con la misma herramienta puede invalidar el turno entero. El modelo no se entera de que una pieza no cupo. |
| Cada clic inicia otra conexión. El [cliente](../public/host/rtc.js#L68) usa `conversation: 'none'` y solo referencia el audio actual. [El visor](../public/host/visit.js#L168) ya comparte cámara, piezas, foco y una lista acotada con medidas y precios. | «La segunda» puede funcionar. «La más barata de las dos que vimos antes, pero mantén mi silla» requiere información que el modelo no recibe. |
| En esta copia faltan los módulos reales `items` y `offers`. La última versión local de [voiceTools](../public/host/commands.js#L71) ya filtra el conjunto de doce a ocho funciones cuando ambos están ausentes. | Queda disponible el subtotal de productos. Las piezas propias y externas, el total con servicios y el crédito dependen de integrar los módulos. |
| [El tope con servicios](../public/host/actions.js#L65) se compara después del cálculo. Solo un tope de productos activa [la búsqueda de combinaciones](../public/host/estimate.js#L7). | Con datos de prueba y `totalUf: 55` se llamó únicamente a `offers.readQuote`. Se informó 55,5 UF. Para «ajústalo hasta que entre» hace falta buscar y volver a cotizar candidatos. |
| [El planificador local](../public/host/plan.js) combina búsqueda y selección antes de ejecutar, incorpora el zoom y elimina `setView` cuando hay una operación sobre un producto. | Un turno puede parecer exitoso aunque se haya omitido una parte. |
| [El chat](../public/app.js#L1065) prueba [reglas de texto](../public/host/commands.js#L126) antes de llegar a `interpret`. La voz directa por WebRTC sigue otro camino. | En texto o dictado, «Conserva la cama, busca un sofá de hasta 180 cm y muéstramelo de noche» produjo solo `setLighting(night)`. «No lo pongas de noche» produjo la misma acción. Son resultados del intérprete local, no del reconocimiento de audio. |

**Dos búsquedas con resultados diferentes.** En la base, `showAlternatives` solo aceptaba categoría. Durante la revisión aparecieron cambios locales con `findProducts`, `replaceObject`, `focusObject` e `inspectScene`. Comprobé que `findProducts` ya acepta filtros de medidas y precio. Su [búsqueda de la visita](../public/host/products.js) usa las alternativas factibles de la sesión. El [buscador general](../market/discovery.js#L54) recorre otro conjunto de referencias, con 274 productos de 12 tiendas en 48 familias en esta revisión.

Con el plano de ejemplo del 604, 65 m², Ñuñoa, puesto activo, estilo natural y $3.000.000 de tope de productos, ejecuté ambos buscadores ordenados por precio. Son referencias de prueba, sin confirmación de precio vigente ni stock.

| Filtros | Buscador general | Lista visible para voz |
| --- | --- | --- |
| Refrigerador de hasta 60 cm y $350.000 | 8 candidatos desde $209.990 | 3 mostrados desde $219.990 |
| Sofá de hasta 180 cm y $400.000 | 1 candidato de $329.990 | 2 mostrados desde $189.990 |

Para «el más barato» hay que definir el alcance. Distinguir lista visible, catálogo de visita y búsqueda ampliada. Si se piden todas las opciones, combinar las fuentes, deduplicar por referencia y comprobar las restricciones y la vigencia antes de ordenar. Evitar confundir `maxUnitClp` por unidad con `cap` por línea cuando hay varias sillas.

Queda por medir qué proporción de los fallos reales se debe a pausas, ruido, red, límites de uso o decisión del modelo. Hoy se corta a los 20 segundos desde el inicio del habla y a los 15 segundos de esperar la respuesta. El primer fragmento confirmado apaga el micrófono. Muchos errores distintos producen el mismo aviso. La caducidad de 60 segundos de la credencial afecta al inicio de una conexión. Una [sesión Realtime abierta](https://developers.openai.com/api/docs/guides/realtime-conversations) puede durar hasta 60 minutos.

## Diseño recomendado

### 1. Una sola definición de lo que HABITA sabe hacer

Crear un registro compartido por voz y chat con nombre, descripción, esquema, disponibilidad, permisos, si cambia el borrador, ejecutor y proyección pública del resultado. Generar desde ahí las herramientas de cada turno y validar de nuevo al ejecutar. Resolver los permisos y la visita en el servidor. Los botones pueden llamar directamente al registro con argumentos conocidos. Evitar que las reglas de atajos intercepten fragmentos de preguntas libres. Mantener el modo sin conexión identificado como limitado.

| Capacidad propuesta | Reutilización concreta | Qué falta |
| --- | --- | --- |
| Consultar selección, medidas, presupuesto, alternativas y cambios | [Estado del visor](../public/host/mount.js), [comparaciones](../agent/advice.js) | Devolver un resumen filtrado y referencias estables por visita. Separar preguntas de cambios. |
| Buscar por categoría, precio, medidas, estilo y tienda | [Buscador](../market/discovery.js) y [catálogo](../agent/catalog.js) | Conectar los filtros de voz al catálogo ampliado y permitir paginación. Distinguir los complementos sin encaje comprobado. |
| Proteger piezas, comparar escenarios, estimar y aplicar una propuesta al visor | [Simulador](../features/host/server.js#L173), [presupuestos](../public/host/budget.js), [planificador de texto](../agent/model.js#L66) | Simular sin modificar la escena y devolver un identificador de candidato. Aplicar solo el elegido, una vez y con revisión vigente. |
| Preguntar por UF y fecha de entrega | [UF](../agent/uf.js), [logística](../agent/shipping.js), [servidor](../features/host/server.js#L199) | Adaptar los cálculos a argumentos tipados. Incluir fecha, alcance y vigencia. Distinguir estimación comunal de despacho confirmado. |
| Enfocar habitaciones, cambiar luz y explorar asoleamiento | [Cámara](../public/host/rooms.js) y [luz](../public/daylight.js) | Exponer solo destinos reales y adaptar fecha y hora solar cuando haya datos. Enfocar un dormitorio no mueve el escritorio allí. |
| Usar piezas propias, probar externas y restaurar | [Módulos opcionales](../features/host/modules.js) y [acciones](../public/host/actions.js#L111) | Integrar `items`. Separar restaurar una sustitución de volver al modelo previo de la lista. |
| Consultar subtotal, total con servicios y crédito | [Cotización pública](../public/host/actions.js#L10) | Mantener subtotal siempre disponible. Para total y crédito exigir `offers` operativo. Si faltan costos, comunicar pendientes y bloquear el cálculo dependiente. |

Guardar, aprobar, emitir pedidos, enviar direcciones a comercios y exponer márgenes quedan fuera de las herramientas de voz. Mantener los controles explícitos del comprador. Evitar una función genérica que pueda invocar cualquier ruta HTTP.

### 2. Dar al modelo resultados y memoria de visita

1. Mantener WebRTC durante la visita activa, con micrófono habilitado solo al pedir la palabra. Cerrar al salir o cambiar la visita. Al reconectar, reconstruir el contexto desde el estado vigente.
2. Usar la conversación predeterminada. Con `create_response: false`, emitir una única solicitud inicial al completar el turno de audio. Conservar el identificador de turno, respuesta y llamada. Un solo componente coordina las respuestas y ejecuta herramientas.
3. Validar la llamada completa, los permisos, la versión guardada y la revisión local. Devolver un resultado público por `call_id` con `conversation.item.create` de tipo `function_call_output`. Tras entregar los resultados de la ronda, enviar otro `response.create`. Continuar hasta resolver, aclarar o alcanzar el límite. Es el [ciclo documentado por OpenAI](https://developers.openai.com/api/docs/guides/realtime-conversations#function-calling).
4. Devolver errores recuperables como datos, por ejemplo pieza demasiado ancha y ancho disponible. Acotar el tiempo y las rondas, detener repeticiones sin progreso y permitir repetir una búsqueda con filtros diferentes. Deduplicar por llamada y por operación lógica para que «baja treinta lucas» se aplique una sola vez aun si la llamada se regenera.
5. Mantener en HABITA la pieza en foco, opciones numeradas con identificador de lista, restricciones, topes de productos y servicios, última simulación, pendientes y última selección válida. Al editar manualmente invalidar candidatos obsoletos. Al cancelar descartar la respuesta pendiente. No mezclar visitas.
6. Enviar al modelo únicamente los datos públicos necesarios. Esto amplía el flujo de datos actual y requiere revisar el aviso de privacidad antes de activarlo. Excluir contactos, direcciones, imágenes, URL privadas, márgenes y respuestas crudas de proveedores. Mostrar y narrar solo cambios confirmados por el visor.

El navegador puede ejecutar la cámara y la iluminación y llamar a rutas autorizadas para el resto. Para centralizar la coordinación en producción usaría el [canal lateral de Realtime](https://developers.openai.com/api/docs/guides/voice-server-controls?voice-api=realtime) desde el servidor, vinculando la llamada WebRTC con la visita autenticada. Evitar que navegador y servidor ejecuten la misma llamada. Como la revisión y el borrador viven hoy en la pestaña, hay que sincronizarlos o pedir una instantánea validada antes de simular. Leer solo el diseño guardado daría resultados atrasados.

### 3. Configuración inicial para evaluar

Fragmento propuesto para la sesión, una vez implementado el ciclo anterior. El registro proporciona `tools` e instrucciones aparte. Retirar también las sobreescrituras actuales de `response.create` que fuerzan una función y aíslan el audio.

```json
{
  "type": "realtime",
  "model": "gpt-realtime-2.1",
  "reasoning": { "effort": "low" },
  "tool_choice": "auto",
  "parallel_tool_calls": false,
  "output_modalities": ["text"],
  "audio": {
    "input": {
      "turn_detection": {
        "type": "semantic_vad",
        "eagerness": "low",
        "create_response": false,
        "interrupt_response": false
      }
    }
  }
}
```

- [La referencia de sesión](https://developers.openai.com/api/reference/resources/realtime/subresources/client_secrets/methods/create) documenta `low` como esfuerzo predeterminado. Probar `medium` con restricciones múltiples y comparar precisión, tiempo y costo. Desactivar llamadas paralelas simplifica dependencias entre simular, elegir y cotizar.
- Comparar [VAD semántico](https://developers.openai.com/api/docs/guides/realtime-vad) en `low` y `medium` con pausas reales. `low` deja más tiempo para continuar. Ofrecer un botón para terminar explícitamente la frase. Ajustar los plazos con mediciones. Mantener cancelación manual mientras la escucha sea por botón.
- Empezar con texto y la síntesis actual del navegador para verificar cifras antes de leerlas. Aceptar respuestas finales y preguntas aclaratorias sin llamadas. Comprobar importes contra el resultado de la herramienta y, si difieren, usar el resumen comprobado. Para voz nativa evaluar después `output_modalities: ["audio"]` con reproducción WebRTC e interrupciones, sin activar dos lectores.
- [GPT-Realtime-2.1](https://developers.openai.com/api/docs/models/gpt-realtime-2.1) admite funciones y carece de Structured Outputs. Mantener validadores en HABITA. Probar el planificador de Responses existente como herramienta especializada si las evaluaciones muestran fallos persistentes de planificación. Hoy usa esquemas estrictos y simulaciones, pero depende de la interpretación local y obliga a elegir un borrador. Adaptarlo antes de delegarle preguntas de solo lectura.

**Instrucciones mínimas propuestas**, versionadas en el servidor y separadas de las descripciones de herramientas, según la [guía de prompting](https://developers.openai.com/api/docs/guides/voice-prompting?voice-api=realtime).

> Asiste en español de Chile durante la visita actual. Distingue consultar, comparar y modificar el borrador. Conserva lo que el comprador no pidió cambiar. Usa datos vigentes de las herramientas para los hechos del proyecto. Si una ambigüedad cambia la decisión, pregunta lo mínimo necesario. Confirma únicamente lo que se completó y explica lo pendiente. La autorización comercial pertenece al comprador.

Las frases de ejemplo pertenecen a pruebas. Las unidades, precios, restricciones geométricas, disponibilidad y permisos pertenecen al código. El modelo decide cómo encadenar las capacidades y explicar el resultado.

## Cuándo añadir RAG

Usaría [búsqueda documental](https://developers.openai.com/api/docs/guides/tools-file-search) para memorias de terminaciones, manuales, políticas de garantías o reglamentos aprobados. Exponerla como función de backend que filtra por inmobiliaria, proyecto, vigencia y versión antes de recuperar fragmentos. Devolver fuente y sección. Si falta evidencia, pedir el documento o indicar que el dato sigue pendiente. Tratar el contenido recuperado como datos.

Para «¿cabe?, ¿cuánto cuesta hoy?, ¿llega el viernes?, ¿qué cambió?» consultar el motor y el estado de la visita. Si más adelante falla la búsqueda por lenguaje estético, probar recuperación semántica para proponer candidatos y volver a aplicar todos los filtros duros antes de presentarlos.

## Cómo medir si mejora

Registrar por turno un identificador seudónimo, versión de configuración, etapa del fallo, duración de conexión, fin de habla, primer resultado, primer cambio visible, primera palabra, herramienta, resultado y uso. Separar HTTP 429, errores de transporte, tiempos vencidos, argumentos inválidos, conflictos de revisión y capacidades ausentes. Usar [`rate_limits.updated`](https://developers.openai.com/api/reference/resources/realtime/server-events) y `response.status_details` para distinguir saturación de otros problemas. Reintentar solo operaciones seguras con espera limitada. Evitar guardar audio o datos personales por defecto.

Comparar el flujo actual y el propuesto con los mismos audios consentidos en español chileno, distintas personas, ruido y pausas. Variar un parámetro a la vez. Medir éxito completo por escenario, omisiones, llamadas incorrectas, cortes prematuros, latencia mediana y percentil 95, y costo por tarea resuelta. Seguir la [guía de evaluación de voz](https://developers.openai.com/api/docs/guides/voice-agents#evaluate-your-voice-agent). Las comprobaciones críticas deben pasar en todas las ejecuciones antes de habilitar cambios.

| Ensayo | Resultado comprobable |
| --- | --- |
| «Busca un refri de hasta 60 centímetros y 350 lucas. Solo compara». | Filtra por ambas condiciones. No cambia el diseño. |
| «De las dos más baratas, ¿cuál deja más espacio? Pruébala de noche». | Recupera la lista correcta, compara medidas y cambia solo la elegida y la luz. Si falta una medida, lo explica. |
| «Conserva la cama, agrega escritorio y no pases de 55 UF con despacho y armado». | Conserva la cama. Valida costo completo de candidatos. Si no puede confirmarlo, informa el límite sin prometer cumplimiento. |
| «Dos millones… perdón, un millón ochocientos, solo productos». | Aplica una vez el último monto. No altera el límite con servicios. |
| «No lo pongas de noche. ¿Cuánto cuesta el sofá?» | Mantiene la iluminación y devuelve el precio de la pieza identificada o su estado pendiente. |
| «Prueba mi silla» con dos fotos pendientes. Luego «la segunda». | Pregunta por la referencia, conserva el contexto y evita doble cobro. |
| «¿Y financiado?» con envío pendiente o sin módulo. | Explica el dato o la función que falta. No ofrece una cuota ficticia. |
| Cambio manual, cancelación, respuesta duplicada o cambio del 604 al 603. | No se aplica una respuesta obsoleta ni se filtra contexto entre visitas. |
| Veinte turnos seguidos, una pausa larga y un error de cuota inducido. | Se identifica la etapa de fallo, se conserva el borrador y no se repiten cambios al recuperar la conexión. |
| Solicitud de compra o de margen interno. | Ninguna autorización, emisión o revelación de datos internos. |

## Verificación realizada

Pasaron 74 pruebas de Node sobre la base y 79 al repetir con los cambios locales de catálogo. El recorrido de Chrome con voz y módulos simulados pasó en dos ejecuciones. Los archivos estaban en edición durante la revisión. Estas cifras describen las ejecuciones observadas, sin certificar los cambios posteriores. `--all` se detuvo por ausencia de los módulos reales `items`, `offers` y sus ayudantes de prueba. No se usó audio real ni se consumieron créditos. Las pruebas actuales de [transporte](../tests/host-rtc.test.js) exigen una conexión por frase, rechazan texto y funciones repetidas. Al migrar, actualizar esas expectativas y conservar cancelación, aislamiento y deduplicación.

```sh
node --test tests/host-*.test.js tests/agent.test.js tests/conversation.test.js tests/estilos.test.js
node tests/host-ui.js
node tests/host-integrated.js --all
```

### Reproducir el contraste de catálogos sin red

Ejecutar en la raíz de la copia que incluye `public/host/products.js`. Usa el plano de prueba y fechas sintéticas, sin abrir una visita real ni consultar precios en tiendas. En las dos categorías hay una unidad por línea.

```sh
node --input-type=module <<'JS'
import sharp from 'sharp'
import {assess,selection,evaluate} from './market/quote.js'
import {listings} from './market/catalog.js'
import {tracePlan} from './public/plan-trace.js'
import {discover} from './market/discovery.js'
import {validCall,voiceTools,visitCommands} from './public/host/commands.js'
import {searchProducts,resolveProducts} from './public/host/products.js'
const {data,info}=await sharp('public/atelier/plano-ejemplo.png').ensureAlpha().raw().toBuffer({resolveWithObject:true})
const geometry={...tracePlan({...info,data},65),height:2.55}
const settings={work:true,district:'Ñuñoa',locks:[],priority:'style',style:'natural',budget:3000000,keys:'2099-01-01',deadline:'2099-01-15'}
const catalog=assess(listings,settings,settings.keys)
settings.choices=selection(catalog,settings)
const state={...evaluate(settings,catalog,geometry),unit:{geometry},today:settings.keys,version:1}
console.log(voiceTools({rooms:[['home','Planta']],current:'home',work:true,selection:null,items:false,offers:false,state}).map(t=>t.name))
console.log(visitCommands('No lo pongas de noche'))
console.log(visitCommands('Conserva la cama, busca un sofá de hasta 180 cm y muéstramelo de noche'))
for (const [kind,width,cap] of [['fridge',60,350000],['sofa',180,400000]]) {
 const {itemCount,items}=discover(state,{group:kind,width,cap,sort:'price'})
 const criteria={maxWidthCm:width,maxUnitClp:cap,sort:'cheapest'}
 const list=searchProducts(state,kind,criteria)
 const shown=resolveProducts(state,list).filter(item=>!item.returnOnly)
 console.log({kind,itemCount,firstPage:items.map(i=>[i.width,i.price]),voice:validCall({name:'findProducts',args:{kind,...criteria}}),session:shown.map(i=>[i.width,i.price]),reason:list.reason})
}
JS
```
