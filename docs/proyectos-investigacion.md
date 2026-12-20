# Cómo cargar un edificio con distintos departamentos

**Recomendación para HABITA.** Pedir una vez el plano de cada distribución distinta. Usar los pisos para indicar dónde se repite y conservar una ficha independiente por departamento. La planta del piso ayuda a ubicar las unidades. El plano de cada unidad permite construir su interior.

## Qué muestran los casos chilenos

| Fuente | Observación | Consecuencia para la carga |
| --- | --- | --- |
| [Iwood, Agua del Palo, edificio A](https://www.iwood.cl/resources/agua-del-palo/folleto_venta.pdf#page=8) | Los pisos 2 y 3 comparten una planta con seis departamentos de tipos A, B y C. El primero y el cuarto tienen láminas propias. | Permitir tramos de pisos repetidos y pisos especiales. |
| [Terrafirme, Terra Vista, pág. 15](https://www.terrafirme.cl/wp-content/uploads/2022/01/Edificio-Terra-Vista-Inmobiliaria-TERRAFIRME.pdf#page=15) | Agrupa departamentos por terminación, por ejemplo del 203 al 2303 y del 205 al 2305. | Sugerir las unidades de una misma columna y dejar que el usuario confirme cuáles comparten plano. |
| [Fundamenta, Eco Egaña Oriente](https://www.fundamenta.cl/proyectos/eco-egana-oriente/) | B, C y N tienen dos dormitorios, dos baños, 59,80 m² útiles y 9,42 m² de terraza. Cada tipo tiene su propia ficha y ubicación. | Identificar el plano por un código propio. Los metros cuadrados y la cantidad de dormitorios pueden coincidir. |

La separación también aparece en las herramientas de gestión. [Mobeela](https://mobeela.com/funciones/proyectos) permite adjuntar planos por modelo y [Envista](https://www.envista.cl/proyectos/) registra tipología, piso y número por unidad. En el programa específico de [Micro Radicación del MINVU, puntos 1.22 y 1.23](https://www.minvu.gob.cl/wp-content/uploads/2025/03/Listado-de-Antecedentes-Llamado-Micro-Radicacion-2025.pdf#page=6), se distinguen el listado de tipologías y los planos por tipo.

Estos casos documentan un patrón útil. Las fichas comerciales y las funciones que publicitan los proveedores no revelan el proceso interno de cada equipo ni permiten estimar qué porcentaje del mercado usa cada método.

## Flujo recomendado

1. **¿Una unidad o varias?** Pedir nombre, comuna y una foto opcional del edificio. Para una sola unidad, pasar directamente a su número, piso, características y plano.
2. **¿Qué pisos se repiten?** Indicar desde qué piso hasta cuál y cuántos departamentos hay en cada uno. Un piso excepcional constituye un tramo de un nivel.
3. **¿Qué planos tienes?** Dar a cada distribución un código, su superficie útil, dormitorios y baños. Usar una imagen o página de PDF por modelo. Si viene el piso completo, recortar cada departamento distinto, comprobar la escala y conservar la referencia al original. Revisar por separado las variantes en espejo.
4. **¿Dónde va cada modelo?** Asignar por posición y mostrar los números resultantes. Permitir excepciones por unidad. Revisar duplicados, departamentos sin plano y diferencias de superficie antes de guardar. Mantener la selección de muebles de cada unidad independiente de las demás.

**Ejemplo para probar con una inmobiliaria.** Del piso 2 al 8 hay cuatro unidades por piso. Las terminadas en 01 y 04 usan A, las 02 usan B y las 03 usan C. Si el 803 tiene una distribución especial D, bastan cuatro planos para 28 unidades. El recuento esperado es 14 A, 7 B, 6 C y 1 D. Una planilla con números y metrajes por sí sola no especifica qué muros, escala o variante corresponden a cada unidad.

## Orientación solar y validación con usuarios

El [asistente implementado](unidades.md#orientación-solar) permite trabajar sobre una unidad o seleccionar grupos del edificio. La [brújula](../public/solar-site.js) pide la ubicación del edificio y la dirección del norte geográfico sobre la lámina. El GPS solo ubica el dispositivo. Si la flecha N del plano apunta hacia la derecha, se marca la derecha (90°). Si la ventana de ese dibujo está abajo, mira al oriente. El [visor](../public/daylight.js) combina la orientación con la ubicación, la fecha y la hora local para [calcular la posición solar](../public/solar.js). Girar la cámara conserva el norte.

**Qué probaría con usuarios.** [SketchUp](https://help.sketchup.com/es/sketchup-web/how-use-add-location) permite ubicar el modelo en un mapa y ajustar visualmente su orientación respecto al norte. Su [control de sombras](https://help.sketchup.com/es/sketchup/casting-real-world-shadows) separa esta configuración de la elección de fecha y hora. En HABITA probaría tres preguntas.

1. **¿Dónde está el edificio?** Confirmar el punto una vez en un mapa. Ofrecer coordenadas como opción avanzada y GPS para quien esté allí.
2. **¿Ves una N en el plano?** Alinear la flecha sobre la imagen original, antes de recortarla. Si solo se conoce la orientación de la terraza, marcar su borde exterior y elegir hacia dónde mira. Mostrar el resultado como aproximado y permitir dejarlo pendiente. Volver a comprobarlo al girar o reflejar una unidad.
3. **¿Coincide con lo que esperabas?** Comparar mañana y tarde en la misma fecha, con la fachada seleccionada visible. Mostrar las unidades afectadas antes de replicar el ajuste.

La [simulación de HABITA](sol.md) supone cielo despejado, infiere vanos y omite obstáculos vecinos y relieve real. Sirve para visualizar la dirección de la luz. Para prometer horas de sol haría falta evaluar también el entorno.
