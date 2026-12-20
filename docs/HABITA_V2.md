# HABITA V2 · Qué se integró y cómo probarlo

La inmobiliaria carga un edificio y sus planos. El comprador describe cómo usará una unidad y cuánto quiere gastar. HABITA propone una distribución 3D, comprueba medidas y permite comparar muebles y costos. La portada de V2 presenta ese recorrido. La sala de V1 permite probarlo.

**Para probar la versión integrada**, ejecuta `pnpm visita` y abre la URL local que imprime la terminal. **Usar plano de ejemplo** lleva a Arrayán 604 de 65 m². La película y el comparador de Inicio muestran otro ejemplo, Olivo 604 de 42,6 m². En la sala persistente de `pnpm start`, el ejemplo pasa por la revisión del proyecto antes de guardarse.

## Muebles a partir de fotos

La integración posterior a `8726a14` añade el [motor fotográfico de HABITA](mueble-por-foto.md) a las propuestas editables. El modelo entra como referencia visual, sin cambiar productos, precios ni proveedores. El historial siguiente describe la publicación original.

## Qué cambia respecto de main

La referencia es `main` en `b4dc773`. Ya existían el motor, el agente, el servidor, las propiedades, el visor 3D, el catálogo, las cotizaciones y los pedidos. Los 11 commits hasta `HABITA_V1` integran la sala, la voz, las ofertas y los muebles. Los cuatro siguientes hasta `HABITA_V2` cambian la presentación de esa experiencia.

| Procedencia | Qué llegó a la versión integrada |
| --- | --- |
| Rodrigo · `habita/rodrigo-voz` · `129d116` a `c217efc` | Siete commits conectan la voz con la visita y su borrador. Incluyen acceso por sesión, Realtime, captura de una frase, lectura local, presupuesto, búsqueda y sustitución de productos, encuadre por habitación u objeto, configuración y diagnóstico en macOS. |
| Clemente · `8c52804` sobre la rama local de Rodrigo | Ajustes de geometría y acabados por SKU, comprobaciones de ancho, fondo y alto frente al catálogo, 127 miniaturas de piezas actualizadas, ocho miniaturas de estilo, renders de ambientes y seis videos de armado. Los modelos son aproximaciones a escala. |
| Franco · `habita/franco-sala` · `0de391d` y `f48c3fd` | Alta por lotes y pisos, animación del edificio, ampliación con otro plano, cambios de trazado y sala. Ofertas con condiciones por proveedor, promociones, CLP y UF, costos pendientes, PDF, aprobación y orden de prueba. Incorpora PDF.js. |
| Integración · `HABITA_V1` · `318a141` | Une `8c52804` y `f48c3fd`. Simplifica Inicio, carga y galería, conserva la ruta de regreso y habilita voz, cámara y alternativas en unidades editables. Separa el diseño de la unidad de cada propuesta de comprador y protege las propuestas al cambiar planos por lote. Añade la sala temporal y su prueba de recorrido. |

En una unidad se puede explorar sin crear una visita comercial. En una propuesta, la cotización distingue importes conocidos de despacho y armado pendientes. Guardar, aprobar y generar una orden de prueba son pasos independientes. La demostración no envía pedidos a proveedores.

### Qué queda en otras ramas

- **`habita/site-map` · `046f3fc`** conserva el mapa interno, el comparador de ramas y sus lanzadores. La aplicación incorpora el flujo de navegación descrito en [Recorridos](recorridos.md). La herramienta interna vive en su propia rama.
- **`habita/clemente-muebles` · `a593058`** conserva el experimento de reconstrucción de objetos desde fotos. Los muebles que usa esta versión proceden del catálogo y de `8c52804`.
- Las claves, datos de sesiones y servidores auxiliares de voz de la máquina de desarrollo quedan fuera de Git. Para probar la voz, consulta la [configuración del repositorio](../README.md) y la [guía de voz](host-voz.md).

## Qué cambia respecto de HABITA_V1

La comparación de `318a141` con `fc003f6` abarca 19 archivos. Se conserva el servidor de V1, la lógica de voz, el catálogo y la gestión de propuestas.

| Commit | Cambio visible |
| --- | --- |
| `f894204` | Introduce dos encargos para el mismo departamento. La secuencia parte del inventario y el plano, muestra la personalización 3D y termina en la cotización de cada comprador. |
| `8d11442` | Presenta el edificio, la selección del 604, el mensaje «Un piloto a la medida de cada comprador», las cotas sobre los muebles y la búsqueda en IKEA Chile, Rosen y Sodimac. Retira de Inicio los selectores de ambientes y estilos. |
| `883c2d1` | Unifica la película a 60 fps. Mueve el deslizador de vacío y amoblado a **Cómo funciona** y elimina la sección duplicada **Del plano al espacio**. Los seis videos de armado se conservan como recursos. |
| `fc003f6` | Alinea la maqueta con cada interior antes del acercamiento. Mantiene el rumbo al entrar y salir, suaviza el cruce del techo y sincroniza el recorte móvil con la cámara. El control por fotograma pertenece al generador de la película. |

La película dura **35,5 segundos** y tiene **2.130 fotogramas** en 4K y Full HD. Los rótulos, medidas y resultados siguen el reloj del video. La reproducción admite pausa, movimiento reducido y ahorro de datos. La [guía de render](../public/atelier/README.md) explica cómo generar las dos versiones.

| Ejemplo de Olivo 604 | Presupuesto CLP | Medida destacada | Alternativas viables | Productos | Total de referencia |
| --- | ---: | --- | ---: | ---: | ---: |
| Sofía · vivienda con oficina | $2.500.000 | Escritorio de 100 cm | 38 de 40 | 15 | $2.434.850 |
| Diego · arriendo amoblado | $1.700.000 | Sofá de 185 cm | 26 de 37 | 13 | $1.638.270 |

La película ilustra una búsqueda en el catálogo local. Los totales excluyen despacho y armado. La disponibilidad en tienda requiere una comprobación aparte.

## Cómo verificar la entrega

Tras instalar las dependencias según el [README](../README.md), ejecuta estas pruebas con Chrome disponible.

| Comando | Qué comprueba |
| --- | --- |
| `pnpm test` | Contratos, permisos, geometría, catálogo, cotizaciones, navegación y trayectorias de cámara. |
| `pnpm portada` | Inicio en 14 tamaños, reproducción 4K y Full HD, medidas, tiendas, comparador, enlaces y retorno del visor. |
| `pnpm test:visita` | Sala temporal, piloto, proyectos, unidades, propuestas, voz simulada y vuelta al punto de entrada. El audio real depende de los permisos y la configuración del equipo. |

Para revisar el historial y el listado íntegro de archivos del producto, usa los identificadores de la versión probada. El commit de publicación añade únicamente documentación.

```sh
git log --graph --oneline b4dc773..fc003f6
git diff --name-status b4dc773 fc003f6
git diff --name-status 318a141 fc003f6
```
