# Referencias geográficas de Chile

[communes.json](communes.json) contiene las 346 comunas. La distancia entre puntos municipales sirve para comparar comunas. La ruta hasta la tienda, la distancia desde el departamento, el retiro y el despacho requieren confirmación aparte.

- **Coordenadas.** Subsecretaría de Desarrollo Regional y Administrativo de Chile (SUBDERE), capa [Municipios](https://geoportal.cl/index.php/geoportal/catalog/35603/municipios), publicada el 28 de abril de 2020 en el Geoportal de Chile. Se usaron las 345 ubicaciones de edificios consistoriales del [archivo de puntos](https://geoportal.cl/geoportal/catalog/download/6355033d-109f-3776-9178-bf608ea04a89), con las direcciones del SINIM. Cada par se guardó como `[latitud,longitud]` en grados WGS 84, redondeado a cinco decimales.
- **Nombres.** Biblioteca del Congreso Nacional de Chile (BCN), a través de [chile-hub de cortega26, capa comunas](https://github.com/cortega26/chile-hub/blob/ad23428ed53bdac68cd7d5fedd36429c1b30f414/data/normalized/comunas.json) con [atribución CC BY](https://github.com/cortega26/chile-hub/tree/ad23428ed53bdac68cd7d5fedd36429c1b30f414#qué-incluye). Se cruzaron los nombres por código territorial de cinco dígitos, usando `CUT_2018` y `codigo_comuna`. Se normalizaron La Calera, Los Álamos y Ránquil. Antártica (12202) carece de punto propio en la capa de SUBDERE y queda en `null`.

[regions.json](../checkout/regions.json) agrupa las mismas 346 comunas por los dos primeros dígitos del código territorial de la BCN identificado arriba. Sirve para seleccionar región y comuna en los formularios de las tiendas.

Consulta del 15 de diciembre de 2026. Las coordenadas corresponden a la edición publicada y pueden diferir de las sedes actuales.
