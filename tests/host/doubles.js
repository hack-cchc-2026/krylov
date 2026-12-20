// Sustituye la extensión de la tienda de Clemente solo al probar con dobles.
import {copyFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'

function quoteFor(quote,items){
  if(!items)return quote
  const lines=quote.lines.filter(line=>!items.some(item=>item.slot===line.kind+':0'))
  const schedule=quote.schedule.map(group=>{
    const rows=lines.filter(line=>group.skus.includes(line.sku))
    return {...group,skus:rows.map(line=>line.sku),subtotal:rows.reduce((n,l)=>n+l.subtotal,0)}
  }).filter(group=>group.skus.length)
  const total=lines.reduce((n,line)=>n+line.subtotal,0)
  const externalLines=items.filter(item=>item.mode==='external').map(({id,kind,mode,unitClp})=>
    ({id,kind,mode,qty:1,unitClp,deliveryClp:null,assemblyClp:0,status:'pending'}))
  return {...quote,units:lines.reduce((n,line)=>n+line.qty,0),total,products:total,lines,schedule,externalLines}
}

function withItems(createStore){
  return (dir,reader,day,getUnit,sales)=>{
    // Una clave de prueba evita que una copia ya integrada interprete dos veces la pieza.
    const store=createStore(dir,reader,day,getUnit,{...sales,save(state,quote){
      sales.save(state,quote && quoteFor(quote,state.settings.fixtureItems))
    }})
    function patchFor({customItems,...patch}){
      return customItems===undefined?patch:{...patch,fixtureItems:customItems}
    }
    function view(state){
      const {fixtureItems,...settings}=state.settings
      if(!fixtureItems)return state
      return {...state,settings:{...settings,customItems:fixtureItems},quote:quoteFor(state.quote,fixtureItems)}
    }
    return {
      get:id=>view(store.get(id)),
      prepared:store.prepared,
      preview:(id,patch)=>view(store.preview(id,patchFor(patch))),
      act:async(id,action)=>view(await store.act(id,action.patch?{...action,patch:patchFor(action.patch)}:action))
    }
  }
}

export async function doubles(dataDir,keys,createStore){
  const moduleRoot=join(dataDir,'modules')
  for(const key of keys){
    if(!['items','offers'].includes(key))throw new Error('Módulo de prueba desconocido')
    for(const [folder,file] of [['features','http'],['public','index']]){
      const target=join(moduleRoot,folder,key)
      await mkdir(target,{recursive:true})
      await copyFile(new URL('./'+key+'-'+file+'.js',import.meta.url),join(target,file+'.js'))
    }
  }
  return {moduleRoot,storeFactory:keys.includes('items')?withItems(createStore):createStore}
}
