# Presupuestar una unidad en UF

En **Preferencias → Calcular en UF**, ingresa el monto sin separador de miles, por ejemplo «60» o «60,50». Verás el tope equivalente en pesos y el enlace al Servicio de Impuestos Internos (SII). Pulsa **Usar** o Enter para llevar el monto al borrador. Al cerrar el cálculo sin aceptar, el presupuesto en pesos queda intacto.

También puedes escribir al agente «Estilo Japandi, con escritorio y presupuesto de 60 UF». La respuesta indica el tope en pesos, la fuente y el día utilizados. «¿Cuál es la UF de hoy?» y «¿Cuánto son 60 UF?» son consultas, por lo que conservan la propuesta. Los importes en UF se procesan con reglas locales en todos los modos del agente. Para precios por pieza, usa pesos.

**Crear propuesta** o **Aplicar cambios** guarda el presupuesto en pesos. El valor queda fijo aunque varíe la UF. Para actualizarlo, vuelve a calcularlo. El presupuesto cubre los productos. Despacho y armado se revisan por separado.

## Fuente y cálculo

El servidor consulta la [tabla de UF del SII](https://www.sii.cl/valores_y_fechas/uf/uf2026.htm) del año en curso a petición del usuario. Solo solicita la página anual pública. La consulta excluye el monto, el mensaje, la comuna y la sesión. Los valores de las tablas mensual y anual deben coincidir en el día civil de Santiago. La lectura exitosa se conserva en memoria hasta el cambio de día o el reinicio del servidor.

El campo admite hasta dos decimales con coma o punto. El cálculo usa centésimas de UF y centavos de peso. Se descarta cualquier fracción de peso para respetar el tope. Por ejemplo, el 16 de diciembre de 2026 la [UF del SII](https://www.sii.cl/valores_y_fechas/uf/uf2026.htm) fue de $41.558,04. Para 60 UF, HABITA fijó un máximo de $2.493.482 en productos.

Si la tabla cambia de formato, falta el día o se interrumpe la conexión antes de la primera lectura, HABITA permite seguir en pesos. Si un chat permanece abierto durante el cambio de día, actualiza la sesión antes de volver a calcular. El indicador requiere acceso a internet para su primera lectura diaria.

## Comprobación

- `node --test tests/uf.test.js` cubre fecha, tablas discordantes, reutilización diaria, conversión, ambigüedades y borradores del agente.
- `node tests/uf-ui.js` abre Chrome en una sesión temporal y consulta el SII. Comprueba el cálculo a cuatro anchos, el rechazo de un número ambiguo, la confirmación por teclado, el modo sin conexión con una respuesta 503 controlada y el guardado final en pesos. Las capturas se escriben en `evidence/uf/`.
