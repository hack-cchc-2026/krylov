import {mountPhoto} from '../photo/panel.js'

export function mount(host) {
  const panel=mountPhoto(host)
  return {
    photoOnly:true,
    run(name,args) {
      if(name==='moveFurniture') {
        panel.edit(args.index)
        return {ok:true}
      }
      if(name==='focusPhoto') {
        panel.edit(null,args?.photoIndex)
        return {ok:true,photoOpened:true}
      }
      if(name==='openPhoto' || name==='placeOwnedItem') {
        panel.open()
        return {ok:true,photoOpened:true}
      }
      return {ok:false,reason:'Elige una foto en la visita.'}
    },
    destroy:panel.destroy
  }
}
