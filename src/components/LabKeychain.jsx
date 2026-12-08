import React, { useState, useEffect, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { SVGLoader } from 'three/addons/loaders/SVGLoader.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { preprocessImageToImageData, imageToSvgString, loadImage } from '../utils/vectorizer'
import { export3MF, exportSTL, generate3MFBytes } from '../utils/export3mf'
import { dbClient } from '../services/dbClient'

// Presets de amostra para chaveiro
const KEYCHAIN_PRESETS = [
  { id: 'tentak', label: 'Tentak Glow', src: './assets/LogoTentak.png' },
]

function getPathColorHex(path) {
  if (path.color && path.color.isColor) {
    return '#' + path.color.getHexString().toLowerCase()
  }
  const fill = path.userData?.style?.fill
  if (fill && fill.startsWith('#')) {
    let h = fill.toLowerCase()
    if (h.length === 4) h = '#' + h[1] + h[1] + h[2] + h[2] + h[3] + h[3]
    return h
  }
  return '#000000'
}

export default function LabKeychain({ initialSvg, initialName, onCalculateCost }) {
  // Se initialSvg for fornecido (vindo do Conversor SVG), não carrega imagem padrão para não sobreescrever o vetor editado
  const [imageSrc, setImageSrc] = useState(initialSvg ? null : KEYCHAIN_PRESETS[0].src)
  const [svgDataCode, setSvgDataCode] = useState(initialSvg || '')
  const [keychainName, setKeychainName] = useState(
    initialName ? `chaveiro-${initialName.toLowerCase()}` : 'chaveiro-tentak'
  )
  const [baseShape, setBaseShape] = useState('rounded-rect') // 'rounded-rect', 'circle', 'shield'
  const [holePosition, setHolePosition] = useState('top-center') // 'top-center', 'top-left', 'top-right', 'left'
  
  // Dimensões do Chaveiro (X e Y independentes)
  const [baseWidthMm, setBaseWidthMm] = useState(48) // Largura X
  const [baseHeightMm, setBaseHeightMm] = useState(64) // Altura / Comprimento Y
  const [baseThicknessMm, setBaseThicknessMm] = useState(2.4)
  const [reliefHeightMm, setReliefHeightMm] = useState(1.4)
  const [holeDiameterMm, setHoleDiameterMm] = useState(4.2)

  // Escala e Posição da Imagem / Logotipo
  const [imageScalePercent, setImageScalePercent] = useState(100) // 100% = auto-fit dentro do chaveiro
  const [imageOffsetX, setImageOffsetX] = useState(0) // deslocamento X (mm)
  const [imageOffsetY, setImageOffsetY] = useState(0) // deslocamento Y (mm)

  const [baseColor, setBaseColor] = useState('#0f1118') // Preto Fosco
  const [reliefColor, setReliefColor] = useState('#00f0ff') // Ciano Tentak
  const [threshold, setThreshold] = useState(200)
  const [invert, setInvert] = useState(false)
  const [svgColors, setSvgColors] = useState([])
  const [activeColors, setActiveColors] = useState([])
  const [metrics, setMetrics] = useState({ width: 0, height: 0, depth: 0, weightG: 0 })
  const [isExporting, setIsExporting] = useState(false)

  const mountRef = useRef(null)
  const sceneRef = useRef(null)
  const rendererRef = useRef(null)
  const controlsRef = useRef(null)
  const animFrameRef = useRef(null)
  const modelGroupRef = useRef(null)
  const partsRef = useRef({ baseMesh: null, reliefMesh: null })
  const fileInputRef = useRef(null)

  // Se receber SVG inicial via prop, usa diretamente e zera qualquer fallback de imagem
  useEffect(() => {
    if (initialSvg) {
      setSvgDataCode(initialSvg)
      setImageSrc(null)
    }
  }, [initialSvg])

  useEffect(() => {
    if (initialName) {
      setKeychainName(`chaveiro-${initialName.toLowerCase()}`)
    }
  }, [initialName])

  // Detecta cores do SVG para permitir que o usuário ative/desative camadas
  useEffect(() => {
    if (!svgDataCode) return
    try {
      const loader = new SVGLoader()
      const svgData = loader.parse(svgDataCode)
      const colorMap = new Map()

      svgData.paths.forEach((p) => {
        const hex = getPathColorHex(p)
        const shapes = p.toShapes(true)
        if (shapes.length === 0) return

        if (!colorMap.has(hex)) {
          const threeColor = new THREE.Color(hex)
          const isWhite = threeColor.r >= 0.85 && threeColor.g >= 0.85 && threeColor.b >= 0.85
          const isBlack = threeColor.r <= 0.15 && threeColor.g <= 0.15 && threeColor.b <= 0.15
          colorMap.set(hex, {
            hex,
            isWhite,
            isBlack,
            isLikelyBackground: isWhite,
            count: 0,
          })
        }
        colorMap.get(hex).count += shapes.length
      })

      const list = Array.from(colorMap.values())
      setSvgColors(list)

      // Se houver mais de uma cor e tiver branco, desmarca o branco por padrão para o chaveiro não virar um quadrado!
      const nonWhite = list.filter((c) => !c.isWhite)
      if (list.length > 1 && nonWhite.length > 0) {
        setActiveColors(nonWhite.map((c) => c.hex))
      } else {
        setActiveColors(list.map((c) => c.hex))
      }
    } catch (e) {
      console.warn('Erro ao processar cores do SVG do chaveiro:', e)
    }
  }, [svgDataCode])

  // Vetoriza a imagem caso não tenha SVG direto (remove fundo branco por padrão)
  useEffect(() => {
    if (!imageSrc) return
    let isCurrent = true

    loadImage(imageSrc).then(img => {
      if (!isCurrent) return
      const svg = imageToSvgString(img, {
        threshold,
        invert,
        mode: 'silhouette',
        curveSmooth: 2,
        noiseReduction: 1,
        backgroundRemoval: 'white', // Remove o fundo branco para não gerar o quadrado no chaveiro!
      })
      if (isCurrent) {
        setSvgDataCode(svg)
      }
    }).catch(err => console.error('Erro na vetorização do chaveiro:', err))

    return () => { isCurrent = false }
  }, [imageSrc, threshold, invert])

  // Inicializa o visualizador Three.js
  useEffect(() => {
    const container = mountRef.current
    if (!container) return

    const width = container.clientWidth || 550
    const height = container.clientHeight || 450

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x07070b)
    sceneRef.current = scene

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 2000)
    camera.position.set(0, -90, 110)
    camera.up.set(0, 0, 1)

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    renderer.setSize(width, height)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.shadowMap.enabled = true
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.25
    container.innerHTML = ''
    container.appendChild(renderer.domElement)
    rendererRef.current = renderer

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.06
    controls.maxPolarAngle = Math.PI / 2 + 0.1
    controls.minDistance = 20
    controls.maxDistance = 500
    controlsRef.current = controls

    // Iluminação de estúdio para chaveiro
    const amb = new THREE.AmbientLight(0xffffff, 0.9)
    scene.add(amb)

    const keyLight = new THREE.DirectionalLight(0xffffff, 2.0)
    keyLight.position.set(70, 90, 130)
    scene.add(keyLight)

    const rimLight = new THREE.DirectionalLight(0x00f0ff, 1.5)
    rimLight.position.set(-80, -70, 100)
    scene.add(rimLight)

    const fillLight = new THREE.DirectionalLight(0xffffff, 0.6)
    fillLight.position.set(0, -100, 60)
    scene.add(fillLight)

    // Grade da mesa de impressão
    const grid = new THREE.GridHelper(160, 16, 0x00f0ff, 0x1b1e30)
    grid.rotation.x = Math.PI / 2
    grid.position.z = -0.1
    scene.add(grid)

    const animate = () => {
      animFrameRef.current = requestAnimationFrame(animate)
      controls.update()
      renderer.render(scene, camera)
    }
    animate()

    const handleResize = () => {
      if (!container || !renderer) return
      const w = container.clientWidth
      const h = container.clientHeight
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      renderer.setSize(w, h)
    }
    window.addEventListener('resize', handleResize)

    return () => {
      window.removeEventListener('resize', handleResize)
      cancelAnimationFrame(animFrameRef.current)
      renderer.dispose()
      if (container) container.innerHTML = ''
    }
  }, [])

  // Reconstrói o modelo 3D do chaveiro
  useEffect(() => {
    const scene = sceneRef.current
    if (!scene || !svgDataCode) return

    // Limpa modelo anterior
    if (modelGroupRef.current) {
      scene.remove(modelGroupRef.current)
      modelGroupRef.current.traverse(c => {
        if (c.isMesh) {
          c.geometry.dispose()
          if (Array.isArray(c.material)) c.material.forEach(m => m.dispose())
          else c.material?.dispose()
        }
      })
    }

    try {
      const loader = new SVGLoader()
      const svgData = loader.parse(svgDataCode)
      const shapes = []

      svgData.paths.forEach((path) => {
        const hex = getPathColorHex(path)
        const isColorActive = activeColors.length === 0 || activeColors.includes(hex)
        if (isColorActive) {
          shapes.push(...path.toShapes(true))
        }
      })

      if (shapes.length === 0) {
        svgData.paths.forEach((p) => shapes.push(...p.toShapes(true)))
      }

      if (shapes.length === 0) return

      const keychainGroup = new THREE.Group()
      modelGroupRef.current = keychainGroup

      // 1. Geometria da arte do Relevo
      const reliefGeom = new THREE.ExtrudeGeometry(shapes, {
        depth: reliefHeightMm,
        bevelEnabled: true,
        bevelSegments: 2,
        bevelSize: 0.2,
        bevelThickness: 0.2,
      })
      reliefGeom.center()
      reliefGeom.rotateZ(Math.PI)
      reliefGeom.rotateY(Math.PI)

      // Calcula dimensões originais da arte
      reliefGeom.computeBoundingBox()
      const rawArtW = reliefGeom.boundingBox.max.x - reliefGeom.boundingBox.min.x
      const rawArtH = reliefGeom.boundingBox.max.y - reliefGeom.boundingBox.min.y

      // Margem interna de segurança para caber confortavelmente dentro do chaveiro
      const safePadding = 4.5
      let usableW = Math.max(10, baseWidthMm - safePadding * 2)
      let usableH = Math.max(10, baseHeightMm - safePadding * 2)

      if (baseShape === 'circle') {
        const minDim = Math.min(baseWidthMm, baseHeightMm)
        usableW = Math.max(10, (minDim - safePadding * 2) * 0.85)
        usableH = Math.max(10, (minDim - safePadding * 2) * 0.85)
      } else if (baseShape === 'shield') {
        usableW = Math.max(10, baseWidthMm * 0.72 - safePadding)
        usableH = Math.max(10, baseHeightMm * 0.72 - safePadding)
      }

      // Escala inicial de ajuste (Fit to Keychain Base)
      // Garante que a imagem cabe 100% dentro do chaveiro sem vazar!
      const fitScale = (rawArtW > 0 && rawArtH > 0)
        ? Math.min(usableW / rawArtW, usableH / rawArtH)
        : 1

      // Aplica a escala configurável do usuário (diminuir ou aumentar a imagem)
      const finalScale = fitScale * (imageScalePercent / 100)
      reliefGeom.scale(finalScale, finalScale, 1)

      // Aplica o deslocamento X e Y configurável (centralizado por padrão)
      reliefGeom.translate(imageOffsetX, imageOffsetY, 0)

      // 2. Base do Chaveiro
      const baseBodyW = baseWidthMm
      const baseBodyH = baseHeightMm

      // Criar formato 2D da base
      const baseShapeObj = new THREE.Shape()
      const earRadius = holeDiameterMm / 2 + 2.8 // Raio externo da orelha com parede de 2.8mm
      const holeRadius = holeDiameterMm / 2

      // Desenhar formato base conforme seleção
      if (baseShape === 'circle') {
        if (Math.abs(baseBodyW - baseBodyH) < 1) {
          baseShapeObj.absarc(0, 0, baseBodyW / 2, 0, Math.PI * 2, false)
        } else {
          baseShapeObj.absellipse(0, 0, baseBodyW / 2, baseBodyH / 2, 0, Math.PI * 2, false)
        }
      } else if (baseShape === 'shield') {
        // Formato Escudo adaptativo
        const w2 = baseBodyW / 2
        const h2 = baseBodyH / 2
        baseShapeObj.moveTo(-w2, h2)
        baseShapeObj.lineTo(w2, h2)
        baseShapeObj.lineTo(w2, 0)
        baseShapeObj.quadraticCurveTo(w2, -h2 * 0.7, 0, -h2)
        baseShapeObj.quadraticCurveTo(-w2, -h2 * 0.7, -w2, 0)
        baseShapeObj.closePath()
      } else {
        // Retângulo com cantos arredondados (Tag)
        const rad = Math.min(8, Math.min(baseBodyW, baseBodyH) * 0.22)
        const x = -baseBodyW / 2
        const y = -baseBodyH / 2
        baseShapeObj.moveTo(x + rad, y)
        baseShapeObj.lineTo(x + baseBodyW - rad, y)
        baseShapeObj.quadraticCurveTo(x + baseBodyW, y, x + baseBodyW, y + rad)
        baseShapeObj.lineTo(x + baseBodyW, y + baseBodyH - rad)
        baseShapeObj.quadraticCurveTo(x + baseBodyW, y + baseBodyH, x + baseBodyW - rad, y + baseBodyH)
        baseShapeObj.lineTo(x + rad, y + baseBodyH)
        baseShapeObj.quadraticCurveTo(x, y + baseBodyH, x, y + baseBodyH - rad)
        baseShapeObj.lineTo(x, y + rad)
        baseShapeObj.quadraticCurveTo(x, y, x + rad, y)
      }

      // Posição da orelha (com sobreposição suave no corpo da base para união mecânica perfeita)
      let earCenter = { x: 0, y: baseBodyH / 2 + earRadius * 0.55 }
      let dirAngle = Math.PI / 2 // Direção para fora (radianos, padrão para cima)

      if (holePosition === 'top-left') {
        earCenter = { x: -baseBodyW / 2 + earRadius * 1.1, y: baseBodyH / 2 + earRadius * 0.55 }
        dirAngle = Math.PI * 0.75
      } else if (holePosition === 'top-right') {
        earCenter = { x: baseBodyW / 2 - earRadius * 1.1, y: baseBodyH / 2 + earRadius * 0.55 }
        dirAngle = Math.PI * 0.25
      } else if (holePosition === 'left') {
        earCenter = { x: -baseBodyW / 2 - earRadius * 0.55, y: 0 }
        dirAngle = Math.PI
      }

      // Extrusão da Base
      const baseGeom = new THREE.ExtrudeGeometry(baseShapeObj, {
        depth: baseThicknessMm,
        bevelEnabled: true,
        bevelSegments: 2,
        bevelSize: 0.35,
        bevelThickness: 0.35,
      })
      baseGeom.center()

      // Orelha de fixação da argola (Outer tab cylinder com furo central)
      const tabOuterShape = new THREE.Shape()
      tabOuterShape.absarc(0, 0, earRadius, 0, Math.PI * 2, false)
      const tabHole = new THREE.Path()
      tabHole.absarc(0, 0, holeRadius, 0, Math.PI * 2, true)
      tabOuterShape.holes.push(tabHole)

      const tabGeom = new THREE.ExtrudeGeometry(tabOuterShape, {
        depth: baseThicknessMm,
        bevelEnabled: true,
        bevelSegments: 2,
        bevelSize: 0.3,
        bevelThickness: 0.3,
      })
      tabGeom.center()
      tabGeom.translate(earCenter.x, earCenter.y, 0)

      // Unifica geometrias da base e da orelha para exportação 3MF/STL perfeita
      let combinedBaseGeom = baseGeom
      try {
        const merged = mergeGeometries([baseGeom, tabGeom], false)
        if (merged) combinedBaseGeom = merged
      } catch (err) {
        console.warn('Fallback mergeGeometries:', err)
      }

      const baseMaterial = new THREE.MeshStandardMaterial({
        color: new THREE.Color(baseColor),
        roughness: 0.45,
        metalness: 0.08,
      })
      const baseMesh = new THREE.Mesh(combinedBaseGeom, baseMaterial)
      baseMesh.name = 'Base_Chaveiro'
      baseMesh.position.z = baseThicknessMm / 2
      keychainGroup.add(baseMesh)

      // Relevo da Arte
      const reliefMaterial = new THREE.MeshStandardMaterial({
        color: new THREE.Color(reliefColor),
        roughness: 0.3,
        metalness: 0.2,
      })
      const reliefMesh = new THREE.Mesh(reliefGeom, reliefMaterial)
      reliefMesh.name = 'Relevo_Arte'
      reliefMesh.position.z = baseThicknessMm + reliefHeightMm / 2
      keychainGroup.add(reliefMesh)

      scene.add(keychainGroup)

      // Armazena referências para exportação
      partsRef.current = {
        baseMesh,
        reliefMesh,
        combinedGroup: keychainGroup,
      }

      // Dimensões e peso aproximado
      const totalW = baseBodyW + (holePosition === 'left' ? earRadius : 0)
      const totalH = baseBodyH + (holePosition.startsWith('top') ? earRadius * 1.5 : 0)
      const weightPLA = Math.round((((baseBodyW * baseBodyH * baseThicknessMm * 0.7) / 1000) * 1.24) * 10) / 10

      setMetrics({
        width: Math.round(totalW * 10) / 10,
        height: Math.round(totalH * 10) / 10,
        depth: Math.round((baseThicknessMm + reliefHeightMm) * 10) / 10,
        weightG: Math.max(3.5, weightPLA),
      })
    } catch (e) {
      console.error('Erro ao gerar chaveiro 3D:', e)
    }
  }, [
    svgDataCode,
    baseShape,
    holePosition,
    baseWidthMm,
    baseHeightMm,
    imageScalePercent,
    imageOffsetX,
    imageOffsetY,
    baseThicknessMm,
    reliefHeightMm,
    holeDiameterMm,
    baseColor,
    reliefColor,
    activeColors,
  ])

  // Upload de arquivo (imagem ou SVG)
  const handleUploadImage = (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    const name = file.name.replace(/\.[^/.]+$/, '')
    setKeychainName(`chaveiro-${name.toLowerCase()}`)

    if (file.name.endsWith('.svg') || file.type === 'image/svg+xml') {
      const reader = new FileReader()
      reader.onload = (ev) => {
        if (ev.target?.result) {
          setImageSrc(null)
          setSvgDataCode(ev.target.result)
        }
      }
      reader.readAsText(file)
    } else {
      const reader = new FileReader()
      reader.onload = (ev) => setImageSrc(ev.target.result)
      reader.readAsDataURL(file)
    }
  }

  // Exportar 3MF para fatiador Bambu Studio
  const handleExport3MF = async () => {
    const { baseMesh, reliefMesh } = partsRef.current
    if (!reliefMesh || !baseMesh) return

    setIsExporting(true)
    try {
      // baseMesh já possui a base e a furação/orelha integradas
      const parts = [
        { name: 'Base_Chaveiro', mesh: baseMesh },
        { name: 'Relevo_Arte', mesh: reliefMesh },
      ]
      await export3MF(parts, keychainName || 'chaveiro-tentak')
    } catch (e) {
      console.error('Erro na exportação do chaveiro 3MF:', e)
    } finally {
      setIsExporting(false)
    }
  }

  // Abrir direto no Bambu Studio (1 clique)
  const handleOpenInBambuStudio = async () => {
    const { baseMesh, reliefMesh } = partsRef.current
    if (!reliefMesh || !baseMesh) return

    setIsExporting(true)
    try {
      const parts = [
        { name: 'Base_Chaveiro', mesh: baseMesh },
        { name: 'Relevo_Arte', mesh: reliefMesh },
      ]
      const bytes = await generate3MFBytes(parts)
      const res = await dbClient.bambuOpenInStudio(`${keychainName || 'chaveiro-tentak'}.3mf`, bytes)
      if (!res?.ok) alert(res?.error || 'Não foi possível abrir o Bambu Studio.')
    } catch (e) {
      console.error('Erro ao abrir chaveiro no Bambu Studio:', e)
    } finally {
      setIsExporting(false)
    }
  }

  // Exportar STL contendo estritamente os objetos 3D imprimíveis (sem a argola metálica da simulação)
  const handleExportSTL = () => {
    const { baseMesh, reliefMesh } = partsRef.current
    if (!baseMesh || !reliefMesh) return
    const printableGroup = new THREE.Group()
    printableGroup.add(baseMesh.clone())
    printableGroup.add(reliefMesh.clone())
    exportSTL(printableGroup, keychainName || 'chaveiro-tentak')
  }

  return (
    <div className="lab-module-container">
      {/* Cabeçalho */}
      <div className="lab-module-header">
        <div>
          <div className="lab-badge">
            <i className="fa-solid fa-key"></i> Estúdio de Chaveiros 3D
          </div>
          <h2 className="lab-module-title">Criador de Chaveiros Personalizados</h2>
          <p className="lab-module-desc">
            Faça upload do seu logotipo ou imagem e crie instantaneamente um chaveiro 3D com furação reforçada para argola, base e relevo prontos para fatiamento no Bambu Studio ou qualquer impressora 3D.
          </p>
        </div>

        {/* Botão de Upload */}
        <div className="lab-presets-bar">
          <button
            className="btn-lab-chip upload-chip"
            onClick={() => fileInputRef.current?.click()}
          >
            <i className="fa-solid fa-image"></i> Carregar Outra Imagem / Logo
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            onChange={handleUploadImage}
          />
        </div>
      </div>

      <div className="lab-grid-layout">
        {/* Painel de Controles */}
        <div className="lab-controls-panel">
          {/* 1. Dimensões em mm (X e Y independentes) */}
          <div className="lab-panel-card">
            <h3 className="lab-panel-title">
              <i className="fa-solid fa-ruler-combined"></i> Dimensões do Chaveiro (X &amp; Y)
            </h3>

            {/* Presets Rápidos de Medida */}
            <div className="lab-quick-actions-row" style={{ marginBottom: '0.75rem' }}>
              <button
                type="button"
                className={`btn-lab-xs ${baseWidthMm === 48 && baseHeightMm === 64 ? 'active' : ''}`}
                onClick={() => { setBaseWidthMm(48); setBaseHeightMm(64) }}
              >
                48 x 64 mm (Padrão)
              </button>
              <button
                type="button"
                className={`btn-lab-xs ${baseWidthMm === 50 && baseHeightMm === 50 ? 'active' : ''}`}
                onClick={() => { setBaseWidthMm(50); setBaseHeightMm(50) }}
              >
                50 x 50 mm (Quadrado)
              </button>
              <button
                type="button"
                className={`btn-lab-xs ${baseWidthMm === 38 && baseHeightMm === 72 ? 'active' : ''}`}
                onClick={() => { setBaseWidthMm(38); setBaseHeightMm(72) }}
              >
                38 x 72 mm (Slim)
              </button>
            </div>

            {/* Largura X */}
            <div className="lab-field-group">
              <div className="lab-range-header">
                <label className="lab-field-label">Largura da Base (X)</label>
                <span className="lab-range-value">{baseWidthMm} mm</span>
              </div>
              <input
                type="range"
                min="25"
                max="105"
                value={baseWidthMm}
                onChange={(e) => setBaseWidthMm(Number(e.target.value))}
                className="lab-range-slider"
              />
            </div>

            {/* Altura Y */}
            <div className="lab-field-group">
              <div className="lab-range-header">
                <label className="lab-field-label">Altura / Comprimento da Base (Y)</label>
                <span className="lab-range-value">{baseHeightMm} mm</span>
              </div>
              <input
                type="range"
                min="25"
                max="115"
                value={baseHeightMm}
                onChange={(e) => setBaseHeightMm(Number(e.target.value))}
                className="lab-range-slider"
              />
            </div>

            {/* Espessura da Base */}
            <div className="lab-field-group">
              <div className="lab-range-header">
                <label className="lab-field-label">Espessura da Base (Z)</label>
                <span className="lab-range-value">{baseThicknessMm.toFixed(1)} mm</span>
              </div>
              <input
                type="range"
                min="1.6"
                max="4.0"
                step="0.2"
                value={baseThicknessMm}
                onChange={(e) => setBaseThicknessMm(Number(e.target.value))}
                className="lab-range-slider"
              />
              <span className="lab-help-text">2.4mm = 12 camadas a 0.20mm (resistência perfeita).</span>
            </div>

            {/* Altura do Relevo */}
            <div className="lab-field-group">
              <div className="lab-range-header">
                <label className="lab-field-label">Altura do Relevo da Arte (Z)</label>
                <span className="lab-range-value">{reliefHeightMm.toFixed(1)} mm</span>
              </div>
              <input
                type="range"
                min="0.8"
                max="3.0"
                step="0.2"
                value={reliefHeightMm}
                onChange={(e) => setReliefHeightMm(Number(e.target.value))}
                className="lab-range-slider"
              />
            </div>
          </div>

          {/* 2. Escala & Ajuste da Imagem (Relevo) */}
          <div className="lab-panel-card">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.4rem' }}>
              <h3 className="lab-panel-title" style={{ margin: 0 }}>
                <i className="fa-solid fa-up-right-and-down-left-from-center"></i> Tamanho da Imagem / Arte
              </h3>
              <span className="lab-badge-bg-tag fg" style={{ fontSize: '0.72rem' }}>
                {imageScalePercent}%
              </span>
            </div>

            <p className="lab-panel-subtext" style={{ fontSize: '0.76rem', marginBottom: '0.65rem' }}>
              Em <strong>100%</strong> a arte é dimensionada para caber perfeitamente dentro do chaveiro com margem. Você pode aumentar ou diminuir livremente:
            </p>

            {/* Slider de Escala */}
            <div className="lab-field-group">
              <div className="lab-range-header">
                <label className="lab-field-label">Escala da Imagem</label>
                <span className="lab-range-value">{imageScalePercent}%</span>
              </div>
              <input
                type="range"
                min="30"
                max="180"
                step="2"
                value={imageScalePercent}
                onChange={(e) => setImageScalePercent(Number(e.target.value))}
                className="lab-range-slider"
              />
            </div>

            {/* Presets Rápidos de Escala */}
            <div className="lab-quick-actions-row" style={{ marginBottom: '0.75rem' }}>
              <button
                type="button"
                className={`btn-lab-xs ${imageScalePercent === 75 ? 'active' : ''}`}
                onClick={() => setImageScalePercent(75)}
              >
                75%
              </button>
              <button
                type="button"
                className={`btn-lab-xs ${imageScalePercent === 90 ? 'active' : ''}`}
                onClick={() => setImageScalePercent(90)}
              >
                90%
              </button>
              <button
                type="button"
                className={`btn-lab-xs ${imageScalePercent === 100 ? 'active' : ''}`}
                onClick={() => { setImageScalePercent(100); setImageOffsetX(0); setImageOffsetY(0) }}
                title="Ajusta e centraliza a arte dentro do chaveiro"
              >
                <i className="fa-solid fa-arrows-to-eye"></i> 100% (Ajustar)
              </button>
              <button
                type="button"
                className={`btn-lab-xs ${imageScalePercent === 115 ? 'active' : ''}`}
                onClick={() => setImageScalePercent(115)}
              >
                115%
              </button>
              <button
                type="button"
                className={`btn-lab-xs ${imageScalePercent === 130 ? 'active' : ''}`}
                onClick={() => setImageScalePercent(130)}
              >
                130%
              </button>
            </div>

            {/* Deslocamento X e Y da Arte */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.65rem' }}>
              <div className="lab-field-group" style={{ marginBottom: 0 }}>
                <div className="lab-range-header">
                  <label className="lab-field-label" style={{ fontSize: '0.74rem' }}>Posição X</label>
                  <span className="lab-range-value" style={{ fontSize: '0.74rem' }}>{imageOffsetX > 0 ? `+${imageOffsetX}` : imageOffsetX} mm</span>
                </div>
                <input
                  type="range"
                  min="-25"
                  max="25"
                  step="0.5"
                  value={imageOffsetX}
                  onChange={(e) => setImageOffsetX(Number(e.target.value))}
                  className="lab-range-slider"
                />
              </div>

              <div className="lab-field-group" style={{ marginBottom: 0 }}>
                <div className="lab-range-header">
                  <label className="lab-field-label" style={{ fontSize: '0.74rem' }}>Posição Y</label>
                  <span className="lab-range-value" style={{ fontSize: '0.74rem' }}>{imageOffsetY > 0 ? `+${imageOffsetY}` : imageOffsetY} mm</span>
                </div>
                <input
                  type="range"
                  min="-25"
                  max="25"
                  step="0.5"
                  value={imageOffsetY}
                  onChange={(e) => setImageOffsetY(Number(e.target.value))}
                  className="lab-range-slider"
                />
              </div>
            </div>

            {(imageOffsetX !== 0 || imageOffsetY !== 0) && (
              <div style={{ marginTop: '0.5rem', textAlign: 'right' }}>
                <button
                  type="button"
                  className="btn-lab-xs"
                  onClick={() => { setImageOffsetX(0); setImageOffsetY(0) }}
                >
                  <i className="fa-solid fa-arrows-to-dot"></i> Centralizar Imagem
                </button>
              </div>
            )}
          </div>

          {/* 3. Formato & Furo do Chaveiro */}
          <div className="lab-panel-card">
            <h3 className="lab-panel-title">
              <i className="fa-solid fa-shapes"></i> Formato &amp; Furação do Chaveiro
            </h3>

            {/* Formato da Base */}
            <div className="lab-field-group">
              <label className="lab-field-label">Formato do Chaveiro</label>
              <div className="lab-pill-selector">
                <button
                  className={`lab-pill-btn ${baseShape === 'rounded-rect' ? 'active' : ''}`}
                  onClick={() => setBaseShape('rounded-rect')}
                >
                  <i className="fa-regular fa-square"></i> Tag Retangular
                </button>
                <button
                  className={`lab-pill-btn ${baseShape === 'circle' ? 'active' : ''}`}
                  onClick={() => setBaseShape('circle')}
                >
                  <i className="fa-regular fa-circle"></i> Medalha Redonda/Oval
                </button>
                <button
                  className={`lab-pill-btn ${baseShape === 'shield' ? 'active' : ''}`}
                  onClick={() => setBaseShape('shield')}
                >
                  <i className="fa-solid fa-shield-halved"></i> Escudo / Badge
                </button>
              </div>
            </div>

            {/* Posição da Furação / Orelha */}
            <div className="lab-field-group">
              <label className="lab-field-label">Posição da Furação / Orelha</label>
              <div className="lab-pill-selector">
                <button
                  className={`lab-pill-btn ${holePosition === 'top-center' ? 'active' : ''}`}
                  onClick={() => setHolePosition('top-center')}
                >
                  <i className="fa-solid fa-arrow-up"></i> Topo Central
                </button>
                <button
                  className={`lab-pill-btn ${holePosition === 'top-left' ? 'active' : ''}`}
                  onClick={() => setHolePosition('top-left')}
                >
                  <i className="fa-solid fa-arrow-up-left"></i> Canto Esquerdo
                </button>
                <button
                  className={`lab-pill-btn ${holePosition === 'top-right' ? 'active' : ''}`}
                  onClick={() => setHolePosition('top-right')}
                >
                  <i className="fa-solid fa-arrow-up-right"></i> Canto Direito
                </button>
              </div>
            </div>

            {/* Diâmetro do Furo */}
            <div className="lab-field-group" style={{ marginBottom: 0 }}>
              <div className="lab-range-header">
                <label className="lab-field-label">Diâmetro do Furo para Argola</label>
                <span className="lab-range-value">{holeDiameterMm.toFixed(1)} mm</span>
              </div>
              <input
                type="range"
                min="3.0"
                max="6.0"
                step="0.2"
                value={holeDiameterMm}
                onChange={(e) => setHoleDiameterMm(Number(e.target.value))}
                className="lab-range-slider"
              />
              <span className="lab-help-text">Diâmetro padrão para furação de chaveiro: 4.0mm a 4.5mm.</span>
            </div>
          </div>

          {/* Seleção de Cores / Camadas do SVG */}
          {svgColors.length > 0 && (
            <div className="lab-panel-card">
              <h3 className="lab-panel-title">
                <i className="fa-solid fa-shapes"></i> Cores do SVG (Camadas do Chaveiro)
              </h3>
              <p className="lab-panel-subtext" style={{ fontSize: '0.78rem', marginBottom: '0.65rem' }}>
                Selecione as cores a extrudar como relevo. <strong>Desmarque a cor de fundo</strong> (ex: branco) para que apenas o logotipo vire o relevo e o chaveiro não fique um bloco quadrado:
              </p>

              <div className="lab-color-layer-list">
                {svgColors.map((col) => {
                  const isActive = activeColors.includes(col.hex)
                  return (
                    <div
                      key={col.hex}
                      className={`lab-color-layer-item ${isActive ? 'active' : ''}`}
                      onClick={() => {
                        if (isActive) {
                          if (activeColors.length > 1) {
                            setActiveColors(activeColors.filter((h) => h !== col.hex))
                          }
                        } else {
                          setActiveColors([...activeColors, col.hex])
                        }
                      }}
                    >
                      <div className="lab-color-layer-left">
                        <input
                          type="checkbox"
                          checked={isActive}
                          onChange={() => {}}
                          style={{ cursor: 'pointer' }}
                        />
                        <span
                          className="lab-color-swatch-circle"
                          style={{ backgroundColor: col.hex }}
                        />
                        <span className="lab-color-layer-name">
                          {col.hex.toUpperCase()}
                          <span className="lab-color-layer-count">
                            ({col.count} {col.count === 1 ? 'forma' : 'formas'})
                          </span>
                        </span>
                      </div>
                      <span className={`lab-badge-bg-tag ${isActive ? 'fg' : 'bg'}`}>
                        {isActive ? 'Relevo Ativo' : 'Fundo Ignorado'}
                      </span>
                    </div>
                  )
                })}
              </div>

              <div className="lab-quick-actions-row">
                <button
                  type="button"
                  className="btn-lab-xs"
                  onClick={() => {
                    const nonWhite = svgColors.filter((c) => !c.isWhite).map((c) => c.hex)
                    if (nonWhite.length > 0) setActiveColors(nonWhite)
                  }}
                  title="Remove a camada de fundo branco da extrusão"
                >
                  <i className="fa-solid fa-filter"></i> Ignorar Fundo Branco
                </button>
                <button
                  type="button"
                  className="btn-lab-xs"
                  onClick={() => setActiveColors(svgColors.map((c) => c.hex))}
                  title="Extrudar todas as cores"
                >
                  <i className="fa-solid fa-check-double"></i> Extrudar Todas
                </button>
              </div>
            </div>
          )}

          {/* Cores de Filamento */}
          <div className="lab-panel-card">
            <h3 className="lab-panel-title">
              <i className="fa-solid fa-palette"></i> Cores (Simulação Bambu AMS)
            </h3>
            <div className="lab-color-pickers-row">
              <div className="lab-color-item">
                <label>Cor da Base</label>
                <div className="lab-color-input-wrapper">
                  <input
                    type="color"
                    value={baseColor}
                    onChange={(e) => setBaseColor(e.target.value)}
                  />
                  <span>{baseColor}</span>
                </div>
              </div>

              <div className="lab-color-item">
                <label>Cor do Relevo</label>
                <div className="lab-color-input-wrapper">
                  <input
                    type="color"
                    value={reliefColor}
                    onChange={(e) => setReliefColor(e.target.value)}
                  />
                  <span>{reliefColor}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Exportação */}
          <div className="lab-panel-card action-card">
            <h3 className="lab-panel-title">
              <i className="fa-solid fa-download"></i> Baixar Chaveiro Pronto
            </h3>

            <div className="lab-field-group">
              <label className="lab-field-label">Nome do Arquivo</label>
              <input
                type="text"
                value={keychainName}
                onChange={(e) => setKeychainName(e.target.value)}
                className="lab-text-input"
              />
            </div>

            <div className="lab-action-buttons-stack">
              <button
                className="btn-lab-primary"
                onClick={handleExport3MF}
                disabled={isExporting}
              >
                <i className="fa-solid fa-file-zipper"></i>{' '}
                {isExporting ? 'Exportando 3MF...' : 'Baixar Chaveiro .3MF (Bambu Studio)'}
              </button>
              <button
                type="button"
                className="btn-lab-secondary"
                onClick={handleOpenInBambuStudio}
                disabled={isExporting}
              >
                <i className="fa-solid fa-arrow-up-right-from-square"></i> Abrir no Bambu Studio
              </button>

              <button className="btn-lab-secondary" onClick={handleExportSTL}>
                <i className="fa-solid fa-cube"></i> Baixar Chaveiro .STL
              </button>

              <button
                className="btn-lab-outline"
                onClick={() => {
                  if (onCalculateCost) {
                    onCalculateCost({
                      weightGrams: metrics.weightG,
                      hours: 0,
                      minutes: Math.max(18, Math.round(metrics.weightG * 3.5)),
                    })
                  }
                }}
              >
                <i className="fa-solid fa-calculator"></i> Calcular Custo na Calculadora 3D
              </button>
            </div>
          </div>
        </div>

        {/* Viewport 3D do Chaveiro */}
        <div className="lab-preview-panel">
          <div className="lab-3d-viewport-wrapper">
            <div className="lab-3d-header-overlay">
              <div className="lab-metrics-bar">
                <span className="metric-tag">
                  <i className="fa-solid fa-arrows-left-right"></i> {metrics.width} x {metrics.height} x {metrics.depth} mm
                </span>
                <span className="metric-tag cyan">
                  <i className="fa-solid fa-weight-hanging"></i> ~{metrics.weightG}g (PLA)
                </span>
                <span className="metric-tag">
                  <i className="fa-solid fa-clock"></i> ~{Math.max(18, Math.round(metrics.weightG * 3.5))} min
                </span>
              </div>
              <div className="lab-3d-controls-hint">
                <i className="fa-solid fa-computer-mouse"></i> Gire com botão esquerdo • Zoom com scroll
              </div>
            </div>

            <div ref={mountRef} className="lab-three-canvas-container" />
          </div>

          <div className="lab-tip-box">
            <i className="fa-solid fa-gem"></i>
            <div>
              <strong>Como fatiar no Bambu Studio:</strong> Após baixar o arquivo <strong>.3MF</strong>, abra-o no Bambu Studio. Você verá dois objetos na lista da esquerda (<em>Base_Chaveiro</em> e <em>Relevo_Arte</em>). Pressione tecla 1 no primeiro e tecla 2 no segundo para imprimir em duas cores automaticamente no seu AMS sem trocar bico!
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
