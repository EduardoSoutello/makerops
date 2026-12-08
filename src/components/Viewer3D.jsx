import React, { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'

export default function Viewer3D({ model, dimensions, volumeCm3, fileName, onClose }) {
  const mountRef = useRef(null)
  const sceneRef = useRef(null)
  const rendererRef = useRef(null)
  const controlsRef = useRef(null)
  const animFrameIdRef = useRef(null)
  const modelGroupRef = useRef(null)
  const initialCamPosRef = useRef(new THREE.Vector3())

  const [autoRotate, setAutoRotate] = useState(true)
  const [wireframe, setWireframe] = useState(false)
  const [isExpanded, setIsExpanded] = useState(false)

  useEffect(() => {
    if (!mountRef.current || !model) return

    const container = mountRef.current
    const width = container.clientWidth || 600
    const height = container.clientHeight || 380

    // 1. Scene
    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x07070b)
    sceneRef.current = scene

    // 2. Camera
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 2000)
    camera.position.set(150, 150, 200)

    // 3. Renderer
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    renderer.setSize(width, height)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.2
    container.innerHTML = ''
    container.appendChild(renderer.domElement)
    rendererRef.current = renderer

    // 4. OrbitControls
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.05
    controls.maxPolarAngle = Math.PI / 2 + 0.1 // Não deixar passar muito por baixo da mesa
    controls.minDistance = 10
    controls.maxDistance = 1000
    controlsRef.current = controls

    // 5. Iluminação Cyberpunk
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.8)
    scene.add(ambientLight)

    const cyanLight = new THREE.DirectionalLight(0x00f0ff, 2.5)
    cyanLight.position.set(150, 250, 150)
    scene.add(cyanLight)

    const purpleLight = new THREE.DirectionalLight(0xd500f9, 2.0)
    purpleLight.position.set(-150, 100, -150)
    scene.add(purpleLight)

    const topLight = new THREE.DirectionalLight(0xffffff, 1.2)
    topLight.position.set(0, 300, 0)
    scene.add(topLight)

    // 6. Mesa de Impressão (Build Plate Grid)
    const gridSize = 250 // 250x250 mm (tamanho padrão Bambu/Prusa)
    const gridDivisions = 25
    const gridHelper = new THREE.GridHelper(gridSize, gridDivisions, 0x00f0ff, 0x1f1f2e)
    gridHelper.position.y = 0
    scene.add(gridHelper)

    // Borda da Mesa
    const plateGeo = new THREE.BoxGeometry(gridSize, 2, gridSize)
    const plateMat = new THREE.MeshStandardMaterial({
      color: 0x0e0e16,
      roughness: 0.8,
      metalness: 0.2
    })
    const plate = new THREE.Mesh(plateGeo, plateMat)
    plate.position.y = -1
    scene.add(plate)

    // 7. Preparar e Posicionar o Modelo 3D
    const modelClone = model.clone()
    modelGroupRef.current = modelClone

    // Aplicar material estilizado nos meshes se não tiverem cores
    modelClone.traverse((child) => {
      if (child.isMesh) {
        child.castShadow = true
        child.receiveShadow = true

        // Se o mesh já tem cor própria (ex: multi-cor), mantém a cor; caso contrário, aplica ciano metálico
        if (!child.material || child.material.color.getHex() === 0xffffff) {
          child.material = new THREE.MeshStandardMaterial({
            color: 0x00f0ff,
            roughness: 0.3,
            metalness: 0.4,
            wireframe: false
          })
        }
      }
    })

    // Calcular Bounding Box e centralizar na mesa
    const box = new THREE.Box3().setFromObject(modelClone)
    const center = new THREE.Vector3()
    box.getCenter(center)
    const size = new THREE.Vector3()
    box.getSize(size)

    // Centraliza em X e Z, apoia em Y = 0 (mesa)
    modelClone.position.x = -center.x
    modelClone.position.z = -center.z
    modelClone.position.y = -box.min.y // Base do modelo na mesa (Y=0)

    const sceneGroup = new THREE.Group()
    sceneGroup.add(modelClone)
    scene.add(sceneGroup)

    // Ajustar Câmera para enquadrar o objeto
    const maxDim = Math.max(size.x, size.y, size.z, 20)
    const fov = camera.fov * (Math.PI / 180)
    let cameraDistance = Math.abs(maxDim / Math.sin(fov / 2)) * 0.9
    cameraDistance = Math.max(cameraDistance, 60)

    camera.position.set(cameraDistance * 0.7, cameraDistance * 0.6, cameraDistance * 0.9)
    camera.lookAt(0, size.y / 2, 0)
    controls.target.set(0, size.y / 2, 0)
    controls.update()
    initialCamPosRef.current.copy(camera.position)

    // 8. Loop de Animação
    const animate = () => {
      animFrameIdRef.current = requestAnimationFrame(animate)

      if (autoRotate && modelClone) {
        modelClone.rotation.y += 0.008
      }

      controls.update()
      renderer.render(scene, camera)
    }
    animate()

    // 9. Resize Observer
    const handleResize = () => {
      if (!mountRef.current || !renderer || !camera) return
      const w = mountRef.current.clientWidth || 600
      const h = mountRef.current.clientHeight || 380
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      renderer.setSize(w, h)
    }

    const resizeObserver = new ResizeObserver(handleResize)
    resizeObserver.observe(container)

    // Cleanup ao desmontar
    return () => {
      cancelAnimationFrame(animFrameIdRef.current)
      resizeObserver.disconnect()
      controls.dispose()
      renderer.dispose()
      if (container) container.innerHTML = ''
    }
  }, [model])

  // Alternar Wireframe
  useEffect(() => {
    if (!modelGroupRef.current) return
    modelGroupRef.current.traverse((child) => {
      if (child.isMesh && child.material) {
        if (Array.isArray(child.material)) {
          child.material.forEach(m => m.wireframe = wireframe)
        } else {
          child.material.wireframe = wireframe
        }
      }
    })
  }, [wireframe])

  // Resetar Câmera
  const handleResetCamera = () => {
    if (!controlsRef.current || !initialCamPosRef.current) return
    controlsRef.current.object.position.copy(initialCamPosRef.current)
    controlsRef.current.target.set(0, (dimensions?.y || 20) / 2, 0)
    controlsRef.current.update()
    if (modelGroupRef.current) {
      modelGroupRef.current.rotation.y = 0
    }
  }

  return (
    <div className={`viewer-3d-card fade-in-up ${isExpanded ? 'expanded' : ''}`}>
      
      {/* Header do Visualizador */}
      <div className="viewer-3d-header">
        <div className="viewer-3d-header-left">
          <div className="viewer-3d-icon">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"></path>
              <polyline points="3.27 6.96 12 12.01 20.73 6.96"></polyline>
              <line x1="12" y1="22.08" x2="12" y2="12"></line>
            </svg>
          </div>
          <div>
            <h4 className="viewer-3d-title">Visualizador 3D Interativo</h4>
            <p className="viewer-3d-subtitle">
              {fileName || 'Modelo 3MF'} • Mesa virtual de 250×250 mm
            </p>
          </div>
        </div>

        {/* Badges de Medidas */}
        <div className="viewer-3d-badges">
          {dimensions && (
            <span className="viewer-badge-dim" title="Dimensões (Largura × Altura × Profundidade)">
              📏 {Math.round(dimensions.x)} × {Math.round(dimensions.y)} × {Math.round(dimensions.z)} mm
            </span>
          )}
          {volumeCm3 !== undefined && volumeCm3 > 0 && (
            <span className="viewer-badge-vol" title="Volume Sólido Calculado">
              📦 {volumeCm3.toFixed(1)} cm³
            </span>
          )}
        </div>

        {/* Ações / Controles */}
        <div className="viewer-3d-header-actions">
          <button
            type="button"
            className={`viewer-action-btn ${autoRotate ? 'active' : ''}`}
            onClick={() => setAutoRotate(v => !v)}
            title={autoRotate ? 'Pausar Rotação Automática' : 'Ativar Rotação Automática'}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"/>
            </svg>
            <span>{autoRotate ? 'Girando' : 'Girar'}</span>
          </button>

          <button
            type="button"
            className={`viewer-action-btn ${wireframe ? 'active' : ''}`}
            onClick={() => setWireframe(v => !v)}
            title="Alternar Modo Wireframe"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <polygon points="12 2 2 7 12 12 22 7 12 2"/>
              <polyline points="2 17 12 22 22 17"/>
              <polyline points="2 12 12 17 22 12"/>
            </svg>
            <span>Wireframe</span>
          </button>

          <button
            type="button"
            className="viewer-action-btn"
            onClick={handleResetCamera}
            title="Resetar Posição da Câmera"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/>
              <path d="M3 3v5h5"/>
            </svg>
            <span>Resetar</span>
          </button>

          <button
            type="button"
            className="viewer-action-btn"
            onClick={() => setIsExpanded(v => !v)}
            title={isExpanded ? 'Reduzir Tamanho' : 'Expandir Visualizador'}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              {isExpanded ? (
                <>
                  <polyline points="4 14 10 14 10 20"></polyline>
                  <polyline points="20 10 14 10 14 4"></polyline>
                  <line x1="14" y1="10" x2="21" y2="3"></line>
                  <line x1="3" y1="21" x2="10" y2="14"></line>
                </>
              ) : (
                <>
                  <polyline points="15 3 21 3 21 9"></polyline>
                  <polyline points="9 21 3 21 3 15"></polyline>
                  <line x1="21" y1="3" x2="14" y2="10"></line>
                  <line x1="3" y1="21" x2="10" y2="14"></line>
                </>
              )}
            </svg>
          </button>

          {onClose && (
            <button
              type="button"
              className="viewer-close-btn"
              onClick={onClose}
              title="Fechar Visualizador 3D"
            >
              ×
            </button>
          )}
        </div>
      </div>

      {/* Canvas do Three.js */}
      <div className="viewer-3d-canvas-wrapper" ref={mountRef}></div>

      {/* Rodapé de Dicas de Interação */}
      <div className="viewer-3d-hints-bar">
        <span>🖱️ <strong>Botão Esquerdo:</strong> Girar Modelo</span>
        <span>🔍 <strong>Scroll:</strong> Zoom</span>
        <span>✋ <strong>Botão Direito:</strong> Mover Câmera</span>
      </div>

    </div>
  )
}
