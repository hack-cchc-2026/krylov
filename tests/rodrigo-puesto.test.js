import assert from 'node:assert/strict'
import test from 'node:test'
import {createActions} from '../public/host/actions.js'
import {spokenCommands,visitCommands,voiceTools,workspacePatch} from '../public/host/commands.js'

const add=[{name:'previewDesign',args:{work:true}}]
const desk={kind:'desk'},office={kind:'office'},chair={kind:'chair'}

test('el texto y el dictado distinguen el puesto del mueble propio y de las consultas',()=>{
  for(const text of ['Agrega un escritorio','Vuelve a poner el escritorio','Agrega un puesto de trabajo',
    'Agrega de nuevo el escritorio con su silla.']) {
    assert.deepEqual(visitCommands(text),add)
    assert.deepEqual(spokenCommands(text),add)
  }
  assert.deepEqual(visitCommands('Quita el escritorio'),[{name:'previewDesign',args:{work:false}}])
  assert.deepEqual(visitCommands('Agrega mi escritorio'),[{name:'placeOwnedItem',args:{}}])
  assert.deepEqual(visitCommands('Restaura el escritorio original'),[{name:'restoreItem',args:{slot:'desk:0'}}])
  assert.notDeepEqual(visitCommands('¿Cabe un escritorio?'),add)
})

test('recuperar el puesto conserva las claves ajenas y las posiciones propias o protegidas',()=>{
  const removedFurniture=['chair:0','r7:desk:0','office:0','r1:bed:0','chair:0']
  const settings={locks:[],removedFurniture}
  const keep=['chair:0','r1:bed:0']
  assert.deepEqual(workspacePatch(settings,{work:true}),{work:true,removedFurniture:keep})
  for(const delta of [{style:'clay'},{budget:2000000},{work:false}])
    assert.deepEqual(workspacePatch(settings,delta),delta)
  assert.deepEqual(workspacePatch({...settings,removedFurniture:keep},{work:true}),{work:true})
  assert.deepEqual(workspacePatch({...settings,removedFurniture:['desk:0','r25:office:0']},{work:true}),
    {work:true,removedFurniture:[]})
  const customItems=[{slot:'desk:0',mode:'owned'}]
  const protectedSettings={locks:['office'],removedFurniture:removedFurniture.slice(0,4),customItems}
  assert.deepEqual(workspacePatch(protectedSettings,{work:true}),{work:true})
  assert.deepEqual(removedFurniture,['chair:0','r7:desk:0','office:0','r1:bed:0','chair:0'])
})

test('la voz informa el estado físico del puesto aunque work siga habilitado',()=>{
  for(const placements of [[desk,office],[desk,chair],[office],[desk,desk,office]]) {
    const state={settings:{work:true},placements,quote:{lines:placements}}
    const tools=voiceTools({state,work:true,rooms:[['workspace','Escritorio']]})
    const description=tools.find(t=>t.name==='previewDesign').description
    assert.match(description,placements.length===2 && placements.includes(office)?/Puesto activo/:/Puesto inactivo/)
    assert.equal(tools.find(t=>t.name==='setView').parameters.properties.view.enum.filter(v=>v==='workspace').length,1)
  }
})

test('una vista previa sin escritorio, sin silla o inviable no se acepta ni anuncia éxito',async()=>{
  for(const placements of [[chair,office],[chair,desk],[],[desk,office]]) {
    const settings={work:true,locks:[],removedFurniture:['r8:desk:0','rug:0']}
    const before={revision:3,state:{settings,placements:[office,chair]}}
    let current=before
    const act=createActions({
      read:()=>current,verify:()=>{},reference:()=>{},autoSave:()=>true,accept:assert.fail,
      choose(delta,revision) {
        assert.equal(revision,before.revision)
        assert.deepEqual(delta,{work:true,removedFurniture:['rug:0']})
        return current={revision:4,state:{settings:{...settings,...delta},placements,
          quote:{feasible:!placements.includes(desk) || !placements.includes(office)}}}
      },
      discard(snapshot,revision) {
        assert.equal(revision,current.revision)
        current=snapshot
      },
    })
    const reply=await act(add,()=>true)
    assert.match(reply,/espacio/i)
    assert.doesNotMatch(reply,/guardado/)
    assert.deepEqual(current,before)
  }
})

test('la confirmación exige que el motor devuelva las dos posiciones al guardar',async()=>{
  let current={revision:1,state:{settings:{work:false}}}
  const result=(revision,placements)=>({revision,state:{settings:{work:true},quote:{feasible:true},placements}})
  const act=createActions({
    read:()=>current,verify:()=>{},reference:()=>{},autoSave:()=>true,
    choose:()=>current=result(2,[desk,office]),
    accept:()=>current=result(3,[office]),
  })
  assert.match(await act(add,()=>true,true),/No se confirmó/)
})
