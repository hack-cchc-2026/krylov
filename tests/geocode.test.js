import test from 'node:test'
import assert from 'node:assert/strict'
import municipalities from '../market/communes.json' with {type:'json'}
import {geocode,inDistrict} from '../checkout/geocode.js'
import {coordinates,destinationFields} from '../public/destination.js'

const sample={street:'Av. Irarrázaval',number:'3550',lat:-33.45423000799997,lon:-70.59367000799995,source:'public',confirmed:true}

test('todos los municipios con posición oficial caen en la comuna correspondiente, incluidos los insulares',()=>{
  const known=Object.entries(municipalities).filter(([,pair])=>pair)
  assert.equal(known.length,345)
  for (const [district,pair] of known) assert.ok(inDistrict(district,...pair),district)
  assert.equal(inDistrict('Antártica',-62.2,-58.9),true)
  assert.equal(inDistrict('Antártica',-59.9,-57),false)
  assert.match(destinationFields('Antártica'),/sector aproximado/)
})

test('el ejemplo público se limita a la dirección municipal aprobada con confirmación',()=>{
  assert.match(destinationFields('Ñuñoa'),/dirección pública/)
  assert.doesNotMatch(destinationFields('La Reina'),/dirección pública/)
  assert.equal(geocode(sample,'Ñuñoa').lon,sample.lon)
  for (const change of [{number:'3551'},{street:'Otra calle'},{lat:-33.45},{confirmed:false},{confirmed:'true'},{source:'otro'}])
    assert.throws(()=>geocode({...sample,...change},'Ñuñoa'),e=>e.status===400)
  assert.throws(()=>geocode(sample,'Providencia'),/prueba/)
})

test('las coordenadas se leen en orden latitud, longitud, con decimales internacionales o chilenos',()=>{
  for (const text of ['-33.45423, -70.59367','-33.45423,-70.59367','-33,45423; -70,59367','−33.45423 -70.59367'])
    assert.deepEqual(coordinates(text),{lat:-33.45423,lon:-70.59367})
  for (const text of ['',undefined,'-70.59367,-33.45423','-33.45, 70.593','-10, -60','-33, -70, 98','https://maps.example/','<script>'])
    assert.throws(()=>coordinates(text),/latitud/)
})

test('puntos manuales o GPS de otra comuna se rechazan en el servidor aunque se marquen como confirmados',()=>{
  for (const source of ['manual','gps']) {
    const input={...sample,source}
    assert.equal(geocode(input,'Ñuñoa').source,source)
    for (const other of ['Providencia','La Reina','Santiago','Valdivia','Juan Fernández'])
      assert.throws(()=>geocode(input,other),e=>e.status===400 && e.message.includes(other))
    for (const change of [{lat:null},{lon:Infinity},{lat:String(sample.lat)},{lat:sample.lon,lon:sample.lat},
      {district:'La Reina'},{confirmed:0},{number:''},{street:'<b>'}])
      assert.throws(()=>geocode({...input,...change},'Ñuñoa'),error=>error.status===400)
    const out=geocode({...input,token:'privado',delivery:'innecesario'},'Ñuñoa')
    assert.deepEqual(Object.keys(out).sort(),['district','lat','lon','number','source','street'])
  }
})

test('la validación de ubicación no necesita red ni geocodificador externo',t=>{
  const request=t.mock.method(globalThis,'fetch',()=>{throw Error('No se debe enviar la dirección')})
  assert.equal(geocode(sample,'Ñuñoa').number,'3550')
  assert.equal(request.mock.callCount(),0)
})

test('el mapa local distingue la dirección oficial y nunca interpola números ausentes',async()=>{
  const {resolveStreet,streetMap}=await import('../checkout/streets.js')
  for(const street of ['Av. Irarrázaval','avenida irarrazaval','Irarrázaval']){
    const input={street,number:'3550'}
    const match=resolveStreet(input,'Ñuñoa',inDistrict)
    assert.deepEqual(match,{lat:sample.lat,lon:sample.lon,source:'municipality'})
    assert.ok(streetMap(match.lat,match.lon).some(([name])=>name.includes('Irarrázaval')))
    assert.equal(geocode({...input,...match,confirmed:true},'Ñuñoa').source,'municipality')
    assert.throws(()=>geocode({...input,...match,confirmed:true,number:'3551'},'Ñuñoa'),/cambió/)
    assert.equal(resolveStreet(input,'Valparaíso',inDistrict),null)
    assert.equal(resolveStreet({...input,number:'9999999'},'Ñuñoa',inDistrict),null)
  }
  assert.deepEqual(streetMap(-39,-71),[])
})
