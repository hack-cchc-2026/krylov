import test from 'node:test'
import assert from 'node:assert/strict'
import { productsText } from '../public/host/product-detail.js'
import {createActions} from '../public/host/actions.js'
import {planTurn} from '../public/host/plan.js'
import {validCall,visitCommands,spokenCommands,voiceTools} from '../public/host/commands.js'
import {propose} from '../public/host/alternatives.js'

test('la diferencia corresponde a la cantidad cotizada, incluso con dos sillas',()=>{
  assert.equal(productsText({kind:'chair',qty:2,subtotal:25980},-94000),
    '2 sillas · $25.980 el par · $94.000 menos en productos')
})

const operation=(name,args={})=>({name,args})
const search=operation('findProducts',{kind:'fridge',sort:'cheapest',maxWidthCm:65})
const choose=operation('replaceObject',{position:1})
const camera=operation('focusObject',{kind:'fridge',zoom:'out'})
const lighting=operation('setLighting',{lighting:'night'})

test('un importe explícito puede tener siete cifras y la hora siempre corresponde al reloj del plano',()=>{
  for (const text of ['Ajusta el presupuesto a 1900000','Presupuesto $1.900.000','Tope de 1,9 millones',
    'ajusta el presupuesto a 1 millón 900,000 pesos.','Fija mi presupuesto en 1900 mil'])
    assert.deepEqual(visitCommands(text),[operation('previewDesign',{budgetClp:1_900_000})],text)
  assert.deepEqual(visitCommands('Presupuesto 1.955.000 con servicios'),[operation('previewDesign',{totalClp:1_955_000})])
  for (const text of ['Mi teléfono 99999999','1900000','Rut 9999999','Ajusta el presupuesto a 9999999 correo'])
    assert.ok(!visitCommands(text))
  for (const text of ['Pon las 18:00','Pon las 18 horas','Pon las 6 de la tarde'])
    assert.deepEqual(visitCommands(text),[operation('setLighting',{lighting:'time',minute:1080})])
  assert.deepEqual(visitCommands('Ajusta la hora a las 19:37'),[operation('setLighting',{lighting:'time',minute:1177})])
  assert.deepEqual(visitCommands('Pon el atardecer'),[operation('setLighting',{lighting:'sunset'})])
  for (const text of ['Pon las 24:00','Pon las 18:60','No pongas el atardecer']) assert.ok(!visitCommands(text))
  for (const args of [{lighting:'time'},{lighting:'time',minute:1440},{lighting:'sunset',minute:13}])
    assert.equal(validCall(operation('setLighting',args)),false)
})

test('las recomendaciones no sustituyen y los extremos de precio respetan el orden de la frase',()=>{
  const first=operation('replaceObject',{kind:'washer',sort:'cheapest'})
  const second=operation('replaceObject',{kind:'fridge',sort:'expensive'})
  assert.deepEqual(visitCommands('Recomienda una lavadora'),[operation('findProducts',{kind:'washer',recommend:true})])
  for (const phrase of ['Pon la lavadora más bararta y el refrigerador más caro',
    'Elige la lavadora más económica, luego el refri más caro','con la lavadora más barata y el refrigerador más caro.'])
    assert.deepEqual(planTurn(spokenCommands(phrase)),[first,second],phrase)
  assert.deepEqual(planTurn(visitCommands('Prueba el refri más caro y la lavadora más barata')),[second,first])
  assert.deepEqual(planTurn(visitCommands('Pon el atardecer y luego recomienda una lavadora')),[
    operation('setLighting',{lighting:'sunset'}),operation('findProducts',{kind:'washer',recommend:true})])
  assert.deepEqual(planTurn(visitCommands('Ajusta el presupuesto a 1950000 y pon las 17:15')),[
    operation('previewDesign',{budgetClp:1_950_000}),operation('setLighting',{lighting:'time',minute:1035})])
  assert.deepEqual(visitCommands('Pon la 2'),[operation('previewAlternative',{position:2})])
  assert.deepEqual(planTurn(visitCommands('Ver camas, mesas y refrigeradores')).map(c=>c.args.kind),['bed','coffee','fridge'])
  assert.ok(!planTurn([first,first]))
  assert.ok(!spokenCommands('con mi silla propia'))
})

test('un plan con búsqueda, posición, cámara y luz se ordena y no pierde la selección',()=>{
  assert.deepEqual(planTurn([camera,choose,lighting,search]),[
    operation('replaceObject',{...search.args,position:1,zoom:'out'}),lighting,
  ])
  assert.deepEqual(planTurn([operation('showAlternatives',{kind:'fridge'}),operation('previewAlternative',{position:1})]),
    [operation('replaceObject',{kind:'fridge',position:1})])
  for (const text of ['refrigerador uno','refrigerador 1','prueba el refrigerador primero'])
    assert.deepEqual(visitCommands(text),[operation('replaceObject',{kind:'fridge',position:1})])
  assert.deepEqual(visitCommands('sofá dos'),[operation('replaceObject',{kind:'sofa',position:2})])
  assert.deepEqual(visitCommands('Prueba otro sofá'),[operation('replaceObject',{kind:'sofa',another:true})])
  assert.equal(validCall(operation('replaceObject',{another:true,position:1})),false)
  assert.deepEqual(visitCommands('lavadora 3'),[operation('replaceObject',{kind:'washer',position:3})])
  assert.equal(visitCommands('busca un refrigerador de 60 cm'),null)
})

test('la instrucción completa se rechaza ante contradicción, duplicado o parámetro ajeno',()=>{
  for (const invalid of [
    [search,operation('replaceObject',{kind:'bed',position:1})],
    [search,operation('replaceObject',{sort:'expensive'})],
    [search,operation('focusObject',{kind:'tv'})],
    [search,operation('showAlternatives',{kind:'fridge'})],
    [choose,operation('previewAlternative',{position:1})],
    [search,operation('submitOrder')],[search,operation('replaceObject',{sku:'inventado'})],
    [choose,operation('focusObject',{instance:0})],
  ]) assert.equal(planTurn(invalid),undefined)
  for (const args of [{maxDepthCm:0},{maxWidthCm:Infinity},{maxHeightCm:3000},{maxUnitClp:1.2},
    {query:'https://privado'},{query:'nombre@correo'},{query:'producto'.repeat(20)},{sort:'__proto__'},
    {position:1,original:true},{kind:'constructor'},{position:'1'},{position:1.5},{cheaperOnly:'true'}])
    assert.equal(validCall(operation('replaceObject',args)),false)
})

function fixture() {
  const catalog=[120000,140000,80000].map((price,i)=>({
    kind:'fridge',sku:'modelo-'+i,name:'privado@example.com',status:'listed',
    image:'https://privado',width:50+i,height:160,depth:58,price,
  }))
  const facts={unit:{id:'unidad-secreta'},margin:951734,contact:'privado@example.com',catalog}
  const settings={locks:[],choices:{fridge:'modelo-0'},work:true,customItems:[{slot:'office:0',id:'silla-privada'}]}
  let revision=0,list,focused
  const changes=[]
  function read(){
    const current=catalog.find(p=>p.sku===settings.choices.fridge)
    const alternatives={fridge:catalog.filter(p=>p!==current).map(({sku})=>({sku,feasible:true}))}
    const quote={total:current.price,feasible:true,lines:[{...current,qty:1}],externalLines:[{url:'https://privado'}]}
    return {revision,state:{...facts,version:3,settings:structuredClone(settings),quote,alternatives}}
  }
  const host={
    read,verify:()=>{},reference:()=>{},selection:()=>list,has:()=>false,run:async()=>undefined,
    showOptions:next=>{list=next},focusObject:kind=>{focused=kind;return true},camera:()=>({focus:focused}),
    preview:async(delta,expected)=>{
      assert.equal(expected,revision)
      changes.push(delta)
      if (delta.choices) Object.assign(settings.choices,delta.choices)
      if (delta.style) settings.style=delta.style
      list=undefined
      revision++
      return read()
    },
  }
  const apply=createActions(host)
  return {host,changes,turn:(...actions)=>apply(actions,()=>true)}
}

test('el número de una lista filtrada sobrevive a otro ajuste en el mismo turno, sin volver a buscar',async()=>{
  const {turn,changes,host}=fixture()
  await turn(search)
  assert.equal(host.selection().skus[0],'modelo-2')
  const reply=await turn(choose,operation('previewDesign',{style:'natural'}))
  assert.match(reply,/Opción 1 en 3D.*Ahorras \$40\.000/)
  assert.deepEqual(changes,[{style:'natural'},{choices:{fridge:'modelo-2'}}])
  assert.match(await turn(operation('inspectScene',{detail:'difference'})),/Ahorras \$40\.000/)
  assert.match(await turn(operation('inspectScene',{position:1,detail:'measurements'})),/52 por 58 por 160/)
  assert.equal(changes.length,2)
  assert.deepEqual(host.read().state.settings.customItems,[{slot:'office:0',id:'silla-privada'}])
})

test('una selección caducada, otro foco o una búsqueda fallida no aplican el primer modelo de otra lista',async()=>{
  const {host,turn,changes}=fixture()
  await turn(search)
  host.selection().version=2
  assert.match(await turn(choose),/lista vigente/)
  await turn(operation('findProducts',{kind:'fridge'}))
  assert.equal(host.selection().skus[0],'modelo-1')
  await turn(operation('focusObject',{kind:'bed'}))
  assert.equal(host.selection(),null)
  assert.match(await turn(choose),/Pide primero/)
  await turn(search)
  await turn(operation('findProducts',{kind:'fridge',maxWidthCm:10}))
  assert.equal(host.selection(),null)
  assert.match(await turn(choose),/Pide primero/)
  assert.deepEqual(changes,[])
})

test('el contexto público limita opciones y herramientas según instalación y mantiene privados los campos libres',()=>{
  const {state}=fixture().host.read()
  const selection=propose(state,'fridge',{maxUnitClp:100000})
  const ctx={rooms:[['home','Planta']],current:'home',state,selection,focus:'fridge',work:true}
  const available=voiceTools(ctx)
  const text=JSON.stringify(available)
  assert.ok(text.length<4500,'El contrato de voz creció por encima del presupuesto de la prueba')
  assert.doesNotMatch(text,/pattern|exclusiveMinimum/)
  for (const bad of [{kind:'otro'},{query:'https://ejemplo.cl'},{maxWidthCm:-1},{position:4}])
    assert.equal(validCall({name:'replaceObject',args:bad}),false)
  assert.match(text,/Lista fridge.*80000.*solo para volver/)
  assert.doesNotMatch(text,/951734|privado|silla-privada|unidad-secreta|modelo-|https:|@|customItems|margin/)
  assert.ok(!available.some(t=>['placeOwnedItem','previewExternalItem','restoreItem','simulateCredit'].includes(t.name)))
  const full=voiceTools({...ctx,items:true,offers:true})
  assert.ok(['placeOwnedItem','previewExternalItem','restoreItem','simulateCredit','readQuote'].every(name=>full.some(t=>t.name===name)))
  assert.ok(!JSON.stringify(voiceTools({...ctx,selection:null})).includes('80000'))
})
