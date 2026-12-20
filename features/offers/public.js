// Serializador público: copia con lista explícita de campos. Lo que no está aquí no
// sale nunca hacia el comprador, la voz ni el HTML imprimible. Las condiciones
// comerciales (`terms`), el margen, la comisión y lo cobrado viven solo en la vista interna.

const pick=(source,fields)=>Object.fromEntries(fields.filter(f=>source?.[f]!==undefined).map(f=>[f,source[f]]))
const list=(rows,fields)=>(rows ?? []).map(row=>pick(row,fields))

const lines=(rows,fields)=>(rows ?? []).map(row=>({...pick(row,fields),
  ...(row.instances?{instances:list(row.instances,['id','number'])}:{})}))

const quoteFields=['units','knownClp','totalClp','directClp','directPending','unverified','priceStatus','ufClp','ufDate',
  'knownUf','totalUf','directUf','catalogClp','servicesClp','externalClp']

export function publicQuote(q) {
  return {
    ...pick(q,quoteFields),
    pending:list(q.pending,['kind','id','label']),
    lines:lines(q.lines,['sku','kind','qty','subtotalClp','status']),
    sellers:list(q.sellers,['seller','supplier','skus','subtotalClp','deliveryClp','assemblyClp']),
    external:list(q.external,['id','kind','qty','unitClp','deliveryClp','assemblyClp','status']),
    direct:list(q.direct,['id','kind','qty','unitClp','deliveryClp','assemblyClp','status']),
    owned:list(q.owned,['id','kind','qty'])
  }
}

export const publicPromotion=p=>p && {...pick(p,['savings','savingsUf','referenceUf','reason']),
  ...(p.evidence?{evidence:pick(p.evidence,['source','date'])}:{})}

export const publicCredit=c=>c && {...pick(c,['monthlyDeltaUf','totalDeltaUf']),assumptions:pick(c.assumptions,['rateAnnual','months','insurance','fees','note'])}

// Los motivos de margen y convenio son internos: el comprador solo ve que falta una revisión.
const internalCodes=['margin','agreement']
export const publicGate=g=>g && {allowed:g.allowed,missing:g.missing.map(m=>internalCodes.includes(m.code)
  ?{code:'review',label:'Pendiente de revisión interna.'}:pick(m,['code','label']))
  .filter((m,i,all)=>all.findIndex(o=>o.code===m.code)===i)}

export const publicOrder=o=>o && {
  ...pick(o,['id','status','sentAt','hash','createdAt','units','totalClp','totalUf','directClp']),
  sellers:(o.sellers ?? []).map(s=>({...pick(s,['seller','supplier','subtotalClp','deliveryClp','assemblyClp']),
    lines:lines(s.lines,['sku','kind','qty','subtotalClp']),external:list(s.external,['id','kind','qty','unitClp','deliveryClp','assemblyClp'])})),
  direct:list(o.direct,['id','kind','qty','unitClp'])
}

export const publicDecision=d=>d && pick(d,['status','hash','at','reason'])

export const publicProposal=p=>p && {...pick(p,['hash','at','version','revision']),quote:publicQuote(p.quote),
  promotion:publicPromotion(p.promotion)}

// Texto que el comprador no debe leer en ninguna salida pública.
export const forbidden=/margin|commission|variableCost|terms|collected/i

export function toPublic(x) {
  const out=pick(x,['saleId','unitId','version','revision'])
  if(x.quote)out.quote=publicQuote(x.quote)
  if(x.promotion!==undefined)out.promotion=publicPromotion(x.promotion)
  if(x.credit!==undefined)out.credit=publicCredit(x.credit)
  if(x.gate!==undefined)out.gate=publicGate(x.gate)
  if(x.proposal!==undefined)out.proposal=publicProposal(x.proposal)
  if(x.decision!==undefined)out.decision=publicDecision(x.decision)
  if(x.order!==undefined)out.order=publicOrder(x.order)
  if(x.multifamily!==undefined)out.multifamily=x.multifamily
  if(x.fresh!==undefined)out.fresh=x.fresh
  return out
}
