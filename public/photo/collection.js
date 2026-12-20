// Las propuestas anteriores conservan el campo individual. Los dos campos
// se envían juntos porque los parches se combinan durante toda la edición.
export const maxPhotoModels=24

export function photoModels(settings) {
  if(settings?.photoModels?.length)return settings.photoModels
  return settings?.photoModel ? [settings.photoModel] : []
}

export function photoPatch(models) {
  return models.length>1 ? {photoModels:models,photoModel:null} :
    {photoModels:[],photoModel:models[0] ?? null}
}

// Fijar las posiciones automáticas al cambiar la colección. Así la sala
// no se reorganiza al agregar una pieza, quitar otra o mover el catálogo.
export function placedModels(settings,scene) {
  return photoModels(settings).map((model,i)=>{
    if(model.transform)return model
    const current=scene.photoModel(i)
    if(!current)return model
    const {x,z,angle=0}=current.place
    const {width,depth,height}=current.item
    return {...model,transform:{x,z,angle,width,depth,height}}
  })
}
