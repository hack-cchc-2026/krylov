# Comprobación del punto de entrega

En **Ñuñoa**, el botón **Usar dirección pública de prueba** carga la [sede de la Municipalidad de Ñuñoa](https://www.nunoa.cl/direcciones-y-coorporaciones/administracion-municipal/) de Av. Irarrázaval 3550. La ubicación procede de [Municipios de SUBDERE](https://geoportal.cl/index.php/geoportal/catalog/35603/municipios), registro `OBJECTID 151` del [archivo de puntos](https://geoportal.cl/geoportal/catalog/download/6355033d-109f-3776-9178-bf608ea04a89). Se usa exclusivamente para consultar cobertura en ese punto de prueba.

Para el domicilio real, escribe calle y número y pulsa **Ubicar en el mapa**. Si hace falta corregir el punto, marca el acceso de entrega en tu mapa, copia los dos números en formato **latitud, longitud** y pégalos en HABITA. Si estás en el lugar, puedes elegir **Usar mi ubicación**. El navegador te puede pedir permiso y utilizar su proveedor de ubicación. El margen de precisión de la lectura se muestra cuando está disponible. Comprueba el punto y confirma su correspondencia con calle, número y comuna.

El formulario no solicita acceso al GPS al abrirse. Tampoco lee tu portapapeles, abre mapas externos, usa geocodificadores de terceros ni guarda el domicilio o las coordenadas. Cuando solicitas la cotización, el servidor local valida la comuna antes de consultar el canal de entrega. La coincidencia de un punto con un polígono comunal no acredita que esté en la calle y número escritos. Para esa asociación se necesita la confirmación del cliente. La cobertura, tarifa y fecha dependen del comercio.

## Índice local de calles y números

[© colaboradores de OpenStreetMap](https://www.openstreetmap.org/copyright). El archivo adaptado [santiago.json.br](santiago.json.br) se distribuye bajo [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Cubre Ñuñoa y sectores vecinos. Hay 32.925 claves de calle y número, 31.878 con una única posición en el índice, y 8.041 tramos de calles. [La búsqueda](streets.js) normaliza abreviaturas y acentos, filtra los puntos por comuna y solo devuelve una coincidencia única. La sede de Ñuñoa usa el punto de SUBDERE. Un edificio puede devolver su centro aproximado. El usuario debe revisar el acceso. Fuera del índice sigue disponible el ingreso manual en todo Chile.

Consultas públicas a Overpass del 16 de diciembre de 2026 a las 00:38 y 00:39 UTC. No incluyen datos de compradores.

```overpass
[out:json][timeout:35];nwr["addr:street"]["addr:housenumber"](-33.478,-70.64,-33.421,-70.55);out center;
```

```overpass
[out:json][timeout:35];way["highway"~"^(primary|secondary|tertiary|residential|unclassified|living_street|trunk|pedestrian)$"]["name"](-33.48,-70.642,-33.419,-70.548);out geom;
```

Descomprime con `brotliDecompressSync` de Node. En el JSON, `buildings` agrupa puntos o centros sin duplicados por calle normalizada y número en minúsculas. `streets` guarda el nombre, la jerarquía de la calle y la secuencia de puntos. Cada par contiene longitud y latitud en millonésimas de grado.

## Fuente de los límites

[geoBoundaries gbOpen para Chile, nivel ADM3](https://www.geoboundaries.org/api/current/gbOpen/CHL/ADM3/), `CHL-ADM3-31580391`, año representado 2020. Datos de **Biblioteca del Congreso Nacional de Chile (BCN) y OCHA ROLAC** distribuidos bajo [CC BY 3.0 IGO](https://creativecommons.org/licenses/by/3.0/igo/). [Ficha de origen](https://data.humdata.org/dataset/chile-administrative-level-0-country-1-region-region). Referencia de la plataforma de distribución [Runfola et al. (2020), geoBoundaries, PLOS ONE](https://doi.org/10.1371/journal.pone.0231866).

Se obtuvo el [GeoJSON simplificado](https://www.geoboundaries.org/data/snapshots/1c423398df24ddf6e730b116567d2181c9782778d0459c3f3b76ca2f9f12b6bc/gbOpen/CHL/ADM3/geoBoundaries-CHL-ADM3_simplified.geojson) el 15 de diciembre de 2026. El SHA-256 original es `20d6df279a4cf93cc8ef806b839197bda57a44de03adcd4367128f4eb8377f4c`. El archivo adaptado [boundaries.json.br](boundaries.json.br) tiene licencia CC BY 3.0 IGO. Conserva los polígonos, islas y huecos. Se normalizaron los nombres con el [directorio municipal](../market/communes.md), incluida La Calera. Dos geometrías se denominaban Tocopilla. Se asignó a Pozo Almonte la geometría `31580391B91621176177599`, que contiene su sede municipal, y a Tocopilla `31580391B23115834252062`.

La clave es la comuna y el valor es una colección de polígonos. Cada polígono empieza por su anillo exterior, seguido de los anillos interiores. Se redondearon los pares longitud y latitud a cinco decimales y se guardaron como diferencias enteras consecutivas en unidades de 0,00001 grados. El JSON se comprimió con Brotli. El control sucede en el equipo local, sin consultar servicios de mapas.

Los 345 puntos municipales de SUBDERE se encuentran dentro de sus polígonos en las pruebas. Los límites son aproximados, sobre todo cerca de bordes y costa. La capa omite Antártica. Allí solo se verifica el sector general al sur del paralelo 60° S y entre los meridianos 53° y 90° O, conforme a la [descripción del INACH](https://www.inach.cl/oirs-consultas/preguntas-frecuentes/). Se informa esta limitación al solicitar el punto.
