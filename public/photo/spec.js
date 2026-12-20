// Por cada mueble solo se conservan las piezas del modelo,
// en centímetros, sin la imagen, su recorte ni la respuesta textual.
export const targets=['Auto','Silla','Sillón','Sofá','Mesa','Mesa de centro','Cama','Lavadora']

export function validPhotoName(name) {
  return typeof name==='string' && !!name.trim() && name.length<=96 &&
    !/[<>\x00-\x1f]|data:|base64|https?:/i.test(name)
}

// El plano trabaja en metros y las fichas del catálogo en centímetros.
// La altura disponible y las huellas se verifican con el plano de la unidad.
export function validTransform(t,fromListing=false) {
  const between=(n,min,max)=>Number.isFinite(n) && n>=min && n<=max
  return !!t && typeof t==='object' && !Array.isArray(t) && Object.keys(t).length===6 &&
    between(t.x,-100,100) && between(t.z,-100,100) && Number.isFinite(t.angle) && t.angle>=0 && t.angle<360 &&
    [t.width,t.depth,t.height].every(n=>between(n,fromListing?1:5,600))
}

// source es opcional: tienda, enlace y medidas declaradas del producto.
export function packModel({name,parts},target,source) {
  const round=n=>Math.round(n*1000)/1000
  return {name,target,...(source && {source}),parts:parts.map(p=>[
    p.name.slice(0,36),p.shape,p.color,p.material,
    ...[...p.size,...p.position,...p.rotation,p.bend,p.arch].map(round)
  ])}
}
export function unpackModel({name,parts,transform,source}) {
  return {name,...(transform && {transform}),...(source && {source}),parts:parts.map(row=>({
    name:row[0],shape:row[1],color:row[2],material:row[3],
    size:row.slice(4,7),position:row.slice(7,10),rotation:row.slice(10,13),bend:row[13],arch:row[14]
  }))}
}

// Tipo de pieza sugerido por el nombre del producto. Gana la palabra que
// aparece primero: «Silla de escritorio» es una silla y «Sofá cama», un sofá.
const kinds=[['Lavadora',/lavadora|secadora|lavaseca/],['Mesa de centro',/mesa (de )?(centro|lateral|arrimo|auxiliar)|mesa ratona|mesita/],
  ['Sofá',/sof[aá]|futon|fut[oó]n|seccional/],['Sillón',/sill[oó]n|poltrona|butaca|berg[eè]re/],['Silla',/silla|taburete|piso de bar|banqueta/],
  ['Cama',/cama|box spring|camarote/],['Mesa',/mesa|escritorio|comedor/]]
export function guessTarget(title='') {
  const text=String(title).toLowerCase()
  let best='Auto',at=Infinity
  for(const [kind,pattern] of kinds) {
    const index=text.search(pattern)
    if(index>=0 && index<at) {
      best=kind
      at=index
    }
  }
  return best
}
