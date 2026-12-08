import React, { useState, useEffect, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { SVGLoader } from 'three/addons/loaders/SVGLoader.js'
import { export3MF, exportSTL, generate3MFBytes } from '../utils/export3mf'
import { dbClient } from '../services/dbClient'
import { loadImage, imageToSvgString } from '../utils/vectorizer'

// Logo oficial da Tentak usada como modelo padrão no Extrusor 3D
const DEFAULT_LOGO_SRC = './assets/LogoTentak.png'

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

export default function LabSvg3MF({ inputSvg, initialName, onCalculateCost }) {
  const [svgCode, setSvgCode] = useState(inputSvg || '')
  const [targetWidthMm, setTargetWidthMm] = useState(70)
  const [reliefHeightMm, setReliefHeightMm] = useState(2.0)
  const [hasBasePlate, setHasBasePlate] = useState(true)
  const [baseShape, setBaseShape] = useState('rounded-rect') // 'rounded-rect', 'circle', 'shield'
  const [baseThicknessMm, setBaseThicknessMm] = useState(2.0)
  const [baseMarginMm, setBaseMarginMm] = useState(6)
  const [bevelEnabled, setBevelEnabled] = useState(true)
  const [baseColor, setBaseColor] = useState('#121318') // Preto
  const [reliefColor, setReliefColor] = useState('#00f0ff') // Ciano Tentak
  const [svgColors, setSvgColors] = useState([])
  const [activeColors, setActiveColors] = useState([])
  const [fileName, setFileName] = useState(
    initialName ? `modelo-${initialName.toLowerCase()}` : 'modelo-tentak'
  )
  const [isExporting, setIsExporting] = useState(false)
  const [metrics, setMetrics] = useState({ width: 0, height: 0, depth: 0, weightG: 0 })

  const mountRef = useRef(null)
  const sceneRef = useRef(null)
  const rendererRef = useRef(null)
  const controlsRef = useRef(null)
  const animFrameRef = useRef(null)
  const modelGroupRef = useRef(null)
  const partsRef = useRef({ baseMesh: null, reliefMesh: null })
  const fileInputRef = useRef(null)

  // Se o inputSvg recebido via prop mudar, atualiza; senão vetoriza a logo oficial da Tentak
  useEffect(() => {
    if (inputSvg) {
      setSvgCode(inputSvg)
      return
    }
    let active = true
    loadImage(DEFAULT_LOGO_SRC)
      .then((img) => {
        if (!active) return
        const svg = imageToSvgString(img, {
          threshold: 165,
          mode: 'silhouette',
          curveSmooth: 1.5,
          noiseReduction: 1,
          backgroundRemoval: 'white',
        })
        if (active) setSvgCode(svg)
      })
      .catch((err) => console.error('Erro ao carregar LogoTentak padrão:', err))
    return () => { active = false }
  }, [inputSvg])

  useEffect(() => {
    if (initialName) {
      setFileName(`modelo-${initialName.toLowerCase()}`)
    }
  }, [initialName])

  // Detecta cores no SVG e desmarca fundo por padrão se houver outras cores
  useEffect(() => {
    if (!svgCode) return
    try {
      const loader = new SVGLoader()
      const svgData = loader.parse(svgCode)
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

      // Se houver mais de uma cor e tiver branco, desmarca o branco por padrão para evitar bloco sólido!
      const nonWhite = list.filter((c) => !c.isWhite)
      if (list.length > 1 && nonWhite.length > 0) {
        setActiveColors(nonWhite.map((c) => c.hex))
      } else {
        setActiveColors(list.map((c) => c.hex))
      }
    } catch (e) {
      console.warn('Erro ao processar cores do SVG:', e)
    }
  }, [svgCode])

  // Upload direto de SVG ou imagem
  const handleFileUpload = (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    const name = file.name.replace(/\.[^/.]+$/, '').trim()
    setFileName(name)

    if (file.name.endsWith('.svg') || file.type === 'image/svg+xml') {
      const reader = new FileReader()
      reader.onload = (ev) => {
        if (ev.target?.result) setSvgCode(ev.target.result)
      }
      reader.readAsText(file)
    } else {
      const reader = new FileReader()
      reader.onload = (ev) => {
        loadImage(ev.target.result).then((img) => {
          const svg = imageToSvgString(img, {
            threshold: 135,
            backgroundRemoval: 'white',
          })
          setSvgCode(svg)
        }).catch(err => console.error('Erro ao converter imagem em SVG:', err))
      }
      reader.readAsDataURL(file)
    }
  }

  // Inicializa o Canvas Three.js WebGL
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
    camera.up.set(0, 0, 1) // Eixo Z para cima como nas impressoras 3D

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    renderer.setSize(width, height)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.shadowMap.enabled = true
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.2
    container.innerHTML = ''
    container.appendChild(renderer.domElement)
    rendererRef.current = renderer

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.06
    controls.maxPolarAngle = Math.PI / 2 + 0.1
    controls.minDistance = 20
    controls.maxDistance = 600
    controlsRef.current = controls

    // Iluminação
    const ambLight = new THREE.AmbientLight(0xffffff, 0.9)
    scene.add(ambLight)

    const dirLight1 = new THREE.DirectionalLight(0xffffff, 1.8)
    dirLight1.position.set(80, 100, 150)
    scene.add(dirLight1)

    const cyanLight = new THREE.DirectionalLight(0x00f0ff, 1.2)
    cyanLight.position.set(-100, -80, 120)
    scene.add(cyanLight)

    // Mesa de impressão (Build Plate Grid)
    const gridHelper = new THREE.GridHelper(160, 16, 0x00f0ff, 0x1e2238)
    gridHelper.rotation.x = Math.PI / 2
    gridHelper.position.z = -0.1
    scene.add(gridHelper)

    // Loop de renderização
    const animate = () => {
      animFrameRef.current = requestAnimationFrame(animate)
      controls.update()
      renderer.render(scene, camera)
    }
    animate()

    // Redimensionamento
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

  // Reconstrói a malha 3D sempre que os parâmetros mudarem
  useEffect(() => {
    const scene = sceneRef.current
    if (!scene || !svgCode) return

    // Remove modelo anterior se existir
    if (modelGroupRef.current) {
      scene.remove(modelGroupRef.current)
      modelGroupRef.current.traverse((child) => {
        if (child.isMesh) {
          child.geometry.dispose()
          if (Array.isArray(child.material)) child.material.forEach(m => m.dispose())
          else child.material?.dispose()
        }
      })
    }

    try {
      const loader = new SVGLoader()
      const svgData = loader.parse(svgCode)
      const shapes = []

      svgData.paths.forEach((path) => {
        const hex = getPathColorHex(path)
        const isColorActive = activeColors.length === 0 || activeColors.includes(hex)
        if (isColorActive) {
          const pathShapes = path.toShapes(true)
          shapes.push(...pathShapes)
        }
      })

      // Fallback: se nada foi selecionado, usa todas as formas para não quebrar a cena
      if (shapes.length === 0) {
        svgData.paths.forEach((p) => shapes.push(...p.toShapes(true)))
      }

      if (shapes.length === 0) return

      const modelGroup = new THREE.Group()
      modelGroupRef.current = modelGroup

      // Material do relevo
      const reliefMaterial = new THREE.MeshStandardMaterial({
        color: new THREE.Color(reliefColor),
        roughness: 0.35,
        metalness: 0.15,
      })

      // Geometria da arte (relevo)
      const extrudeSettings = {
        depth: reliefHeightMm,
        bevelEnabled: bevelEnabled,
        bevelSegments: 2,
        steps: 1,
        bevelSize: bevelEnabled ? 0.3 : 0,
        bevelThickness: bevelEnabled ? 0.3 : 0,
      }

      const reliefGeom = new THREE.ExtrudeGeometry(shapes, extrudeSettings)
      reliefGeom.center() // Centraliza a arte na origem

      // Inverter orientação Y do SVG para o padrão 3D (SVG Y desce, 3D Y sobe)
      reliefGeom.rotateZ(Math.PI)
      reliefGeom.rotateY(Math.PI)

      // Calcula proporção para ajustar ao targetWidthMm
      reliefGeom.computeBoundingBox()
      const bb = reliefGeom.boundingBox
      const currentWidth = bb.max.x - bb.min.x
      const scaleFactor = currentWidth > 0 ? targetWidthMm / currentWidth : 1

      reliefGeom.scale(scaleFactor, scaleFactor, 1)
      reliefGeom.computeBoundingBox()
      const finalBb = reliefGeom.boundingBox
      const finalReliefW = finalBb.max.x - finalBb.min.x
      const finalReliefH = finalBb.max.y - finalBb.min.y

      const reliefMesh = new THREE.Mesh(reliefGeom, reliefMaterial)
      reliefMesh.name = 'Relevo_Arte'
      reliefMesh.castShadow = true
      reliefMesh.receiveShadow = true

      let baseMesh = null

      if (hasBasePlate) {
        const baseMaterial = new THREE.MeshStandardMaterial({
          color: new THREE.Color(baseColor),
          roughness: 0.5,
          metalness: 0.05,
        })

        const baseW = finalReliefW + baseMarginMm * 2
        const baseH = finalReliefH + baseMarginMm * 2
        const baseZ = baseThicknessMm

        let baseShapeObj = new THREE.Shape()

        if (baseShape === 'circle') {
          const radius = Math.max(baseW, baseH) / 2
          baseShapeObj.absarc(0, 0, radius, 0, Math.PI * 2, false)
        } else {
          // Rounded rect
          const radius = 6
          const x = -baseW / 2
          const y = -baseH / 2
          baseShapeObj.moveTo(x + radius, y)
          baseShapeObj.lineTo(x + baseW - radius, y)
          baseShapeObj.quadraticCurveTo(x + baseW, y, x + baseW, y + radius)
          baseShapeObj.lineTo(x + baseW, y + baseH - radius)
          baseShapeObj.quadraticCurveTo(x + baseW, y + baseH, x + baseW - radius, y + baseH)
          baseShapeObj.lineTo(x + radius, y + baseH)
          baseShapeObj.quadraticCurveTo(x, y + baseH, x, y + baseH - radius)
          baseShapeObj.lineTo(x, y + radius)
          baseShapeObj.quadraticCurveTo(x, y, x + radius, y)
        }

        const baseGeom = new THREE.ExtrudeGeometry(baseShapeObj, {
          depth: baseZ,
          bevelEnabled: true,
          bevelSegments: 2,
          steps: 1,
          bevelSize: 0.4,
          bevelThickness: 0.4,
        })
        baseGeom.center()
        baseMesh = new THREE.Mesh(baseGeom, baseMaterial)
        baseMesh.name = 'Placa_Base'
        baseMesh.position.z = baseZ / 2
        baseMesh.receiveShadow = true
        modelGroup.add(baseMesh)

        // Posiciona o relevo diretamente acima da placa base
        reliefMesh.position.z = baseZ + reliefHeightMm / 2
      } else {
        reliefMesh.position.z = reliefHeightMm / 2
      }

      modelGroup.add(reliefMesh)
      scene.add(modelGroup)

      partsRef.current = {
        baseMesh,
        reliefMesh,
        combinedGroup: modelGroup,
      }

      // Calcula métricas reais (Dimensões em mm e peso estimado)
      const totalDepth = (hasBasePlate ? baseThicknessMm : 0) + reliefHeightMm
      const totalW = hasBasePlate ? finalReliefW + baseMarginMm * 2 : finalReliefW
      const totalH = hasBasePlate ? finalReliefH + baseMarginMm * 2 : finalReliefH
      // Volume aproximado em cm3
      const volumeCm3 = ((totalW * totalH * (hasBasePlate ? baseThicknessMm : 0) * 0.9) +
                         (finalReliefW * finalReliefH * reliefHeightMm * 0.4)) / 1000
      const weightPLA = Math.max(1, Math.round(volumeCm3 * 1.24 * 10) / 10)

      setMetrics({
        width: Math.round(totalW * 10) / 10,
        height: Math.round(totalH * 10) / 10,
        depth: Math.round(totalDepth * 10) / 10,
        weightG: weightPLA,
      })
    } catch (err) {
      console.error('Erro ao construir geometria 3D a partir do SVG:', err)
    }
  }, [
    svgCode,
    targetWidthMm,
    reliefHeightMm,
    hasBasePlate,
    baseShape,
    baseThicknessMm,
    baseMarginMm,
    bevelEnabled,
    baseColor,
    reliefColor,
    activeColors,
  ])

  // Exportar 3MF
  const handleExport3MF = async () => {
    const { baseMesh, reliefMesh } = partsRef.current
    if (!reliefMesh) return

    setIsExporting(true)
    try {
      const parts = []
      if (baseMesh) parts.push({ name: 'Base', mesh: baseMesh })
      parts.push({ name: 'Relevo', mesh: reliefMesh })
      await export3MF(parts, fileName || 'modelo-tentak')
    } catch (e) {
      console.error('Erro ao exportar 3MF:', e)
    } finally {
      setIsExporting(false)
    }
  }

  // Abrir direto no Bambu Studio (1 clique)
  const handleOpenInBambuStudio = async () => {
    const { baseMesh, reliefMesh } = partsRef.current
    if (!reliefMesh) return
    setIsExporting(true)
    try {
      const parts = []
      if (baseMesh) parts.push({ name: 'Base', mesh: baseMesh })
      parts.push({ name: 'Relevo', mesh: reliefMesh })
      const bytes = await generate3MFBytes(parts)
      const res = await dbClient.bambuOpenInStudio(`${fileName || 'modelo-tentak'}.3mf`, bytes)
      if (!res?.ok) alert(res?.error || 'Não foi possível abrir o Bambu Studio.')
    } catch (e) {
      console.error('Erro ao abrir no Bambu Studio:', e)
    } finally {
      setIsExporting(false)
    }
  }

  // Exportar STL
  const handleExportSTL = () => {
    const { combinedGroup } = partsRef.current
    if (!combinedGroup) return
    exportSTL(combinedGroup, fileName || 'modelo-tentak')
  }

  return (
    <div className="lab-module-container">
      {/* Cabeçalho */}
      <div className="lab-module-header">
        <div>
          <div className="lab-badge">
            <i className="fa-solid fa-cube"></i> Modelador 3D &amp; Exportador 3MF
          </div>
          <h2 className="lab-module-title">Criar Arquivo SVG ➔ 3MF</h2>
          <p className="lab-module-desc">
            Transforme qualquer vetor SVG em um modelo sólido tridimensional com placa base, relevo ajustável e suporte a multi-filamento (AMS) pronto para Bambu Studio e OrcaSlicer.
          </p>
        </div>

        {/* Upload de SVG ou imagem */}
        <div className="lab-presets-bar">
          <button
            type="button"
            className="btn-lab-chip upload-chip"
            onClick={() => fileInputRef.current?.click()}
          >
            <i className="fa-solid fa-file-import"></i> Carregar Outro SVG / Imagem
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".svg,image/*"
            style={{ display: 'none' }}
            onChange={handleFileUpload}
          />
        </div>
      </div>

      <div className="lab-grid-layout">
        {/* Painel de Controles */}
        <div className="lab-controls-panel">
          <div className="lab-panel-card">
            <h3 className="lab-panel-title">
              <i className="fa-solid fa-ruler-combined"></i> Dimensões &amp; Espessuras (mm)
            </h3>

            {/* Largura Total */}
            <div className="lab-field-group">
              <div className="lab-range-header">
                <label className="lab-field-label">Largura do Desenho</label>
                <span className="lab-range-value">{targetWidthMm} mm</span>
              </div>
              <input
                type="range"
                min="20"
                max="200"
                value={targetWidthMm}
                onChange={(e) => setTargetWidthMm(Number(e.target.value))}
                className="lab-range-slider"
              />
            </div>

            {/* Altura do Relevo */}
            <div className="lab-field-group">
              <div className="lab-range-header">
                <label className="lab-field-label">Altura do Relevo (Extrusão)</label>
                <span className="lab-range-value">{reliefHeightMm.toFixed(1)} mm</span>
              </div>
              <input
                type="range"
                min="0.6"
                max="8.0"
                step="0.2"
                value={reliefHeightMm}
                onChange={(e) => setReliefHeightMm(Number(e.target.value))}
                className="lab-range-slider"
              />
              <span className="lab-help-text">Recomendado: 1.6mm a 2.4mm para alto destaque na peça.</span>
            </div>

            {/* Placa de Base */}
            <div className="lab-field-group">
              <label className="lab-switch-label">
                <input
                  type="checkbox"
                  checked={hasBasePlate}
                  onChange={(e) => setHasBasePlate(e.target.checked)}
                />
                <span className="lab-switch-slider"></span>
                <span>Incluir Placa de Base (Suporte)</span>
              </label>
            </div>

            {hasBasePlate && (
              <>
                <div className="lab-field-group">
                  <label className="lab-field-label">Formato da Base</label>
                  <div className="lab-pill-selector">
                    <button
                      className={`lab-pill-btn ${baseShape === 'rounded-rect' ? 'active' : ''}`}
                      onClick={() => setBaseShape('rounded-rect')}
                    >
                      <i className="fa-regular fa-square"></i> Retângulo
                    </button>
                    <button
                      className={`lab-pill-btn ${baseShape === 'circle' ? 'active' : ''}`}
                      onClick={() => setBaseShape('circle')}
                    >
                      <i className="fa-regular fa-circle"></i> Círculo
                    </button>
                  </div>
                </div>

                <div className="lab-field-group">
                  <div className="lab-range-header">
                    <label className="lab-field-label">Espessura da Base</label>
                    <span className="lab-range-value">{baseThicknessMm.toFixed(1)} mm</span>
                  </div>
                  <input
                    type="range"
                    min="1.0"
                    max="6.0"
                    step="0.2"
                    value={baseThicknessMm}
                    onChange={(e) => setBaseThicknessMm(Number(e.target.value))}
                    className="lab-range-slider"
                  />
                </div>

                <div className="lab-field-group">
                  <div className="lab-range-header">
                    <label className="lab-field-label">Margem da Borda (Padding)</label>
                    <span className="lab-range-value">{baseMarginMm} mm</span>
                  </div>
                  <input
                    type="range"
                    min="2"
                    max="20"
                    value={baseMarginMm}
                    onChange={(e) => setBaseMarginMm(Number(e.target.value))}
                    className="lab-range-slider"
                  />
                </div>
              </>
            )}

            {/* Chanfro / Bevel */}
            <div className="lab-field-group">
              <label className="lab-switch-label">
                <input
                  type="checkbox"
                  checked={bevelEnabled}
                  onChange={(e) => setBevelEnabled(e.target.checked)}
                />
                <span className="lab-switch-slider"></span>
                <span>Bordas Suavizadas (Chanfro / Bevel)</span>
              </label>
            </div>
          </div>

          {/* Seleção de Cores / Camadas do SVG */}
          {svgColors.length > 0 && (
            <div className="lab-panel-card">
              <h3 className="lab-panel-title">
                <i className="fa-solid fa-shapes"></i> Cores do SVG (Camadas de Relevo)
              </h3>
              <p className="lab-panel-subtext" style={{ fontSize: '0.78rem', marginBottom: '0.65rem' }}>
                Selecione as cores a extrudar em 3D. <strong>Desmarque o fundo branco</strong> para que apenas o desenho vire relevo, sem formar um bloco quadrado:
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
                        {isActive ? 'Extrusão Ativa' : 'Fundo Ignorado'}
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

          {/* Cores de Filamento (Simulação AMS) */}
          <div className="lab-panel-card">
            <h3 className="lab-panel-title">
              <i className="fa-solid fa-palette"></i> Cores de Filamento (Simulação)
            </h3>
            <div className="lab-color-pickers-row">
              {hasBasePlate && (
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
              )}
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
              <i className="fa-solid fa-download"></i> Exportar Modelo 3D
            </h3>

            <div className="lab-field-group">
              <label className="lab-field-label">Nome do Arquivo</label>
              <input
                type="text"
                value={fileName}
                onChange={(e) => setFileName(e.target.value)}
                placeholder="nome-do-arquivo"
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
                {isExporting ? 'Empacotando 3MF...' : 'Baixar Arquivo .3MF (Bambu / Orca)'}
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
                <i className="fa-solid fa-cube"></i> Baixar Arquivo .STL Universal
              </button>

              <button
                className="btn-lab-outline"
                onClick={() => {
                  if (onCalculateCost) {
                    onCalculateCost({
                      weightGrams: metrics.weightG,
                      hours: Math.max(1, Math.round((metrics.weightG / 25) * 10) / 10),
                    })
                  }
                }}
              >
                <i className="fa-solid fa-calculator"></i> Calcular Custo na Calculadora 3D
              </button>
            </div>
          </div>
        </div>

        {/* Viewport 3D */}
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
              </div>
              <div className="lab-3d-controls-hint">
                <i className="fa-solid fa-computer-mouse"></i> Gire com botão esquerdo • Zoom com scroll
              </div>
            </div>

            {/* Elemento de montagem do Three.js */}
            <div ref={mountRef} className="lab-three-canvas-container" />
          </div>

          <div className="lab-tip-box">
            <i className="fa-solid fa-circle-info"></i>
            <div>
              <strong>Formato 3MF Inteligente:</strong> Ao abrir este arquivo no Bambu Studio ou OrcaSlicer, selecione <em>"Carregar como objeto único de múltiplas partes"</em>. A Base e o Relevo serão detectados separadamente para que você pinte cada parte com uma cor diferente no AMS!
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
