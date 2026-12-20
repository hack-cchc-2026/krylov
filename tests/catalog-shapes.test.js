import test from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Raycaster, Vector3 } from 'three'
import { planListings as listings } from '../market/catalog.js'
import { expanded } from '../market/shops.js'
import { furniture, furnished } from '../public/objects.js'
import { furnitureCache } from '../public/furniture-cache.js'
import { marketStyles } from '../public/styles.js'

const product = sku => listings.find(item=>item.sku===sku)
const catalog = [...listings,...expanded.filter(item=>item.kind!=='extra')]

test('el catálogo completo mantiene la huella y altura de cada ficha sin la ambientación',()=>{
  for(const item of catalog) {
    const bounds=new Box3()
    for(const mesh of furniture(item).children) {
      if(mesh.material.name==='contact') continue
      for(const attr of Object.values(mesh.geometry.attributes))
        assert.ok(attr.array.every(Number.isFinite),item.sku)
      bounds.expandByObject(mesh,true)
    }
    const size=bounds.getSize(new Vector3()).multiplyScalar(100)
    assert.ok(size.distanceTo(new Vector3(item.width,item.height,item.depth))<.001,item.sku)
    assert.ok(Math.abs(bounds.min.y)<.0001,item.sku)
  }
})

// Una sonda desde el frente distingue un nicho abierto de un cajón cerrado.
function front(sku,x,y) {
  const model=furniture(product(sku))
  const ray=new Raycaster(new Vector3(x,y,2),new Vector3(0,0,-1))
  return ray.intersectObjects(model.children).find(hit=>hit.object.material.name!=='contact')
}

test('RT3019BL tiene un nicho superior, un frente blanco abajo y espacio entre las patas',()=>{
  const sku='1248665524'
  assert.ok(front(sku,0,.475).point.z<-.15)
  const drawer=front(sku,0,.28)
  assert.ok(drawer.point.z>.16)
  const tint=drawer.object.geometry.attributes.color
  const i=drawer.face.a
  assert.ok(Math.min(tint.getX(i),tint.getY(i),tint.getZ(i))>.78)
  assert.equal(front(sku,0,.095),undefined)
})

test('Oslo tiene dos reposapiés bajos tapizados en chocolate',()=>{
  for(const x of [-.30,.30]) {
    const hit=front('2994',x,.175)
    assert.ok(hit.point.z>.395)
    assert.equal(hit.object.material.name,'hide')
    const color=hit.object.geometry.attributes.color
    const i=hit.face.a
    assert.ok(color.getX(i)>color.getY(i) && color.getX(i)<.17)
  }
})

test('las bases Rosen conservan altura, ubicación de las patas y división central',()=>{
  for (const [sku,leg,base,split] of [['16015895',.15,.18,true],['16012317',.19,.18,true],['16023401',.19,.16,false]]) {
    assert.equal(front(sku,0,leg+base/2)===undefined,split,sku)
    assert.equal(front(sku,.35,leg-.008),undefined,sku)
    assert.ok(front(sku,.35,leg+.008),sku)
    assert.ok(front(sku,.68,leg/2),sku)
    assert.ok(front(sku,.35,leg+base-.01).point.z<front(sku,.35,leg+base+.013).point.z,sku)
  }
})

test('cambiar cama mantiene la paleta del estilo en creación directa y al reutilizar mallas',()=>{
  const beds=listings.filter(item=>item.kind==='bed')
  const {instance}=furnitureCache()
  const runner=group=>{
    let buffer
    group.traverse(node=>{
      if(node.material?.name==='cloth') buffer=node.geometry
    })
    assert.ok(buffer)
    return buffer
  }
  for(const style of [...Object.keys(marketStyles),'natural']) {
    let palette
    for(const item of beds) {
      const geometry=runner(instance(item,null,style))
      const colors=geometry.attributes.color.array
      const direct=runner(furnished(item,null,style)).attributes.color.array
      assert.equal(colors.length,direct.length)
      assert.ok(colors.every((value,i)=>Math.abs(value-direct[i])<1e-6),style+' '+item.sku)
      // La cama de 190 cm cambia los pliegues. Quitar la sombra local para
      // comparar el tinte de cada punto de la manta, incluido su ribete.
      const {vertex,dye}=geometry.userData.accents[0]
      const tint=[]
      for(let i=0;i<dye.length;i+=2) if(dye[i]) {
        const offset=3*(vertex+i/2)
        for(let j=0;j<3;j++) tint.push(colors[offset+j]/dye[i+1])
      }
      palette??=tint
      assert.ok(tint.length && tint.length===palette.length)
      assert.ok(tint.every((value,i)=>Math.abs(value-palette[i])<1e-6),style+' '+item.sku)
    }
  }
})
