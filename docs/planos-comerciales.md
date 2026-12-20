# Ensayo con seis planos comerciales

Las seis imágenes se usaron para ajustar y comprobar las reglas. Este ensayo mide esos casos y sus espejos. Falta una muestra independiente para estimar el acierto en otros proyectos.

## De la lámina al 3D

El lector anterior rechazó los seis originales por falta de perímetro. Para mostrar el antes se conservaron las capturas del ensayo asistido anterior. Los muros y las etiquetas de aquel ensayo quedaron fuera de la nueva lectura. Se verificó la identidad de cada original con SHA-256.

El flujo actual toma la imagen completa y la superficie, cantidad de dormitorios y baños publicados. Estima las paredes y los vanos, asigna usos y busca muebles con sus dimensiones de catálogo. El editor permite revisar el resultado antes de guardar. Ningún archivo de esta muestra se utiliza como plantilla del producto.

En Chromium, la lectura desde el archivo hasta obtener la geometría del editor tardó entre 68 y 134 ms en este equipo, sin incluir el render ni la búsqueda de productos. Se generaron seis maquetas con Natural, cuatro puestos, teletrabajo y un presupuesto de ocho millones de pesos. Los fondos de las ventanas son ilustrativos. No se verificaron precios, existencias ni entregas con las tiendas.

| Proyecto | Superficie | Cocina | Camas de la propuesta | Puestos | Observación |
| --- | ---: | --- | --- | ---: | --- |
| [Borde Vivo A](https://norte-verde.cl/proyecto/borde-vivo/) | 30,16 m² | Abierta | 105 cm | 2 | Cabe un mesón de 1,20 m. Falta el refrigerador que sí tenía la referencia asistida. Se pierde el detalle de la ventana del dormitorio. |
| [Brassett Point](https://www.foxtons.co.uk/properties-for-sale/E15/chpk3265966) | 52,4 m² | Separada | 150 cm | 4 | Superficie bruta. La cocina compacta conserva refrigerador. El vestíbulo y el balcón son aproximados. |
| [N3 F](https://www.socovesa.cl/nuestros-proyectos/n3/depto-f/) | 55,21 m² | Abierta | 150 y 105 cm | 4 | La alternativa con dos camas en el dormitorio secundario cabe. Se simplifica la corredera de la terraza. |
| [Almagro Hub](https://www.almagro.cl/edificio-almagro-hub/) | 81 m² | Separada | 150 y 105 cm | 4 | La cocina absorbe parte del pasillo y aparece con 21,3 m². Se validó también un retorno en L. |
| [O3 H](https://www.socovesa.cl/nuestros-proyectos/o3/depto-h-3d-2b-91-m%C2%B2-cocina-integrada/) | 84,65 m² | Abierta | 150, 105 y 105 cm | 4 | El motor descarta la isla con la distribución elegida. Un baño llega a 10,4 m² al incluir circulación. Conviene revisar los límites de los clósets y la logia. |
| [O3 A](https://www.socovesa.cl/nuestros-proyectos/o3/modelo-a/) | 84,65 m² | Separada | 150, 105 y 105 cm | 4 | La cámara muestra el mesón antes tapado por el refrigerador. La logia y los remates de los tabiques siguen aproximados. |

En las seis plantas quedaron 12 camas en 12 dormitorios y un escritorio por unidad. El paso se comprobó en una cuadrícula con las huellas del mobiliario. Las seis siguen pendientes de una cota real. El ajuste de superficie es parte del cálculo y no sirve como validación independiente de las dimensiones.

## Comparación y decisiones

- Ocho estilos por tres cantidades de puestos por dos opciones de teletrabajo en seis planos produjeron 288 propuestas. Las 288 pasaron la prueba geométrica y cubrieron todos los dormitorios. En 240 se incluyeron los elementos esenciales. Las 48 restantes corresponden a Borde Vivo, donde siempre falta el refrigerador.
- En 252 casos se respetaron todos los puestos solicitados. Borde Vivo bajó de cuatro o seis a dos en 32 casos. En Brassett Point cuatro configuraciones bajaron de seis a cuatro.
- Cambiar automáticamente solo la mesa y las sillas de cuatro puestos no recuperó ninguna de las dos distribuciones estrechas. Se descartó ese cambio. Probar solo un sofá más pequeño recuperó cuatro puestos en Brassett y Almagro, conservando la mesa y las sillas. La opción de elegir muebles compactos sigue disponible.
- La recodificación previa en WebP hizo perder un baño en O3 H. El trazador lee el archivo validado y reserva la copia comprimida para almacenamiento. La detección de usos se apoya en geometría y símbolos locales. No se añadió OCR, una dependencia externa ni una conexión automática de lavadora.
- Se probó extender los muros detectados bajo sombras en los espacios de paso. Se descartó el cambio porque impedía llegar a un recinto en O3 H y no corregía la franja de circulación de Almagro.
- Las tres cocinas abiertas y las tres separadas se ubicaron en el sector correspondiente. Ninguna isla pasó los controles de la propuesta base en estos seis casos. La opción sí funcionó en una prueba sintética con suficiente espacio.

## Repetición

Desde la raíz del proyecto se pueden ejecutar `node --test tests/room-*.test.js tests/plan-trace.test.js` y `node tests/plan-ui.js`. La prueba sintética de trazado genera su propia imagen. Los ensayos comerciales usan archivos locales conservados en `evidence/planos-auto`, excluidos del repositorio.

1. `node tests/room-real-plans.js` comprueba la huella, lee las seis imágenes y sus espejos en píxeles y valida usos y circulación. Para otra copia completa del directorio se puede definir `EVIDENCE`.
2. `node evidence/planos-auto/leer.mjs` usa el editor en Chromium. Solo abre los originales y los datos de ficha. Escribe un archivo `auto.json` por unidad.
3. `node evidence/planos-auto/render.mjs` crea ventas temporales, verifica las propuestas contra la API local y captura el visor. `VARIANTS=1 node evidence/planos-auto/render.mjs` ejecuta las 288 variantes y las opciones adicionales.
4. `node evidence/planos-auto/informe.mjs` une las nuevas capturas con las imágenes históricas para generar la galería autónoma. `node evidence/planos-auto/comprobar.mjs` revisa sus vistas en escritorio y teléfono y genera la lámina comparativa.

El ensayo adicional `node evidence/planos-auto/interfaz-real.mjs` adjunta uno a uno los originales en el formulario de creación. Comprueba los tramos, recintos y dos marcas de servicio y acceso contra el ensayo directo del editor.
