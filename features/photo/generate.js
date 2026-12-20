import {requestResponse} from '../usage.js'
import {readFileSync} from 'node:fs'
import {targetText} from './profiles.js'

const prompt=readFileSync(new URL('./prompt.txt',import.meta.url),'utf8')
const object=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false})
const str={type:'string'}, vec={type:'array',items:{type:'number'},minItems:3,maxItems:3}
const quickSchema=object({name:str,inferred:str,parts:{type:'array',minItems:1,maxItems:24,items:object({
  name:str,shape:{type:'string',enum:['box','rounded','cushion','cylinder','leg','sphere']},
  color:str,material:{type:'string',enum:['matte','gloss','metal','fabric','wood','leather']},size:vec,position:vec,rotation:vec,
  mirror:{type:'string',enum:['none','x','z','xz']},bend:{type:'number'},arch:{type:'number'}
})}})

const fields=quickSchema.properties.parts.items
const exact=(value,schema)=>value && typeof value==='object' && !Array.isArray(value) &&
  Object.keys(value).length===schema.required.length && schema.required.every(key=>Object.hasOwn(value,key))
const vector=(v,min,max)=>Array.isArray(v) && v.length===3 && v.every(n=>Number.isFinite(n) && n>=min && n<=max)
const label=(v,max)=>typeof v==='string' && v.length<=max && !/[<>\x00-\x1f]|data:|base64|https?:/i.test(v)
const name=(v,limit=96)=>label(v,limit) && v.trim().length>0
export function validPart(p,limit=96) {
  return exact(p,fields) && name(p.name,limit) && typeof p.color==='string' && /^#[0-9a-f]{6}$/i.test(p.color) &&
    ['shape','material','mirror'].every(k=>fields.properties[k].enum.includes(p[k])) &&
    vector(p.size,.01,1000) && vector(p.position,-1000,1000) && vector(p.rotation,-360,360) &&
    Number.isFinite(p.bend) && Number.isFinite(p.arch)
}

// Conservamos los centímetros del modelo. El visor ajusta el apoyo exacto
// de las piezas ya curvadas y giradas al construir la geometría.
export function finish(spec) {
  if(!exact(spec,quickSchema) || !name(spec.name) || !label(spec.inferred,512) ||
    !Array.isArray(spec.parts) || spec.parts.length<1 || spec.parts.length>24 || !spec.parts.every(p=>validPart(p)))
    throw Error('Geometría inválida.')
  const parts=[]
  for(const {mirror,...p} of spec.parts) {
    for(const k of ['bend','arch'])p[k]=Math.max(-180,Math.min(180,p[k]))
    const flips=[[1,1]]
    if(mirror.includes('x') && Math.abs(p.position[0])>.01)flips.push([-1,1])
    if(mirror.includes('z') && Math.abs(p.position[2])>.01)flips.push(...flips.map(([x])=>[x,-1]))
    flips.forEach(([x,z],n)=>{
      const [a,b,c]=p.rotation
      parts.push({...p,name:p.name+(n?' '+(n+1):''),position:[p.position[0]*x,p.position[1],p.position[2]*z],
        rotation:[a*z,b*x*z,c*x],bend:p.bend*z,arch:p.arch*z})
    })
  }
  const lo=[0,1,2].map(i=>Math.min(...parts.map(p=>p.position[i]-p.size[i]/2)))
  const hi=[0,1,2].map(i=>Math.max(...parts.map(p=>p.position[i]+p.size[i]/2)))
  if(hi.some((n,i)=>n-lo[i]>1000))throw Error('Medidas inválidas.')
  const shift=[(lo[0]+hi[0])/2,lo[1],(lo[2]+hi[2])/2]
  const round=v=>Math.round(v*100)/100
  for(const p of parts) {
    p.size=p.size.map(round)
    p.position=p.position.map((v,i)=>round(v-shift[i]))
  }
  return {...spec,parts}
}

// Medidas declaradas por la tienda en centímetros. Cada eje puede faltar.
const axes=[['width',0],['height',1],['depth',2]]
export function validDimensions(value) {
  if(value===null)return true
  return !!value && typeof value==='object' && !Array.isArray(value) && Object.keys(value).length===3 &&
    axes.every(([key])=>Object.hasOwn(value,key) && (value[key]===null || Number.isFinite(value[key]) && value[key]>=1 && value[key]<=500)) &&
    axes.some(([key])=>value[key]!==null)
}

export function dimensionHint(dimensions) {
  if(!dimensions)return undefined
  const known=[['width','X'],['depth','Z'],['height','Y']].filter(([key])=>dimensions[key])
    .map(([key,axis])=>key+' '+dimensions[key]+' cm ('+axis+')')
  return 'Seller-declared overall size of this product: '+known.join(', ')+
    '. Match these overall sizes exactly and keep the proportions seen in the photo for any missing one.'
}

// Lleva el modelo a las medidas declaradas escalando cada eje. Los ejes que la
// ficha no declara se escalan con la razón promedio de los declarados, para
// conservar la proporción. finish() ya apoyó el modelo en y=0 y lo centró en
// x y z, así que escalar desde el origen mantiene esa posición.
export function fitDimensions(spec,dimensions) {
  if(!dimensions)return spec
  const lo=[0,1,2].map(i=>Math.min(...spec.parts.map(p=>p.position[i]-p.size[i]/2)))
  const hi=[0,1,2].map(i=>Math.max(...spec.parts.map(p=>p.position[i]+p.size[i]/2)))
  const ratio=[1,1,1]
  const known=axes.filter(([key,i])=>dimensions[key] && hi[i]-lo[i]>0)
  if(!known.length)return spec
  for(const [key,i] of known)ratio[i]=dimensions[key]/(hi[i]-lo[i])
  const mean=known.reduce((sum,[,i])=>sum+ratio[i],0)/known.length
  for(const [key,i] of axes)if(!known.some(([k])=>k===key))ratio[i]=mean
  const round=v=>Math.round(v*100)/100
  return {...spec,parts:spec.parts.map(p=>({...p,
    size:p.size.map((v,i)=>Math.max(.01,round(v*ratio[i]))),
    position:p.position.map((v,i)=>round(v*ratio[i]))}))}
}

export async function generate(image,target,mode,signal,request=globalThis.fetch,dimensions=null) {
  const key=process.env.OPENAI_API_KEY?.trim()
  if(!key)throw Error('Generación no disponible.')
  const content=[
    {type:'input_image',image_url:image,detail:'high'},
    {type:'input_text',text:targetText(target,null,mode,dimensionHint(dimensions))}
  ]
  const data=await requestResponse('photo',{
    model:'gpt-6.1-terra',store:false,max_output_tokens:4096,service_tier:'default',reasoning:{effort:'none'},
    instructions:prompt,input:[{role:'user',content}],
    text:{format:{type:'json_schema',name:'model3d',strict:true,schema:quickSchema}}
  },signal,request)
  if(data.status!=='completed')throw Error('Respuesta incompleta.')
  const result=data.output.flatMap(message=>message.content??[]).find(part=>part.type==='output_text')
  return fitDimensions(finish(JSON.parse(result.text)),dimensions)
}
