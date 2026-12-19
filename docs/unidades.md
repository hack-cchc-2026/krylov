# Proyectos y departamentos

En **Subir plano** elige **Cargar un proyecto** o **Agregar un departamento**. Ambos guardan las fichas en el servidor local. Para revisar las fichas, abre el [inventario](http://127.0.0.1:4173/unidades.html) o pulsa **Ver proyecto** desde el 3D de una unidad guardada. Con el inventario vacío se muestran las opciones de carga.

En la [portada](http://127.0.0.1:4173/), elige un departamento, escribe las preferencias del comprador y pulsa **Diseñar en 3D**. El visor abre un borrador para esa unidad.

- Busca por edificio, número de unidad o comuna. Selecciona un proyecto para ver su maqueta. Pulsa un piso para filtrar y vuelve a pulsarlo para ver todos. **Limpiar filtros** recupera la lista completa.
- Pulsa el número del departamento para ver el plano y crear un borrador en 3D. **Ver diseño actual** conserva la propuesta y **Editar ficha** permite corregir datos. Cuando solo hay departamentos individuales de un mismo edificio, hasta diez, se abre directamente la ficha. El selector junto al título cambia de departamento.
- La biblioteca agrupa por nombre de edificio y comuna. Un departamento ingresado por separado con esos mismos datos se suma al edificio. Cada código de unidad debe ser único dentro del edificio. Si dos torres repiten numeración, incluye la torre en el nombre. Las fichas duplicadas antiguas conservan sus datos y pueden corregirse por separado.

La cabecera y la galería conservan la toma de la portada. Al volver desde el visor se recupera el departamento o el piso que contiene la unidad. Al cancelar una ampliación se recupera el proyecto completo.

## Cargar un proyecto

En [Nuevo proyecto](http://127.0.0.1:4173/unidades.html?nuevo=proyecto), indica el nombre comercial y la comuna. En **Comuna** puedes buscar sin tildes, moverte con las flechas y confirmar con Enter. Escribe las cantidades o usa los botones de suma y resta. La superficie acepta coma o punto decimal. En **Distribución** elige una tipología frecuente o ajusta el número de dormitorios y baños. Puedes asignarle un nombre propio. **Aplicar distribución** confirma los datos y Escape cancela la edición.

Elige una de las tres formas de carga.

- **Por pisos** genera números correlativos. Del piso 3 al 8 con cuatro unidades por piso crea 24 departamentos, del 301 al 804. Completa la tipología base, la superficie útil en m², los dormitorios y los baños. Usa cero dormitorios para un estudio. Con un mismo plano puedes cargar hasta 100 unidades de igual superficie. Crea lotes separados si cambia la geometría.
- **Una unidad** permite códigos particulares como B-305 y admite un plano.
- **Importar CSV** permite elegir o arrastrar el archivo y ofrece una plantilla descargable. Admite UTF-8 con separador de punto y coma, coma o tabulación. Conserva los seis encabezados aunque cambies su orden. Usa el punto y coma para decimales con coma.

```csv
unidad;piso;tipología;m²;dormitorios;baños
201;2;A;42,6;1;1
202;2;B;63,25;2;2
```

Antes de revisar, toca un piso del edificio o usa el selector de nivel para consultar las unidades. La numeración proviene del lote. La fachada, las ventanas y las terrazas son ilustrativas. En edificios de más de diez pisos se muestran hasta diez niveles a la vez. Al adjuntar un plano válido, verás la maqueta de la tipología.

Pulsa **Revisar**. Busca por número, piso o tipología. Puedes editar un departamento, quitarlo de la carga o deshacer la última exclusión. A partir de 25 unidades, usa las flechas para cambiar de página. Los filtros afectan la vista y **Guardar** incluye todas las unidades del lote. Si generaste unidades por piso, puedes aplicar la tipología y las medidas a todas las unidades de la misma terminación. Por ejemplo, edita el 301 y marca la opción de repetir los cambios en 401, 501 y las demás terminadas en 01.

El resumen muestra las superficies declaradas y cuenta los pisos y tipologías. **Guardar** vuelve a validar todo el lote. Si una unidad se repite o falla un dato, se rechaza la carga completa. Para sumar más departamentos, abre **Agregar unidades** junto al proyecto. Carga como máximo 1.000 unidades por vez y archivos CSV de hasta 1 MB.

## Agregar un departamento

Abre [Nuevo departamento](http://127.0.0.1:4173/unidades.html?nuevo=departamento). Ingresa la comuna, número, piso y características del inmueble. El nombre del edificio es opcional. Las flechas de la imagen recorren el living, el dormitorio y la cocina de Olivo 604 como referencia. Para números como 1504 se sugiere el piso 15 y puedes corregirlo. Si dejas la tipología en blanco, se genera desde dormitorios y baños. Con trazado válido pulsa **Revisar unidad → Guardar y abrir en 3D**.

## De la imagen a la planta

Prueba [Arrayán en Ñuñoa](http://127.0.0.1:4173/unidades.html?nuevo=departamento&ejemplo=1). Es un plano de ejemplo creado para HABITA. El botón procesa el [mismo PNG](../public/atelier/plano-ejemplo.png) que puedes cargar manualmente. Al quitar el ejemplo se recuperan los datos anteriores de los campos que no hayas vuelto a editar. No se guarda una unidad hasta confirmar.

1. Usa una imagen de una sola planta vista desde arriba, con muros horizontales y verticales sobre fondo claro. Recorta el cajetín y otros departamentos. Si el detector no reconoce el contorno se conserva solo la imagen.
2. Contrasta **Muros** con el original. Toca un segmento para quitarlo o pulsa **Trazar** y marca los extremos de uno nuevo. Puedes deshacer. Con varios recintos candidatos, en **Dormitorio** elige dónde irán la cama y los veladores.
3. Comprueba la escala. El área declarada aproxima la superficie encerrada por los ejes de los muros, incluidos los entrantes de la planta. En **Ajustar escala** puedes usar el ancho entre ejes extremos en metros y corregir la altura inicial de 2,55 m. Verifica la altura en obra.
4. Arrastra la maqueta para revisar sus lados. La propuesta usa una distribución preliminar de living, comedor, línea blanca y un dormitorio principal. En la tipología de dos dormitorios se propone usar el segundo como escritorio. Puedes retirarlo en Preferencias. La vista vacía conserva los elementos fijos.
5. Si faltan espacios, el subtotal incluye los productos solicitados y la preparación queda bloqueada. Revisa los muros y la escala. Antes de cambiar el plano de un pedido preparado hay que volver a editarlo.

El detector no interpreta texto, desniveles, muros curvos ni la función de cada recinto. Se infieren los vanos entre segmentos y se propone la cocina. La superficie de cada habitación corresponde al mayor rectángulo aprovechable entre ejes. Los artefactos sanitarios, los puntos eléctricos y las conexiones requieren revisión. Las figuras de mobiliario del dibujo original no determinan qué se cotiza.

## Orientación solar

1. Elige la comuna del edificio y abre **Orientación solar**. El control está en el formulario de alta y en la ficha de cada unidad.
2. Pega la latitud y longitud del edificio en grados decimales o pulsa **Usar mi ubicación** si estás allí. **Buscar dirección** usa un [mapa local de cobertura parcial](../checkout/geocode.md). Comprueba el punto encontrado. Para probar con datos públicos en Ñuñoa, busca Av. Irarrázaval 3550.
3. Mira la flecha de norte geográfico del plano original. Toca su dirección en la brújula o ingresa el ángulo en sentido horario desde arriba. Por ejemplo, 0° indica norte arriba y 90° hacia la derecha. En la referencia Olivo 604, el ventanal está abajo. Para ensayar un ventanal que mira al norte, indica 180°. La orientación se introduce manualmente y es independiente de la cámara. Si reemplazas el plano, comprueba de nuevo su norte.
4. Pulsa **Aplicar orientación** y guarda la unidad. Al crear un lote, el ajuste inicial se aplica a todas sus unidades. En la revisión, usa **Editar** para modificar una sola. En la carga por pisos también puedes marcar **Aplicar ubicación y norte** para repetir la configuración en las unidades de esa terminación. Esta opción está desactivada por defecto y afecta únicamente al lote en revisión.

El servidor contrasta el punto con el polígono de la comuna. En Antártica solo comprueba el sector aproximado. La zona horaria se determina por comuna según [IANA](https://data.iana.org/time-zones/tzdb/zone1970.tab). El norte, las coordenadas y la zona horaria quedan en el portafolio local y son visibles para quien acceda a la unidad. La calle y el número consultados en este mapa no se guardan ni se envían a las tiendas.

## Ficha, privacidad y alcance

En **Ficha** puedes corregir los datos de la unidad o adjuntar, reemplazar y retirar el plano. Pulsa **Guardar cambios** para conservarlos. La propuesta mantiene su identificador aunque cambie la numeración. La comuna de registro se conserva. La selección comercial de comuna se ajusta por separado en la propuesta.

- El servidor guarda medidas, tramos de muro y la elección de dormitorio. Reconstruye los recintos, calcula la posición de los productos y vuelve a comprobar las alternativas de despacho. Los participantes con acceso a la unidad pueden ver el trazado. La imagen permanece en el navegador de origen. En ausencia de trazado se usa Olivo 604 como planta de referencia.
- Los planos JPG, PNG y WebP admiten hasta 8 MB y 30 megapíxeles. Se vuelven a codificar, con el lado mayor limitado a 3.200 píxeles. Se conservan en IndexedDB del navegador actual, agrupados por unidad y origen. Cambiar equipo, navegador, dominio o puerto impide acceder a esas imágenes desde la otra sesión. Borrar los datos locales del navegador puede eliminarlas. Conserva los originales.
- El portafolio local se guarda en `portfolio.json` dentro de `HABITA_DATA` o `.data`. La ficha tiene su propia sesión base. El [módulo comercial opcional](ventas.md#de-la-visita-a-la-reserva) permite guardar diseños por comprador sobre el mismo plano. El servidor local comparte el portafolio entre quienes puedan acceder a él. No hay cuentas ni aislamiento entre empresas. Usa nombres de proyecto sin domicilio, RUT ni datos de contacto. No hay campos de dirección de despacho en la ficha.

## Pruebas

`node --test tests/solar-site.test.js` verifica los husos, los límites comunales y la persistencia. `node tests/solar-site-ui.js` prueba el punto público de Ñuñoa, el GPS emulado, el giro de la brújula y las orientaciones por columna o departamento en un lote temporal. Deja evidencia local en `evidence/ubicacion`.

`pnpm planos` prueba el trazado, la escala, el dormitorio, los cambios de estilo y la carga por pisos. `CHECK_LOGISTICS=1 pnpm planos` consulta en vivo la cama por comuna. `RECORD=1 CHECK_LOGISTICS=1 pnpm planos` guarda la toma sin edición si Playwright dispone de FFmpeg. Las pruebas usan sesiones desechables y dejan evidencia local en `evidence/planos`.

`node --test tests/unidades.test.js` comprueba la numeración, importación, validación por lote y aislamiento entre propuestas. `node tests/unidades.js` prueba las dos formas de ingreso en Chrome, el plano local, la reapertura de una propuesta y el retorno desde el visor. Comprueba también la selección de una unidad en la segunda página de un piso, los cambios de edificio y la maqueta giratoria del departamento. Usa un directorio temporal y deja capturas en `evidence/unidades` o en la ruta indicada con `EVIDENCE`.
