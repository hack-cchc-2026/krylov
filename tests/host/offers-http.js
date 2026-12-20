// Condiciones del ensayo. Una sola orden local por versión aceptada, sin despacho real.
const orders=new Map()
function calculate({quote,today}){
  const pending=[]
  let knownClp=quote.total+80000,units=quote.units
  for(const line of quote.externalLines??[]){
    units+=line.qty
    knownClp+=line.unitClp*line.qty+(line.deliveryClp??0)+(line.assemblyClp??0)
    if(line.deliveryClp===null)pending.push('despacho externo')
    if(line.status!=='confirmed')pending.push('confirmación de la ficha')
  }
  return {knownClp,totalClp:pending.length?null:knownClp,pending,units,ufClp:40000,ufDate:today}
}
export async function handle({req,res,path,saleId,store,json}){
  if(req.method!=='POST')return json(res,{},405)
  let raw=''
  req.setEncoding('utf8')
  for await(const part of req){
    raw+=part
    if(raw.length>24576)return json(res,{},413)
  }
  const {version,patch,extraUf}=JSON.parse(raw)
  const saved=store.get(saleId)
  if(version!==saved.version)return json(res,{error:'Propuesta antigua'},409)
  if(patch?.customItems?.length===0 && !('customItems' in saved.settings))delete patch.customItems
  const quote=calculate(patch?store.preview(saleId,patch):saved)
  if(path==='/readQuote')return json(res,quote)
  if(path==='/simulateCredit' && Number.isFinite(extraUf)){
    const rate=.045/12,months=300
    const payment=extraUf*rate/(1-(1+rate)**-months)
    return json(res,{monthlyDeltaUf:+payment.toFixed(2),totalDeltaUf:+(payment*months).toFixed(2),
      assumptions:{months,annualRate:.045}})
  }
  if(path==='/internal' && quote.totalClp!==null)
    return json(res,{savingUf:60-quote.totalClp/quote.ufClp,contributionUf:4-1})
  if(path==='/order' && !patch && saved.configured && quote.totalClp!==null){
    if(!orders.has(saleId))orders.set(saleId,{id:crypto.randomUUID(),version,simulated:true,
      units:quote.units,totalClp:quote.totalClp})
    return json(res,orders.get(saleId))
  }
  json(res,{error:'Revisa las condiciones de prueba'},409)
}
