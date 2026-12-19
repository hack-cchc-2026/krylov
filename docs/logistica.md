# Comprobar entregas y resolver atrasos

En **Preferencias** fija la comuna, la entrega de llaves y la fecha objetivo. Crea la propuesta y abre **Pedidos → Verificar stock y despacho → Por producto**. Elige una pieza o todo el departamento. Puedes comprobar el despacho antes de abrir carritos.

## Domicilio sin identificación

En **Pedidos → Buscar alternativas en 12 tiendas** puedes filtrar la [selección ampliada](catalogo.md) y comparar entregas por modelo, incluso del mismo vendedor.

En **Domicilio**, separa las tiendas de tu propuesta, las alternativas y los complementos. Elige qué portales pueden recibir la ubicación. [Cómo cotizar, comercios y resultados por SKU](tiendas-chile.md).

## Verificar sin cuenta

En **Por tienda**, pulsa **Verificar sin cuenta**. La vía pública utiliza sesiones temporales independientes de Chromium. No introduce el domicilio ni abre el paso de pago. Los resultados públicos duran hasta cinco minutos. Si la página agota el tiempo de espera, solo se reintenta ese carrito en una sesión nueva. Una falla deja pendiente la tienda afectada. **Buscar alternativas** abre una nueva consulta por comuna y conserva tu selección hasta que decidas cambiarla.

El 16 de diciembre de 2026 se comprobó la propuesta Natural en Ñuñoa con plazo hasta el 18 de diciembre. Estos importes son un registro de la prueba y pueden cambiar.

| Tienda | Carrito de invitado | Alcance del despacho |
| --- | --- | --- |
| [IKEA Chile](https://www.ikea.com/cl/es/customer-service/services/delivery/) | 6 unidades · $849.940 | 9 bultos. Referencia regional desde $7.000 y mínimo de un día hábil. Sin fecha comprometida. |
| [Rosen](https://www.rosen.cl/cama-europea-classique-2-plazas-150-x-200-cm.html) | 1 unidad · $449.990 | Calendario comunal de la cama 16015895 para el 28 de diciembre por $19.990. Las dos alternativas consultadas también mostraron una fecha fuera de plazo. |
| [Sodimac](https://www.sodimac.cl/sodimac-cl/content/precios-por-zona) | 6 unidades · $969.940 | Cinco fichas mostraron señales contradictorias de despacho. Sin cobertura confirmada. |

Se cotejaron 13 unidades por $2.269.870 en productos. No se agregó envío. En una segunda prueba desde una instalación limpia coincidieron las cantidades, los subtotales y las fechas de Rosen. Faltó la referencia regional de IKEA y se omitió del resultado. En pruebas de invitado independientes, IKEA y Rosen pidieron identificar al comprador después de escribir el domicilio municipal. Sodimac solicitó el correo antes de aceptar la calle. Ninguno entregó una cotización completa para ese punto.

Cuando se configura un [servicio autorizado](canal.md), el formulario permite compartir un único domicilio con las tiendas marcadas. Las demás reciben como máximo la comuna. Si falta un grupo, una cantidad, una fecha en plazo o hay cambios de precio, el total con despacho se omite. Una cotización no reserva inventario.

## Qué consultar

- Para consultar la **comuna**, pulsa **Verificar y buscar alternativas** para volver a leer las fichas y consultar los calendarios disponibles. Si tu pregunta es sobre una pieza, también puedes escribir «Si la cama no llega a tiempo, busca otra» en [Conversar](agente.md).
- Para consultar el **domicilio**, pulsa **Cotizar línea blanca a domicilio**. Ingresa calle y número y elige **Ubicar en el mapa**. Si no hay una coincidencia única, pega las coordenadas en orden latitud, longitud o usa tu ubicación. Revisa el acceso, confirma el punto, autoriza las tiendas y pulsa **Consultar stock, costo y fecha**. La dirección queda fuera de la propuesta, el chat y el PDF. Consulta la [cobertura del mapa](../checkout/geocode.md).
- Para cotizar el **carrito completo** en tiendas que requieren identificación o selección manual, continúa en [Despacho a tu dirección](carritos.md#despacho-a-tu-dirección). Tras leer una cotización del comercio, HABITA puede volver a revisar las alternativas.

| Fuente | Alcance |
| --- | --- |
| Ficha web | Precio y venta en línea. Cuando hay un límite publicado, se compara con la cantidad requerida. |
| Calendario comunal | Rosen y Sodimac, según el producto y la respuesta de la tienda. El directorio de Mademsa, Electrolux y Fensa dispone de códigos para 341 comunas. Una fecha comunal es orientativa. |
| Domicilio | [Los comercios con consulta de invitado](../checkout/direct.js) reciben calle, número, comuna, coordenadas y código de zona en un [carrito anónimo de VTEX](https://developers.vtex.com/docs/guides/add-shipping-address-and-delivery-option-to-the-cart). Se cotejan el domicilio devuelto, cantidades, precio, disponibilidad de todas las líneas, modalidades, fechas y total con despacho. Se solicita retirar la dirección después de cotizar. |
| Resumen de despacho | [IKEA, Rosen y Sodimac](carritos.md#despacho-a-tu-dirección) solicitan identificación. HABITA separa el subtotal comprobado en el carro de la entrega por domicilio. El lector posterior a la identificación está probado con documentos locales y falta validarlo en los portales con un comprador identificado. |
| Canal comercial | Los [conectores autorizados](canal.md) requieren acceso de la tienda para verificar cantidad, precio, tarifa y fecha por dirección. Esta instalación carece de esas credenciales. |

Si el punto recibe una negativa, prevalece sobre la referencia comunal. Una respuesta contradictoria, vencida o ausente deja la entrega pendiente. Las tarifas por pieza corresponden a la cantidad solicitada y pueden cambiar al consolidar el carrito. El tope de la propuesta cubre los productos. El despacho y el armado se revisan aparte.

## Cómo se elige el reemplazo

El [motor](../checkout/logistics.js) busca una fecha entre las llaves y el plazo, ambos incluidos. Ante un atraso, falta de stock o problema de cobertura, revisa alternativas del catálogo que quepan y respeten el presupuesto y las piezas protegidas. Si falta una fecha, selecciona específicamente esa pieza para ampliar la búsqueda. Tienen preferencia las fechas compatibles con verificación de stock en destino, seguidas de las demás fechas por domicilio y las comunales. También se considera la prioridad de la propuesta.

Revisa medidas, precio y fuente de la fecha. Usa **Comparar en 3D** y luego **Aceptar cambio** si te sirve. Volver a editar una selección preparada exige preparar los pedidos otra vez. Las consultas son puntuales y vencen como máximo en 15 minutos. Las lecturas comunales idénticas se comparten durante un máximo de cinco minutos y conservan su hora original. La comparación muestra el ahorro en productos. Comprueba por separado las tarifas de envío. Repite la comprobación después de cambiar productos, destino o fechas. No se reserva mercadería.

## Prueba en Ñuñoa del 15 de diciembre de 2026

Con llaves el 15 y plazo el 21 de diciembre, el calendario comunal de Rosen mostró las siguientes opciones. Son lecturas de esa sesión y pueden cambiar.

| Cama | Medidas | Precio | Despacho comunal |
| --- | --- | ---: | --- |
| [Classique+](https://www.rosen.cl/cama-europea-classique-2-plazas-150-x-200-cm.html) | 150 × 200 cm | $449.990 | 26 de diciembre por $19.990 |
| [Pratta](https://www.rosen.cl/cama-europea-pratta-base-wave-2-plazas-150-x-190-cm.html) | 150 × 190 cm | $219.990 | 19 de diciembre por $19.990 |

En la lectura de las 15:59, la Pratta adelantaba la entrega comunal siete días y reducía el subtotal en $230.000. Era 10 cm más corta. La entrega a la puerta seguía por confirmar.

Al repetir la consulta a las 16:06, los tres modelos de la propuesta figuraban para el 26. Se verificó el calendario de la tienda a las 16:09. **Ninguno cumplía el plazo del 21.** Si no hay sustituto a tiempo, el agente conserva la cama y el plazo. Cuando hay fechas comunales tardías, el comprador puede probar un plazo distinto en el borrador antes de crear o modificar la propuesta. Se prefiere la primera fecha y, en caso de empate, el menor costo con despacho. El cambio solo se prueba para esa pieza. Revisa el resto en Pedidos.

## Dos tiendas en un mismo día

Elige un refrigerador Altus 242 L de Mademsa y una lavadora Electrolux 14 kg. En **Cotizar línea blanca a domicilio** usa la dirección pública de la [Municipalidad de Ñuñoa](https://www.nunoa.cl/direcciones-y-coorporaciones/administracion-municipal/), Av. Irarrázaval 3550. Confirma el punto y elige ambas tiendas. La consulta revisa dos modelos por categoría cuando caben, respetan el presupuesto y el comprador autoriza ambas tiendas. La primera fecha común incluye solo los modelos de la propuesta con disponibilidad para el domicilio. Cada tienda define el horario y tarifa por zona.

| Consulta del 15 de diciembre de 2026, 21:47 en Santiago | Producto | Despacho el 16 | Total el 16 |
| --- | ---: | ---: | ---: |
| Mademsa Altus 242 L | $259.990 | $7.950 | $267.940 |
| Electrolux 14 kg | $349.990 | $6.490 | $356.480 |
| Línea blanca | $609.980 | $14.440 | $624.420 |

En **Comparar en 3D**, la ficha conserva la fecha y el importe con despacho mientras la lectura siga vigente. Para dos modelos verificados el mismo día, muestra la diferencia con envío. En este caso el refrigerador de 291 L costaba $40.000 más en productos, pero el envío el 16 bajaba a $1.441. El cambio costaba $33.491 en total.

El día 17 costaba $623.925 en conjunto. En los carros de invitado las modalidades preseleccionadas dieron el 17 por $6.955 en Mademsa y el 16 por $6.490 en Electrolux. **Hay que elegir las modalidades compatibles en cada tienda para recibir ambos productos el mismo día.** La consulta no reserva stock, franja ni precio. Confirma accesos, medidas y conexiones antes de comprar.

En la prueba anterior, la consulta de Mademsa con solo coordenadas fallaba. Para que la consulta actual valide el destino se requiere también la zona del selector oficial y el domicilio completo. En IKEA Chile, Rosen y Sodimac sigue pendiente la confirmación por dirección exacta. Consulta los [comandos de prueba](ensayo.md).
