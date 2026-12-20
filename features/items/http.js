import {storeFor} from '../offers/http.js'
import {handle as listing, handlesListing} from '../listing/http.js'
import {handle as photo} from '../photo/http.js'

// Compartir la decisión de la sala, sin modificar la cotización. Las fichas
// por enlace solo se leen: la generación vuelve a pasar por la foto.
export function handle(ctx) {
  if (handlesListing(ctx.path)) return listing(ctx)
  return photo({...ctx,offers:storeFor(ctx)})
}
