import test from 'node:test'
import assert from 'node:assert/strict'
import { listings } from '../market/catalog.js'
import { furnished } from '../public/objects.js'
import { furnitureCache } from '../public/furniture-cache.js'

const product = kind => listings.find(item=>item.kind===kind)
function meshes(group){
  const list=[]
  group.traverse(node=>{if(node.isMesh)list.push(node.geometry)})
  return list
}

test('un cambio de acentos conserva la malla original y devuelve exactamente los colores del SKU',()=>{
  const {instance}=furnitureCache()
  for(const kind of ['sofa','bed']){
    const item=product(kind)
    const initial=instance(item,null,'natural')
    const geometry=meshes(initial)
    const base=geometry.map(g=>g.attributes.color?.array.slice())
    let previous=initial
    for(const style of ['japandi','burgundy','natural']){
      const next=instance(item,null,style,previous)
      assert.equal(instance(item,null,style,next),next)
      const expected=meshes(furnished(item,null,style))
      for(const [i,g] of meshes(next).entries()){
        assert.equal(g,geometry[i])
        const colors=g.attributes.color?.array
        if(!colors)continue
        if(style==='natural')assert.deepEqual(colors,base[i])
        else {
          const reference=expected[i].attributes.color.array
          assert.ok(colors.every((v,j)=>Math.abs(v-reference[j])<1e-6),kind+' · '+style+' · '+i)
        }
      }
      previous=next
    }
  }
})

test('una referencia puede salir dos veces y cambiar la TV mantiene su posición sobre el rack',()=>{
  const {instance}=furnitureCache()
  const chair=product('chair')
  const a=instance(chair), b=instance(chair)
  assert.notEqual(a,b)
  assert.equal(a.children[0].geometry,b.children[0].geometry)
  const rack=product('console')
  const [first,next]=listings.filter(p=>p.kind==='tv')
  const original=instance(rack,first)
  const replacement=instance(rack,next,null,original)
  assert.notEqual(original,replacement)
  assert.equal(original.children[0].geometry,replacement.children[0].geometry)
  const screen=group=>group.children.find(o=>o.userData.kind==='tv')
  assert.equal(screen(original).name,first.sku)
  assert.equal(screen(replacement).name,next.sku)
  assert.equal(screen(replacement).position.y,rack.height/100)
})
