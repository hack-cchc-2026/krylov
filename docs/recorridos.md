# Mapa de navegación de HABITA

## Desde Inicio

En la sala local, `/` e `/inicio.html` sin parámetros sirven la misma portada. El visor usa `/?s=…` con el identificador de una unidad o visita. Con `pnpm visita`, usa el puerto que imprime la terminal. Con `pnpm start`, el puerto predeterminado es 4173.

| Acceso | Recorrido |
| --- | --- |
| **Cargar proyecto → Una unidad** | Proyecto y comuna → departamento → plano opcional → revisar y guardar. Con trazado, se abre el visor. |
| **Cargar proyecto → Por pisos** | Proyecto y comuna → tramo de pisos y foto opcional → tipologías y planos → asignar si hay varias tipologías → revisar y guardar. |
| **Usar plano de ejemplo** | Con `pnpm visita` abre Arrayán 604 amoblado, con voz. Con `pnpm start` abre el ejemplo para revisarlo antes de guardar. |
| **Mis proyectos** | Elegir el edificio → **Ver en 3D** si tiene una unidad o **Ver unidades** para elegir piso y departamento |

**Cómo funciona** permite deslizar la línea para comparar Olivo 604 vacío y amoblado. Con `pnpm visita`, **Recorrer este ambiente** abre el visor con la unidad vacía si se eligió **Sin muebles** y amoblada en los demás casos.

La animación de Inicio muestra dos propuestas para Olivo 604. La búsqueda ilustra el catálogo local con precios de referencia, sin consultar existencias en vivo. Para pausarla o reanudarla, pulsa la imagen o enfoca la animación con el teclado y presiona Espacio.

En Arrayán 604 puedes ir directo a **Dormitorio 1** y **Dormitorio 2** desde la barra inferior. Abre **Más** para visitar el resto de los recintos del plano, incluidos los dormitorios adicionales de otras unidades. Si aún estás eligiendo el estilo, entra a **Interior 3D** y usa el selector de ambientes o sus flechas.

En el visor de una unidad editable pulsa **Hablar con HABITA** o abre **Más opciones** para elegir una habitación, acercar la cámara, cambiar la iluminación y ajustar la voz. Puedes probar alternativas sin abrir una propuesta de comprador.

## Eliminar una propuesta

En **Mis proyectos → Propuestas**, abre la ficha del comprador y pulsa **Eliminar propuesta** debajo de **Historial de la visita**. Comprueba el alias y la unidad antes de confirmar. Se borran el diseño, la cotización y el seguimiento de esa visita. Para conservar el historial, cambia el estado a **Descartada** y guarda el seguimiento.

Si hay una reserva vigente, quítala primero desde la ficha. Si hay un pedido preparado, vuelve a editarlo en 3D antes de eliminar la propuesta. Las dos propuestas de ejemplo que usa la portada están protegidas.

## Moverse en 3D

| Gesto | Planta | Interior |
| --- | --- | --- |
| Arrastrar | Girar la planta | Mirar alrededor desde el mismo punto |
| Tocar el suelo libre | Entrar en ese lugar | Caminar hasta el punto elegido |
| Rueda o pellizco | Acercar y alejar la zona elegida | Cambiar el zoom sin mover los pies |
| Tocar un mueble | Ver la pieza | Ver la pieza |

En planta, desplaza el plano con dos dedos, el botón derecho o Mayús y arrastre. En el interior, usa **W** y **S** para avanzar y retroceder, **A** y **D** para moverte de lado o las flechas para caminar y girar. Toca el nombre de una habitación para recuperar su encuadre. Cuando no hay un camino despejado entre ambientes, la vista cambia con un fundido breve. Puedes desactivar la animación en **Más opciones → Opciones de vista → Reducir movimiento**.

## Mover muebles en 2D y 3D

En un departamento amoblado editable, toca una pieza y pulsa **Mover y girar**. También puedes elegir el ejemplar en **Más opciones → Mover muebles**. Las sillas y los veladores se mueven por separado. La TV se mueve con el rack.

En **Más opciones → Agregar un mueble** puedes añadir varias [referencias de foto o enlace](mueble-por-foto.md). Elige una en **Mis muebles**, tócala en 3D o búscala en **Catálogo** para editarla. Solo las fotos subidas permiten ajustar el tamaño.

**2D** y **3D** comparten la barra de herramientas. Puedes arrastrar el mueble a través de paredes. Un borde rojo indica que la posición está restringida. Busca un espacio libre, pulsa **Aplicar** y abre **Editar propuesta** para guardar los cambios.

## Volver sin perder el contexto

La flecha del visor vuelve al lugar de entrada. Desde el ejemplo vuelves a Inicio, desde la galería a la tarjeta del edificio y desde una unidad al piso correspondiente. Al abrir el visor desde una ficha o una propuesta, el regreso recupera ese detalle. El logo de HABITA lleva a Inicio.

Al cancelar una carga vuelves a la pantalla que la inició. Si quedan cambios sin guardar, puedes quedarte o descartarlos.

## Dentro de Mis proyectos

En `/unidades.html` cada proyecto tiene una tarjeta. Para una sola unidad, **Gestionar** abre su inventario. Para un edificio con varios departamentos, **Ver unidades** abre la maqueta y la lista. La [guía de proyectos](unidades.md) explica cómo reutilizar una planta de piso, asignar varios planos y corregir excepciones.

| Quiero | Entrada | Siguiente acción |
| --- | --- | --- |
| Retomar un diseño | Tarjeta o lista → Ver en 3D | Recorrer la unidad con su diseño guardado |
| Girar la maqueta de un departamento | Lista → número de unidad | Arrastrar la vista previa o abrir el visor |
| Cambiar la portada | Ver unidades → Subir foto del edificio | Descargar, reemplazar o quitar la foto del proyecto |
| Agregar departamentos | Gestionar o Ver unidades → Agregar unidad | Elegir una unidad o un tramo de pisos |
| Revisar una unidad | Lista → Ficha | Ajustar el plano o la [orientación solar](sol.md) |
| Orientar un edificio | Ver unidades → Orientación solar | Marcar el edificio, elegir todo el proyecto o un grupo y comparar la luz de mañana y tarde |
| Revisar el total | Visor → Más opciones → Cotización | Consultar el detalle por tienda y los gastos pendientes |
| Ajustar el encargo | Visor → Conversar o Presupuesto y plazo | Revisar el borrador, presupuesto en CLP o [UF](uf.md) y fechas → crear o aplicar |
| Encontrar un reemplazo | Pedidos → Buscar alternativas en 12 tiendas | Filtrar, marcar modelos y verificar la dirección → comparar en 3D → aceptar |
| Reunir la compra | Pedidos → revisar por vendedor | Preparar pedidos → abrir carritos → completar en cada tienda |
| Descartar una pieza | Pedidos → tienda → Cambiar → Excluir de mi propuesta | Revisar alternativa o volver a incluir la pieza |
| Cambiar cómo se ve la unidad | Más opciones → Opciones de vista | Pantalla completa, movimiento y otras acciones según la vista |

## Visitas por comprador

La [sala de ventas](ventas.md#de-la-visita-a-la-reserva) sigue disponible por separado en `/ventas.html`. Permite comparar el seguimiento de distintas visitas sobre una misma unidad. Para continuar una visita, elige su alias y abre el diseño. Su presupuesto y muebles son independientes del diseño que muestra **Mis proyectos**.

## Pendiente de validar con compradores

Las pruebas automáticas cubren rutas, controles y tamaños de pantalla. Para medir comprensión, observar si una persona nueva completa una propuesta, detecta un atraso y acepta una alternativa sin instrucciones. Revisar en particular si distingue un precio de productos, una tarifa individual y el despacho agrupado.
