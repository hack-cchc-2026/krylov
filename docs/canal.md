# Cotización por domicilio para comercios autorizados

El [adaptador](../checkout/partner.js) está desactivado por defecto. Este documento define el contrato que HABITA propone a cada comercio. Habilitarlo requiere que la tienda autorice un servicio compatible o que su equipo de integración implemente la traducción a su API. Las tiendas citadas corresponden al catálogo. La inclusión en esta tabla no implica un convenio ni acceso a sus sistemas.

Consulta el [mensaje para ventas a empresas y el plan de validación](piloto-logistico.md).

## Configuración del servidor

| Tienda del catálogo | URL HTTPS de cotización | Credencial de solo cotización |
| --- | --- | --- |
| IKEA Chile | `HABITA_IKEA_QUOTE_URL` | `HABITA_IKEA_QUOTE_TOKEN` |
| Rosen Chile | `HABITA_ROSEN_QUOTE_URL` | `HABITA_ROSEN_QUOTE_TOKEN` |
| Sodimac | `HABITA_SODIMAC_QUOTE_URL` | `HABITA_SODIMAC_QUOTE_TOKEN` |

TI configura en el entorno del servidor la URL exacta acordada y el token sin el prefijo `Bearer`. Usar un token independiente por tienda, sin permiso para reservar inventario, crear pedidos ni pagar. Mantener ambos valores fuera del navegador, de Git y de los registros. La URL debe apuntar al servicio autorizado de cotizaciones de ese comercio y carecer de credenciales incrustadas. Una ficha pública de producto no sirve como destino.

Si falta una de las dos variables de la tienda, `partnerQuote` devuelve `null` sin transmitir datos. Para desactivar el canal, quitar las variables del proceso y reiniciar el servidor.

## Solicitud del comprador

En **Pedidos → Verificar stock y despacho → Por tienda**, el comprador elige individualmente los comercios que recibirán la dirección. Todos vienen desmarcados. HABITA agrupa los SKU del portal con sus vendedores y cantidades. Por cada comercio elegido el servidor envía un único `POST` HTTPS con `Content-Type: application/json`, `Accept: application/json` y `Authorization: Bearer <token>`. No usa cookies, no sigue redirecciones y no reintenta automáticamente. El tiempo límite es de ocho segundos.

Cada consulta genera un UUID nuevo. El servicio debe vincularlo a la dirección y las líneas de esa solicitud. Los ejemplos de este documento usan valores ficticios.

```json
{
  "operation": "quote",
  "reference": "98534bc5-6d73-467f-baa9-c4006a6d1169",
  "currency": "CLP",
  "destination": {"street": "Calle de prueba", "number": "101", "district": "Ñuñoa"},
  "lines": [{"sku": "146410479", "qty": 2, "seller": "Sodimac"}]
}
```

La dirección incluye calle, número como texto y comuna chilena. El adaptador omite nombre, teléfono, correo, identificadores internos de sesión, historial, presupuesto y precios del catálogo. El servicio debe cotizar únicamente ese destino y esas referencias. Si necesita más precisión para comprometer un despacho, debe devolver un error y evitar una tarifa aproximada.

## Respuesta válida

Se espera HTTP 200, `application/json`, hasta 64 KiB. En los ejemplos, sustituir la fecha, la vigencia y la referencia por las de la consulta efectiva.

```json
{
  "reference": "98534bc5-6d73-467f-baa9-c4006a6d1169",
  "currency": "CLP",
  "scope": "address",
  "destinationMatched": true,
  "status": "quoted",
  "expiresAt": "2026-12-15T18:05:00Z",
  "date": "2026-12-18",
  "cost": 7990,
  "subtotal": 99980,
  "lines": [
    {"sku": "146410479", "qty": 2, "seller": "Sodimac", "available": 3, "subtotal": 99980}
  ]
}
```

- Tanto la cotización como el faltante requieren `scope` igual a `address` y `destinationMatched` verdadero. El comercio debe haber validado la calle, la numeración y la comuna en su sistema. Una respuesta regional, comunal o con dirección ambigua queda pendiente.
- La referencia debe coincidir con la de la solicitud. Cada SKU aparece una sola vez, con el mismo vendedor y cantidad pedida. Se acepta otro orden de líneas.
- `available` es la cantidad entera disponible para el domicilio. Todas las piezas deben cubrir la cantidad solicitada.
- Cada subtotal de línea incluye todas sus unidades con descuentos e impuestos aplicables. El subtotal de productos debe coincidir con la suma exacta de las líneas. Puede diferir del valor del catálogo. La interfaz debe comunicar cualquier cambio al comprador.
- `cost` es el despacho final del grupo completo para esa fecha y dirección, separado del subtotal. Los montos son enteros en CLP inferiores a 10.000.000.000. El despacho admite cero cuando sea gratuito. Cada subtotal debe ser positivo.
- `date` es una fecha civil válida `YYYY-MM-DD` desde hoy en Santiago. `expiresAt` es un instante UTC con sufijo `Z`, precisión de segundos o milisegundos y vigencia restante mayor que cero y de hasta 15 minutos. Vencida la cotización se requiere una consulta nueva.

El adaptador devuelve `date`, `cost`, `subtotal`, `expiresAt`, el instante de recepción `checkedAt` y `source` con valor `partner`. En la consulta detallada, `changed` indica diferencias por línea, incluso si se compensan en el subtotal. El monto con despacho aparece al cubrir toda la propuesta con precios iguales y entregas vigentes dentro del plazo. La cotización puede vencer o cambiar sin que exista una compra o reserva.

## Respuesta con faltantes

```json
{
  "reference": "98534bc5-6d73-467f-baa9-c4006a6d1169",
  "currency": "CLP",
  "scope": "address",
  "destinationMatched": true,
  "status": "unavailable",
  "expiresAt": "2026-12-15T18:05:00Z",
  "lines": [{"sku": "146410479", "qty": 2, "seller": "Sodimac", "available": 1}]
}
```

Se validan la referencia, moneda, vigencia y todas las líneas. Al menos una debe indicar menos unidades disponibles de las solicitadas. Se omiten la fecha, el costo y el subtotal global. HABITA devuelve `unavailable` verdadero, los SKU afectados en `skus` y la fuente `partner`. El modo detallado conserva la vigencia y la cantidad exacta que falta en `shortfall`.

Un error de red, una respuesta incompleta o una dirección sin cobertura dejan la verificación pendiente. Un fallo técnico nunca justifica declarar un quiebre de stock. El adaptador devuelve un error genérico sin el cuerpo remoto, la dirección ni las credenciales, y no guarda la solicitud. TI debe acordar con el comercio el manejo y la retención de datos en sus propios sistemas.

## Verificación local

Ejecutar `node --test tests/partner.test.js tests/store-check.test.js` y `pnpm domicilio` desde HABITA. Las pruebas usan respuestas en memoria y direcciones ficticias. La validación comercial con un servicio autorizado queda pendiente de disponer de ese canal.
