# Luz natural por unidad

Abre [Olivo 604 al atardecer](http://127.0.0.1:4173/?vista=3d&ambiente=ventana&sol=1). Pulsa ▶ para ver amanecer, mediodía y atardecer en 15 segundos. Elige una fecha, escribe la hora local con cuatro cifras o arrastra el indicador. **Ahora** vuelve a la hora del edificio. Cerrar el control conserva la luz elegida mientras recorres o amueblas la unidad. **Luz de estudio** restaura la iluminación de presentación.

## Probarlo con el edificio de la inmobiliaria

En [Mis proyectos](http://127.0.0.1:4173/unidades.html), abre el edificio y pulsa **Orientación solar**. [Marca el edificio en el mapa y orienta el plano](unidades.md#orientación-solar) usando su flecha norte o la dirección de una terraza. Para corregir las excepciones de un proyecto, cambia **Aplicar a** y revisa las unidades seleccionadas. En el visor puedes configurar la unidad abierta con **Luz natural**.

La comparación de las 10 y las 16 horas usa la misma posición solar del visor. Proyecta el borde superior de cada muro sobre el piso y recorta la sombra al contorno de los recintos. Los huecos dejan pasar luz. Se omiten muebles, vidrios, dinteles y obstáculos vecinos. Sin trazado propio se muestra un esquema de dirección. La comparación sirve para detectar un plano girado antes de guardar.

Se guardan las coordenadas confirmadas, el ángulo de norte geográfico y la zona horaria en el portafolio local, accesible a quienes abran la unidad. El ángulo se mide desde el borde superior de la imagen en sentido horario. No se deduce de la comuna ni del número de departamento. Al volver a abrir una unidad orientada, se calcula la luz de ese momento. Las horas ensayadas en el visor son temporales.

Olivo 604 usa un punto público de Ñuñoa y un norte **de ejemplo** a 318° para que se vea la entrada de sol al atardecer. Las unidades del cliente sin ubicación o norte empiezan con luz de estudio. Si aún falta trazar su plano se identifica la planta de referencia.

## Qué calcula HABITA

- La posición se calcula localmente con las ecuaciones solares de Meeus que describe [NOAA](https://gml.noaa.gov/grad/solcalc/calcdetails.html). El acimut se mide desde el norte geográfico, la elevación desde el horizonte. Para la salida y la puesta se usa una elevación del centro del disco de −0,833°. Para la dirección de los rayos se usa la posición geométrica. El giro de cámara deja fijo el norte de la planta.
- El reloj utiliza la [zona IANA](https://data.iana.org/time-zones/tzdb/zone1970.tab) de la comuna y las reglas del navegador. La barra permite atravesar días de 23 o 25 horas. Si una hora se repite, escribirla selecciona la primera aparición. La barra permite visitar ambas. Las fechas futuras dependen de las reglas conocidas.
- El visor proyecta las sombras de la arquitectura y los muebles. Simula cielo despejado y aproxima la luz indirecta y la iluminación de noche. El paisaje es ilustrativo. Quedan fuera el tiempo meteorológico, los edificios vecinos, el relieve real y la transmisión medida de los vidrios.
- En planos importados se infieren los vanos. Sin aberturas exteriores reconocibles se utiliza luz ambiente. Antes de presentar una unidad a un cliente, revisa la escala, las aberturas y la flecha del norte con el plano original. Para comprometer horas de sol o niveles de iluminación hace falta un estudio de asoleamiento con el entorno real.

## Verificación

`node --test tests/solar*.test.js` cubre el ejemplo de posición solar SPA, la rotación del plano, solsticio de invierno, verano, cambios de huso y persistencia. Las pruebas de [interfaz y rendimiento](ensayo.md) usan un portafolio de prueba y generan evidencia local. El rendimiento depende de la cámara, GPU, resolución y carga del equipo.
