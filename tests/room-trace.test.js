import {test} from 'node:test'
import assert from 'node:assert/strict'
import {tracePlan,enclosedArea,verifyPlan} from '../public/plan-trace.js'
import {drawing} from '../public/plan-lines.js'
import {floorShape} from '../public/floor-shape.js'

// Estampa sintética independiente de las láminas de las inmobiliarias.
// El relleno de los muebles es más oscuro que los muros y tiene textura.
function brochure(flipX=false,flipY=false) {
  const width=600,height=480,data=new Uint8ClampedArray(width*height*4).fill(255)
  function paint(x,y,w,h,tone){
    for(let a=x;a<x+w;a++)for(let b=y;b<y+h;b++){
      const p=4*((flipY?height-1-b:b)*width+(flipX?width-1-a:a))
      data.fill(typeof tone==='function'?tone(a,b):tone,p,p+3)
    }
  }
  for(const [x,y,w,h] of [[56,56,488,8],[56,56,8,368],[536,56,8,368],[56,416,160,8],[264,416,280,8],
    [296,56,8,260],[296,368,8,55],[300,235,116,8],[466,235,78,8]])paint(x,y,w,h,106)
  for(const [x,y,w,h] of [[110,94,104,115],[354,92,115,108],[372,294,74,92]])
    paint(x,y,w,h,(a,b)=>15+(a*13+b*23)%42)
  return {data,width,height}
}
test('la segunda lectura conserva la fachada y los vanos de una lámina con muebles en los dos espejos',()=>{
  for(const [x,y] of [[false,false],[true,false],[false,true]]){
    const image=brochure(x,y)
    const plan=tracePlan(image,48)
    assert.equal(plan.estimated,true)
    assert.deepEqual(plan.frame,{x:60,y:60,width:480,height:360})
    assert.equal(plan.rooms.length,3)
    assert.equal(enclosedArea(plan),48)
    assert.equal(verifyPlan(plan,48).status,'pending')
    const {spans,fallback}=floorShape(plan)
    assert.equal(fallback,false)
    const door=spans.find(s=>s.out)
    assert.ok(door && Math.abs(door.b-door.a-.8)<.03)
    assert.equal(Math.sign(door.a+door.b),x?1:-1)
    assert.equal(Math.sign(door.d),y?-1:1)
  }
})
test('la segunda lectura exige apoyos en ambas direcciones y no inventa una fachada en blanco',()=>{
  const image=brochure()
  image.data.fill(255)
  assert.equal(drawing(image,50),undefined)
  assert.throws(()=>tracePlan(image,50),/perímetro/)
})
