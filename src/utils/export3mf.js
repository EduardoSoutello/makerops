import JSZip from 'jszip'
import * as THREE from 'three'
import { STLExporter } from 'three/addons/exporters/STLExporter.js'
import { downloadFile } from './downloadFile'

/**
 * Converte geometria do Three.js em XML de malha para formato 3MF
 */
function geometryTo3mfMesh(mesh) {
  mesh.updateMatrixWorld(true)
  const geom = mesh.geometry.clone()
  geom.applyMatrix4(mesh.matrixWorld)

  // Assegura geometria indexada
  let nonIndexed = false
  let posAttr = geom.attributes.position
  let indexAttr = geom.index

  if (!indexAttr) {
    nonIndexed = true
  }

  const vertices = []
  const triangles = []

  if (nonIndexed) {
    const count = posAttr.count
    for (let i = 0; i < count; i += 3) {
      const v0Idx = vertices.length
      vertices.push({
        x: posAttr.getX(i).toFixed(4),
        y: posAttr.getY(i).toFixed(4),
        z: posAttr.getZ(i).toFixed(4),
      })
      vertices.push({
        x: posAttr.getX(i + 1).toFixed(4),
        y: posAttr.getY(i + 1).toFixed(4),
        z: posAttr.getZ(i + 1).toFixed(4),
      })
      vertices.push({
        x: posAttr.getX(i + 2).toFixed(4),
        y: posAttr.getY(i + 2).toFixed(4),
        z: posAttr.getZ(i + 2).toFixed(4),
      })
      triangles.push({ v1: v0Idx, v2: v0Idx + 1, v3: v0Idx + 2 })
    }
  } else {
    for (let i = 0; i < posAttr.count; i++) {
      vertices.push({
        x: posAttr.getX(i).toFixed(4),
        y: posAttr.getY(i).toFixed(4),
        z: posAttr.getZ(i).toFixed(4),
      })
    }
    for (let i = 0; i < indexAttr.count; i += 3) {
      triangles.push({
        v1: indexAttr.getX(i),
        v2: indexAttr.getX(i + 1),
        v3: indexAttr.getX(i + 2),
      })
    }
  }

  let vertXml = ''
  for (let i = 0; i < vertices.length; i++) {
    const v = vertices[i]
    vertXml += `        <vertex x="${v.x}" y="${v.y}" z="${v.z}" />\n`
  }

  let triXml = ''
  for (let i = 0; i < triangles.length; i++) {
    const t = triangles[i]
    triXml += `        <triangle v1="${t.v1}" v2="${t.v2}" v3="${t.v3}" />\n`
  }

  return `      <mesh>
        <vertices>
${vertXml}        </vertices>
        <triangles>
${triXml}        </triangles>
      </mesh>`
}

/**
 * Exporta múltiplos objetos Three.js como arquivo .3MF compatível com Bambu Studio, OrcaSlicer, PrusaSlicer e Cura
 * @param {Array<{ name: string, mesh: THREE.Mesh }>} parts Lista de partes do modelo
 * @param {string} fileName Nome do arquivo para download (sem extensão)
 */
export async function generate3MFBytes(parts) {
  const zip = new JSZip()

  // 1. [Content_Types].xml
  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
</Types>`
  zip.file('[Content_Types].xml', contentTypesXml)

  // 2. _rels/.rels
  const relsXml = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>`
  zip.folder('_rels').file('.rels', relsXml)

  // 3. 3D/3dmodel.model
  let objectsXml = ''
  let buildItemsXml = ''

  parts.forEach((part, index) => {
    const objId = index + 1
    const meshXml = geometryTo3mfMesh(part.mesh)
    objectsXml += `    <object id="${objId}" name="${part.name || 'Parte_' + objId}" type="model">
${meshXml}
    </object>\n`
    buildItemsXml += `    <item objectid="${objId}" />\n`
  })

  const modelXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="pt-BR" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <metadata name="Title">Modelo Laboratório 3D Tentak</metadata>
  <metadata name="Application">Tentak 3D Lab (tentak.group)</metadata>
  <metadata name="CreationDate">${new Date().toISOString()}</metadata>
  <resources>
${objectsXml}  </resources>
  <build>
${buildItemsXml}  </build>
</model>`

  zip.folder('3D').file('3dmodel.model', modelXml)

  return await zip.generateAsync({ type: 'uint8array' })
}

export async function export3MF(parts, fileName = 'tentak-model') {
  const bytes = await generate3MFBytes(parts)
  const blob = new Blob([bytes], { type: 'application/vnd.ms-package.3dmanufacturing-3dmodel+xml' })
  downloadFile(blob, `${fileName || 'modelo-tentak'}.3mf`, 'application/vnd.ms-package.3dmanufacturing-3dmodel+xml')
}

/**
 * Exporta malha ou grupo Three.js como arquivo STL (binário)
 * @param {THREE.Object3D} object3d Objeto Three.js
 * @param {string} fileName Nome do arquivo para download (sem extensão)
 */
export function exportSTL(object3d, fileName = 'tentak-model') {
  const exporter = new STLExporter()
  const result = exporter.parse(object3d, { binary: true })
  downloadFile(result, `${fileName || 'modelo-tentak'}.stl`, 'application/octet-stream')
}

