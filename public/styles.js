export const styles = {
  natural: { title: 'Natural', choices: { sofa: 'SOFA-1', dining: 'DINING-1', night: 'NIGHT-1', rug: 'RUG-1', coffee: 'COFFEE-1', chair: 'CHAIR-1' } },
  clay: { title: 'Arcilla', choices: { sofa: 'SOFA-2', dining: 'DINING-2', night: 'NIGHT-2', rug: 'RUG-2', coffee: 'COFFEE-3', chair: 'CHAIR-2' } },
  olive: { title: 'Oliva', choices: { sofa: 'SOFA-3', dining: 'DINING-2', night: 'NIGHT-2', rug: 'RUG-1', coffee: 'COFFEE-2', chair: 'CHAIR-2' } },
}

// En la sala de ventas, las muestras describen el ambiente. El cotizador
// elige las referencias vigentes por separado y respeta las piezas protegidas.
export const marketStyles = {
  natural: {
    title: 'Natural',
    description: 'Beige claro, maderas suaves y textiles cálidos.',
    palette: ['#ecdfca','#c59a68','#ab6b36'],
    aliases: ['orgánico','minimalismo cálido','organic modern'],
  },
  clay: {
    title: 'Arcilla',
    description: 'Terracota, alfombra naranjo y detalles negros.',
    palette: ['#e5b289','#b55832','#372b24'],
    aliases: ['terracota','tierra','terroso'],
  },
  olive: {
    title: 'Oliva',
    description: 'Verde oliva, café oscuro y tramas beige.',
    palette: ['#d5c7a9','#747347','#795036'],
    aliases: ['verde oliva','biofílico','botánico'],
  },
  japandi: {
    title: 'Japandi',
    description: 'Líneas bajas, bambú, yute y madera oscura.',
    palette: ['#e2dace','#b7a07f','#49392e'],
    aliases: ['japonés','japonesa','wabi sabi','zen'],
  },
  nordic: {
    title: 'Nórdico',
    description: 'Gris piedra, roble claro y acentos azul humo.',
    palette: ['#f4efe4','#bcbcb2','#6b8998'],
    aliases: ['nórdica','escandinavo','escandinava','scandi'],
  },
  midcentury: {
    title: 'Mid-century',
    description: 'Terracota, tonos nogal y acentos mostaza.',
    palette: ['#e3a539','#b56037','#563422'],
    aliases: ['mid century','mid century modern','retro','años 50','años 60'],
  },
  coastal: {
    title: 'Costa',
    description: 'Menta, fibras vegetales y textiles azul mar.',
    palette: ['#f2ecda','#a6b9aa','#305878'],
    aliases: ['costero','costera','mediterráneo','mediterránea','playero'],
  },
  burgundy: {
    title: 'Burdeos',
    description: 'Borgoña, café chocolate y contrastes negros.',
    palette: ['#e1c4ad','#772f40','#41271f'],
    aliases: ['borgoña','burdeo','bordeaux','vino tinto','chocolate'],
  },
}
