import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { listings } from '../market/catalog.js'
import { assess, selection, evaluate } from '../market/quote.js'
import { createMarketStore } from '../market/store.js'
import { interpret } from '../agent/index.js'
import { marketStyles, styles } from '../public/styles.js'
import { furnished } from '../public/objects.js'

const day = '2026-12-15'
const keys = Object.keys(marketStyles)
const presets = keys.filter(key => !Object.hasOwn(styles,key))

function proposal(style, patch = {}, exclude = []) {
  const settings = { district:'Ñuñoa', style, priority:'style', locks:[], work:true,
    budget:3000000, keys:day, deadline:'2026-12-22', ...patch }
  const catalog = assess(listings, settings, day, exclude)
  settings.choices = selection(catalog, settings)
  return evaluate(settings, catalog)
}

test('cada estilo amuebla el living con una combinación diferente de referencias verificables', () => {
  const sofas = new Set()
  assert.ok(presets.length >= 5)
  for (const key of keys) {
    const { title, palette, description, aliases } = marketStyles[key]
    assert.ok(title && description && aliases.length)
    assert.ok(palette.length===3 && palette.every(tone=>/^#[0-9a-f]{6}$/i.test(tone)))
    const {settings, quote, catalog} = proposal(key)
    sofas.add(settings.choices.sofa)
    assert.deepEqual(quote.reasons, [], key)
    assert.equal(quote.units,15)
    assert.equal(quote.unverified,0)
    for (const line of quote.lines) {
      const item = catalog.find(item=>item.sku===line.sku)
      assert.ok(item.styles.includes(key), key+' · '+item.name)
      assert.equal(item.status,'listed')
      assert.equal(line.subtotal, listings.find(p=>p.sku===line.sku).price*line.qty)
    }
  }
  assert.equal(sofas.size,keys.length)
})

test('las nuevas colecciones conservan el encaje al cambiar comuna, prioridad y escritorio', () => {
  for (const key of presets) for (const district of ['Las Condes','Concón','Punta Arenas','Juan Fernández'])
    for (const priority of ['style','near','price']) for (const work of [false,true]) {
      const {quote} = proposal(key,{district,priority,work})
      assert.deepEqual(quote.reasons, [], [key,district,priority].join(' · '))
      assert.equal(quote.units,work?15:13)
      assert.equal(quote.total,quote.schedule.reduce((sum,group)=>sum+group.subtotal,0))
    }
})

test('los sustitutos del sofá respetan la paleta, las piezas protegidas y el tope de productos', () => {
  for (const key of presets) {
    const {settings,quote} = proposal(key)
    const {sofa} = settings.choices
    const adjusted = proposal(key,{},[sofa])
    assert.notEqual(adjusted.settings.choices.sofa,sofa)
    assert.equal(adjusted.catalog.find(i=>i.sku===adjusted.settings.choices.sofa).styleRank,1)
    const locked = proposal(key,{locks:['sofa'],choices:{sofa}},[sofa])
    assert.equal(locked.settings.choices.sofa,sofa)
    assert.equal(locked.quote.feasible,false)
    assert.equal(locked.savings,null)
    const budget = quote.total-10000
    const cheaper = proposal(key,{budget,locks:['sofa'],choices:{sofa}})
    assert.ok(!cheaper.quote.feasible && cheaper.savings.total<=budget)
    assert.ok(!cheaper.savings.choices.sofa)
  }
})

test('seleccionar un estilo, conservar la cama y deshacer restaura la selección de la sesión', async () => {
  const store = createMarketStore(mkdtempSync(join(tmpdir(),'habita-style-')),async ()=>assert.fail(),()=>day)
  const id = 'PALETTES'
  const submit = (type, patch) => store.act(id,{version:store.get(id).version,type,patch})
  const initial = await submit('configure',{style:'japandi',locks:['bed']})
  for (const style of presets) {
    const next = await submit('configure',{style})
    assert.equal(next.settings.style,style)
    assert.equal(next.settings.choices.bed,initial.settings.choices.bed)
    const undone = await submit('undo')
    assert.deepEqual(undone.settings,initial.settings)
  }
  for (const style of ['__proto__','constructor',['coastal'],'ajeno']) await assert.rejects(submit('configure',{style}),/estilo/)
})

test('el agente local entiende los nombres y sinónimos de los ocho estilos en un encargo', async () => {
  const store = createMarketStore(mkdtempSync(join(tmpdir(),'habita-style-language-')),async ()=>assert.fail(),()=>day)
  const id = 'BRIEF001'
  const before = store.get(id)
  const preview = patch => store.preview(id,patch)
  for (const [key,style] of Object.entries(marketStyles)) {
    for (const word of new Set([key,style.title,...style.aliases])) {
      const phrase = 'Quiero el estilo '+word+' con un escritorio.'
      const plan = await interpret(phrase,before,'local',preview)
      assert.equal(plan.patch.style,key,phrase)
      assert.equal(plan.patch.work,true,phrase)
      assert.equal(preview(plan.patch).settings.choices.sofa,proposal(key).settings.choices.sofa,phrase)
    }
  }
  assert.deepEqual(store.get(id),before)
})

test('la ambientación varía el color de textiles manteniendo la geometría del mismo sofá', () => {
  const sku = proposal('nordic').settings.choices.sofa
  const item = listings.find(p=>p.sku===sku)
  const a = furnished(item,null,'nordic'), b = furnished(item,null,'coastal')
  let accents = false
  for (const [i,mesh] of a.children.entries()) {
    const first = mesh.geometry.attributes
    const second = b.children[i].geometry.attributes
    assert.deepEqual(first.position.array,second.position.array)
    if (first.color && first.color.array.some((c,k)=>c!==second.color.array[k])) accents=true
  }
  assert.ok(accents)
})

test('una ficha suplementaria reciente no uniforma los ocho sofás del piloto antes de actualizar',()=>{
  const sofas=listings.filter(p=>p.kind==='sofa')
  const nextDay='2026-12-16'
  const options=sofas.map(p=>({...p,checkedAt:p.supplemental?'2026-12-16T15:00:00Z':'2026-12-15T15:00:00Z'}))
  for(const style of keys){
    const settings={style,district:'Ñuñoa',priority:'style',locks:[]}
    const items=assess(options,settings,nextDay)
    const sku=selection(items,settings).sofa
    const pending=items.find(x=>x.sku===sku)
    assert.equal(sku,proposal(style).settings.choices.sofa)
    assert.equal(pending.status,'unknown')
    assert.notEqual(sku,selection(assess(options,settings,nextDay,[sku]),settings).sofa)
    const sold=options.map(p=>p.sku===sku?{...p,availability:'sold'}:p)
    assert.notEqual(sku,selection(assess(sold,settings,nextDay),settings).sofa)
    const verified=options.map(p=>p.supplemental?p:{...p,availability:'unknown'})
    assert.equal(selection(assess(verified,settings,nextDay),settings).sofa,options.find(p=>p.supplemental).sku)
  }
})
