import JSZip from 'jszip'
import * as THREE from 'three'
import { ThreeMFLoader } from 'three/addons/loaders/3MFLoader.js'

/**
 * Utilitário profissional para parsear arquivos .3mf e .gcode no navegador.
 * Suporta Three.js 3D Viewer com auto-cura de arquivos 3MF e extração de metadados
 * de fatiamento (Bambu Studio, OrcaSlicer, PrusaSlicer, Cura, Creality).
 */

// Helper para converter segundos em { hours, minutes, totalHours }
function secondsToHoursMinutes(totalSeconds) {
  const s = Math.max(0, parseInt(totalSeconds) || 0)
  const hours = Math.floor(s / 3600)
  const minutes = Math.round((s % 3600) / 60)
  return { hours, minutes, totalHours: hours + minutes / 60 }
}

// Helper para converter string de tempo (ex: "2h 45m 12s", "1d 2h 10m", "45m")
function parseTimeString(timeStr) {
  if (!timeStr) return { hours: 0, minutes: 0, totalHours: 0 }
  
  let days = 0
  let hours = 0
  let minutes = 0

  const dMatch = timeStr.match(/(\d+)\s*d/i)
  const hMatch = timeStr.match(/(\d+)\s*h/i)
  const mMatch = timeStr.match(/(\d+)\s*m/i)

  if (dMatch) days = parseInt(dMatch[1], 10)
  if (hMatch) hours = parseInt(hMatch[1], 10)
  if (mMatch) minutes = parseInt(mMatch[1], 10)
  
  const totalHours = (days * 24) + hours + (minutes / 60)
  return { hours: (days * 24) + hours, minutes, totalHours }
}

/**
 * Calcula volume em cm³ a partir de um objeto Three.js
 */
function computeThreeObjectVolume(object) {
  let totalVolumeMm3 = 0

  object.traverse((child) => {
    if (child.isMesh && child.geometry) {
      const geo = child.geometry.index ? child.geometry.toNonIndexed() : child.geometry
      const posAttr = geo.attributes.position
      if (!posAttr) return

      const p = posAttr.array
      const matrix = child.matrixWorld

      for (let i = 0; i < p.length; i += 9) {
        const v1 = new THREE.Vector3(p[i], p[i+1], p[i+2]).applyMatrix4(matrix)
        const v2 = new THREE.Vector3(p[i+3], p[i+4], p[i+5]).applyMatrix4(matrix)
        const v3 = new THREE.Vector3(p[i+6], p[i+7], p[i+8]).applyMatrix4(matrix)

        totalVolumeMm3 += (
          v1.x * (v2.y * v3.z - v2.z * v3.y) -
          v1.y * (v2.x * v3.z - v2.z * v3.x) +
          v1.z * (v2.x * v3.y - v2.y * v3.x)
        ) / 6.0
      }
    }
  })

  return Math.abs(totalVolumeMm3) / 1000 // mm³ para cm³
}

/**
 * Fallback: Parser manual de XML caso o ThreeMFLoader falhe em um formato exótico
 */
function parseRawMeshToThreeGeometry(xmlText) {
  const vertices = []
  const vRegex = /<vertex\s+x="([^"]+)"\s+y="([^"]+)"\s+z="([^"]+)"/gi
  let vMatch
  while ((vMatch = vRegex.exec(xmlText)) !== null) {
    vertices.push(parseFloat(vMatch[1]) || 0, parseFloat(vMatch[2]) || 0, parseFloat(vMatch[3]) || 0)
  }

  const indices = []
  const tRegex = /<triangle\s+v1="([^"]+)"\s+v2="([^"]+)"\s+v3="([^"]+)"/gi
  let tMatch
  while ((tMatch = tRegex.exec(xmlText)) !== null) {
    indices.push(parseInt(tMatch[1], 10), parseInt(tMatch[2], 10), parseInt(tMatch[3], 10))
  }

  if (vertices.length > 0 && indices.length > 0) {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    return geometry
  }
  return null
}

/**
 * Função principal de parsing e extração 3D
 */
export async function parse3mfFile(file) {
  const fileName = file.name.toLowerCase()

  try {
    // 1. Se for .gcode puro
    if (fileName.endsWith('.gcode')) {
      const text = await file.text()
      const gcodeRes = parseGcodeText(text, file.name)
      return {
        ...gcodeRes,
        model3d: null,
        dimensions: null
      }
    }

    // 2. Ler arquivo ZIP (.3mf)
    const zip = await JSZip.loadAsync(file)
    const fileKeys = Object.keys(zip.files)

    // Helper para busca de arquivos sem case-sensitivity
    const getFile = (regex) => {
      const k = fileKeys.find(key => regex.test(key.replace(/\\/g, '/')))
      return k ? zip.files[k] : null
    }

    // ── AUTO-CURA DO ARQUIVO 3MF PARA O THREEMFLOADER ───────────────
    // O ThreeMFLoader oficial exige '_rels/.rels' e '[Content_Types].xml'.
    // Muitos exportadores omitem esses arquivos. Nós os injetamos dinamicamente se faltarem!
    const modelKey = fileKeys.find(k => k.toLowerCase().endsWith('.model')) || '3D/3dmodel.model'
    
    const hasRels = fileKeys.some(k => k.toLowerCase().includes('.rels'))
    if (!hasRels) {
      const relsXml = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/${modelKey}" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>`
      zip.file('_rels/.rels', relsXml)
    }

    const hasContentTypes = fileKeys.some(k => k.toLowerCase().includes('[content_types]'))
    if (!hasContentTypes) {
      const ctXml = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
</Types>`
      zip.file('[Content_Types].xml', ctXml)
    }

    // Gerar buffer atualizado em memória para o loader 3D
    const healedBuffer = await zip.generateAsync({ type: 'arraybuffer' })

    // ── CARREGAMENTO DO MODELO 3D (THREE.JS) ────────────────────────
    let model3d = null
    let dimensions = { x: 40, y: 40, z: 20 }
    let volumeCm3 = 0

    try {
      const loader = new ThreeMFLoader()
      model3d = loader.parse(healedBuffer)

      // Atualizar matrizes para medição de tamanho e volume
      model3d.updateMatrixWorld(true)
      const box = new THREE.Box3().setFromObject(model3d)
      const size = new THREE.Vector3()
      box.getSize(size)
      dimensions = {
        x: Math.max(1, Math.round(size.x * 10) / 10),
        y: Math.max(1, Math.round(size.y * 10) / 10),
        z: Math.max(1, Math.round(size.z * 10) / 10)
      }

      volumeCm3 = computeThreeObjectVolume(model3d)
    } catch (loaderErr) {
      console.warn('ThreeMFLoader falhou, tentando parser manual de malha:', loaderErr)
      
      // Fallback manual de malha caso o ThreeMFLoader encontre tag desconhecida
      const rawModelFile = getFile(/\.model$/i)
      if (rawModelFile) {
        const rawXml = await rawModelFile.async('text')
        const geom = parseRawMeshToThreeGeometry(rawXml)
        if (geom) {
          const mat = new THREE.MeshStandardMaterial({ color: 0x00f0ff, roughness: 0.35, metalness: 0.5 })
          const mesh = new THREE.Mesh(geom, mat)
          model3d = new THREE.Group()
          model3d.add(mesh)
          model3d.updateMatrixWorld(true)

          const box = new THREE.Box3().setFromObject(model3d)
          const size = new THREE.Vector3()
          box.getSize(size)
          dimensions = {
            x: Math.max(1, Math.round(size.x * 10) / 10),
            y: Math.max(1, Math.round(size.y * 10) / 10),
            z: Math.max(1, Math.round(size.z * 10) / 10)
          }
          volumeCm3 = computeThreeObjectVolume(model3d)
        }
      }
    }

    // ── LEITURA DE METADADOS DE FATIAMENTO ───────────────────────────
    let slicedData = null

    // 1. Bambu Studio / OrcaSlicer (slice_info.config ou slice_info.xml)
    const sliceInfoFile = getFile(/slice_info\.(config|xml|json)$/i)
    if (sliceInfoFile) {
      const content = await sliceInfoFile.async('text')
      slicedData = parseBambuSliceInfo(content)
    }

    // 2. G-Code embutido no 3MF (plate_1.gcode ou qualquer .gcode)
    if (!slicedData || (slicedData.filaments.length === 0 && slicedData.hours === 0 && slicedData.minutes === 0)) {
      const gcodeFile = getFile(/\.gcode$/i)
      if (gcodeFile) {
        const gcodeText = await gcodeFile.async('text')
        slicedData = parseGcodeText(gcodeText, file.name)
      }
    }

    // 3. PrusaSlicer (Slic3r_PE.config ou project_config.ini)
    if (!slicedData) {
      const prusaConfigFile = getFile(/slic3r_pe.*\.config$/i) || getFile(/prusaslicer.*\.ini$/i)
      if (prusaConfigFile) {
        const configText = await prusaConfigFile.async('text')
        slicedData = parsePrusaSlicerConfig(configText)
      }
    }

    // ── SE FATIADO COM SUCESSO ──────────────────────────────────────
    if (slicedData && (slicedData.filaments.length > 0 || slicedData.hours > 0 || slicedData.minutes > 0)) {
      return {
        ...slicedData,
        model3d,
        dimensions,
        volumeCm3: Math.round(volumeCm3 * 10) / 10,
        rawSummary: `${slicedData.slicer}: ${slicedData.filaments.length} filamento(s), duração ${slicedData.hours}h ${slicedData.minutes}m.`
      }
    }

    // ── SE MODELO 3D GEOMÉTRICO (NÃO FATIADO) ──────────────────────
    // Se o arquivo é apenas o modelo 3D sem fatiamento, calcula o peso real a partir do volume 3D!
    const effectiveVol = volumeCm3 > 0 ? volumeCm3 : ((dimensions.x * dimensions.y * dimensions.z) / 1000) * 0.4
    const effectiveGrams = Math.max(1, Math.round(effectiveVol * 1.24 * 0.28 * 10) / 10) // 20% infill, PLA
    const estTotalHours = Math.max(0.15, effectiveGrams / 22)
    const estHours = Math.floor(estTotalHours)
    const estMinutes = Math.max(1, Math.round((estTotalHours - estHours) * 60))

    return {
      success: true,
      isGeometryEstimated: true,
      slicer: 'Modelo 3MF (Cálculo Geométrico 3D)',
      printerModel: 'Mesa 3D (250×250 mm)',
      model3d,
      dimensions,
      volumeCm3: Math.round(volumeCm3 * 10) / 10,
      hours: estHours,
      minutes: estMinutes,
      filaments: [
        {
          id: 1,
          name: file.name.replace(/\.3mf$/i, '') + ' (PLA)',
          pricePerKg: 85,
          weightGrams: effectiveGrams
        }
      ],
      rawSummary: `Modelo 3D analisado! Volume real: ${volumeCm3.toFixed(1)} cm³. Peso calculado: ${effectiveGrams.toFixed(1)}g (infill 20%, 3 paredes). Duração estimada: ${estHours}h ${estMinutes}m.`
    }

  } catch (err) {
    console.error('Erro ao ler 3MF:', err)
    return {
      success: false,
      error: 'Não foi possível ler o arquivo 3MF: ' + (err.message || 'formato corrompido'),
      model3d: null
    }
  }
}

/**
 * Parser de slice_info do Bambu Studio / OrcaSlicer
 */
function parseBambuSliceInfo(content) {
  try {
    let totalSeconds = 0

    // Predição de tempo
    const predMatch = content.match(/(?:key="prediction"|key="estimated_time"|key="print_time"|<prediction)\s+value="(\d+)"/i) ||
                      content.match(/value="(\d+)"\s+(?:key="prediction"|key="estimated_time")/i) ||
                      content.match(/<prediction[^>]*>(\d+)<\/prediction>/i)

    if (predMatch) {
      totalSeconds = parseInt(predMatch[1], 10)
    }

    const { hours, minutes } = secondsToHoursMinutes(totalSeconds)
    const filaments = []

    // Tags <filament ...>
    const filamentTagRegex = /<filament\b([^>]+)>/gi
    let fMatch
    let fIdx = 1

    while ((fMatch = filamentTagRegex.exec(content)) !== null) {
      const attrs = fMatch[1]
      const typeMatch = attrs.match(/type="([^"]+)"/i)
      const colorMatch = attrs.match(/color="([^"]+)"/i)
      const usedGMatch = attrs.match(/used_g="([^"]+)"/i) || attrs.match(/weight="([^"]+)"/i)
      const idMatch = attrs.match(/id="([^"]+)"/i)

      const usedG = usedGMatch ? parseFloat(usedGMatch[1]) : 0
      const type = typeMatch ? typeMatch[1] : 'PLA'
      const color = colorMatch ? colorMatch[1] : ''
      const id = idMatch ? idMatch[1] : fIdx

      if (usedG > 0) {
        filaments.push({
          id: fIdx,
          name: `${type} ${color ? `(${color})` : ''} - Slot ${id}`.trim(),
          type,
          color,
          pricePerKg: type.toUpperCase().includes('PETG') ? 95 : type.toUpperCase().includes('SILK') ? 130 : 85,
          weightGrams: Math.round(usedG * 100) / 100
        })
        fIdx++
      }
    }

    // Metadata key="used_g"
    if (filaments.length === 0) {
      const weightMatch = content.match(/key="used_g"\s+value="([\d\.]+)"/i) ||
                          content.match(/key="weight"\s+value="([\d\.]+)"/i) ||
                          content.match(/used_g="([\d\.]+)"/i)

      if (weightMatch) {
        const grams = parseFloat(weightMatch[1]) || 0
        if (grams > 0) {
          filaments.push({
            id: 1,
            name: 'Filamento Principal (PLA)',
            type: 'PLA',
            pricePerKg: 85,
            weightGrams: Math.round(grams * 100) / 100
          })
        }
      }
    }

    if (filaments.length === 0 && totalSeconds === 0) {
      return null
    }

    return {
      success: true,
      slicer: 'Bambu Studio / OrcaSlicer',
      printerModel: 'Bambu Lab Printer',
      hours,
      minutes,
      filaments: filaments.length > 0 ? filaments : [
        { id: 1, name: 'Filamento Principal (PLA)', pricePerKg: 85, weightGrams: 50 }
      ]
    }
  } catch (e) {
    return null
  }
}

/**
 * Parser de texto de G-code
 */
function parseGcodeText(gcodeText, fileName = 'arquivo.gcode') {
  try {
    let hours = 0
    let minutes = 0
    let slicer = 'G-Code Fatiado'
    let filaments = []

    if (gcodeText.includes('BambuStudio') || gcodeText.includes('OrcaSlicer')) {
      slicer = 'Bambu Studio / OrcaSlicer'
    } else if (gcodeText.includes('PrusaSlicer')) {
      slicer = 'PrusaSlicer'
    } else if (gcodeText.includes('Cura')) {
      slicer = 'UltiMaker Cura'
    } else if (gcodeText.includes('Creality')) {
      slicer = 'Creality Print'
    }

    const prusaTime = gcodeText.match(/estimated printing time.*=\s*([^\r\n]+)/i)
    if (prusaTime) {
      const parsed = parseTimeString(prusaTime[1])
      hours = parsed.hours
      minutes = parsed.minutes
    } else {
      const curaTime = gcodeText.match(/;TIME:(\d+)/i)
      if (curaTime) {
        const parsed = secondsToHoursMinutes(curaTime[1])
        hours = parsed.hours
        minutes = parsed.minutes
      } else {
        const bambuTime = gcodeText.match(/;\s*(?:total_time|estimated_time)\s*=\s*(\d+)/i)
        if (bambuTime) {
          const parsed = secondsToHoursMinutes(bambuTime[1])
          hours = parsed.hours
          minutes = parsed.minutes
        }
      }
    }

    const prusaFilament = gcodeText.match(/filament used \[g\]\s*=\s*([^\r\n]+)/i)
    if (prusaFilament) {
      const gramsArray = prusaFilament[1].split(',').map(g => parseFloat(g.trim()) || 0)
      gramsArray.forEach((g, idx) => {
        if (g > 0) {
          filaments.push({
            id: idx + 1,
            name: `Filamento ${idx + 1}`,
            pricePerKg: 85,
            weightGrams: Math.round(g * 100) / 100
          })
        }
      })
    }

    if (filaments.length === 0) {
      const bambuFilament = gcodeText.match(/;\s*(?:total\s+)?filament used \[g\]\s*=\s*([^\r\n]+)/i)
      if (bambuFilament) {
        const grams = parseFloat(bambuFilament[1]) || 0
        if (grams > 0) {
          filaments.push({
            id: 1,
            name: 'Filamento Fatiado',
            pricePerKg: 85,
            weightGrams: Math.round(grams * 100) / 100
          })
        }
      }
    }

    if (filaments.length === 0) {
      const curaFilament = gcodeText.match(/;Filament used:.*?(?:,\s*)?(\d+(?:\.\d+)?)\s*g/i)
      if (curaFilament) {
        filaments.push({
          id: 1,
          name: 'Filamento (Cura)',
          pricePerKg: 85,
          weightGrams: parseFloat(curaFilament[1])
        })
      }
    }

    if (filaments.length === 0 && hours === 0 && minutes === 0) {
      return null
    }

    return {
      success: true,
      slicer,
      hours,
      minutes,
      filaments: filaments.length > 0 ? filaments : [
        { id: 1, name: 'Filamento Principal', pricePerKg: 85, weightGrams: 50 }
      ]
    }
  } catch (err) {
    return null
  }
}

/**
 * Parser de PrusaSlicer config
 */
function parsePrusaSlicerConfig(configText) {
  try {
    let hours = 0
    let minutes = 0
    let printerModel = 'Prusa 3D Printer'

    const timeMatch = configText.match(/estimated printing time.*=\s*([^\r\n]+)/i)
    if (timeMatch) {
      const parsedTime = parseTimeString(timeMatch[1])
      hours = parsedTime.hours
      minutes = parsedTime.minutes
    }

    const modelMatch = configText.match(/printer_model\s*=\s*([^\r\n]+)/i)
    if (modelMatch) printerModel = modelMatch[1].trim()

    let filaments = []
    const filamentGramsMatch = configText.match(/filament used \[g\]\s*=\s*([^\r\n]+)/i)
    const filamentTypesMatch = configText.match(/filament_type\s*=\s*([^\r\n]+)/i)
    const filamentColoursMatch = configText.match(/filament_colour\s*=\s*([^\r\n]+)/i)

    if (filamentGramsMatch) {
      const gramsArray = filamentGramsMatch[1].split(',').map(g => parseFloat(g.trim()) || 0)
      const typesArray = filamentTypesMatch ? filamentTypesMatch[1].split(';').map(t => t.trim()) : []
      const coloursArray = filamentColoursMatch ? filamentColoursMatch[1].split(';').map(c => c.trim()) : []

      gramsArray.forEach((grams, idx) => {
        if (grams > 0) {
          const type = typesArray[idx] || 'PLA'
          const color = coloursArray[idx] || ''
          filaments.push({
            id: idx + 1,
            name: `${type} ${color ? `(${color})` : ''} - Extrusor ${idx + 1}`.trim(),
            type,
            color,
            pricePerKg: 85,
            weightGrams: Math.round(grams * 100) / 100
          })
        }
      })
    }

    if (filaments.length === 0 && hours === 0 && minutes === 0) {
      return null
    }

    return {
      success: true,
      slicer: 'PrusaSlicer / SuperSlicer',
      printerModel,
      hours,
      minutes,
      filaments: filaments.length > 0 ? filaments : [
        { id: 1, name: 'Filamento Prusa (PLA)', pricePerKg: 85, weightGrams: 50 }
      ]
    }
  } catch (err) {
    return null
  }
}
