import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { setup, seed604 } from './host/harness.js'
import { createVoiceSecret } from '../features/host/realtime.js'
import { createHost } from '../public/host/mount.js'
import { createActions } from '../public/host/actions.js'
import { propose, optionsFor } from '../public/host/alternatives.js'
import { tools, validCall, mergePatch, visitCommands, spokenCommands } from '../public/host/commands.js'

for (const keys of [[],['items'],['offers'],['items','offers']]) {
  test('descubrimiento y permisos v1 · '+(keys.join(' + ')||'sin módulos'),async t=>{
    const fixture=await setup(keys)
    t.after(fixture.close)
    const {saleId,unitId,controlId,cookie}=await seed604(fixture)
    const {baseUrl}=fixture
    const headers={cookie,Origin:baseUrl}
    const api=(path,options={})=>fetch(baseUrl+'/api/'+path,{headers,...options})
    assert.deepEqual(await (await api('habita/modules')).json(),{
      items:keys.includes('items'),offers:keys.includes('offers'),
    })
    const state=await (await api(saleId)).json()
    const body=randomBytes(32000)
    for (const id of [unitId,controlId,'INVENTED',saleId]) {
      const path='visits/'+id+'/'
      const post=(endpoint,body,extra={})=>api(path+endpoint,{method:'POST',body,headers:{...headers,...extra}})
      const echo=await post('items/echo?role=buyer&orgId=otra',body)
      if (id===saleId && keys.includes('items')) {
        assert.equal(echo.status,200)
        assert.deepEqual(await echo.json(),{path:'/echo',saleId,unitId,
          actor:{orgId:process.env.HABITA_ORG_ID || 'local',role:'staff'},
          bytes:body.length,sha256:createHash('sha256').update(body).digest('hex')})
        assert.equal((await post('items/echo',body,{cookie:''})).status,401)
        assert.equal((await post('items/echo',body,{Origin:'https://otro.invalid'})).status,403)
        assert.equal((await post('items/echo',Buffer.alloc(1048577))).status,413)
      } else assert.equal(echo.status,404)
      const quote=await post('offers/readQuote',JSON.stringify({version:state.version,patch:{work:true}}),{'Content-Type':'application/json'})
      if (id===saleId && keys.includes('offers')) {
        const {units,totalClp}=await quote.json()
        // Arrayán con las dos camas, sus cuatro veladores y sin conexión de lavado.
        assert.equal(units,17)
        assert.equal(totalClp,2420000)
      } else assert.equal(quote.status,404)
    }
    assert.equal((await api('visits/'+saleId+'/voice',{method:'POST',headers:{...headers,'Content-Type':'application/json'},
      body:JSON.stringify({version:state.version})})).status,503)
    assert.deepEqual(await (await api(saleId)).json(),state)
  })
}

test('sesión breve, sin metadatos privados ni claves de servidor en la respuesta',async t=>{
  const key=process.env.OPENAI_API_KEY
  const model=process.env.HABITA_REALTIME_MODEL
  const original=globalThis.fetch
  t.after(()=>{
    globalThis.fetch=original
    if (key===undefined) delete process.env.OPENAI_API_KEY
    else process.env.OPENAI_API_KEY=key
    if (model!==undefined) process.env.HABITA_REALTIME_MODEL=model
  })
  process.env.OPENAI_API_KEY='sk-prueba'
  delete process.env.HABITA_REALTIME_MODEL
  let request
  const expected={value:'ek_sesion',expires_at:Math.floor(Date.now()/1000)+60}
  globalThis.fetch=async (url,opts)=>{
    request={url,...opts}
    return Response.json({...expected,session:{private:'no enviar'}})
  }
  assert.deepEqual(await createVoiceSecret(),expected)
  assert.equal(request.url,'https://api.openai.com/v1/realtime/client_secrets')
  assert.equal(request.headers.Authorization,'Bearer sk-prueba')
  const {session,expires_after}=JSON.parse(request.body)
  assert.equal(expires_after.seconds,60)
  assert.equal(session.model,'gpt-realtime-2.1')
  assert.equal(session.audio.input.turn_detection.create_response,false)
  assert.deepEqual(session.output_modalities,['text'])
  assert.deepEqual(session.tools.map(tool=>tool.name),['previewDesign','findProducts','replaceObject','focusObject','inspectScene','setView','setLighting','placeOwnedItem',
    'previewExternalItem','restoreItem','readQuote','simulateCredit'])
  assert.doesNotMatch(request.body,/sk-prueba|orgId|saleId|margin|image_url|customItems/)
  for(const data of [{...expected,value:'sk-prueba'},{...expected,expires_at:0},{}]) {
    globalThis.fetch=async()=>Response.json(data)
    await assert.rejects(createVoiceSecret(),{status:502})
  }
})

test('una revisión local distinta de la versión guardada protege el borrador y sus suscripciones',async t=>{
  const original=globalThis.fetch
  globalThis.fetch=async()=>Response.json({items:false,offers:false})
  t.after(()=>{globalThis.fetch=original})
  const customItems=[{id:'silla',slot:'office:0',mode:'owned'}]
  let patch={customItems,choices:{chair:'a'}}
  const state={id:'ABCDEFGH',unit:{id:'DEFG1234'},version:7,settings:{customItems},quote:{}}
  const host=createHost({snapshot:()=>({patch,state}),notify:assert.fail,
    async show(delta,check){await Promise.resolve(); check(); patch=delta}})
  const versions=[]
  const off=host.subscribe(s=>versions.push(s.revision))
  const initial=host.read()
  initial.patch.customItems.length=0
  const changed=await host.preview({choices:{desk:'b'},work:true},initial.revision)
  assert.deepEqual(changed.patch,{choices:{chair:'a',desk:'b'},work:true,customItems})
  assert.equal(changed.patch.customItems.length,1)
  assert.equal(changed.version,7)
  assert.deepEqual(versions,[changed.revision])
  off()
  await assert.rejects(host.preview({work:false},initial.revision))
  const late=host.preview({customItems:[]},changed.revision)
  host.change()
  await assert.rejects(late)
  assert.deepEqual(host.read().patch,changed.patch)
  assert.deepEqual(mergePatch(patch,{customItems:[]}).customItems,[])
  assert.throws(()=>mergePatch(patch,{customItems:null}))
  assert.equal(versions.length,1)
  host.destroy()
  await assert.rejects(host.preview({},host.read().revision))
})

test('elegir respeta bloqueos y espera la simulación antes de confirmar la versión',async t=>{
  const original=globalThis.fetch
  globalThis.fetch=async()=>Response.json({items:false,offers:false})
  t.after(()=>{globalThis.fetch=original})
  let patch={choices:{bed:'cama',sofa:'prueba'},furnitureMoves:{'chair:1':{x:1,z:1,angle:90}}}
  let state={id:'VISITA01',unit:{id:'EDIFICIO'},sale:true,version:1,quote:{feasible:true},
    settings:{style:'natural',locks:['bed'],removedFurniture:['chair:0']}}
  const steps=[]
  const host=createHost({snapshot:()=>({patch,state}),notify:assert.fail,autoSave:()=>true,
    async show(delta,check) {
      check()
      steps.push(['simular',state.version])
      patch=delta
      state={...state,settings:{...state.settings,...patch}}
    },
    async commit(delta,draft) {
      steps.push(['guardar',draft.version])
      assert.deepEqual(delta.choices,{bed:'cama'})
      assert.deepEqual(delta.furnitureMoves,{'chair:1':{x:1,z:1,angle:90}})
      assert.deepEqual(draft.settings.removedFurniture,['chair:0'])
      state={...draft,version:draft.version+1}
      patch={}
    }})
  await host.ready
  const actions=createActions({...host,verify:async()=>{},reference:()=>{}})
  await actions([{name:'previewDesign',args:{style:'clay'}}],()=>true)
  assert.deepEqual(steps,[['simular',1],['guardar',1]])
  assert.equal(host.read().version,2)
  await actions([{name:'previewDesign',args:{style:'olive',totalUf:55}}],()=>true)
  assert.deepEqual(steps,[['simular',1],['guardar',1],['simular',2]])
  assert.equal(host.read().version,2)
  host.destroy()
})

test('solo herramientas de simulación, con selección y argumentos acotados',()=>{
  for(const [name,args] of [['order',{}],['approve',{}],['previewDesign',{budget:1}],['setView',{view:'15'}],
    ['previewDesign',{budgetClp:1.2}],['previewDesign',{budgetClp:1e10}],['previewDesign',{budgetClp:'2MM'}],
    ['previewDesign',{totalClp:-1}],['previewDesign',{totalClp:1,totalUf:1}],
    ['previewDesign',{budgetClp:1,budgetDeltaClp:-1}],['previewDesign',{budgetDeltaClp:0}],
    ['setView',{view:'current'}],['setView',{view:'bedroom2',zoom:3}],['setView',{view:'room0'}],
    ['showAlternatives',{kind:'bedroom'}],['previewAlternative',{position:0}],['previewAlternative',{position:1.5}],
    ['previewAlternative',{position:1,sku:'inventado'}],['showAlternatives',{}],
    ['restoreItem',{slot:'../imagen'}],['placeOwnedItem',{itemId:'https://privado'}],['readQuote',{role:'staff'}],
    ['simulateCredit',{extraUf:NaN}],['simulateCredit',{extraUf:-1}],['setLighting',{lighting:'noche'}]])
    assert.equal(validCall({name,args}),false)
  assert.equal(tools.length,12)
  assert.equal(validCall({name:'previewDesign',args:{budgetClp:2_000_000,work:true,priority:'price'}}),true)
  assert.equal(validCall({name:'previewDesign',args:{budgetDeltaClp:-30_000}}),true)
  assert.equal(validCall({name:'setView',args:{view:'bedroom2',zoom:'in'}}),true)
  assert.deepEqual(visitCommands('Trabajo en casa, agrega escritorio y respeta 55 UF con servicios'),
    [{name:'previewDesign',args:{work:true,totalUf:55}}])
  assert.deepEqual(visitCommands('Usa mi silla'),[{name:'placeOwnedItem',args:{}}])
  assert.deepEqual(visitCommands('Prueba el escritorio del enlace'),[{name:'previewExternalItem',args:{}}])
  assert.deepEqual(visitCommands('Vuelve al anterior y muéstramelo de noche'),
    [{name:'restoreItem',args:{}},{name:'setLighting',args:{lighting:'night'}}])
  assert.deepEqual(visitCommands('¿Cuánto pago?'),[{name:'readQuote',args:{}}])
  assert.deepEqual(visitCommands('¿Y financiado?'),[{name:'simulateCredit',args:{}}])
  assert.deepEqual(visitCommands('Muéstrame la planta, no, llévame al dormitorio'),[{name:'setView',args:{view:'bedroom'}}])
  assert.equal(visitCommands('Estilo Japandi con presupuesto de 55 UF'),null)
})

test('una elección explícita de estilo usa la misma orden por dictado y texto',()=>{
  const clay=[{name:'previewDesign',args:{style:'clay'}}]
  assert.deepEqual(spokenCommands('Elige estilo arcilla'),clay)
  assert.deepEqual(visitCommands('Elige el estilo Arcilla.'),clay)
  assert.deepEqual(spokenCommands('Elige estilo nórdico'),[{name:'previewDesign',args:{style:'nordic'}}])
  assert.equal(visitCommands('No elige estilo arcilla'),null)
  assert.deepEqual(visitCommands('Agrega un escritorio'),[{name:'previewDesign',args:{work:true}}])
})

test('atajos del pitch y correcciones distinguen catálogo, cámara y propiedad',()=>{
  for (const text of ['muestra las propuestas de cama','Muéstrame opciones de camas','Ver camas','Otras camas',
    'Llévame al dormitorio, no, mejor dicho ver camas'])
    assert.deepEqual(visitCommands(text),[{name:'showAlternatives',args:{kind:'bed'}}])
  for (const [text,name,args] of [
    ['Prueba la segunda','previewAlternative',{position:2}],['La primera','previewAlternative',{position:1}],
    ['Prueba la opción 3','previewAlternative',{position:3}],['Ver planta','setView',{view:'home'}],
    ['Recorrido','setView',{view:'inside'}],['Muestra el dormitorio','setView',{view:'bedroom'}],
    ['Ver propuestas de mesas de noche','showAlternatives',{kind:'night'}],
    ['Muestra opciones de silla de escritorio','showAlternatives',{kind:'office'}],
    ['De noche','setLighting',{lighting:'night'}],['Agrega escritorio','previewDesign',{work:true}],
    ['Trabajo en casa. Ponme un escritorio en la segunda pieza. Tengo 55 UF para amoblar todo, con despacho y armado.',
      'previewDesign',{work:true,totalUf:55}],
    ['Usa la silla que acabo de fotografiar. Ponla frente al escritorio y saca la otra de la cotización.','placeOwnedItem',{}],
    ['Vi este escritorio en otra tienda. Pruébalo y deja mi silla donde está.','previewExternalItem',{}],
    ['¿Y si el banco me financiara las 54 UF?','simulateCredit',{extraUf:54}],
  ]) assert.deepEqual(visitCommands(text),[{name,args}],text)
  assert.deepEqual(visitCommands('Entonces vuelve al primero. Y muéstrame cómo se ve de noche.'),
    [{name:'restoreItem',args:{}},{name:'setLighting',args:{lighting:'night'}}])
  assert.equal(visitCommands('Si la cama no llega para el viernes, busca otra'),null)
  for (const phrase of ['Busca un refrigerador de hasta 60 cm por menos de $350.000',
    'Busca un refrigerador de hasta 60 cm por menos de 350,000 pesos.',
    'Busca un refrigerador de hasta 60 centímetros de ancho por menos de 350 mil pesos.'])
    assert.deepEqual(visitCommands(phrase),[{name:'findProducts',args:{kind:'fridge',maxWidthCm:60,maxUnitClp:349999,sort:'cheapest'}}])
  assert.equal(visitCommands('Busca un refrigerador de hasta 60 cm por menos de $350.000 con envío'),null)
})

test('comparar no guarda y solo permite elegir alternativas vigentes y compatibles',async()=>{
  const state={version:4,settings:{locks:[],choices:{bed:'a'}},quote:{feasible:true,lines:[{kind:'bed',sku:'a'}]},
    catalog:['listed','sold','excluded','unknown','listed'].map((status,i)=>({kind:'bed',sku:'abcde'[i],status})),
    alternatives:{bed:['b','c','d','e'].map(sku=>({sku,feasible:sku!=='e'}))}}
  const list=propose(state,'bed')
  assert.deepEqual(list.skus,['d','a'])
  assert.equal(optionsFor(state,list)[0].status,'unknown')
  assert.deepEqual(optionsFor({...state,version:5},list),[])
  assert.deepEqual(optionsFor({...state,settings:{locks:['bed']}},list),[])
  assert.match(propose({...state,settings:{locks:[],customItems:[{slot:'bed:0'}]}},'bed').reason,/propia/)
  let displayed
  const actions=createActions({read:()=>({state,revision:2}),verify:()=>{},reference:()=>{},setView:()=>{},
    showOptions:list=>{displayed=list},selection:()=>displayed,preview:assert.fail})
  const result=await actions([{name:'setView',args:{view:'bedroom'}},{name:'previewDesign',args:{}},
    {name:'showAlternatives',args:{kind:'bed'}}],()=>true)
  assert.match(result,/opciones de cama/)
  assert.deepEqual(displayed,list)
  state.catalog[3].status='sold'
  assert.match(await actions([{name:'previewAlternative',args:{position:1}}],()=>true),/Pide primero/)
})

test('un tope en pesos con servicios compara la cotización completa sin cambiar el catálogo',async()=>{
  const actions=createActions({read:()=>({revision:4}),verify:()=>{},reference:()=>{},preview:assert.fail,estimate:assert.fail,
    run:async(key,name,args)=>{
      assert.deepEqual([key,name,args],['offers','readQuote',{}])
      return {ok:true,data:{units:14,knownClp:2160000,totalClp:2160000,pending:[],ufClp:40000,ufDate:'2026-12-18'}}
    }})
  const message=await actions([{name:'previewDesign',args:{totalClp:2000000}}],()=>true)
  assert.match(message,/Total de \$2\.160\.000 con servicios.*Supera el tope de \$2\.000\.000/)
})

test('un monto incompleto o una respuesta interna jamás se leen como total ni pasan a crédito',async()=>{
  const actions=createActions({read:()=>({revision:3}),verify:()=>{},reference:()=>{},
    run:async(key,name,args)=>{
      assert.deepEqual([key,name,args],['offers','readQuote',{}])
      return {ok:true,data:{units:14,knownClp:2220000,totalClp:null,pending:['despacho','privado@example.com'],
        ufClp:40000,ufDate:'2026-12-18',margin:120000}}
    }})
  const message=await actions([{name:'simulateCredit',args:{}}],()=>true)
  assert.match(message,/2\.220\.000 conocidos.*despacho/)
  assert.doesNotMatch(message,/privado|120|[Tt]otal|financiado/)
})
