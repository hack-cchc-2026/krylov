// Genera las miniaturas locales desde los mismos modelos y materiales del
// recorrido. Ejecutar desde la raíz con node tests/product-shots.js.
import assert from 'node:assert/strict'
import { readFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { planListings as base,planSizes } from '../market/catalog.js'
import {expanded} from '../market/shops.js'
const listings=process.argv.includes('--sizes')?planSizes:[...base,...expanded.filter(i=>i.kind!=='extra')]
import { launchBrowser } from './browser.js'

const width=180, height=160, paper='#f1efe7'
const directory=process.env.PRODUCTS_OUTPUT || 'public/atelier/piezas'
const evidence=process.env.EVIDENCE || 'evidence/piezas'
mkdirSync(directory,{recursive:true})
mkdirSync(evidence,{recursive:true})
process.env.HABITA_DATA=mkdtempSync(join(tmpdir(),'habita-piezas-'))
process.env.PORT='0'
delete process.env.HABITA_ENSAYO
const {server}=await import('../server.js')
if(!server.listening)await new Promise(resolve=>server.once('listening',resolve))
const origin='http://127.0.0.1:'+server.address().port

async function studio({width,height,paper}) {
  const [T,{furniture},{reflections},{footprint}]=await Promise.all([
    import('three'),import('/objects.js'),import('/light.js'),import('/contact.js'),
  ])
  const renderer=new T.WebGLRenderer({antialias:true})
  const scale=3
  renderer.setSize(width*scale,height*scale)
  renderer.setClearColor(paper)
  renderer.toneMapping=T.ACESFilmicToneMapping
  renderer.toneMappingExposure=.94
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFShadowMap
  const scene=new T.Scene()
  scene.environment=reflections(renderer)
  scene.environmentIntensity=.29
  const key=new T.DirectionalLight(0xfff6e9,2.85)
  key.castShadow=true
  key.shadow.mapSize.set(1024,1024)
  const rim=new T.DirectionalLight(0xe7f1ff,1.48)
  rim.position.set(2,3,-4)
  scene.add(key,rim,new T.HemisphereLight(0xfff7ef,0xffdfbc,.68))
  const floor=new T.Mesh(new T.PlaneGeometry(45,45),new T.ShadowMaterial({color:0x381f0b,opacity:.24}))
  // Desvanecer la sombra en el borde evita cortes al pasar del resumen a
  // la lista de productos. La iluminación del modelo no cambia.
  function feather(shader) {
    shader.uniforms.viewport={value:renderer.getDrawingBufferSize(new T.Vector2())}
    shader.fragmentShader='uniform vec2 viewport;\n'+shader.fragmentShader.replace('#include <colorspace_fragment>', `
      #include <colorspace_fragment>
      vec2 edge=abs(2.*gl_FragCoord.xy/viewport-1.);
      gl_FragColor.a *= 1.-smoothstep(.75,1.,max(edge.x,edge.y));
    `)
  }
  floor.material.onBeforeCompile=feather
  floor.rotation.x=-Math.PI/2
  floor.position.y=-.001
  floor.receiveShadow=true
  floor.renderOrder=-1
  scene.add(floor)

  const camera=new T.PerspectiveCamera(14,width/height,.01,40)
  const canvas=Object.assign(document.createElement('canvas'),{width:width*scale,height:height*scale})
  const ctx=canvas.getContext('2d')
  const toRad=T.MathUtils.degToRad
  function frame(subject,item,span) {
    const tilt={sofa:18,rug:49,bed:26,fridge:10,washer:13,tv:10}[item.kind] ?? 20
    const angle={sofa:28,rug:29,bed:36,fridge:23,washer:21,tv:24}[item.kind] ?? 31
    const center=new T.Vector3(0,item.height/200,0)
    camera.position.setFromSphericalCoords(span*5,toRad(90-tilt),toRad(angle)).add(center)
    camera.lookAt(center)
    camera.zoom=1
    camera.updateMatrixWorld()
    camera.updateProjectionMatrix()
    // La envolvente comercial de sillas y mesas incluye espacios vacíos.
    // Proyectamos las mallas para encuadrar la silueta real, sin la sombra.
    const bounds=new T.Box3(), point=new T.Vector3()
    for(const mesh of subject.children) {
      if(mesh.material.name==='contact'){
        mesh.material.onBeforeCompile=feather
        mesh.material.opacity=item.kind==='rug' ? .42 : .74
        continue
      }
      if(mesh.material.name.startsWith('panel:'))mesh.visible=false
      const position=mesh.geometry.attributes.position
      for(let i=0;i<position.count;i++)bounds.expandByPoint(point.fromBufferAttribute(position,i).project(camera))
    }
    const size=bounds.getSize(new T.Vector3())
    const mid=bounds.getCenter(new T.Vector3())
    camera.zoom=1.78/Math.max(size.x,size.y)
    camera.updateProjectionMatrix()
    camera.projectionMatrix.elements[8]=mid.x*camera.zoom
    camera.projectionMatrix.elements[9]=mid.y*camera.zoom-.025
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
  }

  window.capture=item=>{
    const span=Math.max(item.width,item.depth,item.height)*.01
    const subject=furniture(item)
    if(item.kind==='rug' || item.kind==='tv'){
      const contact=footprint(item.width/100,item.depth/100,item.sku,subject.children,-.0005)
      subject.add(contact)
    }
    scene.add(subject)
    frame(subject,item,span)
    Object.assign(key.shadow.camera,{left:-span,right:span,top:span,bottom:-span,near:1,far:14})
    key.shadow.camera.updateProjectionMatrix()
    key.shadow.normalBias=.002*span
    key.shadow.bias=-.000055
    // Promediar distintas direcciones de la ventana de estudio da sombra
    // suave sin añadir luces ni pases a la aplicación del comprador.
    const samples=32
    for(let i=0;i<samples;i++){
      const a=i*2.399963,r=Math.sqrt((i+.5)/samples)
      key.position.set(-.77+.62*r*Math.cos(a),1,.57+.7*r*Math.sin(a)).normalize().multiplyScalar(7)
      renderer.render(scene,camera)
      ctx.globalAlpha=1/(i+1)
      ctx.drawImage(renderer.domElement,0,0)
    }
    scene.remove(subject)
    for(const mesh of subject.children)mesh.geometry.dispose()
    if(renderer.getContext().getError())throw new Error('WebGL no pudo dibujar '+item.sku)
    return canvas.toDataURL('image/png').split(',')[1]
  }
}

let browser
try {
  browser=await launchBrowser()
  const page=await browser.newPage()
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  // Solo se usa el mapa de importación de la página. Las tiendas y el
  // controlador del comprador quedan fuera de la sesión de fotografía.
  await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.origin!==origin){
      errors.push('Solicitud fuera del estudio local.')
      return route.abort()
    }
    if(url.pathname==='/studio-test.html') {
      const [imports]=readFileSync('public/index.html','utf8').match(/<script type="importmap">.*?<\/script>/)
      return route.fulfill({contentType:'text/html',body:'<!doctype html>'+imports})
    }
    return route.continue()
  })
  page.on('response',r=>{if(!r.ok())errors.push(r.status()+' '+r.url())})
  await page.goto(origin+'/studio-test.html')
  await page.evaluate(studio,{width,height,paper})
  const cells=[]
  for(const item of listings){
    const bytes=Buffer.from(await page.evaluate(item=>window.capture(item),item),'base64')
    const input=await sharp(bytes).resize(width,height).removeAlpha().webp({quality:92}).toBuffer()
    const stats=await sharp(input).stats()
    assert.ok(stats.channels.every(c=>c.stdev>5),'Falta el modelo '+item.sku)
    assert.deepEqual(errors,[])
    cells.push({input,left:cells.length%6*(width+4),top:Math.floor(cells.length/6)*(height+4)})
  }
  for(const [i,{input}] of cells.entries())writeFileSync(join(directory,listings[i].sku+'.webp'),input)
  const create={width:6*(width+4)-4,height:Math.ceil(cells.length/6)*(height+4)-4,channels:3,background:'#fff'}
  await sharp({create}).composite(cells).png().toFile(join(evidence,'mosaico.png'))
  console.log(cells.length,'miniaturas ·',cells.reduce((sum,cell)=>sum+cell.input.length,0),'bytes')
} finally {
  await browser?.close()
  server.closeAllConnections()
  server.close()
}
