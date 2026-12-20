import test from 'node:test'
import assert from 'node:assert/strict'
import {viewerOrigin,viewerExit,salesHref,returnLink,showroom} from '../public/showroom.js'

const unit={id:'UNIT0604',label:'Arrayán 604',area:65,bedrooms:2,bathrooms:1}
const visit={unit,id:'SALE0604',sale:true}
const exitFor=query=>viewerExit(visit,viewerOrigin(new URLSearchParams(query)))

test('la vista vuelve a su punto de entrada con la unidad de la sesión',()=>{
  for(const [origin,href,label] of [
    ['inicio','/inicio.html','Volver al inicio'],
    ['lista','/unidades.html#unit-UNIT0604','Volver a proyectos'],
    ['proyectos','/unidades.html?proyecto=UNIT0604','Volver al proyecto'],
    ['ficha','/unidades.html?unidad=UNIT0604','Volver a la ficha'],
    ['propuestas','/ventas.html?propuesta=SALE0604','Volver a propuestas'],
    ['edificio','/ventas.html?proyecto=UNIT0604&propuesta=SALE0604','Volver a propuestas'],
  ]) {
    const exit=exitFor('desde='+origin+'&unidad=OTRA0001')
    assert.equal(exit.href,href)
    assert.equal(exit.label,label)
    assert.ok(exit.compact)
  }
})

test('la vuelta desde ventas conserva la propuesta y rechaza destinos externos o ambiguos',()=>{
  for(const query of ['','desde=//otro.ejemplo','desde=ficha&desde=inicio','desde=desconocido']) {
    assert.equal(exitFor(query).href,'/ventas.html?unidad=UNIT0604&propuesta=SALE0604')
  }
  assert.equal(salesHref({unit}),'/ventas.html?unidad=UNIT0604')
  assert.equal(viewerExit({unit}).href,'/unidades.html?proyecto=UNIT0604')
})

test('la vista inicial conserva un solo regreso aunque el encabezado ya lo muestre',()=>{
  const draft={unit,market:true,settings:{district:'Ñuñoa',budget:2500000,deadline:'2026-12-20'},
    quote:{lines:[],schedule:[],units:0,total:0,feasible:true,reasons:[],unverified:1}}
  const exit=viewerExit(draft,'ficha')
  const page=returnLink(exit,'viewer-library')+showroom(draft,'natural','home',null,true,'inside',exit)
  assert.equal(page.match(/href="\/unidades.html\?unidad=UNIT0604"/g)?.length,1)
  assert.match(page,/aria-label="Volver a la ficha"/)
  assert.match(showroom(draft,'natural','home',null),/href="\/unidades.html\?proyecto=UNIT0604"/)
})

test('desde un edificio se vuelve a sus propuestas con los identificadores de la sesión',()=>{
  const other={unit:{...unit,id:'UNIT0102'},id:'SALE0102',sale:true}
  assert.equal(viewerExit(other,'edificio').href,'/ventas.html?proyecto=UNIT0102&propuesta=SALE0102')
  // La URL del visitante no aporta el destino: solo el origen admitido.
  for(const query of ['desde=edificio&proyecto=OTRA0001','desde=edificio&propuesta=OTRA0002&alias=Visita'])
    assert.equal(exitFor(query).href,'/ventas.html?proyecto=UNIT0604&propuesta=SALE0604')
  assert.equal(viewerOrigin(new URLSearchParams('desde=edificio&desde=edificio')),'')
  // Una sesión sin propuesta vuelve a la gestión del proyecto.
  assert.equal(viewerExit({unit},'edificio').href,'/unidades.html?proyecto=UNIT0604')
})
