# Conversar con HABITA

Desde la [portada](http://127.0.0.1:4173/) pulsa **Personalizar en 3D → Conversar**. Si ya creaste la propuesta, entra en **Personalizar → Conversar**. Escribe y pulsa Enter. Usa Mayús + Enter para insertar una línea. También puedes dictar y revisar antes de enviar. El dictado depende del navegador y puede utilizar un servicio externo.

Los cambios se ven en el 3D y el subtotal del borrador. Puedes alternar entre **Conversar** y **Preferencias** para afinar la selección. Comprueba los modelos, el tope y la comuna antes de pulsar **Crear propuesta** o **Aplicar cambios**. La revisión por tienda se hace en **Pedidos**, por separado.

## Ejemplo de conversación

1. «Me gustan los interiores serenos, con bambú y líneas japonesas». La IA local elige entre los ocho estilos de la sala de ventas.
2. «Con escritorio y un presupuesto de 2,5 millones». El presupuesto en pesos chilenos corresponde a productos. Despacho y armado se revisan aparte.
3. «Conserva la cama y cambia el sofá por uno terracota». HABITA busca una terminación entre las referencias del catálogo de esa sesión.
4. «¿Y otro más barato?». Compara los sofás que caben y cumplen las restricciones vigentes. Revisa el cambio en la vista previa.

También puedes pedir «Compara Japandi y Nórdico», «Prioriza cercanía en Las Condes» o «Libera el sofá y cámbialo». Los topes por pieza y los filtros de ancho solo se usan en esa consulta. La fecha solicitada es una meta hasta que la confirme el comercio.

## Resolver un atraso

En **Preferencias** revisa la comuna, la entrega de llaves y la fecha objetivo. Con la cama sin proteger, pregunta «¿Cuándo llega la cama?» y luego pide «Si la cama no llega a tiempo, busca otra». La primera consulta informa. La segunda puede incorporar una alternativa al borrador. Revisa el precio y las medidas antes de aplicar.

HABITA procesa las [consultas de despacho](logistica.md) con reglas locales y lee la oferta de las tiendas por internet. Las fechas del chat corresponden a la comuna. Para comprobar un domicilio utiliza **Pedidos → Verificar stock y despacho → Por producto** y elige las tiendas que pueden recibir el destino. Deja la dirección fuera del chat.

## Desde la portada

Al pulsar **Diseñar en 3D**, el encargo se envía directamente al visor una sola vez, dentro de la misma pestaña. Caduca en cinco minutos y se descarta si el destino cambia. La URL solo transporta la referencia de la unidad y opciones de vista. El historial de conversación se gestiona en el visor. El índice de la portada consulta solo identificador, nombre de la unidad, comuna y tipo de carga.

Con «Trabajo desde casa. Me gusta el bambú y tengo 2,5 millones», el agente interpreta el uso y el tope. Para elegir el estilo, contrasta los acabados pedidos con las paletas del catálogo. Si el modelo local contradice una coincidencia única, aplica esa paleta mediante reglas locales e identifica el modo utilizado. La paleta describe un estilo. El material exacto de cada pieza se consulta en su ficha.

El borrador usa los precios disponibles en esa sesión. El margen considera solo productos. **Revisar precios** permite actualizar la oferta. Una propuesta previa permanece intacta hasta que el usuario aplica un cambio. Ejecuta `pnpm encargo` para probar el recorrido con los datos de ejemplo sin acceder a tiendas ni modelos.

## Modo del agente

**IA local** es el modo predeterminado de la sala de ventas. El servidor de HABITA consulta LM Studio en el mismo equipo. Para preferencias abiertas pide una [salida estructurada de LM Studio](https://lmstudio.ai/docs/developer/openai-compat/structured-output) limitada a los estilos del catálogo. El modelo también puede explicar la propuesta con una frase. Los importes, los cambios de piezas y la comprobación de medidas los calcula HABITA.

En el equipo de demostración se probó Gemma 3 1B ya instalado. Con LM Studio y su CLI disponibles, revisa los [ajustes del servidor](https://lmstudio.ai/docs/developer/core/server/settings) y deja desactivada la exposición a la red local y CORS. Comprueba el identificador e inicia el servicio en la interfaz de bucle local.

```sh
lms ls --llm
lms server start --port 1234
```

El cliente de HABITA solo conecta con `127.0.0.1`. Sus valores predeterminados son `HABITA_LOCAL_MODEL=google/gemma-3-1b` y `HABITA_LM_PORT=1234`. Puedes cambiarlos en el entorno del servidor y reiniciarlo. Con el servicio activo, un primer mensaje puede tardar en cargar el modelo. Para detenerlo usa `lms server stop`.

**Reglas locales** funciona sin credenciales ni servicios de IA. Interpreta estilos, montos, medidas, comuna, fechas, preferencias y correcciones conocidas. Si falla el servicio de IA seleccionado, el chat avisa y usa este modo. El cliente de IA local también resuelve directamente en HABITA los ajustes económicos y las comparaciones de paletas. Cada respuesta indica el modo usado. Los modelos pequeños pueden interpretar mal matices o proponer combinaciones distintas a las esperadas.

**OpenAI** es opcional. Si tu organización autoriza el consumo, configura `OPENAI_API_KEY` y, opcionalmente, `OPENAI_MODEL` en el entorno privado del servidor. Reinicia HABITA y selecciona este modo en el chat. Las llamadas a la API pueden generar [cargos](https://developers.openai.com/api/docs/quickstart). El modelo predeterminado es [GPT-5.4 mini](https://developers.openai.com/api/docs/models/gpt-5.4-mini). Mediante [herramientas de Responses](https://developers.openai.com/api/docs/guides/function-calling/) con [esquemas estrictos](https://developers.openai.com/api/docs/guides/structured-outputs/), el modelo simula una o más alternativas y selecciona una para revisar. El límite es de cuatro llamadas y doce segundos en total por mensaje. Las herramientas solo permiten simular y elegir un borrador.

## Privacidad y memoria

El historial conserva hasta diez intercambios en la pestaña, por sesión de HABITA. Solo se envían al servidor hasta cuatro turnos recientes abreviados junto con la nueva consulta. **Borrar chat** elimina ese historial sin deshacer los cambios de diseño. El borrador sin aplicar se pierde al salir del editor.

El agente recibe preferencias de diseño y los elementos necesarios para proponer muebles. El modo OpenAI envía además el catálogo resumido, restricciones, precios y simulaciones, con `store: false`. Solo incluye turnos previos de ese modo. La propuesta actual puede reflejar cambios hechos en otros modos. Las direcciones de despacho, carritos y referencias de compra del flujo comercial quedan fuera del contexto. Evita datos personales en el texto libre. Hay filtros para patrones comunes, pero no identifican todos los casos. LM Studio puede guardar consultas en sus registros según la configuración del equipo.

## Verificación

- `node --test tests/conversation.test.js tests/estilos.test.js tests/purchase.test.js` comprueba la interpretación, las protecciones, el aislamiento de datos y el regreso a reglas locales. Las pruebas de contrato de OpenAI usan respuestas controladas.
- `node tests/chat.js` recorre cuatro turnos con LM Studio y Chrome en una sesión aislada, comprueba el 3D, compara el estado antes y después de aplicar, y revisa la interfaz móvil. Guarda resultados en `evidence/chat`.
- `CHAT_RULES=1 EVIDENCE=evidence/chat/reglas node tests/chat.js` repite el recorrido con reglas locales. Puede consultar las fichas de productos si hace falta actualizarlas.
