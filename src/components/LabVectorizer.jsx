import React, { useState, useEffect, useRef } from 'react'
import { preprocessImageToImageData, imageToSvgString, loadImage, extractSvgColors } from '../utils/vectorizer'
import { downloadFile } from '../utils/downloadFile'

// Presets rápidos para teste imediato
const SAMPLE_PRESETS = [
  { id: 'tentak', label: 'Logo Tentak', src: './assets/LogoTentak.png' },
  { id: 'impressao', label: 'Ícone 3D', src: './assets/impressao3d_banner.png' },
]

export default function LabVectorizer({ onSendTo3mf, onSendToKeychain, initialSvg }) {
  const [imageSrc, setImageSrc] = useState(SAMPLE_PRESETS[0].src)
  const [imageName, setImageName] = useState('LogoTentak')
  const [threshold, setThreshold] = useState(200)
  const [invert, setInvert] = useState(false)
  const [mode, setMode] = useState('silhouette') // silhouette, detailed, posterized
  const [noiseReduction, setNoiseReduction] = useState(1)
  const [curveSmooth, setCurveSmooth] = useState(1)
  const [bgRemoval, setBgRemoval] = useState('white') // 'white', 'black', 'none'
  const [detectedColors, setDetectedColors] = useState([])
  const [selectedColors, setSelectedColors] = useState([])
  const [previewMode, setPreviewMode] = useState('cyan') // 'cyan', 'white', 'original'
  const [svgOutput, setSvgOutput] = useState('')
  const [isProcessing, setIsProcessing] = useState(false)
  const [copied, setCopied] = useState(false)
  const [downloaded, setDownloaded] = useState(false)

  const canvasRef = useRef(null)
  const fileInputRef = useRef(null)

  // Processa a imagem sempre que as configurações mudarem
  useEffect(() => {
    let isCurrent = true
    if (!imageSrc) return

    setIsProcessing(true)
    loadImage(imageSrc)
      .then(img => {
        if (!isCurrent) return

        // 1. Atualiza visualização no canvas do pré-processamento
        const canvas = canvasRef.current
        if (canvas) {
          const maxWidth = 500
          let w = img.naturalWidth || img.width
          let h = img.naturalHeight || img.height
          if (w > maxWidth) {
            h = Math.round((h * maxWidth) / w)
            w = maxWidth
          }
          canvas.width = w
          canvas.height = h
          const ctx = canvas.getContext('2d')
          const imgData = preprocessImageToImageData(img, {
            threshold,
            invert,
            noiseReduction,
            maxWidth: 500,
          })
          ctx.putImageData(imgData, 0, 0)
        }

        // 2. Extrai paleta de todas as cores para permitir seleção ao usuário
        const fullSvg = imageToSvgString(img, {
          threshold,
          invert,
          mode,
          noiseReduction,
          curveSmooth,
          backgroundRemoval: 'none',
        })
        const allColors = extractSvgColors(fullSvg)
        if (isCurrent) {
          setDetectedColors(allColors)
        }

        // 3. Gera SVG final com filtragem de fundo ou cores específicas
        const svg = imageToSvgString(img, {
          threshold,
          invert,
          mode,
          noiseReduction,
          curveSmooth,
          backgroundRemoval: bgRemoval,
          selectedColors: selectedColors.length > 0 ? selectedColors : null,
        })

        if (isCurrent) {
          setSvgOutput(svg)
          setIsProcessing(false)
        }
      })
      .catch(err => {
        console.error('Erro na vetorização:', err)
        if (isCurrent) setIsProcessing(false)
      })

    return () => {
      isCurrent = false
    }
  }, [imageSrc, threshold, invert, mode, noiseReduction, curveSmooth, bgRemoval, selectedColors])

  const handleToggleColor = (hex) => {
    const currentActive = selectedColors.length > 0
      ? [...selectedColors]
      : detectedColors
          .filter(c => bgRemoval === 'white' ? !c.isWhite : bgRemoval === 'black' ? !c.isBlack : true)
          .map(c => c.hex)

    if (currentActive.includes(hex)) {
      if (currentActive.length > 1) {
        setSelectedColors(currentActive.filter(h => h !== hex))
      }
    } else {
      setSelectedColors([...currentActive, hex])
    }
  }

  const handleResetBgRemoval = (mode) => {
    setBgRemoval(mode)
    setSelectedColors([])
  }

  const [isDragging, setIsDragging] = useState(false)

  // Upload de arquivo selecionado
  const handleFileUpload = (e) => {
    const file = e.target.files?.[0]
    if (!file) return

    // Extrai o nome da imagem upada sem a extensão antiga (.png, .jpg, etc)
    const name = file.name.replace(/\.[^/.]+$/, '').trim()
    setImageName(name)

    const reader = new FileReader()
    reader.onload = (event) => {
      setImageSrc(event.target.result)
    }
    reader.readAsDataURL(file)
  }

  // Upload de arquivo via Drag & Drop
  const handleDropFile = (e) => {
    e.preventDefault()
    setIsDragging(false)
    const file = e.dataTransfer?.files?.[0]
    if (!file) return

    const name = file.name.replace(/\.[^/.]+$/, '').trim()
    setImageName(name)

    const reader = new FileReader()
    reader.onload = (event) => {
      setImageSrc(event.target.result)
    }
    reader.readAsDataURL(file)
  }

  // Baixar SVG com o nome da imagem que foi upada + .svg no final
  const handleDownloadSvg = () => {
    if (!svgOutput) return
    let finalSvg = svgOutput.trim()
    if (!finalSvg.startsWith('<?xml')) {
      finalSvg = '<?xml version="1.0" encoding="UTF-8"?>\n' + finalSvg
    }

    // Pega o nome da imagem original e garante que tenha a extensão .svg
    let baseName = (imageName || 'vetor-tentak').trim()
    baseName = baseName.replace(/\.(svg|sgv|png|jpe?g|webp|bmp|gif)$/i, '')
    const finalFileName = `${baseName}.svg`

    downloadFile(finalSvg, finalFileName, 'image/svg+xml')
    setDownloaded(true)
    setTimeout(() => setDownloaded(false), 2500)
  }

  // Copiar código SVG
  const handleCopySvg = () => {
    if (!svgOutput) return
    navigator.clipboard.writeText(svgOutput)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  // Abrir SVG em nova aba para visualização direta e inspeção
  const handleOpenInNewTab = () => {
    if (!svgOutput) return
    let finalSvg = svgOutput.trim()
    if (!finalSvg.startsWith('<?xml')) {
      finalSvg = '<?xml version="1.0" encoding="UTF-8"?>\n' + finalSvg
    }
    const blob = new Blob([finalSvg], { type: 'image/svg+xml;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    window.open(url, '_blank')
  }

  return (
    <div className="lab-module-container">
      {/* Cabeçalho do módulo */}
      <div className="lab-module-header">
        <div>
          <div className="lab-badge">
            <i className="fa-solid fa-wand-magic-sparkles"></i> Vetorizador Instantâneo
          </div>
          <h2 className="lab-module-title">Converter Imagem para SVG</h2>
          <p className="lab-module-desc">
            Transforme logotipos, desenhos e fotos em vetores nítidos e escaláveis, otimizados para extrusão 3D, corte laser e impressão de chaveiros.
          </p>
        </div>

        {/* Presets rápidos */}
        <div className="lab-presets-bar">
          <span className="lab-preset-label">Exemplos rápidos:</span>
          {SAMPLE_PRESETS.map(p => (
            <button
              key={p.id}
              className={`btn-lab-chip ${imageSrc === p.src ? 'active' : ''}`}
              onClick={() => {
                setImageSrc(p.src)
                setImageName(p.id)
              }}
            >
              {p.label}
            </button>
          ))}
          <button
            className="btn-lab-chip upload-chip"
            onClick={() => fileInputRef.current?.click()}
          >
            <i className="fa-solid fa-cloud-arrow-up"></i> Carregar Minha Imagem
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            onChange={handleFileUpload}
          />
        </div>
      </div>

      {/* Grid Principal: Controles à esquerda, Visualização à direita */}
      <div className="lab-grid-layout">
        {/* Painel de Controles */}
        <div className="lab-controls-panel">
          <div className="lab-panel-card">
            <h3 className="lab-panel-title">
              <i className="fa-solid fa-sliders"></i> Ajustes de Vetorização
            </h3>

            {/* Modo de traçado */}
            <div className="lab-field-group">
              <label className="lab-field-label">Modo de Vetorização</label>
              <div className="lab-pill-selector">
                <button
                  className={`lab-pill-btn ${mode === 'silhouette' ? 'active' : ''}`}
                  onClick={() => setMode('silhouette')}
                >
                  <i className="fa-solid fa-shapes"></i> Silhueta Sólida (3D)
                </button>
                <button
                  className={`lab-pill-btn ${mode === 'detailed' ? 'active' : ''}`}
                  onClick={() => setMode('detailed')}
                >
                  <i className="fa-solid fa-bezier-curve"></i> Alta Precisão
                </button>
                <button
                  className={`lab-pill-btn ${mode === 'posterized' ? 'active' : ''}`}
                  onClick={() => setMode('posterized')}
                >
                  <i className="fa-solid fa-layer-group"></i> Camadas Multi-Cor
                </button>
              </div>
            </div>

            {/* Threshold (Limiar de Preto e Branco) */}
            <div className="lab-field-group">
              <div className="lab-range-header">
                <label className="lab-field-label">Contraste / Limiar (Threshold)</label>
                <span className="lab-range-value">{threshold}</span>
              </div>
              <input
                type="range"
                min="10"
                max="245"
                value={threshold}
                onChange={(e) => setThreshold(Number(e.target.value))}
                className="lab-range-slider"
              />
              <span className="lab-help-text">Ajuste para deixar o desenho mais fino ou mais encorpado.</span>
            </div>

            {/* Inverter Cores */}
            <div className="lab-field-group">
              <label className="lab-switch-label">
                <input
                  type="checkbox"
                  checked={invert}
                  onChange={(e) => setInvert(e.target.checked)}
                />
                <span className="lab-switch-slider"></span>
                <span>Inverter Cores (Preto ⇄ Branco)</span>
              </label>
              <span className="lab-help-text">Útil se o seu logotipo tiver traços brancos em fundo escuro.</span>
            </div>

            {/* Suavização de Curvas */}
            <div className="lab-field-group">
              <div className="lab-range-header">
                <label className="lab-field-label">Suavização de Curvas</label>
                <span className="lab-range-value">{curveSmooth}x</span>
              </div>
              <input
                type="range"
                min="1"
                max="5"
                step="1"
                value={curveSmooth}
                onChange={(e) => setCurveSmooth(Number(e.target.value))}
                className="lab-range-slider"
              />
              <span className="lab-help-text">Suaviza cantos pontiagudos para uma impressão 3D mais limpa.</span>
            </div>

            {/* Filtro de Ruído */}
            <div className="lab-field-group">
              <div className="lab-range-header">
                <label className="lab-field-label">Filtro de Ruído (Despeckle)</label>
                <span className="lab-range-value">{noiseReduction === 0 ? 'Desativado' : `${noiseReduction}px`}</span>
              </div>
              <input
                type="range"
                min="0"
                max="3"
                step="1"
                value={noiseReduction}
                onChange={(e) => setNoiseReduction(Number(e.target.value))}
                className="lab-range-slider"
              />
              <span className="lab-help-text">Remove pontinhos e artefatos indesejados da imagem.</span>
            </div>
          </div>

          {/* Card de Fundo & Cores para 3D */}
          <div className="lab-panel-card">
            <h3 className="lab-panel-title">
              <i className="fa-solid fa-layer-group"></i> Fundo &amp; Cores para 3D
            </h3>

            <div className="lab-field-group">
              <label className="lab-field-label">Fundo da Imagem (Extrusão)</label>
              <div className="lab-pill-selector">
                <button
                  type="button"
                  className={`lab-pill-btn ${bgRemoval === 'white' && selectedColors.length === 0 ? 'active' : ''}`}
                  onClick={() => handleResetBgRemoval('white')}
                  title="Remove o fundo branco para extrudar apenas o desenho"
                >
                  <i className="fa-solid fa-wand-magic-sparkles"></i> Sem Fundo Branco
                </button>
                <button
                  type="button"
                  className={`lab-pill-btn ${bgRemoval === 'black' && selectedColors.length === 0 ? 'active' : ''}`}
                  onClick={() => handleResetBgRemoval('black')}
                  title="Remove o fundo preto"
                >
                  <i className="fa-solid fa-moon"></i> Sem Fundo Preto
                </button>
                <button
                  type="button"
                  className={`lab-pill-btn ${bgRemoval === 'none' && selectedColors.length === 0 ? 'active' : ''}`}
                  onClick={() => handleResetBgRemoval('none')}
                  title="Mantém todas as cores e o retângulo completo"
                >
                  <i className="fa-regular fa-square"></i> Manter Quadrado
                </button>
              </div>
              <span className="lab-help-text">
                {bgRemoval === 'white' && selectedColors.length === 0
                  ? 'Fundo branco removido: perfeito para 3D! O chaveiro não virará um bloco quadrado.'
                  : bgRemoval === 'black' && selectedColors.length === 0
                  ? 'Fundo preto removido: para logotipos claros em fundo escuro.'
                  : 'Fundo mantido: o quadrado completo da imagem será extrudado no 3D.'}
              </span>
            </div>

            {/* Cores detectadas com seleção interativa */}
            {detectedColors.length > 0 && (
              <div className="lab-field-group">
                <div className="lab-range-header">
                  <label className="lab-field-label">Cores Detectadas na Imagem</label>
                  <span className="lab-range-value">{detectedColors.length} cores</span>
                </div>
                <div className="lab-color-layer-list">
                  {detectedColors.map((col) => {
                    const isEffectivelyActive = selectedColors.length > 0
                      ? selectedColors.includes(col.hex)
                      : bgRemoval === 'white'
                      ? !col.isWhite
                      : bgRemoval === 'black'
                      ? !col.isBlack
                      : true

                    return (
                      <div
                        key={col.hex}
                        className={`lab-color-layer-item ${isEffectivelyActive ? 'active' : ''}`}
                        onClick={() => handleToggleColor(col.hex)}
                      >
                        <div className="lab-color-layer-left">
                          <input
                            type="checkbox"
                            checked={isEffectivelyActive}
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
                        <span className={`lab-badge-bg-tag ${isEffectivelyActive ? 'fg' : 'bg'}`}>
                          {isEffectivelyActive ? 'Ativo no 3D' : 'Fundo Ignorado'}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Card de Ações Rápidas */}
          <div className="lab-panel-card action-card">
            <h3 className="lab-panel-title">
              <i className="fa-solid fa-paper-plane"></i> Avançar com o Vetor
            </h3>
            <p className="lab-panel-subtext">
              Envie o SVG gerado diretamente para a ferramenta de modelagem 3D ou criador de chaveiro:
            </p>

            <div className="lab-action-buttons-stack">
              {/* Nome do arquivo para download com .svg */}
              <div className="lab-field-group" style={{ marginBottom: '0.85rem' }}>
                <label className="lab-field-label">Nome do Arquivo para Baixar</label>
                <div className="lab-filename-input-group">
                  <input
                    type="text"
                    value={imageName}
                    onChange={(e) => setImageName(e.target.value)}
                    placeholder="nome-da-imagem"
                    className="lab-text-input"
                  />
                  <span className="lab-filename-badge">.svg</span>
                </div>
                <span className="lab-help-text">
                  Salvará como: <strong style={{ color: '#00f0ff' }}>{(imageName || 'vetor-tentak').replace(/\.(svg|sgv|png|jpe?g|webp|bmp|gif)$/i, '')}.svg</strong>
                </span>
              </div>

              <button
                className="btn-lab-primary"
                onClick={() => onSendTo3mf && onSendTo3mf(svgOutput, imageName)}
                disabled={!svgOutput || isProcessing}
              >
                <i className="fa-solid fa-cube"></i> Criar Arquivo 3MF &amp; Extrusão
              </button>

              <button
                className="btn-lab-secondary"
                onClick={() => onSendToKeychain && onSendToKeychain(svgOutput, imageName)}
                disabled={!svgOutput || isProcessing}
              >
                <i className="fa-solid fa-key"></i> Criar Chaveiro Personalizado
              </button>

              <div className="lab-btn-row">
                <button
                  className="btn-lab-outline"
                  onClick={handleDownloadSvg}
                  disabled={!svgOutput || isProcessing}
                >
                  <i className={`fa-solid ${downloaded ? 'fa-check text-green' : 'fa-download'}`}></i>{' '}
                  {downloaded ? 'Baixado!' : 'Baixar SVG (.svg)'}
                </button>
                <button
                  className="btn-lab-outline"
                  onClick={handleOpenInNewTab}
                  disabled={!svgOutput || isProcessing}
                  title="Abrir vetor SVG em tela cheia no navegador"
                >
                  <i className="fa-solid fa-arrow-up-right-from-square"></i> Abrir SVG
                </button>
                <button
                  className="btn-lab-outline"
                  onClick={handleCopySvg}
                  disabled={!svgOutput || isProcessing}
                  title="Copiar código SVG para a área de transferência"
                >
                  <i className={`fa-solid ${copied ? 'fa-check text-green' : 'fa-copy'}`}></i>{' '}
                  {copied ? 'Copiado!' : 'Copiar'}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Painel de Visualização Dividida */}
        <div className="lab-preview-panel">
          <div className="lab-preview-split">
            {/* Imagem Original Binarizada */}
            <div className="lab-preview-box">
              <div className="lab-preview-box-header">
                <span>
                  <i className="fa-solid fa-image"></i> Imagem Processada
                </span>
                <span className="lab-tag-muted">Arraste uma imagem aqui</span>
              </div>
              <div
                className={`lab-canvas-wrapper ${isDragging ? 'dragging' : ''}`}
                onDragOver={(e) => { e.preventDefault(); setIsDragging(true) }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDropFile}
              >
                <canvas ref={canvasRef} className="lab-preview-canvas" />
              </div>
            </div>

            {/* Vetor SVG Gerado */}
            <div className="lab-preview-box svg-box">
              <div className="lab-preview-box-header">
                <div style={{ display: 'flex', alignItems: 'center' }}>
                  <span>
                    <i className="fa-solid fa-vector-square"></i> Vetor SVG Resultante
                  </span>
                  <div className="lab-preview-color-selector">
                    <button
                      type="button"
                      className={`btn-preview-color ${previewMode === 'cyan' ? 'active' : ''}`}
                      onClick={() => setPreviewMode('cyan')}
                      title="Destacar traços escuros em Ciano Tentak"
                    >
                      Ciano
                    </button>
                    <button
                      type="button"
                      className={`btn-preview-color ${previewMode === 'white' ? 'active' : ''}`}
                      onClick={() => setPreviewMode('white')}
                      title="Destacar traços escuros em Branco"
                    >
                      Branco
                    </button>
                    <button
                      type="button"
                      className={`btn-preview-color ${previewMode === 'original' ? 'active' : ''}`}
                      onClick={() => setPreviewMode('original')}
                      title="Cores originais da imagem"
                    >
                      Original
                    </button>
                  </div>
                </div>
                <span className="lab-tag-cyan">
                  {bgRemoval !== 'none' || selectedColors.length > 0 ? 'Vetor Transparente (Sem Fundo)' : 'Vetor Puro (Escalável)'}
                </span>
              </div>

              <div className={`lab-svg-wrapper ${bgRemoval !== 'none' || selectedColors.length > 0 ? 'lab-svg-checkerboard' : ''}`}>
                {isProcessing ? (
                  <div className="lab-loading-overlay">
                    <div className="lab-spinner"></div>
                    <p>Vetorizando traçado em tempo real...</p>
                  </div>
                ) : svgOutput ? (
                  <div className={`lab-rendered-svg preview-${previewMode}`}>
                    <img
                      src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(
                        previewMode === 'cyan'
                          ? svgOutput.replace(/fill="(rgb\(0,0,0\)|#000000|#000)"/gi, 'fill="#00f0ff"')
                          : previewMode === 'white'
                            ? svgOutput.replace(/fill="(rgb\(0,0,0\)|#000000|#000)"/gi, 'fill="#f8fafc"')
                            : svgOutput
                      )}`}
                      alt="Prévia do vetor SVG"
                    />
                  </div>
                ) : (
                  <div className="lab-empty-preview">
                    <i className="fa-solid fa-arrow-up-from-bracket"></i>
                    <p>Carregue uma imagem para gerar o vetor SVG</p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Dica de Especialista 3D */}
          <div className="lab-tip-box">
            <i className="fa-solid fa-lightbulb"></i>
            <div>
              <strong>Dica de Impressão 3D:</strong> Linhas conectadas e formas sólidas com alto contraste geram as melhores extrusões 3D. Evite traços muito finos (&lt; 0.8mm) para garantir que o bico da sua impressora consiga imprimir perfeitamente.
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
