# Del departamento al carrito

**Pedidos → Preparar pedidos → Abrir carritos** lee la oferta y abre una ventana de invitado de Chrome en el equipo donde corre HABITA. Solo el comprador tiene estos controles. Puedes tener HABITA en Safari mientras las tiendas se abren en Chrome. Se requiere internet y un navegador Chromium de escritorio. Usa `BROWSER=chrome`, `BROWSER=msedge` o la ruta del ejecutable en `BROWSER_PATH`. En Mac se reconoce también Chrome for Testing de Playwright.

Los carritos de invitado de los [portales compatibles](catalogo.md) pueden agrupar varios modelos de una misma tienda. HABITA valida vendedor, cantidades y subtotal. La tarifa del carrito agrupado se consulta en la tienda. El sistema no suma tarifas individuales para inferir descuentos o fechas conjuntas.

Las miniaturas de la cotización se generan con los materiales y las geometrías del visor. Al cambiar el catálogo, ejecuta `node tests/product-shots.js` y revisa el mosaico en `evidence/piezas`. Para comprobar el modelo exacto, abre la ficha del vendedor desde el nombre del producto.

1. Antes de preparar, revisa comuna, presupuesto de productos y fechas de llaves y entrega. Usa [Verificar stock y despacho](logistica.md) para ver opciones por pieza y reemplazos por fecha. Cambiar una referencia, precio o vendedor obliga a revisar la propuesta.
2. Pulsa **Abrir carritos** una vez y deja que terminen de cargarse las tiendas. Cada una tiene su propia pestaña. Se agrupan los vendedores de un mismo portal. Los números de compra ya registrados se excluyen al iniciar una preparación nueva.
3. Usa **Ver detalle** para comprobar producto, código, cantidad y alertas. El subtotal de la tienda se muestra al comprobar las cantidades. Revisa las diferencias de precio y la hora de la lectura. Los cambios que hagas directamente en la tienda después de esa hora quedan fuera de esa comprobación.
4. Abre **Ver tienda**. Comprueba la cobertura y completa personalmente los pasos de acceso, condiciones y elección de entrega. Las tiendas pueden cambiar el sitio, pedir identificación o dejar de ofrecer una referencia.
5. Si una pieza no sirve, selecciona **Ver alternativas** y revisa el reemplazo en 3D. Al volver a editar tendrás que preparar la cotización nueva. Los carritos de la versión anterior siguen independientes. Ciérralos para evitar confusiones.

HABITA permite preparar la dirección y leer el resumen de la tienda. La identificación, la aceptación de condiciones, la reserva de stock, el pago y la elección de una fecha corresponden al comprador y a cada comercio. Los números de pedido y costos registrados manualmente se guardan con la propuesta compartida.

## Descargar la cotización

En **Pedidos**, pulsa **PDF** para descargar la selección antes de preparar los pedidos. Los precios pendientes de verificación se identifican como referencias. Después de preparar los pedidos, pulsa **Guardar PDF** en el panel o en el resumen del departamento. Puedes hacerlo con los carritos abiertos y los grupos de productos cerrados.

El archivo usa los precios y cantidades de la propuesta que ves en HABITA. Cada producto enlaza a su ficha. Solo los costos guardados en **Agregar costos de la tienda** se incorporan al PDF. El total con servicios aparece cuando todos los vendedores tienen montos para despacho y armado, incluido $0. La dirección, los datos de los carritos y los números de compra quedan fuera.

## Despacho a tu dirección

Una oferta web o un producto en el carro no garantizan que las unidades puedan llegar al domicilio. La fecha objetivo del cliente y la distancia hasta una tienda son datos distintos de una cotización.

| Tienda | Qué se comprueba en el flujo público |
| --- | --- |
| [IKEA Chile](https://www.ikea.com/cl/es/customer-service/services/delivery/) | Código, cantidad y subtotal del carrito. En la prueba de invitado la tienda exigió nombre, RUT, correo y teléfono antes del paso de entrega. |
| [Rosen Chile](https://www.rosen.cl/preguntas-frecuentes) | Cama, cantidad y subtotal. Cuando hay calendario de una cama para la comuna, se muestran sus alternativas de fecha y tarifa como referencia. |
| [Sodimac](https://www.sodimac.cl/sodimac-cl/content/precios-por-zona) | Código, vendedor en la ficha, cantidades y total de productos en el carrito. Se intenta seleccionar la comuna y consultar despacho por producto. Una contradicción entre la ficha y el cotizador requiere revisión. |
| [Mademsa](https://www.tiendamademsa.cl/) y [Electrolux](https://www.electrolux.cl/) | Una unidad de uno de los dos refrigeradores o de una de las dos lavadoras del catálogo, incluidos los obsequios disponibles. Se verifica el domicilio que devuelve la tienda, stock, tarifa, fecha y total del carrito. |

[Domicilio sin cuenta](tiendas-chile.md) permite consultar estos comercios antes de preparar la compra. El carro que se abre al preparar es independiente de los temporales.

En **Despacho a tu dirección**, escribe calle y número para la comuna de la propuesta. Elige la acción correspondiente en cada tienda.

- Para Mademsa, Electrolux, Fensa, Midea, Construplaza, Casa Royal, Mimbral y Dimarsa, verifica el punto y pulsa **Cotizar y dejar dirección en** la tienda elegida. Se comprueba que el carrito de invitado corresponda a la selección original antes de adjuntar la dirección. Si ya elegiste otro domicilio o modificaste el carrito, termina allí. La fecha y tarifa visibles corresponden a la modalidad preseleccionada por el comercio. Si prefieres otra opción del [calendario](logistica.md), elígela en la tienda. La dirección puede permanecer en el carrito de ese portal.

- En IKEA, Rosen y Sodimac, pulsa **Abrir despacho** para el comercio que quieras consultar. Se cotejan de nuevo las cantidades y el subtotal antes de avanzar desde el carro. Para IKEA revisa y acepta expresamente la [política de privacidad](https://www.ikea.com/cl/es/customer-service/privacy-policy/) antes de abrir «Ir a pagar». En IKEA y Rosen, HABITA intenta completar el destino en campos vacíos. Si ya hay otra dirección o la sugerencia es ambigua, revísala en la tienda. Sodimac pide primero un correo. Completa personalmente los pasos de identificación y elección de envío en el sitio del comercio.
- Con el resumen de envío abierto, vuelve a HABITA y pulsa **Leer despacho**. El lector requiere una sola entrega, calle, número, comuna, fecha, tarifa, subtotal de productos y total coherentes. El stock en destino requiere además evidencia explícita de disponibilidad, productos, cantidades y, en Sodimac, vendedor. Si falta esta última comprobación se distingue **Stock pendiente**. Los envíos múltiples, direcciones ambiguas o pantallas de pago quedan sin lectura.
- **Cotizar dirección** aparece únicamente si está configurado el [canal comercial autorizado](canal.md). Permite contrastar stock por vendedor y cantidad, precios, fecha y tarifa del domicilio. El contrato está probado con respuestas locales. No se dispone de credenciales comerciales en esta instalación.

El total **Con despacho** requiere una cotización por domicilio para cada tienda y subtotales que coincidan con los carritos. El armado queda aparte. Las lecturas vencen a los 15 minutos como máximo y al cambiar la dirección se retiran de la pantalla. Si falta confirmación, puedes registrar aparte los cargos reales que te haya informado el vendedor en **Agregar costos de la tienda**.

### Límite comprobado el 15 de diciembre de 2026

Se usaron sesiones de invitado desechables y la dirección pública Av. Irarrázaval 3550, Ñuñoa. Los subtotales en CLP indican solo productos.

| Comercio | Carrito probado | Último paso comprobado |
| --- | --- | --- |
| IKEA Chile | 2 × 004.572.35 · $119.980 | Calle con número y comuna ingresadas. Faltó identificación. |
| Rosen Chile | 1 × 16015895 · $449.990 | Se reconoció Avenida Irarrázaval 3550 en Ñuñoa. Faltó identificación. |
| Sodimac | 1 × 110007607 · $279.990 | El paso de entrega solicitó un correo antes de ingresar la dirección. |

**Stock al domicilio, tarifa y fecha pendientes en las tres tiendas.** Se cerraron las sesiones sin ingresar identidad, reservar ni comprar. Los lectores posteriores a la identificación se probaron con documentos sintéticos locales. Queda pendiente validar la estructura y el resultado del resumen real en cada portal con un comprador autorizado o un convenio comercial.

## Privacidad y recuperación

El servidor local mantiene en memoria las pestañas y el resultado de las consultas. La calle y el número se procesan solo al pulsar una acción de dirección. No se guardan en el historial de HABITA, la propuesta, el PDF ni el chat. Los comercios procesan los datos que se les proporcionan según sus políticas. Evita ingresar información de pago en HABITA.

Una recarga en la pestaña del comprador recupera los carritos mediante un identificador aleatorio. La calle se borra. Cerrar las pestañas de las tiendas o detener HABITA puede perder la sesión de invitado. Para rehacer los carritos, cierra la ventana de invitado y vuelve a la pestaña del comprador. Si falla la lectura de una tienda, revisa el carrito en su sitio y comprueba lo que alcanzó a agregarse.

## Pruebas reproducibles

`pnpm carritos` prepara la propuesta Natural para Ñuñoa y compara los tres carros en un navegador sin interfaz. `pnpm carritos:ui` comprueba también el recorrido desde la vista doble, ventanas reales, móvil, recarga, privacidad y vuelta a la pieza. Ambas pruebas agregan productos en sesiones anónimas que después cierran. No envían domicilios ni inician un pago. `pnpm pedidos` incluye una prueba local del formulario de despacho con navegación interceptada y datos ficticios. La prueba separada `pnpm despacho` consulta la ubicación pública de la Municipalidad de Ñuñoa y prueba los cuatro modelos en carritos de invitado de Mademsa y Electrolux. `pnpm carritos:direccion` pasa por la interfaz de HABITA y comprueba la desvinculación final de la dirección en ambas tiendas. Consulta las [demás pruebas](ensayo.md).


`pnpm tiendas:local` prueba el flujo de IKEA y Rosen sin red. `pnpm test` incluye los contratos de los tres lectores. Para probar voluntariamente una sola tienda real hasta el requisito de identificación usa `pnpm tiendas Rosen` o `pnpm tiendas Sodimac`. Solo si autorizas la dirección pública y aceptas la política de IKEA para esa sesión, ejecuta `IKEA_PRIVACY_ACCEPTED=1 pnpm tiendas` para los tres comercios. El ensayo se detiene si los artículos o subtotales difieren del catálogo.
