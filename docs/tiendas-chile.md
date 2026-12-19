# Despacho por domicilio sin identificar al comprador

En una propuesta configurada, abre **Pedidos → Verificar stock y despacho → Domicilio**. También puedes entrar con `?s=CODIGO&vista=domicilio`.

1. Escribe la calle y el número. Busca el punto en el mapa local o pega las coordenadas del acceso. En Ñuñoa puedes elegir **Usar dirección pública de prueba**.
2. Confirma la ubicación y marca las tiendas que pueden recibirla. Cada comercio recibe únicamente la consulta de su artículo. Puedes marcar los de tu propuesta en conjunto.
3. Pulsa **Cotizar** para comparar cantidades, primera fecha dentro del intervalo solicitado y costo con envío. Una opción fuera del plazo queda señalada. Si llevas una alternativa al 3D, tu selección se conserva hasta que aceptes el cambio.

## Prueba con la sede municipal de Ñuñoa

El 16 de diciembre de 2026 se consultó Av. Irarrázaval 3550 con el punto público de [la municipalidad](https://www.nunoa.cl/direcciones-y-coorporaciones/administracion-municipal/). Objetivo de entrega del 16 al 18 de diciembre. Montos en CLP, sin armado. Las fichas enlazadas identifican los productos. El costo y la fecha son resultados de carritos anónimos consultados en ese momento, sujetos a cambios.

### Modelos nuevos que se pueden colocar en el departamento

| Portal | Cantidad, artículo y código | Productos | Envío | Primera fecha ofrecida |
| --- | --- | ---: | ---: | --- |
| [Midea](https://www.mideastore.cl/refrigerador-top-freezer-frio-directo-light-silver-204-lts/p) | 1 × Refrigerador Midea MDRT294FGE50 204 L · 65 | $219.990 | $10.990 | 18 dic |
| [Fensa](https://www.tiendafensa.cl/lavadora-secadora-fensa-perfect-care-8wd/p) | 1 × Lavasecadora Fensa Perfect Care 8WD 8 kg · 856900045 | $339.990 | $6.990 | 16 dic |
| [Construplaza](https://www.construplaza.cl/rt3019bl-velador-1-cajon-retro-blanco-velahog3019bl/p) | 2 × Velador Retro RT3019BL · 1248665524 | $47.654 | $5.990 | 17 dic |
| [Mimbral](https://www.mimbral.cl/mesa-de-centro-almendra-mc2226-tecnomobili/p) | 1 × Mesa de centro Tecnomobili MC2226 · 2009302 | $50.391 | $9.232 | 22 dic |
| [Dimarsa](https://www.dimarsa.cl/sofa-2-cuerpos-cic-oslo-cafe-1295530/p) | 1 × Sofá CIC Oslo 2 cuerpos, cerrado · 2994 | $799.990 | $168.990 | 28 dic |
| [Casa Royal](https://www.casaroyal.cl/smart-tv-led-32--google-tv-hd-bluetooth-mgg32hfk5-658082/p) | 1 × Smart TV Master-G 32” Google TV HD MGG32HFK5 · 658082 | $159.990 | $0 | 18 dic |

También se contrastaron los seis carros visibles de invitado en Chrome, incluida la cantidad de dos veladores y el despacho gratis del televisor vendido por Gasei CL. Las medidas del televisor con base se cotejaron por modelo en la [ficha de Ripley](https://simple.ripley.cl/smart-tv-master-g-led-wxga-32-mgg32hfk5-2000410660007p). El sofá mide 151 × 92 cm cerrado. El movimiento del mecanismo reclinable queda fuera de la verificación de encaje. Las geometrías del recorrido son referenciales.

Midea preseleccionó el 22 por $14.990 y ofreció el 18 por $10.990. El calendario de Fensa también ofreció el 18 por $6.990. La primera fecha común de la línea blanca sumó **$577.960** con envío. Las dos entregas tienen horarios independientes. El presupuesto de productos del departamento se mantiene separado.

### Complementos independientes

| Portal | Cantidad, artículo y código | Productos | Envío | Primera fecha ofrecida |
| --- | --- | ---: | ---: | --- |
| [MK](https://www.mk.cl/pck680095-espejos-klipen-na/p) | 1 × Espejo Klipen Lyle-N 60 × 90 cm con grifería Boston · 15548 | $105.980 | $7.021 | 18 dic |
| [Punto Maestro](https://www.puntomaestro.cl/silla-escritorio-ergovita-negro-domi-domi0005/p) | 1 × Silla de escritorio Ergovita · 1918671852 | $129.990 | $5.500 | 16 dic |
| [Ferretería Jaramillo](https://www.ferreteriajaramillo.cl/silla-plegable-47-61-85cm-northwest-northwest-6197-380210/p) | 2 × Silla plegable Northwest blanca · 6197 | $33.980 | $32.002 | 19 dic |
| [Chilemat](https://www.chilemat.com/set-terraza-mesa---2-sillas-plegables-rimax-wengue-37686/p) | 1 × Set de terraza Rimax con dos sillas · 38058 | $91.990 | $32.002 | 19 dic |

En esta prueba inicial se verificó un artículo por portal. El [buscador ampliado](catalogo.md) permite cotizar varios modelos de la misma tienda por separado. Los complementos se cotizan aparte, sin agregarlos al modelo ni a sus pedidos. Ferretería Jaramillo también vende el set de Chilemat. Los dos portales no acreditan existencias independientes. No se consolidan tarifas de artículos o comercios distintos, salvo la comparación explícita de los dos carritos de línea blanca de la propuesta.

## Verificación y límites

- [Mademsa y Electrolux](logistica.md) siguen disponibles. Con los diez portales nuevos hay doce fuentes de despacho por domicilio. IKEA, Rosen y Sodimac siguen con el [flujo de invitado y la referencia zonal](carritos.md) que distingue la identificación pendiente.
- Se descartó Dimak. Su [ayuda oficial](https://www.dimakonline.cl/preguntas-frecuentes) requiere registro del negocio para ver precios. Haber recibido un importe técnico de su carro público fue insuficiente para habilitarlo.
- Se usan la [búsqueda pública de productos](https://developers.vtex.com/docs/api-reference/search-api), las [líneas del carrito](https://developers.vtex.com/docs/guides/add-cart-items) y la [consulta de despacho de VTEX](https://developers.vtex.com/docs/guides/add-shipping-address-and-delivery-option-to-the-cart). Las pruebas no usaron credenciales de tienda, correo, RUT, teléfono, acuerdos comerciales ni una sesión del comprador. La compra final puede exigir registro. El alcance probado es una consulta de invitado, sin compromiso de continuidad de los portales.
- Antes de enviar un domicilio se verifica el origen de la ficha, código, vendedor, precio y cantidad en una sesión nueva. Con autorización se envían calle, número, comuna, región, código de zona y coordenadas. Se cotejan los datos devueltos y el vínculo entre dirección, disponibilidad, unidades, envío a domicilio y fecha de cada línea. La tienda puede calcular su tarifa por zona. La respuesta no certifica la existencia de la numeración, acceso al edificio, subida a un piso ni entrega dentro de la unidad.
- Las consultas temporales solicitan retirar el destino del carrito. Si no se recibe confirmación, HABITA lo advierte y omite la cotización. Esto no garantiza la eliminación de registros internos de la tienda. La propuesta, el chat y el PDF quedan sin datos de dirección. Conservar el destino en el carro abierto para comprar requiere una acción aparte.
- La vigencia local es de hasta 15 minutos. Se omiten direcciones ambiguas, ventanas vencidas, retiros en tienda y cobros sin respaldo. La tienda puede cambiar el precio, las existencias o las fechas. Ni el stock ni la franja se reservan.

## Repetir la prueba

Ejecuta `pnpm tiendas:domicilio` con internet y Chrome. Crea una sesión aislada y guarda resultados en `evidence/tiendas-chile/`. Ejecuta `node --test tests/direct.test.js tests/guest-shops.test.js` para los controles sin red. El [catálogo nuevo](../market/guest.json), la [lista de vendedores](../market/shops.js) y los [controles de despacho](../checkout/direct.js) viajan con el repositorio.
