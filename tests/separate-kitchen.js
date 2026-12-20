// Planta esquemática de prueba, sin datos de clientes. Dos dormitorios al
// oeste y cocina y baño independientes al este. Una puerta en cada recinto.
import sharp from 'sharp'
import {tracePlan} from '../public/plan-trace.js'

const walls=[
  [-5,-3.5,-1,-3.5],[-.1,-3.5,5,-3.5],
  [-5,-3.5,-5,-2.8],[-5,-1.2,-5,1.2],[-5,2.8,-5,3.5],
  [-5,3.5,-1,3.5],[1.45,3.5,5,3.5],
  [5,-3.5,5,3.5],
  [-1.5,-3.5,-1.5,-1.26],[-1.5,-.4,-1.5,.4],[-1.5,1.26,-1.5,3.5],
  [-5,0,-1.5,0],
  [2,-3.5,2,-1.28],[2,-.42,2,.5],
  [2,.5,5,.5],
  [2.8,.5,2.8,1.08],[2.8,1.94,2.8,2.7],
  [2.8,2.7,5,2.7]
]

export const separateKitchen={
  width:10,depth:7,height:2.55,scale:'area',
  walls:walls.map(([x1,z1,x2,z2])=>({x1,z1,x2,z2,thickness:.12})),
  program:{bedrooms:2,bathrooms:1}
}

export async function kitchenPNG() {
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="800">
    <rect width="1100" height="800" fill="white"/>
    <g stroke="#1e3429" stroke-width="12" stroke-linecap="square">
      ${walls.map(([x,z,a,b])=>`<line x1="${550+x*100}" y1="${400+z*100}" x2="${550+a*100}" y2="${400+b*100}"/>`).join('')}
    </g></svg>`
  return sharp(Buffer.from(svg)).png().toBuffer()
}

export async function tracedKitchen() {
  const {data,info}=await sharp(await kitchenPNG()).ensureAlpha().raw().toBuffer({resolveWithObject:true})
  const {width,depth,walls}=tracePlan({...info,data},70)
  return {...separateKitchen,width,depth,walls}
}
