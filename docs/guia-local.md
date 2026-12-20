# HABITA en tu equipo

[Volver al inicio](../README.md) · [Proyectos](unidades.md) · [Sala de ventas](ventas.md) · [Pedidos y PDF](carritos.md)

## Agregar un mueble desde una foto o un enlace

[Guía de inicio, generación y guardado](mueble-por-foto.md). Configura `OPENAI_API_KEY` en `.env`, ejecuta `pnpm visita` y abre **Usar plano de ejemplo → ⋯ Más opciones → Agregar un mueble**. Elige **Subir foto**, para un mueble propio o uno visto en otra parte, o **Pegar enlace**, para un producto de una tienda. Con un enlace, HABITA lee la ficha de la tienda para recuperar las medidas y elegir una foto. Con la API configurada, el análisis de enlaces puede enviar texto y miniaturas a OpenAI. Al pulsar **Generar**, el servicio de visión recibe la foto elegida y las medidas disponibles.

## Probar el recorrido completo en local

Con Node.js 24 o posterior y las dependencias instaladas, ejecuta `pnpm visita` y abre [Mis proyectos](http://127.0.0.1:4173/unidades.html). Puedes cambiar el puerto con `PORT=4180 pnpm visita`. Ambas direcciones usan la misma biblioteca de Olivo, Arrayán y tus proyectos en `.data/visitas/biblioteca` o dentro de `HABITA_DATA/visitas/biblioteca`.

Los planos, los PDF completos y las portadas se guardan en el proyecto con sus vistas previas. Puedes descargar los originales desde la ficha de la unidad o la sección de portada. Para recuperar imágenes antiguas, abre **Mis proyectos** una vez desde el perfil, la dirección y el puerto donde las guardaste. HABITA importa las copias locales disponibles sin reemplazar ni restaurar archivos que ya cambiaste en el proyecto.

En la misma sala, `/` e `/inicio.html` muestran la misma portada. **Usar plano de ejemplo** abre Arrayán 604 de 65 m² amoblado. **Cargar proyecto** permite registrar una unidad o varios pisos, subir planos por tipología y asignarlos a los departamentos. En **Mis proyectos** puedes retomar el recorrido o editar la ficha. En **Pedidos → PDF** puedes [descargar la cotización](carritos.md#descargar-la-cotización). Tras preparar los pedidos, el botón se llama **Guardar PDF**. En el visor, **Más opciones → Cotización** muestra los importes conocidos y los costos pendientes.

`pnpm start` abre una biblioteca persistente aparte, sin los dos proyectos de demostración iniciales. También conserva los archivos en el servidor local. Consulta la [guía de proyectos](unidades.md) y la [investigación sobre tipologías y orientación solar](proyectos-investigacion.md).

En cualquier unidad o propuesta editable puedes pulsar **Hablar con HABITA** y decir «Prueba otro sofá». Sin clave de Realtime, el visor intenta reconocer una frase con el servicio de voz del navegador. Para escuchar las respuestas, elige una voz instalada en **Más opciones → Respuesta**.

En **Planta**, toca el suelo para entrar. En el interior, arrastra para mirar y vuelve a tocar el suelo para caminar. También puedes usar **WASD**.

Para redistribuir el departamento, toca un mueble y pulsa **Mover y girar** o elige un ejemplar en **Más opciones → Mover muebles**. La TV se mueve con el rack. En **Más opciones → Agregar un mueble**, puedes agregar varias piezas por foto o enlace, una por vez. Abre **Mis muebles** en ese mismo diálogo para revisar, editar o quitar cualquiera de ellas.

Alterna entre **2D** y **3D** sin perder la posición, el giro ni la herramienta. Puedes arrastrar el mueble a través de paredes. Para girarlo, mantén **Shift** al arrastrar. Solo puedes cambiar el tamaño de los modelos creados desde una foto subida. Usa **Tamaño** o arrastra con **Ctrl** o **⌘**. Si el borde queda rojo, elige un espacio libre para habilitar **Aplicar**. Después abre **Editar propuesta** y guarda los cambios.

Consulta el [mapa de navegación](recorridos.md). Con Chromium instalado, `pnpm test:proyectos` comprueba la carga y las vistas previas. `pnpm test:visita` y `pnpm test:movilidad` verifican el recorrido. Para probar el editor sin gastar créditos de API, ejecuta `pnpm test:foto`, `pnpm test:enlace` y `pnpm test:muebles` desde la raíz del clon.

## Distribución por recinto

En **Cargar proyecto → Recintos**, revisa los usos sugeridos, el dormitorio principal y el acceso. Para una cocina separada, elige **Cocina** en ese recinto. Para fijar el mesón, marca **Frente de cocina** sobre un muro. Marca **Lavadora** donde exista una conexión. La [guía de proyectos](unidades.md#de-la-imagen-a-la-planta) explica cómo cambiar y reflejar el plano.

En **Usar plano de ejemplo → Personalizar → Camas y comedor** puedes elegir la cama de cada dormitorio y pedir hasta 2, 4 o 6 puestos. Revisa las omisiones antes de guardar. El subtotal incluye los productos colocados, con la TV cuando hay rack. El mesón forma parte de la arquitectura.

Para comparar la cocina separada con su espejo, ejecuta `pnpm visita:recintos`. Abre primero el enlace de la sala de ventas que imprime la terminal. En **Propuestas**, selecciona la unidad 701 o su espejo 702 y pulsa **Abrir en 3D**. Ambas usan el mismo plano sintético de 70 m². Esta sala es temporal e incluye Arrayán y Olivo.

Ejecuta `pnpm catalogo:inventario` para crear el inventario local en `evidence/recintos/inventario.html` con miniaturas, dimensiones y fichas. Para probar distribución, precios, reflejos y controles móviles sin consultar tiendas, ejecuta `pnpm test:recintos` con Chromium instalado.

## Consumo de API en la terminal

Al ejecutar `pnpm visita` o `pnpm start`, la terminal muestra los tokens, el costo estimado en USD por respuesta y el acumulado de voz, generación de muebles y consultas de texto. En voz, el navegador envía al servidor el conteo al terminar cada turno. Los importes solo se muestran en la terminal. Si falta el conteo o la tarifa, el registro indica que el acumulado es parcial.

Para ver cuánto queda de un presupuesto de prueba, añade `HABITA_BUDGET_USD=5.00` a tu `.env` y reinicia. El presupuesto se reinicia con el servidor y permite seguir usando la API al agotarse. El cálculo usa las [tarifas estándar de OpenAI](https://developers.openai.com/api/docs/pricing) de los modelos configurados por defecto. Consulta el saldo real de la cuenta en [Facturación](https://platform.openai.com/settings/organization/billing/overview).

## Visor y voz de HABITA

Usa Node.js 24 o posterior y pnpm 11.25.0. Desde la raíz del repositorio ejecuta `pnpm install --frozen-lockfile` y luego `pnpm start`. En macOS también puedes iniciar el servidor con doble clic en [Iniciar-HABITA.command](../Iniciar-HABITA.command).

Abre [Inicio](http://127.0.0.1:4173/), entra en **Mis proyectos** y elige **Ver en 3D**. Si el edificio tiene varios departamentos, entra primero en **Ver unidades**. Si la biblioteca está vacía, usa **Cargar proyecto** o guarda el plano de ejemplo desde Inicio. Pulsa **Hablar con HABITA** y autoriza el uso del micrófono. Para detener el servidor pulsa Ctrl+C en la terminal que lo inició.

Para usar la voz de OpenAI, cada integrante configura su propia clave con acceso a Realtime. El servidor prioriza `OPENAI_API_KEY` del entorno o del archivo local `.env` ignorado por Git. En macOS, si falta esa variable, lee `~/Library/Application Support/HABITA/clave.txt` al iniciar cada conversación. Para preparar ese archivo privado sin sobrescribir una clave anterior, ejecuta en Terminal.

```sh
(
  umask 077
  dir="$HOME/Library/Application Support/HABITA"
  mkdir -p "$dir" && touch "$dir/clave.txt" && chmod 600 "$dir/clave.txt" && open -a TextEdit "$dir/clave.txt"
)
```

Guarda únicamente la clave en texto plano. Evita pegarla en el código, en `.env.example` o en un commit. El visor funciona sin clave para las visitas sin voz.

[Iniciar-voz.command](../Iniciar-voz.command) es un diagnóstico opcional e independiente en el puerto 4174. Solicita una clave si no está exportada en la terminal y comprueba el acceso a Realtime antes de arrancar. Para el uso diario basta con el puerto 4173.

Ejecuta `pnpm test` para comprobar los cambios. El [diagnóstico de voz](host-diagnostico-realtime.md) recoge observaciones de una versión anterior y propuestas de trabajo.
