// Informe local y portátil. Solo abrir una ficha lleva al sitio de la tienda.
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {modelsByKind,planListings} from './catalog.js'
import {categories} from '../public/host/alternatives.js'
import {esc} from '../public/ui.js'

const groups=Object.entries(modelsByKind)
const total=groups.reduce((n,[,list])=>n+list.length,0)
const primary=new Set(planListings.map(p=>p.sku))
const label=kind=>categories[kind][0].replace(/^./,c=>c.toUpperCase())
const directory=new URL('../evidence/recintos/',import.meta.url)
const output=new URL('inventario.html',directory)

function card(p) {
  const image=readFileSync(new URL('../public/atelier/piezas/'+p.sku+'.webp',import.meta.url))
  return `<article data-kind="${p.kind}"><img alt="" src="data:image/webp;base64,${image.toString('base64')}">
    <small>${label(p.kind)} · ${primary.has(p.sku)?'Propuesta':'Alternativa'}</small>
    <h2><a href="${esc(p.url)}" target="_blank" rel="noreferrer">${esc(p.name)}</a></h2>
    <p>${[p.width,p.depth,p.height].join(' × ')} cm</p>
    <small>${esc(p.supplier)} · ${esc(p.sku)}</small></article>`
}

const html=`<!doctype html><html lang="es-CL"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Inventario 3D · HABITA</title>
<style>
*{box-sizing:border-box}body{margin:0 auto;max-width:1460px;padding:4vw;background:#f7f5ef;color:#203b31;font:16px/1.4 system-ui,sans-serif}
header{border-top:2px solid;padding-top:20px}b{letter-spacing:.13em}h1{font:clamp(35px,6vw,72px)/1.1 Georgia,serif;margin:16px 0}
form{display:flex;flex-wrap:wrap;gap:12px;align-items:center;padding:20px 0}
input,select{width:min(100%,288px);padding:12px 15px;border:1px solid #9fada1;border-radius:8px;background:white;color:inherit;font:inherit}
main{display:grid;gap:16px;grid-template-columns:repeat(auto-fill,minmax(min(100%,226px),1fr))}
article{padding:16px;border:1px solid #e8e4df;background:#fff;border-radius:12px}img{width:100%;height:156px;object-fit:contain;display:block;margin-bottom:15px}
h2{font-size:17px;margin:5px 0;line-height:1.25}a{color:inherit;text-decoration:none}a:hover,a:focus{text-decoration:underline}
small{color:#516a60}article p{margin:10px 0 4px;font-variant-numeric:tabular-nums}
</style>
<header><b>HABITA</b> &nbsp; / &nbsp; Catálogo local
<h1>Inventario 3D</h1>
${total} referencias de ${groups.length} categorías · ${primary.size} para propuestas y ${total-primary.size} alternativas.
<p>Medidas en centímetros, en orden de ancho, fondo y alto. Las imágenes son representaciones 3D de HABITA. Abre el nombre para consultar la ficha del comercio.</p></header>
<form role="search"><input type="search" placeholder="Buscar modelo, tienda o código" aria-label="Buscar">
<select aria-label="Categoría"><option value="">Todas las categorías</option>
${groups.map(([kind,list])=>`<option value="${kind}">${label(kind)} (${list.length})</option>`).join('')}</select>
<output aria-live="polite"></output></form>
<main>${groups.flatMap(([,list])=>list.map(card)).join('')}</main>
<script>
const normalize=s=>s.toLowerCase().normalize('NFD').replace(/\\p{Mark}/gu,'')
const form=document.querySelector('form')
function filter(){
  let count=0
  const text=normalize(form.querySelector('input').value.trim()),kind=form.querySelector('select').value
  for(const node of document.querySelectorAll('article')){
    node.hidden=!!(kind && node.dataset.kind!==kind) || !normalize(node.textContent).includes(text)
    if(!node.hidden)count++
  }
  form.querySelector('output').value=count+' de ${total}'
}
form.oninput=filter
form.onsubmit=e=>e.preventDefault()
filter()
</script></html>`
mkdirSync(directory,{recursive:true})
writeFileSync(output,html)
console.table(groups.map(([kind,list])=>({categoría:label(kind),modelos:list.length})))
console.log(total+' modelos en '+fileURLToPath(output))
