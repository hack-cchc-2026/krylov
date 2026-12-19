# Regresión histórica de ventas recuperables

> Solo para el catálogo ficticio de las pruebas con `HABITA_ENSAYO=1`. Para evaluar la versión de uso habitual, consulta [oferta en Chile](oferta.md) y [guion de sala](demo.md).

En Olivo 604, con las llaves el martes 15 de diciembre de 2026 y el montaje el jueves 17, **7 de 10 faltantes individuales tienen solución**. Esto se cumple incluso con el presupuesto ajustado al precio inicial de $2.731.000. Con un solo cambio se resuelven cuatro de esos diez casos. Para resolver los otros tres hace falta acordar con el comprador qué más puede cambiar.

La cama, el rack con TV y la lavadora quedan fuera por plazo. Sus alternativas más rápidas requieren tres días. Con permiso para montar el viernes 18, los diez casos tienen solución. Esta diferencia indica dónde buscar nuevos proveedores o negociar plazos más cortos.

## Caso de regresión del sofá

1. Configura la propuesta base sin escritorio por $2.731.000. Usa esa misma cifra como presupuesto máximo y fija como límite el primer día de montaje disponible.
2. En el simulador de proveedor agota el sofá Duna. Greda aumenta el precio en $30.000. Prado llega después del jueves y Niebla supera en 12 cm el ancho útil.
3. Compara las dos propuestas que conservan el jueves. Con Greda y Centro Sur mantienes el comedor por **$2.724.000**. Con Greda y Mesa Óvalo mantienes la mesa de centro por **$2.729.000**. Los totales incluyen despacho y montaje.
4. Elige una. Comprueba que aún no hay pedidos y revisa el monto. Al autorizar la simulación se generan tres pedidos. Para probar la otra combinación, abre un nuevo ensayo.

El motor conserva hasta dos soluciones con el mínimo de categorías modificadas. A igualdad de cambios, prioriza evitar un atraso respecto de la fecha cotizada y luego el menor precio. Una pieza protegida con stock no se cambia. Si falta la propia pieza protegida, el comprador puede aprobar explícitamente su reemplazo y la protección se mantiene sobre el nuevo modelo. Ninguna sugerencia modifica el borrador por sí sola.

## Cuando la fecha es el obstáculo

Repite el ensayo con la cama Alba, el rack Canal o la lavadora Marea. Con el tope inicial y el jueves 17 como límite, ninguna combinación funciona. El motor calcula el primer montaje posible dentro del mismo presupuesto. En estos tres casos es el viernes 18.

| Referencia agotada | Primera propuesta con tope de $2.731.000 | Total con servicios |
|---|---|---:|
| Cama Alba | Cama Bosque, dos sillas Tinta y Centro Sur | $2.718.000 |
| TV y rack Canal | TV y rack Lagos y Centro Sur | $2.717.000 |
| Lavadora Marea | Lavadora Lago | $2.701.000 |

Ampliar el plazo conserva la selección original y el presupuesto. El comprador todavía debe revisar y aceptar los reemplazos. Solo entonces puede autorizar los pedidos en la simulación.

El motor examina únicamente fechas de montaje alcanzables según los modelos con stock, las ventanas de despacho, las llaves y los turnos con capacidad. Para cada fecha vuelve a comprobar el espacio, el precio completo y las piezas protegidas. Si una categoría se queda sin modelos disponibles que quepan, o si ningún conjunto respeta el presupuesto, no se ofrece aplazar el montaje. Tampoco se presupone una reposición futura.

## Un faltante por vez

Cada celda indica el mínimo de categorías que hay que cambiar para cumplir el tope y la fecha. El guion indica que no se encontró solución. Cambiar las dos sillas cuenta como una categoría y se exige stock para ambas.

| Referencia agotada | 17 dic · $2.731.000 | 17 dic · $3.000.000 | 18 dic · $2.731.000 | 18 dic · $3.000.000 |
|---|---:|---:|---:|---:|
| Sofá Duna | 2 | 1 | 2 | 1 |
| Cama Alba | — | — | 3 | 1 |
| Velador Bruma | 1 | 1 | 1 | 1 |
| Mesa Círculo | 1 | 1 | 1 | 1 |
| Silla Ría | 2 | 1 | 1 | 1 |
| TV y rack Canal | — | — | 2 | 1 |
| Centro Río | 1 | 1 | 1 | 1 |
| Alfombra Litoral | 1 | 1 | 1 | 1 |
| Refrigerador Austral | 3 | 1 | 3 | 1 |
| Lavadora Marea | — | — | 1 | 1 |
| **Casos recuperables** | **7/10** | **7/10** | **10/10** | **10/10** |

## Dos faltantes simultáneos

Con límite el jueves 17, **21 de los 45 pares** permiten recuperar la venta. Los 24 pares restantes incluyen al menos una de las tres categorías sin reemplazo a tiempo.

| Tope | Dos cambios | Tres cambios | Cuatro cambios | Sin solución |
|---|---:|---:|---:|---:|
| $2.731.000 | 10 | 8 | 3 | 24 |
| $3.000.000 | 21 | 0 | 0 | 24 |

## Cómo reproducirlo

Ejecuta `node --test tests/rescue.test.js` desde la raíz de HABITA. La prueba fija el reloj y usa almacenamiento temporal. Parte de las diez categorías base, doce unidades, seis existencias por referencia, sin bloqueos ni atraso de cuadrilla. En cada caso agota solo el modelo original de las categorías elegidas, conserva las otras existencias y vuelve a cotizar cada solución. Prueba también la autorización independiente de las dos propuestas de sofá, bloqueos, stock parcial, reprogramación, deshacer y rechazo de versiones antiguas.

Un control adicional enumera las 23.328 combinaciones de la planta base y usa el cotizador para calcular precio, fecha y encaje. Frente a 500 escenarios reproducibles de inventario, presupuesto, plazo y bloqueos, la búsqueda coincide con la enumeración al determinar viabilidad, cantidad mínima de cambios, cumplimiento de la fecha inicial y costo de los planes conjuntos. Cuando no hay solución dentro del plazo, comprueba también si hay una fecha posterior viable y cuál es la primera. Este control comprueba el algoritmo de búsqueda y utiliza el mismo cálculo de precios y calendario que la aplicación.

Con teletrabajo y el sofá Duna agotado, el plan de menor precio cambia las doce categorías, mantiene las catorce unidades y suma $2.551.000 para el lunes 21. Al quitar un peso o adelantar el límite un día deja de ser viable. La prueba comprueba el total mediante las cantidades y los cargos de los pedidos emitidos.

Las cifras describen el catálogo simulado y el calendario de esos días. En otras fechas los fines de semana pueden cambiar los resultados. Cada caso pesa lo mismo. Para estimar ventas recuperadas en operación habría que medir la frecuencia de faltantes, la aceptación de los cambios y el cumplimiento real.
