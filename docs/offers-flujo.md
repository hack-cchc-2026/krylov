# Offers: de la sala a la orden de prueba

Flujo v1 de la propuesta de equipamiento de una visita. La inmobiliaria es el único cliente: el comprador participa en una visita dirigida por el ejecutivo (rol `staff`). Todo es de ensayo: **no se envía ningún pedido, no se llama a una tienda y no se gasta nada**.

## Probarlo en un minuto

```sh
export BROWSER_PATH=/usr/bin/chromium     # o el ejecutable de tu navegador
node --test tests/offers-contract.test.js tests/offers-vendor.test.js
node tests/offers-ui.js                   # capturas en evidence/offers
```

Ejecuta `pnpm visita` y abre **Usar plano de ejemplo → Más opciones → Cotización**. El servidor de la visita monta la cotización y comparte la lectura de UF. Si faltan tarifas de despacho o armado, se muestran por separado como pendientes.

## Decisiones acordadas

- **Servidor:** `features/offers/http.js` exporta `async function handle(ctx)`, montado en `/api/visits/<saleId>/offers/<path>`. `ctx = {req, res, path, saleId, unitId, actor:{orgId, role}, store, sales, portfolio, dataDir, json}`. Sin segundo puerto.
- **Visor:** `public/offers/index.js` exporta `async function mount(host)` → `{run(name, args), destroy()}`. `run` devuelve `{ok:true, data}` o `{ok:false, reason}`. `host = {slot, scene, baseUrl, read(), preview(delta, revision), subscribe(fn), notify(text)}`.
- **Dinero en CLP enteros.** La UF se lee una vez al día con `createUFReader` y se muestra `{valor, fecha}`.
- **Se suma una sola vez:** catálogo (`state.quote.total`, ya sin las posiciones sustituidas), despacho y armado por vendedor (de las condiciones comerciales) y las piezas externas con sus propios servicios. `direct` es gasto del comprador, aparte del total. `owned` solo se dibuja. Si falta un costo o una confirmación, `totalClp` es `null`: nunca se estima.
- **Voz:** `run('readQuote', {})` → `{units, knownClp, totalClp, pending, ufClp, ufDate}`; `run('simulateCredit', {extraUf})` → `{monthlyDeltaUf, totalDeltaUf, assumptions}`. Los argumentos son los mismos que valida el servidor. Nunca devuelve el margen ni emite órdenes.
- **Propuesta, aprobación y orden:** el `hash` (sha256 de visita, versión, revisión, borrador y versión de condiciones) ata cada paso. Si cambia la visita, el borrador o las condiciones, aprobar u ordenar devuelve 409 «La aprobación quedó obsoleta». La orden es idempotente por `hash` y `requestId`: el doble clic devuelve la misma orden (`status:'test'`, `sentAt:null`).

## Flujo

1. **Condiciones (ejecutivo):** `PUT terms` con control optimista (`termsVersion`): costos de despacho y armado por vendedor, convenio, vigencia, referencia comparable con evidencia, comisión, costo variable y margen mínimo.
2. **Cotización**. El visor carga el módulo al abrir la cotización o al pedirla por voz. El panel consulta `read-quote` y `summary` cada vez que se abre. Mientras está visible agrupa los cambios del borrador y descarta respuestas de revisiones anteriores. Al cerrarse deja de escuchar cambios. Si ya existe una propuesta guardada al entrar, el visor carga el módulo y consulta solo `summary` para preparar la hoja imprimible.
3. **Guardar propuesta:** exige la visita guardada en 3D y sin borrador pendiente.
4. **Aprobar o rechazar:** el rechazo y su motivo quedan registrados.
5. **Orden de prueba:** exige una aprobación vigente y que la compuerta (`gate`) lo permita: costos por vendedor, convenio con fecha, disponibilidad verificada, externos confirmados, vigencia y contribución proyectada ≥ margen mínimo (> 0).
6. **Imprimir:** mientras exista una propuesta guardada, imprimir la página muestra solo `.offers-print`, la hoja generada desde `GET summary`.

## Qué ve el comprador y qué es interno

| Comprador (`public.js`) | Solo ejecutivo (`internal.js`) |
|---|---|
| Unidades, total, conocido frente a pendiente, UF con fecha | Comisión por venta completada |
| «Precio provisional» o «Total verificado» | Costo variable y contribución proyectada |
| Gastos directos aparte y piezas propias | Margen mínimo exigido |
| Ahorro frente a una referencia **con evidencia**, o «Sin evidencia» | Costos de despacho y armado por vendedor |
| Crédito hipotético | Lo cobrado de verdad (se registra a mano; parte en cero) |
| «El proveedor factura al comprador» | Motivos internos de la compuerta e historial |

`toPublic` copia con una lista explícita de campos. Ni `summary`, ni `readQuote`, ni el HTML impreso contienen `margin|commission|variableCost|terms|collected`; `terms` e `internal` responden 403 a quien no es `staff`. La vista interna se carga con `import()` solo cuando el ejecutivo pulsa «Vista interna», vive fuera del panel del comprador, no se imprime y no está disponible por voz.

## Cifras de referencia

- **Caso 604 (solo ensayo, UF fija de $40.000):** 15 piezas = $2.140.000 más $80.000 de servicios conocidos = 55,5 UF. Con la silla propia en `office:0`: 14 por comprar y 54 UF. Con un escritorio externo de $140.000 en `desk:0` sin despacho: `totalClp: null`. Al restaurar solo `desk:0` vuelve a 54 UF y conserva la silla.
- **Promoción:** una referencia de 60 UF con evidencia que cubre exactamente lo que se compra ahorra 6 UF. Si la referencia incluye una pieza que el comprador ya tiene, no equivale y no hay ahorro.
- **Relación comercial (hipótesis):** comisión de 4 UF menos costo variable de 1 UF = contribución proyectada de 3 UF. La silla propia no se suma otra vez.
- **Crédito:** 54 UF adicionales a 4,5 % nominal anual y 300 cuotas → 0,3001 UF al mes y 90,0449 UF en total, de los cuales 36,04 UF son intereses. Es **hipotético, sin seguros ni gastos, sujeto a evaluación del banco**.

## Fuentes

- **Res. Ex. SII N.º 53 del 25-05-2021** (https://www.sii.cl/normativa_legislacion/resoluciones/2021/reso53.pdf): ordena la hoja de equipamiento aportado por el arrendador (pernoctar, alimentarse, oficina). Es una referencia informativa; **no califica tributariamente el arriendo** y nunca certifica.
- **pdf.js** `pdfjs-dist@6.5.438` (Apache-2.0), para leer planos en PDF. Las copias de `public/offers/vendor/` se renombran a `.js` y `tests/offers-vendor.test.js` compara su sha256 con el paquete instalado.
- **BancoEstado:** el sitio bloquea los clientes automatizados y no está verificado. No se citan condiciones del banco.

## Variables

| Variable | Uso |
|---|---|
| `HABITA_DATA` | Carpeta de datos (`portfolio.json`, `sales/`, `offers/<ID8>.json`, modo 0600) |
| `PORT` | Puerto del servidor; `0` elige uno libre en las pruebas |
| `BROWSER_PATH` | Ejecutable del navegador para las pruebas de pantalla |
| `EVIDENCE` | Carpeta de capturas (por defecto `evidence/offers`) |

## Pendientes externos

- **Clemente (`customItems`):** `settings.customItems`, `patch.customItems`, `state.quote.externalLines` y el módulo `items`. Mientras la tienda no admita `customItems`, `features/offers/quote.js` lo quita del borrador antes de `store.preview` (la tienda real rechaza «Ajuste desconocido»). Las pruebas lo emulan con `tests/offers/fixtures.js`, marcado «solo ensayo».
- **Condiciones bancarias:** sin verificar. El crédito usa solo la fórmula de amortización francesa.

## Pruebas ajenas afectadas (no editadas: avisar a sus dueños)

Con el rol individual rechazado (403) y `?nuevo=departamento` redirigiendo a `?nuevo=proyecto`, fallan `tests/solar-render.js`, `tests/solar-site-ui.js` y `tests/daylight-ui.js`, que crean unidades con `role:'inversionista'` o abren `?rol=inversionista` / `?nuevo=departamento`. Pasan en la base `b4dc773`. `tests/experience.js` usa lo mismo, pero ya falla por tiempo de espera en la base.
