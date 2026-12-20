# Ficha de producto por enlace

A partir del enlace de un producto de una tienda chilena obtiene las **medidas declaradas** y las **fotos que muestran cómo se ve el producto**, y elige automáticamente la mejor foto para el 3D. Está integrado en la visita como la vía **Pegar enlace** de **Agregar un mueble** ([guía](../../docs/mueble-por-foto.md)). También funciona como página aislada para revisar fichas. No se conecta con la cotización.

## Uso

```sh
pnpm enlace                                   # página aislada, http://127.0.0.1:4180
node tests/listing-live.js [url…]             # ensayo con fichas reales, requiere internet
node features/listing/select.test.mjs <url…>  # ranking de la foto elegida por ficha, requiere internet
node --test tests/listing-*.test.js
pnpm test:enlace                              # recorrido en la visita, con tienda simulada y Chromium
```

Pega el enlace y pulsa **Leer ficha**. La página muestra ancho, fondo y alto. Junto a cada cota aparecen su origen, su certeza y la frase de la ficha de la que salió. La sección **Imagen para el modelo 3D** muestra la foto que se enviaría a generar, el valor de cada criterio de aislamiento y el ranking de las fotos útiles. Debajo están las fotos útiles, con la elegida primero. Las imágenes descartadas quedan plegadas con su motivo. Las vistas previas se sirven desde el propio servidor durante 15 minutos. El navegador nunca contacta a la tienda.

## Fuentes

| Tienda | Lectura | Estado al 19-12-2026 |
| --- | --- | --- |
| Tiendas VTEX de `market/shops.js` (Mimbral, Dimarsa, MK, Midea, Punto Maestro…) | API pública de búsqueda de catálogo | Funciona. Las medidas suelen estar en la descripción. Midea, Punto Maestro y Ferretería Jaramillo no las publican. |
| Sodimac | `__NEXT_DATA__`: especificaciones y fotos de la variante | Funciona |
| IKEA Chile | JSON-LD `width`, `depth` y `height` | Funciona. IKEA puede llamar fondo al lado largo de una mesa, de modo que ancho y fondo quedan intercambiados. |
| Rosen | JSON-LD, galería Magento y texto visible | Funciona |
| Falabella | Mismo formato que Sodimac | La ficha responde 403 a lecturas automáticas |
| Mercado Libre | API oficial con `MERCADOLIBRE_ACCESS_TOKEN` | Sin token no se lee: el HTML exige verificación de cuenta. No se probó con un token real. |
| Lider | `__NEXT_DATA__` de la plataforma Walmart: especificaciones (medidas en inglés, `L x W x H`) y todas las fotos | Funciona con una ficha probada. El JSON-LD solo trae una foto y ninguna medida. |
| Paris, Ripley, Easy | JSON-LD genérico | Están permitidas pero no se probaron con fichas reales |

No se intenta sortear verificaciones antibots. Si una tienda rechaza la lectura, la página lo indica y las medidas se copian a mano.

## En la visita

`features/items/http.js` despacha a `http.js`:

- `POST /api/visits/<id>/items/listing {url}` devuelve la ficha.
- `GET /api/visits/<id>/items/listing/image/<uuid>` sirve sus vistas previas.

Exige la misma sesión de equipo que la foto. La caché (`cache.js`) dura 15 minutos y admite dos lecturas simultáneas. La comparten la visita y `serve.js`.

Al generar, la imagen elegida y las medidas van a `/generate` de `features/photo`. El modelo recibe las medidas como indicación y luego se escala por eje (`fitDimensions`). La propuesta guarda `source: {store, url, dimensions}` como referencia. `features/photo/validation.js` exige que el enlace sea de una tienda de la lista.

## Foto elegida automáticamente

`select.mjs` puntúa cada foto útil con un cálculo por píxel sobre una miniatura de 256 px, sin modelos ni servicios externos:

| Criterio | Peso | Mide |
| --- | --- | --- |
| W | 0,30 | Borde blanco |
| U | 0,20 | Borde uniforme, del color mediano del borde |
| D | 0,25 | Un solo objeto: el mayor concentra el primer plano |
| T | 0,15 | El objeto no toca los lados del encuadre |
| A | 0,10 | El objeto ocupa entre el 10 % y el 60 % del encuadre |

- Solo compiten las fotos útiles, porque un plano de líneas sobre blanco también parece aislado.
- Si las dos mejores difieren en menos de 0,05, gana la de mayor resolución original.
- La elegida va primero en `images.useful` y se informa en `images.best`. El servidor registra el ranking.
- `selectBest(urls, {tieBreaker})` descarga por la misma lista cerrada que el lector.
- `tieBreaker` es un gancho sin conectar. Ahí se podría enchufar el detector YOLO de `features/photo/focus.mjs` sin que el lector lo importe.

Prueba del 19-12-2026 con `select.test.mjs`:

| Ficha | Foto elegida | Tiempo |
| --- | --- | --- |
| Mimbral, mesa de centro Almendra | Mesa de estudio sobre blanco | 1,3 s |
| Dimarsa, sofá Oslo | Sofá de estudio, con el reclinable abierto | 1,0 s |
| Sodimac, mesa de TV Rubí | Foto de estudio, en empate con otras dos vistas | 1,3 s |
| IKEA, sofá KIVIK | Sofá de estudio sobre gris claro | 1,7 s |
| Rosen, cama Classique | Cama de estudio sobre blanco | 0,5 s |

Una foto de estudio con el mueble en una pose poco útil para el 3D, como un reclinable abierto, puede ganar porque está igual de aislada. Para estos casos sirve el gancho de desempate.

## Medidas

1. Primero las reglas, en `dimensions.js`, se aplican a las especificaciones estructuradas, luego a la descripción y por último al texto visible de la página. Reconocen alto/altura, ancho, fondo/profundidad y largo en mm, cm, m o pulgadas. También leen listas como `120 x 60 x 75 cm` respetando el orden que declare la etiqueta, por ejemplo "Ancho/Largo x Alto x Profundidad".
   - Una lista sin orden declarado solo se acepta en la descripción, con certeza baja.
   - El largo pasa a ser el fondo cuando ya hay ancho.
   - El diámetro de una pieza redonda se usa como ancho y fondo.
   - Las cotas que siguen a un título de sección "Embalaje" o "Paquete" se ignoran hasta el siguiente título de medidas, porque son de la caja (IKEA las publica así).
   - Se descartan las medidas de embalaje, asiento, cajón, respaldo, versión extendida y similares, además de los bloques JSON o HTML internos de la plataforma.
2. Con `OPENAI_API_KEY`, un modelo completa solo las cotas que falten. Debe citar literalmente la frase de la ficha. Si la cita no está o los valores salen de 1–500 cm, se descarta.
3. Si aún faltan cotas y la galería trae un plano, se usan las medidas que el modelo de visión lea en él, con certeza baja.

Son medidas **declaradas por el vendedor**, sin verificar. Pueden corresponder a otra variante o a una configuración distinta del mueble.

## Fotos útiles

Se descargan hasta 12 imágenes de la galería del producto. Se descartan las que miden menos de 400 px de lado y las imágenes de reemplazo.

- **Con `OPENAI_API_KEY`**: una sola consulta de visión clasifica cada imagen en producto aislado, ambientada, plano, infografía, detalle u otra. Se conservan el producto aislado y la ambientada donde el producto se ve completo.
- **Sin clave**: una heurística con `sharp` estima la clasificación a partir del borde blanco, la tinta, los contornos y las familias de color. Se calibró con unas 45 imágenes de Mimbral, Dimarsa, Sodimac, Rosen, IKEA, Punto Maestro y Midea. Un plano exige trazos finos: casi toda su tinta toca el blanco, a diferencia de un mueble blanco fotografiado sobre blanco. Una foto rectangular con margen blanco se clasifica por su contenido. Un producto de estudio con encuadre ajustado se reconoce porque el perímetro exterior sigue siendo blanco y el objeto no llena su rectángulo; un recorte sale del encuadre por tramos largos. Reconoce fotos de estudio, ambientes, planos de líneas, muestras de color, texturas, códigos QR y recortes. **Falla en infografías que mezclan foto y texto**, como las de Midea, y en acercamientos con mucho detalle que llenan el encuadre (BORGEBY, MALM): pasan como ambientadas. La página indica qué método se usó.

## Variables

| Variable | Uso |
| --- | --- |
| `PORT` | Puerto del servidor, 4180 por defecto |
| `OPENAI_API_KEY` | Respaldo de medidas y clasificación de fotos. Envía a OpenAI el texto público de la ficha y miniaturas de sus imágenes. |
| `HABITA_LISTING_MODEL` | Modelo de OpenAI, `gpt-5.4-mini` por defecto, como el agente |
| `MERCADOLIBRE_ACCESS_TOKEN` | Token de la API oficial de Mercado Libre |

## Pendiente

- Probar la clasificación con el modelo de visión y la API de Mercado Libre con credenciales reales.
- Confirmar las tiendas permitidas que aún no se probaron.
- Llevar el producto enlazado a la cotización. Requiere la autorización previa del comprador y no está decidido.
- Conectar el desempate por detección con `features/photo/focus.mjs` y medir si mejora la elección.
- Penalizar poses poco representativas, como reclinables abiertos o puertas desplegadas.
