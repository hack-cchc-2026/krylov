# HABITA · Agregar y mover muebles en 2D y 3D

Puedes mover y girar los muebles del departamento en una unidad o propuesta editable. Cada propuesta admite además hasta 24 muebles generados por foto o enlace, sujetos al espacio disponible. Puedes editar, descargar y quitar cada uno por separado. Estos cambios mantienen intactos los productos y precios de la cotización.

## 1. Preparar la visita

Usa Node.js 24 o posterior y pnpm 11.25.0. Desde la raíz del clon, en la carpeta que contiene `package.json`, instala las dependencias.

```sh
pnpm install --frozen-lockfile
```

Para mover los muebles del departamento puedes iniciar la visita sin clave. Para **Generar** una referencia de foto o enlace, configura `OPENAI_API_KEY` en el entorno o en un archivo privado `.env` en la raíz del clon. Si falta ese archivo, puedes crearlo en macOS con `(umask 077 && touch .env)`. Ábrelo con un editor de texto, escribe `OPENAI_API_KEY=` seguido de tu clave y guarda. Git ignora `.env`. Evita compartir la clave o copiarla en `.env.example`. La variable exportada en la terminal tiene prioridad. Reinicia el servidor si cambias la clave.

```sh
npm run visita
```

Abre la dirección local que imprime la terminal y pulsa **Usar plano de ejemplo** para entrar a Arrayán 604. Mantén la terminal abierta. Cada ejecución crea una sala temporal distinta. Detén el servidor con Ctrl+C.

## 2. Elegir el mueble

### Muebles del departamento

Toca una pieza y pulsa **Mover y girar**. También puedes abrir **⋯ Más opciones → Mover muebles** y elegir un ejemplar por su número. Por ejemplo, mover **Silla de comedor 2** deja la primera silla en su lugar. La TV y el rack se desplazan y giran juntos. Desde la ficha del televisor, pulsa **Mover con el rack**.

Los muebles del catálogo conservan las medidas del proveedor. Continúa en [Mover y guardar](#3-mover-y-guardar).

### Desde una foto

1. En una propuesta editable, abre **⋯ Más opciones → Agregar un mueble → Subir foto**. Pulsa **Elegir foto** o arrastra una imagen JPG, PNG o WebP de hasta 16 MB. Prueba con una silla completa, bien iluminada y fotografiada en tres cuartos. Si el navegador no abre una foto del teléfono, expórtala a JPG.
2. Compara **Original** con los muebles detectados y selecciona la imagen que quieres enviar. Si no hay detecciones se usa la foto completa. En **Pieza**, elige el tipo o deja **Automático**. Para una lavadora, elige **Lavadora**.
3. Pulsa **Generar**. HABITA añade el modelo al borrador y busca un lugar libre. Si lo encuentra, enfoca el mueble en 3D. Si necesita ajustes, abre la planta 2D. Revisa las medidas estimadas y corrígelas en **Tamaño → Medidas**.
4. Para cambiar el nombre, pulsa el lápiz y confirma con Intro o toca fuera del campo. Continúa en [Mover y guardar](#3-mover-y-guardar).

### Desde el enlace de un producto

1. En **⋯ Más opciones → Agregar un mueble → Pegar enlace**, pega la dirección de la ficha y pulsa **Leer ficha**. El lector admite tiendas como Sodimac, IKEA Chile, Rosen, Lider, Mimbral y Dimarsa. Mercado Libre requiere `MERCADOLIBRE_ACCESS_TOKEN` en el servidor. Si Falabella u otra tienda rechaza la lectura, puedes subir una foto autorizada.
2. Revisa el ancho, el fondo y el alto. **Las medidas declaradas por la tienda están bloqueadas.** Antes de generar, completa solo las que falten o déjalas en blanco para que HABITA las estime.
3. La marca **Auto** identifica la foto que HABITA eligió por mostrar el producto más aislado. Puedes elegir otra y revisar el tipo propuesto en **Pieza**.
4. Pulsa **Generar**. Se abre el mismo editor que para las fotos. El modelo conserva sus tres medidas, incluidas las que completaste o se estimaron. **Catálogo → Mi mueble** indica la tienda y el diálogo conserva el enlace a la ficha.

El producto enlazado sirve como referencia visual. Cotizarlo requiere autorización del comprador y sigue pendiente.

## 3. Mover y guardar

Usa **2D** para ver la planta desde arriba y **3D** para comprobar el resultado en el interior. Al alternar entre vistas se conservan la barra de herramientas, la posición, el giro y las medidas. El triángulo indica el frente del mueble.

Puedes arrastrar el mueble a través de muros, puertas y otros muebles. **Si el borde se vuelve rojo, la vista previa sigue donde soltaste la pieza.** El aviso explica qué impide colocarla. En 2D, las franjas rayadas señalan zonas que deben quedar libres. Si el mueble invade un paso, queda fuera de la habitación, se superpone a un obstáculo o supera la altura del techo, **Aplicar** queda bloqueado. Mueve o gira la pieza hasta que vuelva a caber. Solo puedes cambiar el tamaño de los modelos generados desde una foto subida.

| Acción | Ratón o teclado | Barra de herramientas o pantalla táctil |
| --- | --- | --- |
| Mover | Arrastra el mueble, haz clic en el destino o usa las flechas | En **Mover**, arrastra o toca el destino. Las flechas avanzan 2 cm |
| Cambiar de habitación | Abre el selector de ambiente | En **Mover**, elige una habitación para buscar un lugar libre |
| Girar | Mantén **Shift** y arrastra a izquierda o derecha | En **Girar**, arrastra, desliza el control o escribe los grados |
| Escalar una foto | Mantén **Ctrl** o **⌘** y arrastra hacia arriba o abajo | En **Tamaño**, arrastra o usa el control de porcentaje |
| Corregir una medida de una foto | Escribe el valor en centímetros | **Tamaño → Medidas** permite cambiar ancho, fondo y alto por separado |
| Encuadrar | En **Mover**, arrastra el fondo para desplazar la planta o mirar en 3D. Usa la rueda para acercarte | Pellizca con dos dedos o pulsa **Centrar mueble** |

**Restablecer cambios** recupera los valores del inicio de la edición. **Cancelar** descarta los ajustes de esa sesión. Ninguno de estos gestos vuelve a generar el modelo.

1. Pulsa **Aplicar** para actualizar el borrador cuando la pieza esté en una posición válida.
2. Abre **Editar propuesta** y pulsa **Guardar cambios** o **Guardar propuesta**. En el diseño base de una unidad, el botón puede decir **Aplicar cambios** o **Crear propuesta**.
3. Vuelve a **⋯ Más opciones → Agregar un mueble** y elige otra foto o enlace. Cada generación añade un mueble al borrador y conserva el lugar de los anteriores.
4. En **Mis muebles**, bajo el formulario, elige una pieza por nombre, origen y medidas para verla, moverla, descargar su GLB o quitarla. También puedes tocarla en 3D o seleccionarla en **Catálogo**. Guarda la propuesta para conservar los cambios al recargar.

## 4. Conservar el proyecto entre reinicios

Ejecuta `pnpm start` desde la raíz del clon y abre la dirección indicada. En **Mis proyectos**, elige el proyecto y abre o crea una propuesta para el comprador de la unidad. Guarda los cambios antes de salir y vuelve al mismo puerto con el mismo navegador. **Agregar un mueble** está disponible en propuestas editables y queda fuera de la revisión del plano, el diseño base y los pedidos preparados.

## Qué se envía y qué se guarda

La detección se realiza localmente. Al pulsar **Generar**, el servidor envía a OpenAI una copia JPEG de la imagen elegida de hasta 768 px, sin metadatos de cámara, con instrucciones de modelado. La solicitud usa `store:false` y se factura al proyecto de la clave. Usa solo fotografías autorizadas para ese tratamiento, sin personas, documentos ni información privada. Para uso con clientes, revisa las condiciones de tratamiento de datos de la organización.

El servidor usa `OPENAI_API_KEY` y el modelo `gpt-6.1-terra`. La clave permanece en el servidor. El diseño guarda la posición y el giro de cada mueble movido. Para la referencia guarda además el nombre, las piezas, los colores y las dimensiones. La foto y los recortes quedan fuera del diseño y del catálogo. Los acabados son aproximaciones de material.

Con un enlace, el servidor de HABITA lee la ficha pública sin cookies ni datos del comprador. Solo consulta tiendas y servidores de imágenes de una lista cerrada. HABITA sirve las fotos durante 15 minutos y elige una por análisis de píxeles en el servidor. Al generar, envía al servicio de visión la imagen elegida y las medidas disponibles. La tienda y el enlace quedan fuera de esa petición. La propuesta conserva el origen y las medidas de la ficha.

## Si algo falla

- Si falta **Agregar un mueble**, comprueba que estés en una propuesta editable. Para probar, usa `pnpm visita` y abre **Usar plano de ejemplo**.
- Si falla la generación, revisa `OPENAI_API_KEY` y reinicia el servidor. La cuenta necesita acceso al modelo y saldo de API.
- Si no se detecta el objeto, selecciona la imagen original y el tipo de pieza o toma otra foto con un fondo despejado.
- Si una pieza con medidas fijas no cabe, prueba otro giro o ambiente. En 2D puedes revisar el espacio disponible en toda la planta antes de aplicar.

## Pruebas sin créditos de API

Desde la raíz del clon, `pnpm test` comprueba los contratos, la geometría, la colocación y el guardado. Con Chromium disponible, ejecuta también los tres recorridos en salas temporales.

| Comando | Qué comprueba |
| --- | --- |
| `npm run test:foto` | Carga, generación simulada, movimiento, tamaño, exportación, guardado de dos muebles y eliminación independiente |
| `pnpm test:enlace` | Ficha y generación simuladas, medidas declaradas fijas, datos faltantes y conservación del origen |
| `pnpm test:muebles` | Selección de la segunda silla, movimiento y giro entre vistas, cancelación, recarga y cotización sin cambios |
