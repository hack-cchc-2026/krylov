// Cada carga agrega una pieza a la colección de la propuesta.
import {icon} from '../ui.js'

const moveIcon=`<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none"
stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
<path d="M12 2v20M2 12h20M8 6l4-4 4 4M8 18l4 4 4-4M6 8l-4 4 4 4M18 8l4 4-4 4"/></svg>`

const pictogram=path=>`<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`
const cube=pictogram('M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5')
const expand=pictogram('M14 4h6v6M20 4l-6 6M4 14v6h6M4 20l6-6')
const focus=pictogram('M3 8V5a2 2 0 0 1 2-2h3m8 0h3a2 2 0 0 1 2 2v3m0 8v3a2 2 0 0 1-2 2h-3m-8 0H5a2 2 0 0 1-2-2v-3M8 12a4 4 0 1 0 8 0 4 4 0 1 0-8 0')
const roundButton=(id,title,symbol)=>`<button type="button" class="round" id="${id}" title="${title}" aria-label="${title}">${symbol}</button>`
const frame=`<svg viewBox="0 0 200 150" aria-hidden="true">
<g fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" opacity=".55">
<path d="M14 34V14h20M166 14h20v20M186 116v20h-20M34 136H14v-20"/></g>
<g fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">
<path d="M78 30h44v44H78z"/><path d="M70 78h60v12H70z"/><path d="M76 90l-5 38M124 90l5 38M86 90v30M114 90v30"/></g>
</svg>`

export const template=`

<style>
.mesa{--ink:#204736;--sand:#f5f3ec;--clay:#b35b32;--line:#dcdfd6;box-sizing:border-box;margin:auto;border:0;padding:20px;
  background:#fffdf8;color:#1d2f27;border-radius:20px;font:15px/1.4 "Instrument Sans Variable","Instrument Sans",system-ui,sans-serif;
  display:grid;gap:14px;overflow:visible}
.mesa header{display:flex;align-items:center;gap:12px;font-size:15px}
.mesa h2{margin:0;font-size:21px;letter-spacing:-.4px;line-height:1.1;font-weight:650;flex:1;white-space:nowrap;min-width:0}
.mesa>*{min-width:0}
.mesa ol{display:flex;gap:4px;list-style:none;margin:0;padding:0;font-size:11.5px;color:#4f5e56}
.mesa ol li{padding:4px 8px;border-radius:99px;background:#eef1ea;white-space:nowrap}
.mesa ol li[aria-current=step]{background:var(--ink);color:#fff}
.mesa button,.mesa .pick{font:inherit;color:inherit;border:1px solid var(--line);background:#fff;border-radius:12px;padding:10px 14px;
  cursor:pointer;font-weight:600;min-height:44px}
.mesa button:hover,.mesa .pick:hover{background:#eef3ea}
.mesa button:disabled{opacity:.5;cursor:default}
.mesa button:focus-visible,.mesa .pick:focus-within{outline:3px solid var(--clay);outline-offset:2px}
.mesa .quiet{border-color:transparent;background:none;font-weight:550;color:#3f5248;padding:8px 8px;font-size:13px;text-decoration:underline;text-underline-offset:3px}
.mesa .x{border:0;background:none;font-size:22px;min-height:44px;min-width:44px;padding:0}
.mesa .drop{display:grid;justify-items:center;gap:10px;padding:22px 16px;border:2px dashed #b9c4b6;border-radius:16px;background:var(--sand);
  text-align:center;transition:background .2s,border-color .2s}
.mesa .drop.over{background:#e4eee0;border-color:var(--ink)}
.mesa .drop svg{width:150px;color:var(--ink)}
.mesa .drop strong{font-size:20px;letter-spacing:-.3px}
.mesa .drop small,.mesa small{font-size:13px;color:#55655c;display:block}
.mesa .pick{position:relative;display:inline-flex;align-items:center;justify-content:center;margin:0;line-height:1.2;background:var(--ink);color:#fff;border-color:transparent;font-size:17px;padding:13px 22px}
.mesa .pick:hover{background:#2f5c48}
.mesa .pick input{position:absolute;inset:0;opacity:0;cursor:pointer;width:100%}
.mesa .pair{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.mesa figure{margin:0;border-radius:14px;background:var(--sand);overflow:hidden;position:relative}
.mesa figure img,.mesa figure canvas{display:block;width:100%;aspect-ratio:1;object-fit:contain}
.mesa figure canvas{cursor:grab;touch-action:none;background:radial-gradient(ellipse at 50% 30%,#fff,#f3f1ea 55%,#e2e0d8)}
.mesa figure canvas:active{cursor:grabbing}
.mesa figcaption{position:absolute;left:8px;top:8px;font-size:12px;font-weight:600;background:#fffdf8e6;border-radius:99px;padding:3px 9px}
.mesa .turn{display:flex;gap:4px;padding:4px;justify-content:center}
.mesa .turn button{min-height:36px;padding:4px 8px;font-size:12px;background:#fffdf8e6}
.mesa .state{display:flex;align-items:center;gap:10px;font-size:16px;font-weight:600;min-height:28px}
.mesa .state i{width:12px;height:12px;border-radius:50%;background:var(--clay);flex:none}
.mesa .state[data-phase=busy] i{animation:pulso 1s ease-in-out infinite}
.mesa .state[data-phase=ready] i{background:#2f7d57}
.mesa .state[data-phase=issue] i{background:#b3261e}
@keyframes pulso{50%{transform:scale(.55);opacity:.5}}
.mesa .shots{display:flex;gap:8px;flex-wrap:wrap}
.mesa .shots button{display:grid;gap:3px;justify-items:center;padding:5px;min-width:68px;min-height:74px;font-size:12px;font-weight:600;position:relative}
.mesa .shots img{width:56px;height:46px;object-fit:contain;border-radius:7px;display:block}
.mesa{width:min(458px,94vw);max-height:92dvh;overflow:auto;box-shadow:0 18px 60px #1b2a2233}
.mesa:not([open]),.mesa [hidden]{display:none!important}
.mesa::backdrop{background:#10231c50}
.mesa .shots button[aria-pressed=true]{border:2px solid var(--ink);background:#eef3ea}
.mesa .tools,.mesa .field{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.mesa .field{justify-content:space-between}
.mesa select{color:inherit;font:inherit;border:1px solid var(--line);border-radius:9px;background:white;padding:8px}
.mesa .main{background:var(--ink);color:#fff;flex:1}
.mesa .main:hover{background:#2f5c48}
.mesa #adjust{display:flex;justify-content:center;align-items:center;gap:7px;color:var(--ink);background:#edf2e8}
.mesa #tools:has(#adjust:not([hidden])){display:grid;grid-template-columns:1fr auto auto}
.mesa #tools :is(#view,#adjust){grid-column:1/-1}
.mesa #tools :is(#download,#undo,#again){font-size:14px;padding-inline:10px}
.mesa #shot{max-height:32dvh}
.mesa [data-single] {grid-template-columns:1fr}
.mesa [data-single] canvas{max-height:34dvh;object-fit:contain}
.mesa .pair:has(#result:not([hidden])) #original{display:grid;align-items:center}
.mesa #size{font-variant-numeric:tabular-nums}
/* El título y el cierre comparten la primera fila; los pasos van debajo. */
.mesa header{flex-wrap:wrap;row-gap:8px}
.mesa header ol{order:3;flex-basis:100%}
.mesa .tabs{display:grid;grid-template-columns:1fr 1fr;gap:4px;padding:4px;border-radius:14px;background:#eef1ea}
.mesa .tabs button{display:flex;justify-content:center;align-items:center;gap:7px;border:0;background:none;min-height:40px;padding:6px 10px;font-size:14px;color:#3f5248}
.mesa .tabs button[aria-selected=true]{background:#fff;color:var(--ink);box-shadow:0 1px 4px #1b2a221f}
.mesa .link{display:grid;gap:10px;padding:18px 16px;border-radius:16px;background:var(--sand)}
.mesa .link-row{display:flex;gap:8px}
.mesa .link input{flex:1;min-width:0;font:inherit;color:inherit;border:1px solid var(--line);border-radius:12px;padding:10px 12px;background:#fff}
.mesa .link input:focus-visible,.mesa .dims input:focus-visible{outline:3px solid var(--clay);outline-offset:1px}
.mesa .link .main{flex:none}
.mesa:has(#addedFurniture:not([hidden])) .drop{padding-block:15px;gap:7px}
.mesa:has(#addedFurniture:not([hidden])) .drop svg{width:82px}
.mesa #addedFurniture{border-top:1px solid var(--line);padding-top:14px}
.mesa #addedFurniture h3{display:flex;align-items:center;gap:8px;margin:0 0 10px;font-size:16px}
.mesa #addedCount{background:#e6ede2;color:var(--ink);border-radius:16px;font-size:12px;padding:2px 8px}
.mesa #addedList{display:grid;gap:7px;grid-template-columns:minmax(0,1fr)}
.mesa #addedList button{display:flex;gap:10px;align-items:center;text-align:left;padding:10px;min-width:0}
.mesa #addedList svg{width:17px;flex:none;color:var(--ink)}
.mesa #addedList button>span:first-child{display:grid;place-items:center;background:#eef1ea;border-radius:10px;width:36px;height:36px;flex:none}
.mesa #addedList button>span:nth-child(2){flex:1;min-width:0}
.mesa #addedList b,.mesa #addedList small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mesa #addedList small{font-size:12px;font-weight:500}
.mesa .listing{display:grid;gap:10px}
.mesa .listing-head{margin:0;display:grid;gap:2px}
.mesa .listing-head b{font-size:16px;line-height:1.3}
.mesa .listing-head a,.mesa a.source{font-size:13px;color:var(--ink);font-weight:600}
.mesa .dims{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:0;padding:0;border:0}
.mesa .dims legend{font-size:13px;font-weight:600;color:#3f5248;padding:0;margin-bottom:6px}
.mesa .dims label{display:grid;gap:3px;font-size:12px;font-weight:600;color:#3f5248}
.mesa .dims label>span{display:flex;align-items:center;gap:4px;border:1px solid var(--line);border-radius:10px;background:#fff;padding:0 8px}
.mesa .dims label>span:has(:read-only[type=number]){background:#eff2ec;border-color:transparent}
.mesa .dims input{width:100%;min-width:0;border:0;padding:8px 0;font:inherit;font-size:15px;color:inherit;background:none;font-variant-numeric:tabular-nums}
.mesa .dims .certainty{font-weight:500;font-size:11.5px}
.mesa .dims .certainty[data-level=low],.mesa .dims .certainty[data-level=none]{color:#9a4a1d}
.mesa .shots button .auto{position:absolute;top:-7px;right:-7px;padding:1px 6px;border-radius:99px;background:var(--ink);color:#fff;font-size:10.5px}
@media(max-width:500px){.mesa{padding:14px;gap:10px}.mesa ol{display:none}.mesa .turn{display:none}}
@media(prefers-reduced-motion:reduce){.mesa *{animation:none!important;transition:none!important}}
</style>
<dialog class="mesa" aria-labelledby="mesaTitle">
<header><h2 id="mesaTitle">Agrega un mueble</h2>
<ol aria-label="Pasos"><li>1 Origen</li><li>2 Modelo</li><li>3 En la sala</li></ol>
<button class="x" id="mesaClose" aria-label="Cerrar">×</button></header>
<div class="tabs" id="sourceTabs" role="tablist" aria-label="Cómo agregar el mueble">
<button type="button" role="tab" id="tabPhoto" aria-selected="true" aria-controls="drop">${pictogram('M4 7h3l2-3h6l2 3h3v13H4zM12 10a4 4 0 1 0 0 8 4 4 0 0 0 0-8')}Subir foto</button>
<button type="button" role="tab" id="tabLink" aria-selected="false" aria-controls="linkForm">${pictogram('M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1')}Pegar enlace</button>
</div>
<div class="drop" id="drop" role="tabpanel" aria-labelledby="tabPhoto">
${frame}
<strong>Arrastra aquí la foto del mueble</strong>
<label class="pick">Elegir foto<input type="file" id="bringFiles" accept="image/jpeg,image/png,image/webp,image/heic,image/heif"></label>
<small>Tu mueble o uno que viste en otra parte. Que se vea completo, sin personas ni datos privados.</small>
</div>
<form class="link" id="linkForm" role="tabpanel" aria-labelledby="tabLink" hidden novalidate>
<label for="linkUrl"><strong>Enlace del producto que te interesa</strong></label>
<div class="link-row"><input id="linkUrl" type="url" inputmode="url" maxlength="2048" autocomplete="off" spellcheck="false"
placeholder="https://www.sodimac.cl/…"><button class="main" id="linkRead" type="submit">Leer ficha</button></div>
<small>Sodimac, IKEA, Rosen, Lider y tiendas como Mimbral o Dimarsa. HABITA lee la ficha pública, toma sus medidas y elige la foto donde el producto se ve más aislado.</small>
</form>
<section id="addedFurniture" aria-labelledby="addedTitle" hidden>
  <h3 id="addedTitle">Mis muebles <span id="addedCount"></span></h3>
  <div id="addedList"></div>
  <template id="addedRow"><button type="button"><span>${cube}</span><span><b></b><small></small></span>${icon('chevron')}</button></template>
</section>
<div class="listing" id="listing" hidden>
<p class="listing-head"><b id="listingTitle"></b><a id="listingStore" target="_blank" rel="noopener noreferrer"></a></p>
<fieldset class="dims" id="listingDims"><legend>Medidas de la ficha</legend>
${[['Width','Ancho'],['Depth','Fondo'],['Height','Alto']].map(([id,label])=>
`<label>${label}<span><input id="dim${id}" type="number" inputmode="decimal" min="1" max="500" step="any" aria-label="${label} en centímetros"><small>cm</small></span><small class="certainty" id="dim${id}Note"></small></label>`).join('')}
</fieldset>
<small id="listingNote" hidden></small>
</div>
<div class="pair" id="mesaPair" hidden>
<figure id="original"><img id="shot" alt="Foto elegida"><figcaption id="shotCaption">Tu foto</figcaption></figure>
<figure id="result" hidden><canvas id="turntable" tabindex="0" aria-label="Modelo 3D. Arrastra o usa las flechas para girarlo"></canvas>
<div class="turn"><button id="turnFront">Frente</button><button id="turnSide">Lado</button><button id="turnBack">Dorso</button></div></figure>
</div>
<div class="state" id="mesaState" role="status" hidden><i></i><span></span></div>
<div class="shots" id="shots" hidden></div>
<label class="field" id="kind" hidden>Pieza<select id="target"></select></label>
<small id="privacy" hidden>Al generar, enviarás solo la imagen elegida a un servicio externo de IA. El modelo es una referencia visual y no cambia el pedido.</small>
<small id="size" hidden></small>
<a id="sourceLink" class="source" target="_blank" rel="noopener noreferrer" hidden></a>
<div class="tools" id="tools" hidden>
<button class="main" id="generate">Generar</button>
<button class="main" id="view" hidden>Ver en el departamento</button>
<button id="adjust" hidden>${moveIcon}Mover y ajustar</button>
<button id="download" hidden>Descargar 3D</button>
<button id="undo" hidden>Quitar</button>
<button id="again" class="quiet">Empezar de nuevo</button>
</div>
</dialog>`

export const editorTemplate=`
<link rel="stylesheet" href="/photo/editor.css">
<button type="button" id="adjustHere" hidden>${moveIcon}Editar mueble</button>
<form id="photoEdit" hidden aria-labelledby="photoTitle" novalidate>
 <fieldset>
  <header class="edit-bar">
    <div class="asset-card">
      <span class="asset-icon">${cube}</span>
      <div class="asset-text">
        <button type="button" id="photoRename" aria-label="Cambiar nombre" title="Cambiar nombre">
          <b id="photoTitle"></b>${icon('edit')}
        </button>
        <input id="photoName" hidden aria-label="Nombre del mueble" maxlength="96" autocomplete="off" spellcheck="false">
        <div class="asset-detail"><span id="photoOrigin">Mi mueble</span> · <output id="photoDimensions"></output></div>
      </div>
      <button type="button" id="photoMore" class="round" aria-label="Opciones del mueble" aria-expanded="false">${icon('dots')}</button>
      <div id="photoOptions" hidden>
        <button type="button" id="photoExport">${icon('save')} Descargar 3D</button>
        <button type="button" id="photoRemove">${icon('close')} Quitar de la propuesta</button>
      </div>
    </div>
    <div class="view-switch" role="group" aria-label="Vista de edición">
      <button type="button" id="photo2D" aria-pressed="false" title="Planta 2D">${icon('plan')}2D</button>
      <button type="button" id="photo3D" aria-pressed="true" title="Interior 3D">${cube}3D</button>
    </div>
    <div class="edit-actions">
      <button type="button" id="photoCancel" title="Cancelar" aria-label="Cancelar">${icon('close')}<span>Cancelar</span></button>
      <button type="submit" id="photoApply" title="Aplicar" aria-label="Aplicar">${icon('check')}<span>Aplicar</span></button>
    </div>
  </header>
  <div class="photo-dock">
    <div id="photoMessage" role="status"></div>
    <div class="photo-tools">
      <div class="photo-modes" role="group" aria-label="Herramienta">
        <button type="button" id="photoMove" data-tool="move" aria-pressed="true">${moveIcon}Mover</button>
        <button type="button" id="photoTurn" data-tool="rotate" aria-pressed="false" title="Mayús y arrastrar">${icon('orbit')}Girar <kbd>Shift</kbd></button>
        <button type="button" id="photoResize" data-tool="size" aria-pressed="false" title="Ctrl o ⌘ y arrastrar">${expand}Tamaño <kbd>Ctrl</kbd></button>
        <span class="tool-rule"></span>
        ${roundButton('photoFocus','Centrar mueble',focus)}
        ${roundButton('photoReset','Restablecer cambios',icon('undo'))}
      </div>
      <div class="tool-row" data-row="move">
        <label class="room-select">${icon('plan')}<select id="photoRoom" aria-label="Cambiar de ambiente"></select>${icon('chevron')}</label>
        <div class="nudge" role="group" aria-label="Mover dos centímetros">
          ${[['Left','Izquierda'],['Up','Adelante'],['Down','Atrás'],['Right','Derecha']].map(([key,name])=>
            `<button type="button" data-nudge="Arrow${key}" aria-label="${name}" title="${name} · 2 cm">${icon('arrow')}</button>`).join('')}
        </div>
      </div>
      <div class="tool-row" data-row="rotate" hidden>
        <label for="photoAngle">Giro</label>
        <input id="photoRotate" type="range" min="0" max="360" step="0.1" aria-label="Giro libre">
        <label class="measure"><input id="photoAngle" type="number" step="any" inputmode="decimal" required aria-label="Ángulo en grados">°</label>
      </div>
      <div class="tool-row" data-row="size" hidden>
        <div class="scale-row">
          <input id="photoScale" type="range" min="10" max="240" step="1" value="100" aria-label="Escala proporcional">
          <output id="photoRatio" for="photoScale">100 %</output>
          <button type="button" id="photoExact" aria-expanded="false">Medidas ${icon('chevron')}</button>
        </div>
        <div class="photo-measures" hidden>
          ${[['Width','Ancho'],['Depth','Fondo'],['Height','Alto']].map(([id,label])=>
            `<label>${label}<span class="measure"><input id="photo${id}" type="number" inputmode="decimal" min="5" max="600" step="any" required aria-label="${label} en centímetros"><small>cm</small></span></label>`).join('')}
        </div>
      </div>
    </div>
  </div>
 </fieldset>
</form>`
