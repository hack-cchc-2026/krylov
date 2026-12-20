![HABITA · Un piloto para cada comprador. Planta amoblada de Olivo 604, con el escritorio junto a la ventana.](docs/habita/habita.webp)

**Krylov · Hack 2026 CChC · [Track 3 — Agentes para la cadena de valor](https://innovacion.cchc.cl/hack2026cchc)**

**HABITA es un agente para la sala de ventas inmobiliaria.** El comprador quiere saber si le caben sus muebles y cuánto le costará lo que falta. El ejecutivo abre el plano de la unidad, prueba alternativas con él en 3D y le entrega una cotización por vendedor durante la visita.

[Ver cotización de ejemplo](docs/habita/cotizacion-arrayan-604.pdf) · [Recorrer Olivo en video](https://github.com/hack-cchc-2026/krylov/raw/refs/heads/main/public/atelier/portada/propuesta.mp4) · [Probar HABITA](#probar-habita)

## ¿Me alcanza para amoblar el 604?

En **Arrayán 604, Ñuñoa**, el comprador necesita un escritorio y dos dormitorios en 65 m². Baja su presupuesto de $2.500.000 a $2.000.000. HABITA conserva ambas camas y el puesto de trabajo cambiando solo el sofá y dos sillas.

| Equipamiento | Primera propuesta | Propuesta ajustada | Diferencia |
| --- | ---: | ---: | ---: |
| Sofá de dos cuerpos | KIVIK · $499.990 | Valestrini · $189.990 | −$310.000 |
| Dos sillas de comedor | LISABO · $119.980 | SANDSBERG · $25.980 | −$94.000 |
| Otras 14 unidades | $1.774.860 | $1.774.860 | $0 |
| **17 unidades** | **$2.394.830** | **$1.990.830** | **−$404.000** |

Quedan **$9.170** del presupuesto de productos. Los precios son referencias en pesos chilenos. El [PDF de esta propuesta](docs/habita/cotizacion-arrayan-604.pdf) detalla los cuatro vendedores, enlaza cada producto y deja pendientes el despacho y el armado.

[![Vista real de HABITA con el plano de Arrayán 604, los muebles elegidos y el subtotal de $1.990.830 en Pedidos. Abrir la planta completa.](docs/habita/pedidos.webp)](docs/habita/arrayan-604.webp)

## Del plano a los carritos

1. **El jefe de sala valida el plano.** Importa un PDF o una imagen, calibra la escala y revisa los recintos. Puede reutilizar la tipología en otros pisos o reflejarla para unidades en espejo.
2. **El comprador prueba sus muebles.** Agrega una pieza por foto o enlace, corrige sus medidas y la mueve en 2D o 3D. Si bloquea una puerta, HABITA impide guardar esa posición. Los muebles propios quedan fuera del cobro.
3. **El agente ajusta la propuesta.** Interpreta el encargo por voz o texto. El [planificador](public/host/budget.js) filtra por medidas, cantidades y piezas protegidas. Prioriza cambiar pocos modelos. El [motor de cotización](market/quote.js) recalcula cada alternativa completa antes de mostrar el borrador.
4. **El comprador aprueba los cambios.** Si [retira una de las dos sillas de comedor](tests/clemente-removal.test.js), queda una en el plano, una en la cotización y una por pedir. Puede [buscar alternativas en 12 tiendas](docs/catalogo.md) y abrir carritos por portal.

**Qué verificamos en tiendas.** En [carritos reales de invitado](docs/carritos.md#límite-comprobado-el-15-de-diciembre-de-2026) comprobamos dos sillas en IKEA ($119.980), una cama en Rosen ($449.990) y un refrigerador en Sodimac ($279.990). Las tiendas pidieron identificación para avanzar. El stock en destino y la entrega quedaron pendientes. El comprador completa el pago en cada tienda.

## Por qué empezar en la sala de ventas

La CChC registró [35.000 departamentos terminados sin vender](https://portalgremial.cchc.cl/documents/431409/539255/Informe%2BNacional%2BInmobiliario%2BINI%2B2do%2Btrimestre%2B2026.pdf/7578c238-7d22-81f7-1cb4-aa0a505c3e29?t=1794246790777#page=10) en el segundo trimestre de 2026. Queremos empezar por proyectos de entrega inmediata donde un mismo plano sirve para atender a muchos compradores.

El ejecutivo guarda un diseño y un monto por visita, agenda el próximo contacto y registra la reserva cuando la inmobiliaria la confirma. Una unidad admite [varias propuestas y una sola reserva vigente](tests/sales.test.js).

**Piloto propuesto · 10 UF por 30 días en una sala.** En 20 visitas consecutivas mediríamos minutos hasta cotizar y reservas a siete días por visitante, incluidos quienes se van sin propuesta. Compararíamos con visitas previas de la misma tipología y canal. [El precio y el efecto sobre reservas están por validar](docs/ventas.md#qué-medir-en-sala).

## Probar HABITA

Usa Node.js 24 o posterior, pnpm 11.25.0 y un navegador con WebGL 2. Arrayán funciona sin clave de API.

```sh
pnpm install --frozen-lockfile
pnpm visita
```

1. Abre la [sala de ventas](http://127.0.0.1:4173/ventas.html) y pulsa **Nueva propuesta**. Elige **Arrayán 604** y escribe un alias.
2. En **¿Qué necesita?** escribe «Trabajo desde casa, estilo Natural, hasta 2,5 millones. Conserva la cama.» y pulsa **Diseñar en 3D**.
3. En **Conversar** envía «Ajusta el presupuesto a 2000000». Comprueba el subtotal de **$1.990.830**.
4. Pulsa **Guardar propuesta → Pedidos → PDF**. Si ya preparaste los pedidos, elige **Guardar PDF**.

| Comando | Qué comprueba |
| --- | --- |
| `node --test tests/arrayan-budget.test.js` | Reproduce ambos subtotales sin consultar tiendas y verifica las 14 unidades que se conservan. |
| `pnpm test` | 599 pruebas de lógica, geometría, propuestas, precios y pedidos en esta versión. |
| `pnpm encargo` | Abre una visita en Chromium y verifica que el escritorio solicitado aparece en la planta. |
| `pnpm test:cotizacion` | Descarga el PDF antes y después de preparar carritos simulados. Verifica montos, enlaces y privacidad. |

Las dos últimas pruebas requieren Chrome o Edge (para Edge, usa `BROWSER=msedge`). La [guía local](docs/guia-local.md) cubre proyectos propios, controles, voz y consumo de API.

## Cómo está construido

| Componente | Tecnología y decisión |
| --- | --- |
| [Planos y visor](docs/unidades.md) | PDF.js y Sharp procesan los planos. Three.js y WebGL 2 dibujan el departamento. Las [pruebas de geometría](tests/catalog-shapes.test.js) contrastan los modelos con sus medidas. El catálogo incluye 138 referencias 3D en 13 categorías y ocho estilos. |
| [Agente](public/host/) | JavaScript con reglas locales, LM Studio opcional y OpenAI Realtime por WebRTC para voz. Las herramientas validan cada cambio contra el estado de la visita. |
| [Muebles propios](docs/mueble-por-foto.md) | ONNX Runtime detecta el objeto localmente. Con `OPENAI_API_KEY`, visión interpreta la foto elegida. El navegador genera la geometría editable y exporta GLB. |
| [Propuestas](property/sales.js) y [pedidos](checkout/) | Node.js, módulos ES y archivos JSON locales con control de versiones por propuesta. Playwright opera los portales y [jsPDF](public/quote/pdf.js) genera la cotización en el navegador. |

El prototipo está pensado para un equipo de confianza. Antes de operar con varias inmobiliarias falta aislar accesos por empresa y visita. Las consultas en vivo dependen de cada portal y pueden requerir identificación.

## Equipo y desarrollo durante el hack

Somos **Krylov**. Partimos en el Track 2, Agentes para la obra. Al enfocar el proyecto en la coordinación entre inmobiliaria, comprador y tiendas, pasamos al **Track 3, Agentes para la cadena de valor**. El hack permitía cambiar de track.

| Diciembre de 2026 | Avance en el repositorio |
| --- | --- |
| 18 · [Base de partida](https://github.com/hack-cchc-2026/krylov/tree/b4dc77395ec5a890f531d5f0fb80bb0da538008f) | Integramos los componentes previos del motor, catálogo, visor 3D, proyectos y pedidos. |
| 19 · [Cambios de la versión integrada](https://github.com/hack-cchc-2026/krylov/compare/b4dc77395ec5a890f531d5f0fb80bb0da538008f...d3ca8c83a21030fea7ec487e4319990596225766) | Conectamos el recorrido por recintos, la voz, las piezas por foto o enlace y el ajuste de presupuesto con la propuesta del comprador. |
| 20 · [Entrega de la cotización](https://github.com/hack-cchc-2026/krylov/commit/44e49fde0cf13120eb6f4d0893305a58ef180b65) | Verificamos la escala del plano, sincronizamos las cantidades al retirar piezas, protegimos cambios simultáneos y cerramos el flujo con el PDF por vendedor. |

[Franco](https://github.com/Francoreinoso) trabajó en proyectos y planos, [Clemente](https://github.com/clementeferrer) en mobiliario y visor 3D, y [Rodrigo](https://github.com/Silent-math) en el agente, voz y cotización. Usamos Codex como apoyo en desarrollo, pruebas y documentación.

[Historial técnico](docs/HABITA_V2.md) · [Pruebas de integración](docs/ensayo.md) · [Pedidos y descarga del PDF](docs/carritos.md#descargar-la-cotización)
