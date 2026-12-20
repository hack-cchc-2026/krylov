import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createMarketStore} from '../market/store.js'
import {money} from '../public/ui.js'

const html=readFileSync(new URL('../public/inicio.html',import.meta.url),'utf8')
const profiles={home:{style:'natural',work:true},rental:{style:'clay',work:false}}
const cues=[...html.matchAll(/<div class="cue(?: (\w+))?"[^>]*data-profile="(\w+)"[^>]*>(.*?)<\/div>/gs)]

function cue(type,profile) {
  const matches=cues.filter(([,kind,id])=>(kind ?? 'measure')===type && id===profile)
  assert.equal(matches.length,1,'Se esperaba una escena de '+type+' para '+profile)
  return matches[0][3]
}

function dimensions(item) {
  const round=item.width===item.depth && /redonda/i.test(item.finish)
  const values=round?[item.width,item.height]:[item.width,item.depth,item.height]
  return (round?'Ø ':'')+values.map(n=>n.toLocaleString('es-CL')).join(' × ')+' cm'
}

for(const [profile,design] of Object.entries(profiles)) {
  test('portada · los productos y el total corresponden al diseño '+design.style,t=>{
    const folder=mkdtempSync(join(tmpdir(),'habita-portada-catalogo-'))
    t.after(()=>rmSync(folder,{recursive:true,force:true}))
    const store=createMarketStore(folder,()=>assert.fail('La portada usa el catálogo local.'))
    const buyer=cue('buyer',profile)
    const budget=Number(buyer.match(/\$([\d.]+)/)?.[1].replaceAll('.',''))
    assert.ok(budget>0,'Falta el presupuesto de la propuesta')
    const {quote,catalog,alternatives}=store.preview('PORTADA6',{...design,budget})
    assert.deepEqual(quote.reasons,[])
    const options=Object.values(alternatives).flat()
    const counts=cue('measure',profile).match(/(\d+) de (\d+) alternativas/)
    assert.deepEqual(counts?.slice(1).map(Number),[options.filter(a=>a.feasible).length,options.length])

    const rows=cue('search',profile).match(/<li>.*?<\/li>/gs) ?? []
    assert.ok(rows.length,'La búsqueda no muestra productos')
    for(const row of rows) {
      const sku=row.match(/src="\/atelier\/piezas\/([\w.-]+)\.webp"/)?.[1]
      assert.ok(quote.lines.some(line=>line.sku===sku),'Producto fuera de la propuesta '+sku)
      assert.ok(existsSync(new URL('../public/atelier/piezas/'+sku+'.webp',import.meta.url)),sku)
      const item=catalog.find(i=>i.sku===sku)
      const [,supplier,name]=row.match(/<b>([^<]+)<\/b>([^<]+)<small>/)
      assert.equal(supplier.replace(/ Chile$/,''),item.supplier.replace(/ Chile$/,''),sku)
      // Los rótulos cortos omiten el modelo completo y abrevian «Lavadora secadora».
      for(const word of name.replace('Lavaseca','Lavadora secadora').split(' '))
        assert.ok(item.name.split(' ').includes(word),name+' no coincide con '+item.name)
      assert.equal(row.match(/<small>(.*?)<\/small>/)?.[1],dimensions(item),sku)
      assert.equal(row.match(/<em>(.*?)<\/em>/)?.[1],money(item.price),sku)
    }

    const total=cue('total',profile)
    assert.equal(total.match(/\$[\d.]+/)?.[0],money(quote.products))
    assert.equal(Number(total.match(/(\d+) productos/)?.[1]),quote.units)
  })
}
