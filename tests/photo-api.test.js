import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {readFileSync} from 'node:fs'
import {Readable} from 'node:stream'
import test from 'node:test'
import sharp from 'sharp'
import {finish,fitDimensions} from '../features/photo/generate.js'
import {handle} from '../features/photo/http.js'

const prefix='data:image/jpeg;base64,'
async function photo(width) {
  const data=await sharp({create:{width,height:96,channels:3,background:'#dae3db'}})
    .withExif({IFD0:{Artist:'Nombre privado'}}).jpeg().toBuffer()
  return prefix+data.toString('base64')
}
const image=await photo(128)
const leg={name:'Pata',shape:'leg',color:'#ac7852',material:'wood',size:[4,43,4],
  position:[20,28,15],rotation:[5,3,2],mirror:'xz',arch:12,bend:0}
const raw={name:'Silla de madera',inferred:'Patas estimadas por simetría.',parts:[leg,
  {...leg,name:'Asiento',shape:'box',size:[44,4,44],position:[0,51.5,0],rotation:[0,0,0],mirror:'none',arch:0}]}
const result=spec=>Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(spec)}]}]})
function setup(t) {
  const prev=process.env.OPENAI_API_KEY
  process.env.OPENAI_API_KEY='fixture'
  t.after(()=>{
    if(prev===undefined)delete process.env.OPENAI_API_KEY
    else process.env.OPENAI_API_KEY=prev
  })
  const calls=[]
  async function post(input={image},options={}) {
    const req=Readable.from([Buffer.from(JSON.stringify(input))])
    req.headers={'content-type':'application/json'}
    req.method='POST'
    const res=new EventEmitter()
    await handle({req,res,saleId:'VISIT604',actor:{role:'staff',orgId:'local'},path:'/generate',
      json:(res,body,status)=>{res.reply={body,status}},
      fetch:async (url,opts)=>{
        calls.push({url,...opts})
        return result(raw)
      },...options})
    return res.reply
  }
  return {post,calls}
}

test('la detección local no necesita clave ni envía la foto aun si no encuentra muebles',async t=>{
  const {post,calls}=setup(t)
  delete process.env.OPENAI_API_KEY
  assert.deepEqual(await post({image},{path:'/isolate'}),{status:200,body:{choices:[]}})
  assert.equal((await post()).status,503)
  assert.equal(calls.length,0)
})

test('solo se envían los píxeles elegidos y las instrucciones de HABITA a la API directa',async t=>{
  const {post,calls}=setup(t)
  const {status,body}=await post({image,target:'Silla',mode:'cut'})
  assert.equal(status,200)
  assert.deepEqual(Object.keys(body),['spec'])
  assert.equal(calls.length,1)
  const call=calls[0]
  assert.equal(call.url,'https://api.openai.com/v1/responses')
  assert.equal(call.headers.Authorization,'Bearer fixture')
  assert.equal(call.redirect,'error')
  const request=JSON.parse(call.body)
  assert.equal(request.model,'gpt-6.1-terra')
  assert.equal(request.store,false)
  assert.equal(request.text.format.strict,true)
  assert.equal(request.instructions,readFileSync(new URL('../features/photo/prompt.txt',import.meta.url),'utf8'))
  const [photo,description]=request.input[0].content
  assert.equal((await sharp(Buffer.from(photo.image_url.slice(prefix.length),'base64')).metadata()).exif,undefined)
  assert.match(description.text,/^Target: Silla\. Chair\./)
  assert.match(description.text,/Background was removed/)
  assert.equal(body.spec.parts.length,5)
  const [first,,,last,seat]=body.spec.parts
  assert.deepEqual(first.position,[20,21.5,15])
  assert.deepEqual(last.position,[-20,21.5,-15])
  assert.deepEqual(last.rotation,[-5,3,-2])
  assert.equal(last.arch,-12)
  assert.equal('mirror' in last,false)
  assert.deepEqual(seat.size,[44,4,44])
  assert.deepEqual(seat.position,[0,45,0])
  await post()
  assert.match(JSON.parse(calls[1].body).input[0].content[1].text,/^Target: Auto\./)
})

test('rechaza fotos inválidas, controles del proveedor y visitas no editables antes de enviar',async t=>{
  const {post,calls}=setup(t)
  for(const input of [{image,model:'otro'},{image,key:'secreto'},{image,mode:'custom'},{image,target:'desconocido'},
    {image:prefix+'YWJj'},{image:'https://example.com'},{image:await photo(769)}])
    assert.equal((await post(input)).status,400)
  assert.equal((await post({image:'a'.repeat(1600000)})).status,413)
  assert.equal((await post({image:await photo(1801)},{path:'/isolate'})).status,400)
  assert.equal((await post({image},{actor:{role:'buyer'}})).status,403)
  for(const state of [{approved:true},{prepared:true}])
    assert.equal((await post({image},{store:{get:()=>state}})).status,409)
  assert.equal((await post({image},{offers:{read:()=>({decision:{status:'approved'}})}})).status,409)
  assert.equal(calls.length,0)
})

test('no acepta geometría arbitraria ni filtra errores del servicio externo',async t=>{
  const {post}=setup(t)
  for(const patch of [{shape:'script'},{material:'desconocido'},{position:[0,0,Infinity]},{size:[0,1,1]},
    {rotation:[0,0]},{color:'red'},{mirror:'xy'},{bend:null},{arch:undefined},{name:'<img>'},{source:'extra'}])
    assert.throws(()=>finish({...raw,parts:[{...leg,...patch}]}))
  assert.throws(()=>finish({...raw,parts:Array(25).fill(leg)}))
  for(const fetch of [
    async()=>{throw Error('fixture privado')},
    async()=>Response.json({error:{message:'fixture privado'}},{status:401}),
    async()=>result({...raw,parts:[]}),
    async()=>Response.json({status:'incomplete'})
  ]) {
    const {status,body}=await post({image},{fetch})
    assert.equal(status,502)
    assert.deepEqual(body,{error:'No se pudo generar el mueble. Intenta con otra foto.'})
  }
})

test('una generación por visita, cancelación al salir y descarte de respuestas tardías',async t=>{
  const {post,calls}=setup(t)
  const res=new EventEmitter()
  const start=Promise.withResolvers()
  const pending=post({image},{res,fetch:async (_,options)=>{
    start.resolve(options.signal)
    return new Promise((resolve,reject)=>options.signal.addEventListener('abort',reject,{once:true}))
  }})
  const signal=await start.promise
  assert.equal((await post()).status,429)
  assert.equal((await post({image},{saleId:'VISIT603'})).status,200)
  res.emit('close')
  assert.equal(signal.aborted,true)
  await pending
  let version=0
  assert.equal((await post({image},{store:{get:()=>({version:++version})}})).status,409)
  assert.equal((await post()).status,200)
  assert.equal(calls.length,3)
})

const extent=(parts,i)=>Math.max(...parts.map(p=>p.position[i]+p.size[i]/2))-Math.min(...parts.map(p=>p.position[i]-p.size[i]/2))
const near=(a,b)=>assert.ok(Math.abs(a-b)<.05,a+' ≠ '+b)

test('las medidas de la ficha llegan como indicación y el modelo queda a esa escala',async t=>{
  const {post,calls}=setup(t)
  const dimensions={width:88,depth:null,height:95}
  const {status,body}=await post({image,target:'Silla',dimensions})
  assert.equal(status,200)
  const text=JSON.parse(calls[0].body).input[0].content[1].text
  assert.match(text,/Seller-declared overall size of this product: width 88 cm \(X\), height 95 cm \(Y\)\./)
  assert.doesNotMatch(text,/depth/)
  // Solo se envían la imagen y el texto: ni la URL ni la tienda viajan al proveedor.
  assert.deepEqual(JSON.parse(calls[0].body).input[0].content.map(part=>part.type),['input_image','input_text'])
  const plain=finish(raw)
  near(extent(body.spec.parts,0),88)
  near(extent(body.spec.parts,1),95)
  const mean=(88/extent(plain.parts,0)+95/extent(plain.parts,1))/2
  near(extent(body.spec.parts,2),extent(plain.parts,2)*mean)
  assert.ok(body.spec.parts.every(p=>p.position[1]-p.size[1]/2>=-.01))
})

test('rechaza medidas fuera de rango o con otra forma antes de enviar',async t=>{
  const {post,calls}=setup(t)
  for(const dimensions of [{width:0,depth:null,height:null},{width:501,depth:1,height:1},{width:90,depth:40},
    {width:null,depth:null,height:null},{width:'90',depth:null,height:null},[90,40,70],'90x40x70',
    {width:90,depth:40,height:70,extra:1}])
    assert.equal((await post({image,dimensions})).status,400,JSON.stringify(dimensions))
  assert.equal((await post({image,dimensions:null})).status,200)
  assert.equal(calls.length,1)
})

test('fitDimensions escala por eje y deja el modelo apoyado y centrado',()=>{
  const plain=finish(raw)
  assert.equal(fitDimensions(plain,null),plain)
  const fitted=fitDimensions(plain,{width:120,depth:60,height:75})
  near(extent(fitted.parts,0),120)
  near(extent(fitted.parts,1),75)
  near(extent(fitted.parts,2),60)
  near(Math.min(...fitted.parts.map(p=>p.position[1]-p.size[1]/2)),0)
  near(Math.max(...fitted.parts.map(p=>p.position[0]+p.size[0]/2)),60)
  assert.equal(fitted.name,plain.name)
})
