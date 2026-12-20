// Servidor de prueba mínimo para offers. Usa el portafolio, las visitas y la tienda REALES
// con un HABITA_DATA temporal, monta /api/visits/<saleId>/offers/* en handle(ctx) y sirve
// public/. No es server.js: es el pegamento que el servidor de Rodrigo hará de verdad.
import {createServer} from 'node:http'
import {mkdtempSync,readFileSync,existsSync,statSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,extname,resolve,sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createPortfolio} from '../../property/index.js'
import {createSales} from '../../property/sales.js'
import {createMarketStore} from '../../market/store.js'
import {handle} from '../../features/offers/http.js'
import {createOffersStore} from '../../features/offers/store.js'
import {ufReader as fixedUf,withFixtures} from './fixtures.js'

const here=fileURLToPath(new URL('.',import.meta.url))
const publicDir=fileURLToPath(new URL('../../public/',import.meta.url))
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8',
  '.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json','.mp4':'video/mp4'}
const json=(res,data,status=200)=>{
  res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'})
  res.end(JSON.stringify(data))
}

// fixtures:true envuelve la tienda real con los precios y `customItems` de ensayo.
// fixtures:false usa la tienda real sin tocar (no admite customItems).
export async function startHost({dataDir=mkdtempSync(join(tmpdir(),'habita-offers-')),fixtures=true,ufReader=fixedUf,listed=true}={}) {
  const portfolio=createPortfolio(dataDir)
  const sales=createSales(dataDir,portfolio)
  const real=createMarketStore(dataDir,undefined,undefined,portfolio.get,sales)
  const market=fixtures?withFixtures(real,{listed}):real
  const offers=createOffersStore({dir:dataDir,sales,market,ufReader})

  const server=createServer(async(req,res)=>{
    try {
      const url=new URL(req.url,'http://x')
      const visit=url.pathname.match(/^\/api\/visits\/([A-Z0-9]{8})\/offers\/(.*)$/)
      if(visit) {
        const [,saleId,path]=visit
        const role=req.headers['x-test-role'] ?? 'staff'
        return handle({req,res,path,saleId,unitId:sales.unitId(saleId),actor:{orgId:'test',role},store:market,sales,portfolio,
          dataDir,json,offers})
      }
      const api=url.pathname.match(/^\/api\/([A-Za-z0-9_-]{1,80})$/)
      if(api) {
        const id=api[1]
        if(req.method==='GET')return json(res,id==='sales'?sales.list():id==='properties'?portfolio.list():market.get(id))
        let raw=''
        for await(const chunk of req)raw+=chunk
        const action=JSON.parse(raw)
        if(id==='sales')return json(res,sales.act(action))
        if(id==='properties')return json(res,portfolio.act(action))
        if(action.type==='preview')return json(res,market.preview(id,action.patch))
        return json(res,await market.act(id,action))
      }
      // Página de prueba con un host v1 local.
      if(url.pathname==='/' || url.pathname==='/__host.html') {
        res.writeHead(200,{'Content-Type':types['.html']})
        return res.end(readFileSync(join(here,'host.html')))
      }
      if(url.pathname==='/__host.js') {
        res.writeHead(200,{'Content-Type':types['.js']})
        return res.end(readFileSync(join(here,'host-page.js')))
      }
      const file=resolve(publicDir,'.'+decodeURIComponent(url.pathname))
      if(!file.startsWith(publicDir.replace(/[\\/]$/,'')+sep) || !existsSync(file) || !statSync(file).isFile()) {
        res.writeHead(404)
        return res.end()
      }
      res.writeHead(200,{'Content-Type':types[extname(file)] ?? 'application/octet-stream'})
      res.end(readFileSync(file))
    } catch(error) {
      json(res,{error:error.message},error.status ?? 500)
    }
  })
  await new Promise(done=>server.listen(0,'127.0.0.1',done))
  const baseUrl='http://127.0.0.1:'+server.address().port
  return {baseUrl,dataDir,portfolio,sales,market,real,offers,
    close:()=>new Promise(done=>{server.closeAllConnections?.();server.close(done)})}
}

// Pide a la API como lo haría un cliente. Devuelve {status, body}.
export async function call(baseUrl,path,{method='GET',body,role,raw}={}) {
  const headers={Origin:baseUrl}
  if(body!==undefined || raw!==undefined)headers['Content-Type']='application/json'
  if(role)headers['x-test-role']=role
  const response=await fetch(baseUrl+path,{method,headers,body:raw ?? (body===undefined?undefined:JSON.stringify(body))})
  return {status:response.status,body:await response.json().catch(()=>null)}
}
