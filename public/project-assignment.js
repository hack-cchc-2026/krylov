import {esc, icon} from './ui.js'

// La numeración de cada celda es estable al ampliar un tramo de pisos.
// Los nombres y superficies se pueden corregir sin cambiar las asignaciones.
export function assignTypes(form,stage,rows,types,assignments) {
  const floors=[...Map.groupBy(rows,row=>row.floor)].reverse()
  const columns=floors[0][1].map(row=>row.unit.slice(-2))
  let active=1
  const palette=form.querySelector('.type-palette')
  palette.innerHTML=types.map(({values,drawing},i)=>{
    const name=esc(values.layout)
    const area=esc(String(values.area).replace('.',','))
    return `<button type="button" data-type="${i}" aria-pressed="false">
      <i></i><span><strong>${name}</strong><small>${area} m² · ${drawing.hasWalls?'Con plano 3D':'Sin trazado'}</small></span>
      <b></b>${icon('check')}</button>`
  }).join('')
  stage.innerHTML=`<div class="assignment-sheet">
    <div class="sheet-caption"><strong>Distribución por piso</strong><span>${rows.length} unidades</span></div>
    <div class="matrix-scroll" tabindex="0" role="region" aria-label="Asignar por piso, terminación o unidad">
      <table style="--columns:${columns.length}"><thead><tr><th>Piso</th>${columns.map(code=>
        `<th scope="col"><button type="button" data-end="${code}" aria-label="Todas las unidades terminadas en ${code}">··${code} ↓</button></th>`).join('')}</tr></thead>
      <tbody>${floors.map(([floor,units])=>`<tr>
        <th scope="row"><button type="button" data-floor="${floor}" aria-label="Todo el piso ${floor}">${floor} →</button></th>
        ${units.map(({unit})=>`<td><button type="button" data-unit="${unit}"><small>${unit}</small><strong></strong></button></td>`).join('')}
      </tr>`).join('')}</tbody></table>
    </div>
    <p role="status"></p>
  </div>`
  const scroller=stage.querySelector('.matrix-scroll')
  const controls=[...palette.querySelectorAll('button')]
  const cells=[...stage.querySelectorAll('[data-unit]')]
  const status=stage.querySelector('[role=status]')
  const color=(button,index)=>button.style.setProperty('--type-color',String((index*137+153)%360))
  function refresh(){
    const counts=types.map(()=>0)
    for(const cell of cells){
      const unit=cell.dataset.unit
      const index=assignments.get(unit) ?? 0
      const layout=types[index].values.layout
      counts[index]++
      color(cell,index)
      cell.querySelector('strong').textContent=layout
      cell.title=unit+' · '+layout
      cell.setAttribute('aria-label','Unidad '+unit+', '+layout)
    }
    controls.forEach((button,i)=>{
      color(button,i)
      button.setAttribute('aria-pressed',String(active===i))
      button.querySelector('b').textContent=counts[i]+(counts[i]===1?' unidad':' unidades')
    })
    status.textContent='Seleccionaste '+types[active].values.layout+'. '+(scroller.scrollWidth>scroller.clientWidth?
      'Desliza la tabla para ver las '+columns.length+' terminaciones.':'Toca una unidad, una fila o una columna para aplicarla.')
  }
  controls.forEach((button,i)=>button.onclick=()=>{active=i;refresh()})
  stage.onclick=event=>{
    const target=event.target.closest('button')
    if(!target)return
    const {floor,end,unit}=target.dataset
    for(const row of rows)if(row.unit===unit || String(row.floor)===floor || end && row.unit.endsWith(end))
      assignments.set(row.unit,active)
    form.querySelector('.error').hidden=true
    refresh()
  }
  refresh()
}
