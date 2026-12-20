import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { tracePlan } from '../../public/plan-trace.js'
import { createPortfolio } from '../../property/index.js'
import { createSales } from '../../property/sales.js'
import { createMarketStore } from '../../market/store.js'
import { saveExample } from './project-files.js'

// Los ensayos crean salas aisladas. El servidor de uso diario siempre abre
// la misma biblioteca, incluso cuando el sistema le asigna un puerto libre.
export async function showcase() {
  return seed(await mkdtemp(join(tmpdir(),'habita-visita-')))
}

export async function library(root=process.env.HABITA_DATA || fileURLToPath(new URL('../../.data',import.meta.url))) {
  const folder=join(root,'visitas')
  const dataDir=join(folder,'biblioteca')
  // La primera versión guardaba la sala de trabajo en visitas/4173.
  const previous=join(folder,'4173')
  if(!existsSync(dataDir) && existsSync(join(previous,'showcase.json')))await rename(previous,dataDir)
  try {
    const cover=JSON.parse(await readFile(join(dataDir,'showcase.json'),'utf8'))
    return {dataDir,cover}
  } catch(error) {
    if(error.code!=='ENOENT' || existsSync(dataDir))throw error
  }
  // Publicar la sala completa de una vez. Un inicio interrumpido nunca
  // reemplaza los proyectos de una sala anterior.
  await mkdir(folder,{recursive:true,mode:0o700})
  const draft=await mkdtemp(join(folder,'nueva-'))
  try {
    const {cover}=await seed(draft)
    await writeFile(join(draft,'showcase.json'),JSON.stringify(cover),{mode:0o600})
    await rename(draft,dataDir)
    return {dataDir,cover}
  } catch(error) {
    await rm(draft,{recursive:true,force:true})
    throw error
  }
}

async function seed(dataDir) {
  const portfolio = createPortfolio(dataDir)
  const sales = createSales(dataDir, portfolio)
  const store = createMarketStore(dataDir, undefined, undefined, portfolio.get, sales)
  function visit(project, area, bedrooms, north, alias, geometry, plan) {
    const solar = {lat:-33.45423, lon:-70.59367, north, zone:'America/Santiago'}
    const {units:[unit]} = portfolio.act({
      type:'create', role:'inmobiliaria', project, district:'Ñuñoa', geometry, plan,
      units:[{unit:'604', floor:6, area, bedrooms, bathrooms:1, solar}],
    })
    return sales.act({type:'create', unitId:unit.id, alias, requestId:randomUUID()}).sale
  }

  // Los renders de portada corresponden al plano de referencia de Olivo.
  const pilot = visit('Olivo', 42.6, 1, 318, 'Arriendo amoblado')
  const file = fileURLToPath(new URL('../../public/atelier/plano-ejemplo.png', import.meta.url))
  const source=await readFile(file)
  const {data,info} = await sharp(source).ensureAlpha().raw().toBuffer({resolveWithObject:true})
  const {width,depth,walls} = tracePlan({...info,data}, 65)
  // El PNG intacto mide 10 m de ancho en un marco de 1.000 px: la escala queda verificada.
  const tour = visit('Arrayán', 65, 2, 180, 'Vivienda familiar', {width,depth,walls,height:2.55,scale:'width'},
    {source:'unit', calibration:{pixels:1000, meters:10}})
  await saveExample(dataDir,portfolio,tour.unitId,source)
  // La muestra nueva parte sin puesto de trabajo. El comprador puede pedirlo
  // por voz o conversación. Las salas ya creadas conservan su visita guardada.
  const {version} = store.get(tour.id)
  await store.act(tour.id, {type:'configure', version, patch:{work:false, budget:2_500_000}})
  return {dataDir, cover:{pilot:pilot.id, tour:tour.id}}
}
