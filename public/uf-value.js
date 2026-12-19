// Centésimas de UF × centavos de peso. Se descarta la fracción de peso
// para que el tope en CLP nunca supere el monto ingresado.
export function convertUF(input, cents) {
  const match = input.trim().match(/^(\d{1,6})(?:[,.](\d{1,2}))?$/)
  if (!match || !Number.isSafeInteger(cents) || cents <= 0) return null
  const units = Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'))
  const pesos = Math.floor(units * cents / 10000)
  return pesos > 0 && pesos < 1e10 ? pesos : null
}
