# Proyectos y departamentos

En **Mis proyectos** cada tarjeta representa un proyecto de una comuna. Si dos torres comparten nombre, comuna y numeración, incluye la torre en el nombre comercial. A partir de cuatro proyectos aparece un buscador por nombre, comuna o número de unidad.

- **Una unidad.** La tarjeta muestra el departamento en 3D cuando tiene trazado. Se ve vacío hasta que guardas un diseño en esa unidad. **Ver en 3D** abre el visor y **Gestionar** abre la lista desde donde puedes editar la ficha o agregar departamentos.
- **Varias unidades.** La tarjeta muestra la foto del edificio o una maqueta ilustrativa con hasta diez niveles. Entra en **Ver unidades** y pulsa un piso de la maqueta para filtrar. Vuelve a pulsarlo o usa **Limpiar filtros**. También puedes buscar por número o filtrar por tipología.
- **Dentro de la lista.** Pulsa el número del departamento para girar su **Vista previa**, **Ficha** para editarlo o **Ver en 3D** para recorrerlo. La flecha del visor te devuelve a la tarjeta, al piso o a la ficha desde donde entraste.

Las imágenes de las unidades propias se generan con los muros y muebles guardados en el diseño de cada unidad. Probar un estilo antes de **Crear propuesta** solo cambia la vista del visor. Los diseños por comprador se conservan aparte en la [sala de ventas](ventas.md#de-la-visita-a-la-reserva). Las dos visitas de ejemplo de `pnpm visita`, Olivo 604 y Arrayán 604, sí muestran sus diseños de demostración.

## Cargar una unidad

1. En [Cargar proyecto](http://127.0.0.1:4173/unidades.html?nuevo=proyecto) elige **Una unidad**. Escribe el nombre comercial y elige la comuna. Puedes buscar sin tildes, moverte con las flechas y confirmar con Enter.
2. Escribe el número, por ejemplo 604 o B-305. Comprueba el piso sugerido y la superficie útil en m². Se admite coma o punto decimal. En **Distribución** ajusta dormitorios y baños, indica cero dormitorios para un estudio y, si quieres, da un nombre al modelo. Pulsa **Aplicar distribución**.
3. En **Continuar al plano**, sube una imagen o un PDF y [comprueba el trazado](#de-la-imagen-a-la-planta). Puedes omitir el archivo y volver a la ficha después.
4. Pulsa **Revisar unidad** y confirma. Si hay trazado, **Guardar y abrir en 3D** te lleva al visor. Sin trazado, **Guardar unidad** vuelve al proyecto.

Para ensayar, abre [el ejemplo de 65 m²](http://127.0.0.1:4173/unidades.html?nuevo=proyecto&ejemplo=1). Se procesa el [mismo PNG](../public/atelier/plano-ejemplo.png) que puedes cargar a mano. Usa **Atrás** para cambiar el nombre o el número antes de guardar.

## Cargar varios pisos

1. Elige **Por pisos** en **Cargar proyecto**. Completa el nombre y la comuna. Indica el primer y último piso de un tramo con la misma cantidad de departamentos por piso. Comprueba el total y los números generados.
2. Si hay varias unidades, puedes **Subir foto del edificio**. Se guarda al confirmar el proyecto. Para cambiarla o quitarla después, abre **Ver unidades**. Ahí el cambio se guarda de inmediato. Al quitarla, la maqueta vuelve a ser la portada. La foto sirve de referencia visual y la maqueta sigue disponible para filtrar pisos.
3. En **Definir tipologías** completa cada distribución con un nombre único, superficie útil, dormitorios, baños y su plano opcional. Pulsa **Agregar tipología** si cambia la distribución, incluso si coinciden los metros y los dormitorios.
4. Si todas las unidades usan la misma tipología, pasa a **Revisar unidades**. Si hay varias, pulsa **Asignar tipologías**. Las unidades parten con la primera tipología. Selecciona otra y pulsa una terminación para cambiar la columna, el número de piso para cambiar la fila o una unidad para corregir una excepción. Comprueba los totales de cada tipo. Debes usar cada tipología al menos una vez o quitarla.
5. En la revisión puedes filtrar, **Editar** una unidad, **Quitar** una fila y **Deshacer** la última exclusión. Los cambios de tipología y medidas se pueden repetir por terminación. Las unidades que comparten el mismo trazado deben tener igual superficie. Los filtros y las páginas de 24 filas solo afectan la vista. **Guardar** valida el lote completo y rechaza números repetidos antes de registrarlo.

**Ejemplo de asignación.** Entre los pisos 2 y 8 hay cuatro departamentos por piso. Crea A, B, C y D. Deja A en las terminaciones 01 y 04. Asigna B a la columna 02 y C a la 03. Selecciona D y toca solo el 803. El resumen debe mostrar 14 A, 7 B, 6 C y 1 D, en total 28 unidades.

**Si cambia la cantidad por piso**, guarda ese tramo y entra en **Agregar unidad → Por pisos**. Para un noveno piso con dos departamentos, escribe 9 en ambos límites y 2 en unidades por piso. Se crearán 901 y 902. La ampliación conserva el proyecto y la comuna. Para numeraciones especiales puedes agregar una unidad individual.

La generación automática admite pisos 1 a 200, hasta 99 unidades por piso y 1.000 unidades por carga. Si los trazados superan el límite de la solicitud, divide el proyecto en tramos más pequeños. Consulta los [casos chilenos que orientaron este flujo](proyectos-investigacion.md).

## De la imagen a la planta

- **Solo el departamento** sirve para un plano individual. Usa una vista superior con muros horizontales y verticales sobre fondo claro. En un PDF elige la página correspondiente.
- **Piso completo** permite trazar una unidad dentro de la planta del edificio. Ajusta el recuadro para excluir el cajetín, pasillos comunes y otros departamentos. Pulsa **Trazar esta unidad**. Para otra distribución de esa misma lámina, pulsa **Agregar tipología**, completa sus datos y elige **Reutilizar planta de piso**. Selecciona la tipología de origen y recorta el siguiente departamento. Cada recorte requiere revisión. Durante la carga puedes reutilizar la lámina completa en cada tipología que aún no tenga archivo. Al guardar, cada ficha conserva la imagen recortada de su propio departamento.
- **Muros** muestra los segmentos detectados. Toca uno para quitarlo o usa **Trazar** y marca ambos extremos. Puedes deshacer. **Reflejar** también transforma los recintos y sus marcas.
- En **Recintos**, toca una zona y selecciona su uso. Las sugerencias usan las medidas, la distribución y la ficha. Elige un dormitorio y pulsa **Principal**. **Volver a sugerir** elimina la elección manual del recinto seleccionado.
- Si la cocina está separada, identifica el recinto como **Cocina**. Para una cocina abierta, selecciona el **Estar** o el **Estudio**. Pulsa **Frente de cocina** y toca el tramo resaltado donde queda el mesón. Marca la conexión de la **Lavadora** solo si existe. Con **Acceso** puedes indicar cuál de los vanos exteriores es la entrada. Para cambiar una marca, vuelve a elegir la herramienta y señala el nuevo lugar o pulsa **Quitar marca**.
- **Escala.** La estimación inicial usa la superficie declarada entre ejes de muros. En **Muros → Cota**, marca los extremos de una medida conocida e indica su distancia real. El sello **Plano verificado** requiere una cota y una superficie coherente. En **Ajustar escala** puedes indicar el ancho y corregir la altura inicial de 2,55 m. Verifica las medidas en obra.
- **Replicar a…** copia el trazado de una ficha ya guardada a un máximo de 100 unidades del mismo proyecto y superficie compatible. Elige piso, terminación o unidades y revisa el espejo antes de confirmar. Las unidades con plano propio quedan excluidas de la selección grupal. Márcalas una a una si quieres reemplazarlo.

**Vista previa.** Mientras carga el 3D o si WebGL falla, se ven los muros y las medidas de la unidad. Olivo 604 tiene un modelo integrado y conserva una imagen del departamento vacío. En una unidad sin trazado se muestra la imagen adjunta guardada en el proyecto. A falta de ambos, se identifica la planta vacía de Olivo como referencia.

Si el trazado normal falla en una lámina amoblada, una segunda lectura local busca el tono común de los trazos largos y los encuentros entre muros. Usa la imagen original validada antes de comprimir la copia de referencia. En **Trazado estimado**, revisa especialmente los vanos y entrantes de la fachada. Las sugerencias combinan la ficha, la forma de los recintos y señales visuales de camas, sanitarios y encimeras. Puedes corregirlas en **Recintos**. Al reabrir una geometría guardada se mantienen esas correcciones.

El detector no interpreta texto, desniveles ni muros curvos. Se infieren los vanos entre segmentos. La superficie de cada habitación incluye sus diferentes tramos, también en recintos con forma de L. Los artefactos sanitarios, los puntos eléctricos y las conexiones requieren revisión. Las figuras de mobiliario del dibujo original no determinan qué se cotiza.

La vista vacía conserva los elementos fijos. El diseño propone una cama por dormitorio. Según el espacio disponible, el escritorio puede compartir una habitación con la cama. Los muebles omitidos quedan fuera del subtotal. Si falta un elemento esencial o no hay circulación, revisa los muros, la escala y los recintos antes de preparar la propuesta. Antes de cambiar el plano de un pedido preparado hay que volver a editarlo.

### Muebles según el espacio

| Recinto | Propuesta |
| --- | --- |
| Dormitorio | Una cama por habitación. Se prueban distintas medidas y dos, uno o ningún velador. |
| Estar o estudio | Sofá, mesa de centro, rack con TV y alfombra según el espacio. El estudio también admite una cama. |
| Cocina | Mesón y refrigerador. En ausencia de cocina independiente se busca el frente en el estar o el estudio. |
| Comedor | Mesa con hasta 2, 4 o 6 sillas. Puede compartir el estar. |
| Oficina | Escritorio y silla. Con teletrabajo se busca espacio también en otros ambientes cuando no hay oficina. |
| Lavado | La lavadora solo se propone con una conexión marcada. |
| Pasillo, terraza y baño | Se conservan libres de muebles del catálogo automático. |

En **Personalizar → Muebles y cocina por recinto**, usa **Automática** o elige un modelo por habitación. Al cambiar las tallas, HABITA vuelve a distribuir y calcula las cantidades efectivamente colocadas. Un intercambio individual de producto mantiene la ubicación para que la comparación conserve las demás piezas. Al preparar el pedido se comprueba la disponibilidad de la cantidad total por código. Los pedidos que ya estaban preparados conservan su distribución hasta volver a editar.

En un dormitorio con espacio suficiente también puedes probar dos camas individuales. La cocina admite un frente lineal, un retorno en L o una isla. La carpintería fija se muestra como referencia y queda fuera del presupuesto. El motor exige paso libre antes de guardar una extensión o dos camas. Si no caben, conserva la elección anterior. La preferencia de muebles compactos usa las medidas del catálogo. Para recuperar cuatro puestos se prueba un sofá de dos cuerpos más pequeño si el modelo es automático y no está protegido.

La búsqueda prueba combinaciones de conjuntos, prioriza colocar la mayor cantidad posible y desempata en orden de cama, sofá, cocina, comedor y escritorio. El frente de cocina marcado se respeta. El número de comprobaciones se ajusta al tamaño de la planta. Entre alternativas equivalentes se prefiere dejar 60 cm de paso entre estar y comedor. Ese valor es un objetivo de diseño y no garantiza accesibilidad. Los giros automáticos son de 90°. El paso se estima sobre una cuadrícula desde el acceso detectado o marcado. Si falta la puerta exterior, el cálculo parte del interior. Revisa el acceso y las medidas reales antes de confirmar.

## Orientación solar

Abre **Orientación solar** durante la carga, al revisar las unidades o desde **Mis proyectos → Ver unidades**. Para un solo departamento puedes entrar por **Gestionar**, por su ficha o mediante **Luz natural** en el visor. Puedes cerrar el asistente en cualquier momento y dejar la orientación pendiente.

1. **Ubicación.** Toca el edificio en el mapa. Arrastra el marcador para afinar la ubicación, desplaza el fondo para ver calles vecinas y usa los botones de zoom. Si estás en el edificio, pulsa **Usar mi ubicación**. En las comunas con [callejero local](../checkout/geocode.md), puedes escribir una calle y un número y pulsar **Buscar**. Para probar en Ñuñoa, busca «Av. Irarrázaval 3550». Fuera de la cobertura vial se muestra una cuadrícula geográfica. En **Coordenadas** puedes pegar latitud y longitud juntas. Comprueba el punto y pulsa **Continuar**. El ajuste de una unidad puede reutilizar el punto común de su edificio.
2. **Orientación.** Con **Veo la N**, busca la flecha norte en la lámina y toca esa dirección en la brújula. Usa **Ampliar** para leer el original, **Ver trazado** para ver solo los muros o las cuatro flechas para elegir un lado. La opción **Ángulo exacto** cuenta grados en sentido horario desde arriba. Si solo conoces hacia dónde mira una ventana, elige **Por la terraza**, marca el lado en el dibujo y selecciona su orientación real. Una terraza abajo que mira al oriente deja el norte a la derecha. Este método es aproximado. Comprueba el norte de los planos reflejados sobre su trazado final.
3. **Luz natural.** Pulsa **Comparar luz**. Prueba otra fecha para ver cómo varían la dirección del sol y las sombras a las 10 y a las 16 horas locales. Con varios planos, cambia la unidad de vista previa para comparar sus muros. Al confirmar se guarda la orientación. La fecha de comparación es temporal.

**Todo el edificio o solo algunas unidades.** En la carga por pisos puedes definir una orientación inicial común. Una vez asignados los planos, abre **Orientación solar** en la revisión. El selector **Aplicar a** permite elegir todo el edificio, una tipología, un piso, una terminación o una unidad. Despliega el resumen para comprobar los números afectados antes de confirmar. Por ejemplo, puedes asignar norte arriba a todo el edificio y luego corregir solo los departamentos del tipo B que se dibujaron girados. En un proyecto guardado los cambios se aplican al confirmar. Durante la carga o la edición de una ficha, debes guardar también el formulario. **Quitar orientación** elimina el ajuste de la selección.

El servidor contrasta el punto con el polígono de la comuna. En Antártica solo comprueba el sector aproximado. La zona horaria se determina por comuna según [IANA](https://data.iana.org/time-zones/tzdb/zone1970.tab). El norte, las coordenadas y la zona horaria quedan en el portafolio local y son visibles para quien acceda a la unidad. La calle y el número consultados en este mapa no se guardan ni se envían a las tiendas.

## Ficha, privacidad y alcance

En **Ficha** puedes corregir los datos de la unidad o adjuntar, reemplazar y retirar el plano. Pulsa **Guardar cambios** para conservarlos. La propuesta mantiene su identificador aunque cambie la numeración. La comuna de registro se conserva. La selección comercial de comuna se ajusta por separado en la propuesta.

- El servidor guarda medidas, tramos de muro, el uso de los recintos y las marcas de cocina, lavado y acceso. Reconstruye los recintos, calcula la posición de los productos y vuelve a comprobar las alternativas de despacho. Quienes tengan acceso a la unidad pueden ver el trazado y descargar los archivos originales con sus metadatos. Si adjuntas un PDF se conserva completo, incluidas las demás páginas. En ausencia de trazado se usa Olivo 604 como planta de referencia.
- Las fotos y los planos JPG, PNG y WebP admiten hasta 8 MB y 30 megapíxeles. Las vistas previas se limitan a 1.400 píxeles para la portada y 3.200 para los planos. El original se conserva íntegro incluso al recortar un departamento. Los PDF admiten hasta 8 MB y 40 páginas. El navegador convierte la página elegida en una imagen.
- Abre **Ficha → Descargar original** para obtener el plano. La portada tiene su propia descarga en **Ver unidades**. La copia para edición y el original se guardan en `project-files/` y se vinculan a las unidades en `portfolio.json`. La carga completa admite hasta 64 MB por operación, incluidas las vistas previas. Las unidades con el mismo archivo comparten el contenido en disco.
- Para importar imágenes de la versión anterior, entra en **Mis proyectos** con el mismo perfil, dirección y puerto en que las guardaste. Se recupera la copia que quedó en IndexedDB, que puede ser un recorte o una imagen comprimida. Si el navegador ya la borró, vuelve a adjuntar el archivo. El trazado sigue disponible.
- Con `npm run visita`, la biblioteca está en `.data/visitas/biblioteca`. La primera ejecución adopta la sala anterior de `visitas/4173` si existe. `npm start` usa una biblioteca separada en `.data`. Si definiste `HABITA_DATA`, reemplaza `.data` por ese directorio. Para respaldar los proyectos, copia la carpeta completa con el servidor detenido. La ficha tiene su propia sesión base. El [módulo comercial opcional](ventas.md#de-la-visita-a-la-reserva) permite guardar diseños por comprador sobre el mismo plano. El servidor local comparte el portafolio entre quienes puedan acceder a él. No hay cuentas ni aislamiento entre empresas. Usa nombres de proyecto sin domicilio, RUT ni datos de contacto. No hay campos de dirección de despacho en la ficha.

## Pruebas

`node --test tests/solar-site.test.js` verifica los husos, los límites comunales y la persistencia. `node tests/solar-site-ui.js` prueba el punto público de Ñuñoa, el GPS emulado, ambas formas de orientar el plano, los cambios de fecha y la edición de un edificio de 24 unidades. Deja evidencia local en `evidence/ubicacion`.

`pnpm planos` prueba el trazado, la escala, los recintos, los cambios de estilo y la carga por pisos. Incluye un PNG sintético de 70 m² con cocina separada, dos dormitorios y un baño generado por `tests/separate-kitchen.js`. `CHECK_LOGISTICS=1 pnpm planos` consulta en vivo la cama por comuna. `RECORD=1 CHECK_LOGISTICS=1 pnpm planos` guarda la toma sin edición si Playwright dispone de FFmpeg. Las pruebas usan sesiones desechables y dejan evidencia local en `evidence/planos`.

`node --test tests/unidades.test.js` comprueba la numeración, la asignación de varios planos, la validación del lote completo y la independencia de los diseños. `pnpm test:proyectos` ejecuta las pruebas de navegador de carga, portadas y vistas previas vacías y amobladas. El recorrido de unidades deja capturas en `evidence/unidades` o en la ruta indicada con `EVIDENCE`.

Consulta el [ensayo con seis imágenes comerciales](planos-comerciales.md) para ver resultados, limitaciones y cómo reproducir la prueba local.
