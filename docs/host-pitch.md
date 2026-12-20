# HABITA · Una visita al 604 en un minuto

**Preparación.** Abrir Arrayán 604 desde la sala de ventas, en planta y con el departamento amoblado. Usar una propuesta editable con escritorio, varias alternativas de refrigerador y holgura inicial en el presupuesto. Seleccionar **Solo texto**. Para cada intervención pulsar **Hablar** una vez, esperar **Escuchando** y decir la frase seguida. Hacer una pausa para que el jurado vea el cambio antes de continuar.

| Tiempo | Qué decir | Qué mostrar |
| --- | --- | --- |
| 0–10 s | «Soy el ejecutivo de la inmobiliaria. Estamos en el 604. El comprador necesita trabajar desde casa y quiere gastar hasta dos millones en productos». | Planta del 604 y presupuesto inicial. |
| 10–20 s | **«Ver refrigeradores».** | La cámara encuadra el refrigerador. Mostrar los precios y medidas de las alternativas. |
| 20–30 s | **«Refrigerador uno».** | Señalar el cambio visible en 3D y la diferencia en pesos. Si la primera opción ya está seleccionada, pedir otra por número. |
| 30–45 s | **«Trabajo en casa, agrega un escritorio y cotiza con dos millones de pesos en productos».** | Mostrar el puesto y desplegar el desglose. Leer el subtotal real del borrador y distinguir los precios pendientes de verificar. El visor puede cambiar más de una pieza al ajustar el presupuesto. |
| 45–55 s | **«Muéstrame la cocina, perdón, la pieza con escritorio de noche».** | La cámara respeta la corrección y el visor cambia la luz. Para ahorrar una llamada, con el escritorio ya en pantalla pulsar **De noche**. |
| 55–60 s | «Antes de cerrar la visita, el comprador ve qué cabe y cuánto suman los productos. El ejecutivo revisa qué queda por confirmar». | Volver a **De día**. Mantener el borrador sin guardar durante el ensayo. |

**Si el jurado pide otra opción**, con la lista abierta se puede preguntar «¿Cuánto mide?» o pedir «Prueba el refrigerador más barato de hasta sesenta centímetros de ancho». La búsqueda usa las alternativas compatibles de la visita. Si falta confirmar un precio, indicarlo. Para regresar al primero que estaba instalado, pedir «Vuelve al modelo original de la lista».

**Ensayo sin consumir Realtime.** Usar las sugerencias, el selector de cámara y las tarjetas numeradas. En el chat con el intérprete local se pueden enviar «Ver refrigeradores», «Refrigerador uno» y «Genera una cotización con 2MM». Elegir **Escritorio** y pulsar **De noche**. Si el puesto está desactivado, pulsar **Agrega escritorio**. Evitar confundir el dictado del navegador con el botón de Realtime.

## Cuando estén integradas la captura y las condiciones comerciales

Esta secuencia sustituye la comparación de refrigeradores en el pitch de la silla. Requiere que funcionen `items` y `offers` reales y que pase `node tests/host-integrated.js --all`. Antes de presentarla al jurado, comprobar también la captura real, el modelo obtenido y las medidas en el plano. Los valores siguientes pertenecen al caso simulado de 40.000 pesos por UF.

1. **«Trabajo en casa, agrega escritorio y respeta 55 UF con servicios».** El ejemplo parte en 55,5 UF. Mostrar el exceso de media UF.
2. Fotografiar la silla completa y esperar la captura disponible. **«Usa mi silla».** Comprobar que cabe, que sigue visible en 3D y que quedan 14 piezas por comprar a 54 UF. Si hay varias capturas, seleccionar la correcta.
3. Preparar la ficha del enlace. **«Prueba el escritorio del enlace».** Mostrar $2.220.000 conocidos y el despacho pendiente. Evitar anunciar un total definitivo.
4. **«Vuelve al anterior y muéstramelo de noche».** Mostrar el escritorio restaurado junto a la silla propia.
5. **«¿Cuánto pago?»** y luego **«¿Y financiado?»**. Comparar el importe con servicios y la simulación con sus supuestos. El ejecutivo conserva el control de guardar y cualquier autorización posterior.

**Cierre.** «La silla se queda en el 604 y sale del cobro. El comprador ve qué se lleva y la inmobiliaria puede revisar la propuesta antes de cerrar la visita».
