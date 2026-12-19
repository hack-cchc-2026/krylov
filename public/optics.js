import { Matrix4, Vector3 } from 'three'

const pairs=[2,4,0,5,1,3]
export const lensSamples=pairs.length*2

// Muestreo del diafragma en milímetros. El centro óptico recorre pares
// opuestos del disco para evitar que la imagen derive entre exposiciones.
// En el plano de enfoque todos los rayos coinciden exactamente.
export function captureLens(camera) {
  const projection=new Matrix4(), eye=new Vector3()
  const right=new Vector3(), up=new Vector3()
  function expose(sample,width,height) {
    projection.copy(camera.projectionMatrix)
    eye.copy(camera.position)
    const matrix=camera.projectionMatrix.elements
    const distance=camera.focus
    if(distance>0 && distance<8){
      const pair=Math.floor((sample-1)*.5)
      const angle=pair*2.399963 + (sample%2 ? 0 : Math.PI)
      const stop=distance<2.2 ? 3.6 : 4.5
      const radius=Math.min(.0045,camera.getFocalLength()*.0005/stop)*Math.sqrt((pairs[pair]+.5)/pairs.length)
      const x=radius*Math.cos(angle),y=radius*Math.sin(angle)
      right.setFromMatrixColumn(camera.matrixWorld,0)
      up.setFromMatrixColumn(camera.matrixWorld,1)
      camera.position.addScaledVector(right,x).addScaledVector(up,y)
      matrix[8]-=x*matrix[0]/distance
      matrix[9]-=y*matrix[5]/distance
      camera.updateMatrixWorld()
    }
    // Antialiasing espacial subpíxel independientemente del enfoque.
    matrix[8]+=(2*((sample*.42)%1)-1)*.53/width
    matrix[9]+=(2*((sample*.755)%1)-1)*.53/height
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
  }
  function restore() {
    camera.position.copy(eye)
    camera.updateMatrixWorld()
    camera.projectionMatrix.copy(projection)
    camera.projectionMatrixInverse.copy(projection).invert()
  }
  return {expose,restore}
}
