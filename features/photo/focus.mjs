import ort from 'onnxruntime-node'
import sharp from 'sharp'
import {fileURLToPath} from 'node:url'
const labels={56:'Silla',57:'Sofá',59:'Cama',60:'Mesa'}
const W=640,H=480,S=W*H
let session
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v))
function overlap(a,b){
 const common=Math.max(0,Math.min(a.r,b.r)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.b,b.b)-Math.max(a.y,b.y))
 return common/(a.area+b.area-common)
}
const jpeg=async (img)=>'data:image/jpeg;base64,'+(await img.jpeg({quality:93,mozjpeg:false}).toBuffer()).toString('base64')
export async function detect(data,point,category,signal){
 signal?.throwIfAborted()
 session??=ort.InferenceSession.create(fileURLToPath(new URL('muebles11.onnx',import.meta.url)),{intraOpNumThreads:4,interOpNumThreads:1})
  .catch(error=>{session=null;throw error})
 const detector=await session
 const {width:iw,height:ih}=await sharp(data).metadata()
 const scale=Math.min(W/iw,H/ih),w=Math.max(1,Math.round(iw*scale)),h=Math.max(1,Math.round(ih*scale))
 const left=Math.floor((W-w)/2),top=Math.floor((H-h)/2)
 const rgb=await sharp(data).resize(w,h,{fit:'fill'}).toColourspace('srgb').removeAlpha().raw().toBuffer()
 const input=new Float32Array(3*S).fill(114/255)
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const p=(y*w+x)*3,d=(y+top)*W+x+left
  input[d]=rgb[p]/255;input[d+S]=rgb[p+1]/255;input[d+2*S]=rgb[p+2]/255
 }
 signal?.throwIfAborted()
 const {output0,output1}=await detector.run({images:new ort.Tensor('float32',input,[1,3,H,W])})
 signal?.throwIfAborted()
 const boxes=[],n=output0.dims[2],a=output0.data
 for(let i=0;i<n;i++){
  const id=[56,57,59,60].reduce((acc,k)=>a[(4+k)*n+i]>a[(4+acc)*n+i]?k:acc,56)
  const score=a[(4+id)*n+i]
  if(score<(id===60?.14:.25))continue
  const x=clamp((a[i]-a[2*n+i]/2-left)/w,0,1),y=clamp((a[n+i]-a[3*n+i]/2-top)/h,0,1)
  const r=clamp((a[i]+a[2*n+i]/2-left)/w,0,1),b=clamp((a[n+i]+a[3*n+i]/2-top)/h,0,1)
  const area=(r-x)*(b-y)
  if(area<.008)continue
  boxes.push({i,x,y,r,b,area,id,score})
 }
 const filtered=[]
 for(const box of boxes.sort((a,b)=>b.score-a.score)){
  if(!filtered.some(b=>overlap(b,box)>.55))filtered.push(box)
 }
 const pw=W/4,ph=H/4
 for(const box of filtered.slice(0,18)){
  const {x,y,r,b,i,score,area,id}=box
  const mask=new Uint8Array(pw*ph)
  for(let j=0;j<ph;j++)for(let k=0;k<pw;k++){
   const u=(k*4+2-left)/w,v=(j*4+2-top)/h
   if(u<x-.01||u>r+.01||v<y-.01||v>b+.01)continue
   const p=j*pw+k
   let logit=0
   for(let c=0;c<32;c++)logit+=a[(84+c)*n+i]*output1.data[c*pw*ph+p]
   mask[p]=Math.round(255/(1+Math.exp(-logit)))
  }
  box.mask=mask
  const hit=point&&point[0]>=x&&point[0]<=r&&point[1]>=y&&point[1]<=b
  const prob=hit?mask[Math.floor((point[1]*h+top)/4)*pw+Math.floor((point[0]*w+left)/4)]/255:0
  const match=category==='Mesa'||category==='Mesa de centro'?id===60:category==='Silla'?id===56:category==='Sofá'?id===57:category==='Sillón'?id===56||id===57:category==='Cama'?id===59:false
  box.rank=(hit?3+prob*6:0)+(match?2:0)+score*Math.sqrt(area)/(1+Math.hypot(x+r-1,y+b-1))
 }
 const candidates=filtered.slice(0,18).sort((a,b)=>b.rank-a.rank)
 const picked=candidates.slice(0,8)
 const choices=[]
 for(const box of picked){
  signal?.throwIfAborted()
  const {x,y,r,b,id,mask}=box
  const padX=Math.max(.012,(r-x)*.085),padY=Math.max(.012,(b-y)*.085)
  const l=Math.floor(Math.max(0,x-padX)*iw),t=Math.floor(Math.max(0,y-padY)*ih)
  const width=Math.min(iw,Math.ceil((r+padX)*iw))-l,height=Math.min(ih,Math.ceil((b+padY)*ih))-t
  const ratio=Math.min(1,768/Math.max(width,height))
  const cw=Math.max(1,Math.round(width*ratio)),ch=Math.max(1,Math.round(height*ratio))
  const pix=await sharp(data).extract({left:l,top:t,width,height}).resize(cw,ch,{fit:'fill'}).toColourspace('srgb').removeAlpha().raw().toBuffer()
  const raw={width:cw,height:ch,channels:3}
  const alpha=await sharp(Buffer.from(mask),{raw:{width:pw,height:ph,channels:1}}).resize(W,H,{fit:'fill'}).greyscale().raw().toBuffer()
  const soft=Buffer.alloc(pix.length),cut=Buffer.alloc(pix.length)
  for(let j=0;j<ch;j++)for(let k=0;k<cw;k++){
   const xx=left+Math.floor((l+(k+.5)*width/cw)*w/iw),yy=top+Math.floor((t+(j+.5)*height/ch)*h/ih)
   let value=alpha[yy*W+xx]/255
   const hard=clamp((value-.26)*2.5,0,1)
   const gentle=.38+.62*clamp(value*2.6,0,1)
   for(let c=0;c<3;c++){
    const p=(j*cw+k)*3+c
    soft[p]=Math.round(245+(pix[p]-245)*gentle)
    cut[p]=Math.round(245+(pix[p]-245)*hard)
   }
  }
  const others=picked.filter(o=>o.id===id).sort((a,b)=>a.x-b.x)
  const label=labels[id]+(others.length>1?' '+(others.indexOf(box)+1):'')
  const focus=[x*iw-l,y*ih-t,r*iw-l,b*ih-t].map((v,i)=>Math.round(100*v/(i%2?height:width)))
  choices.push({confidence:box.score,label,focus,bounds:[l/iw,t/ih,(l+width)/iw,(t+height)/ih],kind:labels[id],rank:box.rank,
   url:await jpeg(sharp(pix,{raw})),soft:await jpeg(sharp(soft,{raw})),cut:await jpeg(sharp(cut,{raw}))})
 }
 return choices
}

// Liberar la sesión nativa antes de que Node cierre los hilos de ejecución.
export async function closeDetector() {
 const pending=session
 session=null
 if(pending)await (await pending).release()
}
process.on('beforeExit',()=>closeDetector().catch(()=>{}))
