# Buscar alternativas para un departamento

En **Conversar**, prueba «Busca un refrigerador negro de hasta 60 cm de ancho, 65 cm de fondo y 180 cm de alto por $350.000». El agente revisa las fichas públicas. Puedes afinar el pedido con «Solo en Mademsa» o «Ahora más barato». El chat usa reglas locales para esta búsqueda. No necesita un modelo remoto ni recibe el domicilio desde el formulario.

Desde **Pedidos → Buscar alternativas en 12 tiendas**, elige categoría y tienda. En **Estilo, medidas y precio** puedes aplicar un estilo concreto, buscar un acabado o modelo, limitar las dimensiones, indicar un monto con envío y elegir una fecha dentro del plazo de la propuesta. Hay tres prioridades, afinidad con el estilo, menor costo con envío y primera entrega.

1. El catálogo filtra por categoría, estilo, medidas y precio de referencia. La disponibilidad y la tarifa pueden cambiar. Para las piezas del visor prueba cada sustitución contra el resto de la propuesta y los espacios del plano. Si no hay trazado usa Olivo 604, también para las medidas.
2. Elige hasta seis modelos visibles por consulta. Antes de verificar, confirma el punto en el mapa y revisa las tiendas que recibirán la dirección. Pasar de página o cambiar un filtro limpia la selección. La comparación abarca los modelos marcados.
3. HABITA consulta cada producto y cantidad en un carrito de invitado independiente. Solo recomienda ofertas vigentes con precio coincidente, cantidad suficiente, dirección cotejada, costo explícito y fecha entre las llaves y el límite elegido. Puedes comparar en 3D antes de aceptar. La consulta vence en 15 minutos como máximo.
4. El monto por modelo incluye la cantidad necesaria y su despacho. El presupuesto general cubre los productos. Los costos conjuntos de varias piezas en una tienda requieren confirmación en ese carrito. La compra y cualquier identificación final se completan en cada tienda.

## Inventario de modelos 3D

El índice local agrupa **138 modelos en 13 categorías**. Hay 53 referencias base, tres tallas para planos propios y 82 alternativas que se incorporan al probarlas. Los 182 complementos sin representación 3D quedan fuera del inventario. Las 274 fichas de los 12 portales se superponen con estos conjuntos. Los conteos corresponden a códigos de producto con una representación en HABITA. Algunas referencias comparten geometría y cambian de tamaño o acabado.

Ejecuta `pnpm catalogo:inventario` y abre `evidence/recintos/inventario.html`. Puedes buscar por categoría, comercio, nombre o código. El informe incluye las miniaturas y medidas en centímetros y funciona sin conexión. Los enlaces de cada producto abren la tienda y requieren internet.

Las [tres tallas adicionales](../market/sizes.json) son dos camas de 90 y 105 cm de ancho y una mesa de 180 × 90 cm. Se conserva el catálogo del piloto Olivo. Los precios de las fichas son referencias sujetas a verificación al preparar el pedido. Las tallas sintéticas solo existen en las pruebas y quedan fuera del visor y de los pedidos.

## Cobertura al 16 de diciembre de 2026

| Portal | Referencias | Nuevas |
| --- | ---: | ---: |
| MK | 47 | 46 |
| Dimarsa | 44 | 43 |
| Midea | 34 | 33 |
| Mimbral | 24 | 23 |
| Electrolux | 22 | 20 |
| Mademsa | 19 | 17 |
| Ferretería Jaramillo | 16 | 15 |
| Chilemat | 15 | 14 |
| Fensa | 15 | 14 |
| Casa Royal | 13 | 12 |
| Construplaza | 13 | 12 |
| Punto Maestro | 12 | 11 |
| **Total** | **274** | **260** |

Los 274 registros se componen de los [14 anteriores](tiendas-chile.md) y [260 fichas adicionales](../market/expanded.json) con enlace y procedencia de medidas. Los códigos identifican productos de una selección curada. Ferretería Jaramillo también vende en Chilemat. Los portales no acreditan inventarios independientes. IKEA Chile, Rosen Chile y Sodimac aportan otras 43 referencias fuera de este circuito sin cuenta.

Hay 82 modelos 3D adicionales y 178 complementos nuevos. Para revisar una pieza, abre la ficha del comercio. Las geometrías y acabados de los 135 modelos disponibles en esa fecha son representaciones aproximadas. Algunos productos se muestran cerrados. Las zonas de apertura, ventilación, acceso al edificio, conexiones y montaje requieren revisión. Entre los complementos, «–» indica una dimensión sin publicar. Un modelo sin fondo declarado queda fuera de una búsqueda que exige fondo máximo. Los complementos no alteran la planta ni el subtotal de los pedidos.

## Consulta pública en Ñuñoa

El 16 de diciembre se probaron 40 referencias nuevas en Av. Irarrázaval 3550. Se recibieron costo y fecha para 36, tres por portal. Otras cuatro estaban disponibles en línea y carecían de cobertura para ese domicilio. Cada tienda puede usar una tarifa zonal. Las consultas no reservan stock ni franjas de entrega.

La [ficha del Midea de 262 L](https://www.mideastore.cl/refrigerador-bottom-freezer-frio-directo-light-silver-262-lts/p) y la [del Mademsa de 173 L](https://www.tiendamademsa.cl/refrigerador-mademsa-173l-frio-directo-bottom-freezer-negro-puerta-reversible---med165b-/p) identifican los productos de la prueba de despacho. Los importes históricos de $260.980 y $217.933 incluyen $10.990 y $7.943 de envío, respectivamente. La diferencia de capacidad forma parte de la decisión. Las fechas son estimaciones de los calendarios consultados.

## Pruebas reproducibles

- `pnpm test` valida las restricciones del agente y del cotizador sin contactar tiendas.
- `pnpm catalogo:ofertas` contrasta los 274 precios, vendedores y cantidades con sus fichas públicas e informa las diferencias en `evidence/catalogo/ofertas.json`.
- `pnpm catalogo:domicilio` consulta en carritos de invitado la dirección municipal de Ñuñoa, con hasta cinco intentos por portal. Genera `evidence/catalogo/despachos.json`.
- `pnpm catalogo:agente` usa Chrome y la dirección municipal para recorrer el enlace directo al chat, filtros, despacho, comparación 3D y aceptación en una sesión temporal.
- `pnpm catalogo:carritos` llena tres carritos de invitado con varios productos sin dirección, identificación ni pago. Se detiene antes de comprar.

Los ensayos en línea dependen de la oferta y los plazos del momento. Las lecturas siguen la [búsqueda de VTEX](https://developers.vtex.com/docs/api-reference/search-api) y su [flujo de envío](https://developers.vtex.com/docs/guides/add-shipping-address-and-delivery-option-to-the-cart).
