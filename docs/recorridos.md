# Mapa de navegación de HABITA

| Quiero | Entrada | Siguiente acción |
| --- | --- | --- |
| Entender qué hace HABITA | [Inicio](http://127.0.0.1:4173/) → Cómo funciona | Ver el armado, comparar Sin muebles y Con HABITA y entrar en Personalizar en 3D |
| Diseñar para un comprador | Inicio → elegir unidad → escribir preferencias → Diseñar en 3D | Revisar el borrador con el comprador y confirmar el diseño |
| Consultar el inventario | [Unidades](http://127.0.0.1:4173/unidades.html) o Ver proyecto desde el 3D de una unidad guardada | Seleccionar un edificio o departamento |
| Comparar luz de mañana y tarde | Personalizar en 3D → Luz natural | Elegir fecha y hora o reproducir el día completo |
| Orientar una planta | Unidades → Ficha → Orientación solar | Confirmar la ubicación, indicar el norte y guardar → [Luz natural](sol.md) |
| Explorar sin tener un plano | Inicio → Ver demo 3D | Elegir estilo o conversar con el agente en Olivo 604 |
| Equipar un proyecto | Inicio → Subir plano → Cargar un proyecto | Cargar por pisos, unidad o CSV → revisar → guardar |
| Amoblar mi departamento | Inicio → Subir plano → Agregar un departamento | Ingresar unidad y plano → revisar → guardar y abrir en 3D |
| Ampliar un edificio | Unidades → edificio → Agregar unidades | Cargar otro lote o cancelar para ver todos los pisos |
| Revisar el proyecto | Unidades → edificio → piso de la maqueta | Elegir una unidad y abrir en 3D o editar su ficha |
| Retomar un departamento | Unidades → número de departamento | Ver la distribución, corregir la ficha o abrir en 3D |
| Recorrer Olivo 604 | Interior 3D → nombre del ambiente o flechas | Cambiar el estilo o quitar los muebles sin mover la cámara |
| Ajustar el encargo | Visor → Conversar o Presupuesto y plazo | Revisar el borrador, presupuesto en CLP o [UF](uf.md) y fechas → crear o aplicar |
| Encontrar un reemplazo | Pedidos → Buscar alternativas en 12 tiendas | Filtrar, marcar modelos y verificar la dirección → comparar en 3D → aceptar |
| Reunir la compra | Pedidos → revisar por vendedor | Preparar pedidos → abrir carritos → completar en cada tienda |
| Descartar una pieza | Pedidos → tienda → Cambiar → Excluir de mi propuesta | Revisar alternativa o volver a incluir la pieza |
| Cambiar cómo se ve la unidad | Más opciones → Opciones de vista | Pantalla completa, movimiento y otras acciones según la vista |

## Problemas corregidos en el recorrido

- En el visor individual, **HABITA** vuelve a Inicio. Desde la demo, **Subir plano** vuelve a las opciones de carga. En una unidad guardada, el enlace al proyecto recupera la ficha o el piso. La X cierra el panel actual. Si hay cambios pendientes, al salir por la navegación se puede seguir editando o descartarlos.
- El enlace del visor conserva la planta, el ambiente seleccionado o la cotización abierta. Antes de crear la propuesta, el visor también recuerda el estilo y el sofá de portada. El enlace identifica la sesión, así que compártelo solo con quienes deban acceder a ella.
- La portada muestra una unidad vacía y amoblada desde el mismo encuadre. Personalizar en 3D mantiene esa elección. El espacio de trabajo se puede pedir dentro del visor. Los casos de despacho están en Pedidos.
- El comprador conserva la planta o el interior a la vista. Los pedidos y los cambios se revisan dentro de esa ventana. La navegación general queda separada de los controles de visualización y abrir el menú conserva el formulario actual.
- Al importar o guardar una unidad era fácil perder el contexto. Se separan carga y revisión, se puede quitar el CSV, y al guardar se vuelve al proyecto correspondiente con acceso a la unidad.
- El catálogo quedaba oculto dentro de los controles logísticos. La propuesta, la ficha de las piezas compatibles y la respuesta del agente dan acceso a la búsqueda. El visor conserva el departamento junto a los resultados en escritorio.
- Durante la comparación, la dirección queda fuera de la propuesta, el chat y el PDF. Cambiar de destino invalida el resultado. Solo aceptar una sustitución cambia la selección.

## Pendiente de validar con compradores

Las pruebas automáticas cubren rutas, controles y tamaños de pantalla. Para medir comprensión, observar si una persona nueva completa una propuesta, detecta un atraso y acepta una alternativa sin instrucciones. Revisar en particular si distingue un precio de productos, una tarifa individual y el despacho agrupado.
