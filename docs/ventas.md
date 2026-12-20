# La primera venta de HABITA

> El departamento está listo para entrega. Un comprador pregunta si puede dejarlo listo para arrendar con 60 UF en muebles. En la misma visita, el ejecutivo abre esa unidad, la personaliza con él y le muestra qué cabe, cuánto cuesta y qué entregas quedan por confirmar. Si una pieza llega tarde, HABITA busca un reemplazo y el comprador decide.

## A quién vender primero

El primer cliente que buscaría es una inmobiliaria con departamentos terminados, una tipología que se repite e inversionistas que visitan la sala. La [CChC registró 35.000 departamentos terminados sin vender en su informe del segundo trimestre de 2026, página 10](https://portalgremial.cchc.cl/documents/431409/539255/Informe%2BNacional%2BInmobiliario%2BINI%2B2do%2Btrimestre%2B2026.pdf/7578c238-7d22-81f7-1cb4-aa0a505c3e29?t=1794246790777#page=10). Es una señal para elegir dónde empezar. Falta averiguar cuántas decisiones se frenan por dudas sobre el amoblamiento.

La **gerencia comercial** contrata por proyecto. El **jefe de sala** valida la tipología y responde por lo presentado. El **ejecutivo** abre la unidad que se está ofreciendo. El **comprador o inversionista** personaliza junto al ejecutivo, aprueba cambios y compra directamente a cada tienda. En esta etapa el uso es presencial, sin crear una cuenta en HABITA. Las tiendas pueden exigir identificación para completar el despacho o la compra.

## De la visita a la reserva

La sala de ventas es opcional y se abre por separado en `/ventas.html`, en el mismo puerto de HABITA. En **Mis proyectos** se gestiona el inventario y el diseño de cada departamento. Aquí se guarda una propuesta independiente por comprador para que dos visitas puedan probar muebles y presupuestos distintos sobre un mismo plano. Si el inventario está vacío, primero [carga una unidad](unidades.md#cargar-una-unidad).

1. Abre [Sala de ventas](http://127.0.0.1:4173/ventas.html) y elige **Nueva propuesta**. Selecciona la unidad e identifica la visita con un alias como «Visita A». Evita datos personales en el alias y en el encargo. Al pulsar **Diseñar en 3D** se crea un borrador.
2. Pide «Trabajo desde casa, quiero estilo Japandi y tengo 2,5 millones». Revisa el diseño y pulsa **Guardar propuesta → Volver a propuestas**. Para otra visita al mismo departamento usa **Nueva propuesta** con otro alias. Para cambiar una propuesta existente, ábrela desde su ficha y pulsa **Guardar cambios**.
3. En **Estado de la visita**, selecciona **En seguimiento**, elige una fecha y pulsa **Guardar seguimiento**. **Por contactar** reúne las fechas de hoy y las vencidas según Santiago. Para cerrar una oportunidad sin reserva usa **Descartada**.
4. Cuando la inmobiliaria confirme la reserva, abre la ficha ganadora y selecciona **Reserva registrada → Registrar reserva**. Se requiere un diseño guardado. Solo cabe una reserva vigente por departamento. La sala bloquea nuevas propuestas y conserva las demás. Para corregirla, cambia el estado y confirma **Quitar reserva registrada**. El historial mantiene el diseño y el subtotal de productos al reservar.

La conversión divide las reservas vigentes por las propuestas con diseño guardado, incluidas las descartadas. El selector de unidad delimita el cálculo. Buscar un alias o filtrar por estado solo cambia las filas visibles. Dos propuestas guardadas y una reserva dan 50 %. Es un ejemplo de uso. Para evaluar el impacto en ventas se necesita además el total de visitantes del proyecto.

El seguimiento es interno. El ejecutivo registra el resultado manualmente. HABITA no envía datos al CRM, no bloquea la unidad en otro sistema ni cobra la reserva. No se envían avisos automáticos. Los subtotales corresponden al diseño guardado. Verifica los precios en el visor antes de ofrecerlos.

Cada registro se conserva junto con su sesión en `sales/` dentro de `HABITA_DATA` o `.data`. La conversación queda en el navegador de la visita. Usa un solo proceso local y un equipo de confianza. Quien acceda al servidor puede ver y modificar todas las fichas. La separación de diseños no controla permisos. `pnpm ventas` prueba dos visitas en Chrome con datos temporales. `node --test tests/sales.test.js` comprueba persistencia, conflictos y corrección de reservas.

## Cómo conseguir el primer contrato

1. Elegir diez proyectos de entrega inmediata en Santiago. Hablar con los jefes de sala. Pedir que reconstruyan las últimas tres visitas en que alguien preguntó cuánto costaría amoblar. Averiguar quién respondió, cuánto demoró y si el comprador volvió.
2. Conseguir un plano autorizado de la tipología más visitada y revisar escala y distribución con la inmobiliaria. Hacer una demostración con esa planta. Pedir al ejecutivo que elija el presupuesto, la fecha y una modificación inesperada.
3. Preguntar a quien controla el presupuesto comercial «¿Probamos esta tipología en esta sala durante 30 días por 10 UF?». Acordar responsable, inicio, permisos, alcance y renovación por escrito. Si rechaza, registrar la objeción y contrastarla en las siguientes conversaciones.
4. Acompañar las primeras visitas y medir el trabajo manual de preparar la planta y atender cambios. Si el ejecutivo puede operar solo y el cliente renueva, ofrecer el segundo proyecto en la misma empresa.

**Precio de prueba, pendiente de validar.** 10 UF por 30 días para una sala, un proyecto y una tipología verificada. Incluye puesta en marcha, capacitación del ejecutivo, soporte y revisión de resultados. Probar una renovación explícita por 10 UF mensuales por proyecto activo. El comprador usa HABITA sin cargo y paga a las tiendas por separado. La prueba excluye compra, transporte y montaje. El modelo funciona sin comisiones de proveedores.

Con 20 visitas el costo de la prueba para la inmobiliaria equivale a 0,5 UF por visita. Para HABITA, restar de las 10 UF los costos directos de preparar el plano, soporte, consultas y operación. Si esos costos consumen el ingreso, hay que revisar el precio o la carga de trabajo antes de ampliar. Ni el precio de la vivienda ni los muebles vendidos cuentan como ingresos propios.

## Qué medir en sala

| Pregunta | Evidencia acordada antes de empezar |
| --- | --- |
| ¿Entregamos una respuesta durante la visita? | En 20 visitas consecutivas elegibles, registrar cuántas terminan con una propuesta personalizada y la mediana de minutos desde la primera pregunta. Incluir rechazos y casos inconclusos en el denominador. |
| ¿Cambia la decisión de compra? | Reservas de departamento dentro de siete días por visitante único. Comparar con visitas de la misma tipología y canal antes de la prueba. Registrar promociones y cambios de precio. Una muestra de 20 visitas sirve para aprender y requiere más datos para atribuir un efecto. |
| ¿La inmobiliaria volvería a pagar? | Renovación cobrada al precio acordado y margen de contribución positivo. Una reunión, un PDF o un carrito preparado por sí solos no validan la venta. |

El equipo comercial cuenta visitas y reservas en su sistema. Para revisar resultados basta un consolidado anónimo. El prototipo local no controla accesos por empresa. Antes de usarlo con varios clientes hace falta proteger los accesos por empresa y visita y acordar cómo tratar planos y consultas a tiendas.

## La demostración del Track 3

La [convocatoria de la CChC](https://cchc.cl/noticias/hack-2026-cchc-tecnologia-y-talento-para-construir-el-futuro-de-la-industria) plantea conectar actores de un proyecto. Las [bases oficiales](https://innovacion.cchc.cl/hack2026cchc) permiten declarar componentes previos. Su adaptación e integración frente al desafío y la demostración se desarrollan durante el evento. Documentar la versión inicial, asistentes de IA, servicios, datos y limitaciones. En preselección el avance cuenta un 30 %. En la final la demostración funcional pesa un 30 %.

**Lo que ya existe.** Biblioteca local, trazado, visor, conversación, comparación de alternativas y preparación por tienda. El módulo opcional conserva propuestas por comprador sobre una misma unidad, seguimiento y registro interno de reservas. El [guion de prueba](demo.md) distingue un rechazo del comprador de un cambio real informado por el comercio.

**Propuesta para construir del 18 al 20, sujeta a validación con un mentor.** Dos visitas al mismo departamento, con preferencias y presupuestos diferentes. Un proveedor cambia la fecha de una pieza. El agente detecta qué visita queda afectada, encuentra una alternativa y deja intacta la otra propuesta.

- **Viernes.** Validar ese problema con un jefe de sala. Usar dos propuestas ya guardadas como punto de partida. Verificar con el equipo qué información debe ver cada actor ante el atraso.
- **Sábado.** Recibir un cambio de fecha de un proveedor identificado. Cruzar producto, cantidad, vigencia, llaves, presupuesto y plazo de cada visita. Registrar qué versión queda afectada y por qué. Si se usa un evento de prueba, identificarlo en pantalla. Llevar al control de avance un caso resuelto y otro sin alternativa.
- **Domingo.** Dejar al jurado cambiar la fecha. Mostrar qué propuesta se afecta, qué reemplazo cabe y cuánto cambia el precio. Permitir aceptar o rechazar y verificar que el otro presupuesto permanece igual. Contrastar los resultados y las pruebas con el estado declarado.

El jefe de sala responde por el flujo. El evento del proveedor activa al agente. El agente compara y prepara, el comprador autoriza. Si la fuente no confirma una fecha, se mantiene pendiente. En terreno se necesitan planos validados, acceso seguro por empresa y visita, reglas de vigencia y canales de proveedores que confirmen stock y despacho. La instalación requiere coordinación adicional.
