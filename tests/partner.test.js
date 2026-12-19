import test from 'node:test'
import assert from 'node:assert/strict'
import { dayAfter, today } from '../engine/calendar.js'
import { partnerQuote } from '../checkout/partner.js'

const supplier = 'Sodimac'
const place = {street:'Calle de prueba',number:'101',district:'Ñuñoa',email:'privado@example.invalid'}
const lines = [
  {supplier,sku:'146410479',qty:2,seller:supplier,subtotal:99980,name:'Velador'},
  {supplier,sku:'132851667',qty:1,seller:'Muebles Caburga',subtotal:239990,name:'Sofá'},
]
const endpoint = 'https://cotizaciones.example.invalid/v1/cotizar'
const token = 'solo-para-test'
const neutral = {message:'No se pudo verificar la cotización de la tienda.'}
const expiry = (seconds=300) => new Date(Date.now()+seconds*1000).toISOString()
const date = dayAfter(today(),3)

function configure(t,channel='SODIMAC',url=endpoint,secret=token) {
  for(const [key,value] of [['URL',url],['TOKEN',secret]]) {
    const name = 'HABITA_'+channel+'_QUOTE_'+key
    const prior = process.env[name]
    process.env[name] = value
    t.after(()=>{ if(prior===undefined) delete process.env[name]; else process.env[name]=prior })
  }
}

function quoted(body) {
  return {
    reference:body.reference,currency:'CLP',scope:'address',destinationMatched:true,status:'quoted',expiresAt:expiry(),date,cost:0,subtotal:329970,
    lines:body.lines.map((line,i)=>({...line,available:line.qty,subtotal:[99980,229990][i]})),
  }
}
const run = request => partnerQuote(supplier,lines,place,request)
const reply = mutate => run(async (_,options)=>{
  const quote = quoted(JSON.parse(options.body))
  mutate(quote)
  return Response.json(quote)
})

test('sin credenciales específicas no transmite la dirección',async t=>{
  configure(t,'IKEA',endpoint,'')
  configure(t,'ROSEN','',token)
  configure(t,'SODIMAC','','')
  let calls = 0
  for(const store of ['IKEA Chile','Rosen Chile','Sodimac','desconocida']) {
    assert.equal(await partnerQuote(store,lines,place,()=>{calls++}),null)
  }
  assert.equal(calls,0)
})

test('solo cotiza por HTTPS para la tienda elegida, con dirección mínima y una referencia nueva',async t=>{
  configure(t)
  const calls = []
  const request = async (url,options)=>{
    const body = JSON.parse(options.body)
    calls.push({url,options,body})
    const quote = quoted(body)
    quote.lines.reverse()
    quote.observation = place.street
    return Response.json(quote)
  }
  const result = await run(request)
  await run(request)
  assert.equal(calls.length,2)
  const {url,options,body} = calls[0]
  assert.equal(url,endpoint)
  assert.equal(options.method,'POST')
  assert.equal(options.redirect,'error')
  assert.equal(options.cache,'no-store')
  assert.equal(options.credentials,'omit')
  assert.ok(options.signal instanceof AbortSignal)
  assert.equal(options.headers.Authorization,'Bearer '+token)
  assert.notEqual(body.reference,calls[1].body.reference)
  assert.deepEqual(body,{
    operation:'quote',reference:body.reference,currency:'CLP',
    destination:{street:place.street,number:place.number,district:place.district},
    lines:lines.map(({sku,seller,qty})=>({sku,seller,qty})),
  })
  assert.ok(Date.parse(result.expiresAt)>Date.parse(result.checkedAt))
  assert.deepEqual(result,{source:'partner',date,cost:0,subtotal:329970,
    checkedAt:result.checkedAt,expiresAt:result.expiresAt})
})

test('cada portal recibe su propia credencial, SKU y precio de despacho',async t=>{
  const channels = [['IKEA Chile','IKEA','194.828.19'],['Rosen Chile','ROSEN','16015895'],['Sodimac','SODIMAC','146410479']]
  for(const [,channel] of channels) configure(t,channel,endpoint+'/'+channel,token+channel)
  for(const [store,channel,sku] of channels) {
    const line = {supplier:store,sku,qty:1,seller:store}
    let call
    const result = await partnerQuote(store,[line],place,async(url,options)=>{
      const body = JSON.parse(options.body)
      call = [url,options.headers.Authorization,body.lines[0].sku]
      const quote = quoted(body)
      quote.subtotal=quote.lines[0].subtotal
      quote.cost=7990
      quote.expiresAt=quote.expiresAt.replace(/\.\d{3}Z$/,'Z')
      return Response.json(quote)
    })
    assert.deepEqual(call,[endpoint+'/'+channel,'Bearer '+token+channel,sku])
    assert.equal(result.cost,7990)
  }
})

test('la respuesta de faltante exige correlación, cobertura completa y cantidades comprobadas',async t=>{
  configure(t)
  const shortage = response=>{
    response.status='unavailable'
    response.lines[0].available=1
    for(const field of ['date','cost','subtotal']) delete response[field]
  }
  assert.deepEqual(await reply(shortage),{unavailable:true,skus:[lines[0].sku],source:'partner'})
  for(const change of [
    q=>q.lines[0].available=2,q=>q.lines.pop(),q=>q.lines[1].seller='Otra tienda',
    q=>q.currency='USD',q=>q.reference='ajena',q=>q.cost=0,q=>q.expiresAt=expiry(-30),
  ]) await assert.rejects(reply(q=>{shortage(q);change(q)}),neutral)
})

test('rechaza cantidades dudosas, sustituciones, tarifas inconsistentes y vigencia inválida',async t=>{
  configure(t)
  for(const change of [
    q=>q.scope='district',q=>q.destinationMatched=false,q=>delete q.destinationMatched,
    q=>q.currency='UF',q=>q.reference='vieja',q=>q.status='pending',q=>q.lines.pop(),
    q=>q.lines[0].sku='otro',q=>q.lines[1]=q.lines[0],q=>q.lines[0].seller='Tercero',
    q=>q.lines[0].qty=3,q=>q.lines[0].available=1,q=>q.lines[0].available='2',
    q=>q.cost=-1,q=>q.cost=3.5,q=>q.cost=null,q=>q.subtotal++,q=>q.lines[0].subtotal++,
    q=>q.date='2027-02-29',q=>q.date=dayAfter(today(),-1),q=>q.date='mañana',
    q=>q.expiresAt=expiry(-1),q=>q.expiresAt=expiry(1000),q=>q.expiresAt='mañana',
  ]) await assert.rejects(reply(change),neutral)
})

test('configuración insegura o líneas cruzadas se rechazan antes del envío',async t=>{
  configure(t,'ROSEN','http://example.invalid/cotizar')
  configure(t,'IKEA','https://usuario:clave@example.invalid/cotizar')
  configure(t)
  let calls = 0
  const request = ()=>{calls++}
  for(const store of ['IKEA Chile','Rosen Chile']) {
    await assert.rejects(partnerQuote(store,[{...lines[0],supplier:store}],place,request),neutral)
  }
  for(const items of [[],[lines[0],lines[0]],[{...lines[0],supplier:'Rosen Chile'}]]) {
    await assert.rejects(partnerQuote(supplier,items,place,request),neutral)
  }
  assert.equal(calls,0)
})

test('no expone el cuerpo remoto, la dirección ni credenciales ante un fallo, ni reintenta',async t=>{
  configure(t)
  let calls = 0
  const sensitive = [place.street,token,endpoint].join(' ')
  const failures = [
    ()=>{throw new Error(sensitive)},()=>Response.redirect(endpoint),
    ()=>Response.json({error:sensitive},{status:403}),()=>new Response(sensitive),
    ()=>new Response('{',{headers:{'Content-Type':'application/json'}}),
    ()=>Response.json({huge:'a'.repeat(65537)}),
  ]
  for(const fail of failures) {
    await assert.rejects(run(async()=>{calls++;return fail()}),neutral)
  }
  assert.equal(calls,failures.length)
})

test('detecta precios compensados aunque se conserve el subtotal del carrito',async t=>{
  configure(t)
  const result=await partnerQuote(supplier,lines,place,async (_,options)=>{
    const quote=quoted(JSON.parse(options.body))
    quote.lines[0].subtotal+=500
    quote.lines[1].subtotal=lines[1].subtotal-500
    quote.subtotal=lines[0].subtotal+lines[1].subtotal
    return Response.json(quote)
  },{detailed:true})
  assert.equal(result.changed,true)
})
