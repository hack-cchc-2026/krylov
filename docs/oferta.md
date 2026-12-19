# Cómo se prepara una compra en Chile

La propuesta de Olivo 604 parte de 13 unidades, incluidas dos sillas de comedor, dos veladores y un televisor separado del rack. Con escritorio y silla de trabajo son 15. El subtotal de cada línea es el precio unitario multiplicado por la cantidad. La propuesta separa los pedidos por vendedor. Al abrir los carritos se agrupan por portal. Dos comercios que venden en Sodimac pueden compartir carrito y tener condiciones de despacho distintas.

## Fuentes y vigencia

La [selección inicial](../market/catalog.js) reúne 53 referencias. El [buscador](catalogo.md) añade 82 piezas para el visor y separa 182 complementos cotizables. Cada registro enlaza la ficha del producto en Chile. Las dimensiones, la terminación y la afinidad de estilo se revisan al incorporar la referencia. La consulta web actualiza el precio y la disponibilidad. El catálogo cubre una selección acotada de tiendas y productos.

- **Al abrir una propuesta sin preparar**, el navegador solicita una actualización si encuentra fichas pendientes o lecturas de hace más de una hora. **Actualizar** permite repetir la consulta. El cambio de día en Santiago o el fin de la vigencia del precio obliga a verificarlo de nuevo.
- **Al preparar los pedidos**, el [servidor](../market/store.js) consulta otra vez cada referencia seleccionada. El [lector](../market/feeds.js) exige código de producto, vendedor, precio en CLP y estado de venta web. Para Sodimac contrasta además la variante, el precio general sin tarjeta y, si se publica, el límite de unidades.
- Si cambia el precio, incluso a favor del comprador, hay que revisar el subtotal. Si falla una consulta, se conserva el último valor como referencia y se bloquea la preparación hasta poder verificarlo o cambiar de producto. Una referencia agotada sigue agotada ante una falla de red.
- La consulta utiliza las direcciones del catálogo. Las tiendas reciben una solicitud de lectura de la ficha, sin el presupuesto, la dirección del cliente ni el identificador de sesión. Las fotos de producto se solicitan desde el navegador al sitio de origen.

## Qué significa cercanía

El [directorio](../market/locality.js) reúne referencias para 63 comunas en las 16 regiones. Se consultaron las [opciones de retiro de IKEA](https://www.ikea.com/cl/es/customer-service/services/delivery/), el [anexo de sucursales de Sodimac](https://www.sodimac.cl/static/bases/csh/bases-construyendo-suenos-hogar-2026.pdf#page=7) y el [directorio de Rosen](https://www.rosen.cl/soportes-auditoria). Cada grupo incluye un enlace para revisar la referencia.

Puedes buscar cualquiera de las 346 comunas. Se priorizan tiendas en la comuna, luego puntos de retiro locales y después la referencia más cercana del directorio de cada cadena. Para comparar comunas usamos la distancia en línea recta entre [sedes municipales de SUBDERE](../market/communes.md). Si faltan coordenadas o la referencia supera los 50 km, se indica que hay que consultar cobertura. Elegimos ese radio para descartar sugerencias lejanas. No es una zona oficial de reparto.

Los [comercios de despacho directo](tiendas-chile.md) figuran como tiendas en línea. Los vendedores externos se consideran por separado, sin atribuirles sucursales del portal. La distancia entre municipios no estima una ruta, tiempo, tarifa ni capacidad para recibir bultos. Antes de comprar, confirma cobertura y stock por dirección y producto.

## Qué puede cambiar el comprador

En **Planta** e **Interior 3D** puedes alternar **Sin muebles** y **Amoblado** desde el mismo encuadre. Compara los [ocho estilos](estilos.md) o [conversa con el agente](agente.md) sobre acabados, sustitutos y presupuesto. El chat modifica un borrador. Para guardarlo pulsa **Crear propuesta** o **Aplicar cambios**.

**Estilo y cercanía** prioriza los acabados compatibles con la paleta elegida. **Cercanía y estilo** da más peso a la presencia local. **Menor precio** prioriza el valor unitario. Las tres opciones prefieren ofertas con venta web verificada. Cambiar estilo, comuna o prioridad vuelve a elegir las piezas sin protección.

El [cotizador](../market/quote.js) comprueba el presupuesto de productos y las [huellas en planta](../engine/space.js). También compara ancho y fondo del televisor con el rack y comprueba la carga cuando está publicada. En unidades con plano, la [distribución](../market/layout.js) reserva espacios según la categoría, los muros y los posibles pasos de puerta. Las variantes se prueban en esas posiciones, incluido el reemplazo por atraso. Es una aproximación conservadora y puede descartar una solución que sí cabría con otra disposición. Hay que validar medidas en obra, accesos, ascensor, holguras de los artefactos y conexiones antes de instalar. Las lámparas, la ropa de cama y la decoración de la escena son referenciales.

En **Pedidos → Verificar stock y despacho → Por producto** puedes [buscar reemplazos por fecha](logistica.md) y comparar la fuente, las medidas y el precio. Si una tienda descarta el despacho, usa **Excluir** en la propuesta de esa comuna. La exclusión se puede revertir y deja intacto el inventario del comercio. Ante un faltante o un exceso de presupuesto, el cotizador busca la menor cantidad de cambios posibles con ofertas verificadas y respeta las piezas protegidas. Revisa los cambios antes de aplicarlos. Si no hay solución, puedes liberar una pieza o ajustar el presupuesto.

## Del pedido preparado a la tienda

**Preparar pedidos** guarda localmente una lista por vendedor con precios y hora de consulta. **Copiar solicitud** copia al portapapeles los productos de un vendedor, su subtotal, la comuna y la fecha objetivo. El interesado decide si la envía.

Al [abrir los carritos](carritos.md), HABITA visita cada portal en una sesión de navegador aparte, intenta agregar las referencias pendientes de compra y comprueba las cantidades y el subtotal que muestra la tienda. Revisa las diferencias de precio y los avisos de cantidad. Un producto publicado puede estar agotado en destino. Incluso si entra en el carrito, la tienda puede rechazar el despacho.

| Dato | Qué permite comprobar |
| --- | --- |
| Ficha y precio web | Referencia, vendedor, precio y estado de venta en línea al consultar. |
| Carrito | Cantidades que aceptó el portal y subtotal de productos en ese momento. |
| Comuna | Opciones orientativas cuando la tienda publica fecha y tarifa. Una contradicción entre la ficha y el despacho requiere revisión. |
| Domicilio | Fecha y costo para la dirección si la tienda muestra una opción inequívoca o responde un canal autorizado. |

En **Despacho a tu dirección** ingresa calle y número. Si usas la tienda, abre el paso de despacho, selecciona la dirección allí y pulsa **Leer despacho**. En [Domicilio](tiendas-chile.md) puedes cotizar sin identificarte antes de preparar los pedidos. Cada carrito requiere un permiso aparte para conservar la dirección. La opción **Cotizar dirección** aparece cuando el comercio tiene configurado un [canal autorizado](canal.md). Si la respuesta falta, es ambigua o está vencida, pide una nueva cotización. La fecha objetivo y la cercanía de la tienda no determinan el costo ni la fecha de reparto.

El total **Con despacho** requiere todas las tarifas vigentes y subtotales de productos coherentes con los carritos. Si el comercio cambia un precio, revisa el nuevo valor. El armado queda aparte.

## Qué queda registrado

En **Agregar costos de la tienda** puedes registrar en CLP los importes que cotizó cada vendedor para despacho y armado. Usa cero solo si el servicio es gratis o no corresponde. Si el portal consolida un cargo, ingrésalo una sola vez. El tope inicial corresponde a productos. El total con servicios aparece cuando están todos los costos y se distingue en el PDF.

Los carritos y la dirección quedan fuera de la propuesta compartida y del PDF. Antes de registrar una compra puedes **Volver a editar**. Esto descarta los costos asociados a la selección anterior. Al guardar el primer número de pedido, la selección queda fija. El usuario ingresa el número y consulta el seguimiento en la tienda. La compra, la reserva de mercadería, el pago y la coordinación de entrega e instalación corresponden al comercio y al comprador.

## Mantener el catálogo

Revisa las fichas en [living](../market/living.json), [muebles](../market/furniture.json), [electrodomésticos](../market/electronics.json), [Mademsa y Electrolux](../market/direct.json) y [alternativas](../market/extra.json), la variante en [objetos 3D](../public/objects.js) y el directorio de tiendas. Para validar cambios usa una sesión nueva y sigue las [pruebas de ofertas y pedidos](ensayo.md). Los portales pueden cambiar los precios, retirar una ficha o modificar su formato de publicación.
