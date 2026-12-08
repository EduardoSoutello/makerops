import ImageTracer from 'imagetracerjs'

/**
 * Converte componentes RGB para formato hexadecimal (#rrggbb)
 */
export function rgbToHex(r, g, b) {
  const toHex = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toLowerCase()
}

/**
 * Extrai todas as cores únicas e contagem de formas de um código SVG
 * @param {string} svgCode Código SVG
 * @returns {Array<{ hex: string, rawFill: string, count: number, isWhite: boolean, isBlack: boolean, isLikelyBackground: boolean }>}
 */
export function extractSvgColors(svgCode) {
  if (!svgCode || typeof svgCode !== 'string') return []
  try {
    const parser = new DOMParser()
    const doc = parser.parseFromString(svgCode, 'image/svg+xml')
    const elements = doc.querySelectorAll('path, rect, circle, polygon, polyline, ellipse')
    const colorMap = new Map()

    elements.forEach((el) => {
      let fill = el.getAttribute('fill') || el.style.fill
      if (!fill || fill === 'none') return

      fill = fill.trim()
      let hex = fill.toLowerCase()
      let isWhite = false
      let isBlack = false

      if (fill.startsWith('rgb')) {
        const match = fill.match(/rgb\s*\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/i)
        if (match) {
          const r = parseInt(match[1], 10)
          const g = parseInt(match[2], 10)
          const b = parseInt(match[3], 10)
          hex = rgbToHex(r, g, b)
          isWhite = r >= 220 && g >= 220 && b >= 220
          isBlack = r <= 35 && g <= 35 && b <= 35
        }
      } else if (fill.startsWith('#')) {
        if (hex.length === 4) {
          hex = '#' + hex[1] + hex[1] + hex[2] + hex[2] + hex[3] + hex[3]
        }
        const r = parseInt(hex.slice(1, 3), 16)
        const g = parseInt(hex.slice(3, 5), 16)
        const b = parseInt(hex.slice(5, 7), 16)
        isWhite = r >= 220 && g >= 220 && b >= 220
        isBlack = r <= 35 && g <= 35 && b <= 35
      }

      if (!colorMap.has(hex)) {
        colorMap.set(hex, {
          hex,
          rawFill: fill,
          count: 0,
          isWhite,
          isBlack,
          isLikelyBackground: isWhite,
        })
      }
      colorMap.get(hex).count++
    })

    return Array.from(colorMap.values())
  } catch (e) {
    console.warn('Erro ao extrair cores do SVG:', e)
    return []
  }
}

/**
 * Processa a imagem no canvas aplicando ajustes de contraste, limiarização (threshold) e inversão
 * @param {HTMLImageElement} img Elemento de imagem carregado
 * @param {object} options Opções de processamento
 * @returns {ImageData} Dados de imagem prontos para vetorização
 */
export function preprocessImageToImageData(img, options = {}) {
  const {
    threshold = 200,
    invert = false,
    noiseReduction = 0,
    maxWidth = 800,
  } = options

  // Escalar para tamanho otimizado mantendo proporção
  let width = img.naturalWidth || img.width
  let height = img.naturalHeight || img.height

  if (width > maxWidth) {
    height = Math.round((height * maxWidth) / width)
    width = maxWidth
  }

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })

  // Desenhar fundo branco padrão para imagens com transparência (PNGs)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)
  ctx.drawImage(img, 0, 0, width, height)

  const imgData = ctx.getImageData(0, 0, width, height)
  const data = imgData.data

  // Opcional: filtro de desfoque leve para reduzir ruído
  if (noiseReduction > 0) {
    // Box blur simples
    const copy = new Uint8ClampedArray(data)
    const r = Math.min(noiseReduction, 2)
    for (let y = r; y < height - r; y++) {
      for (let x = r; x < width - r; x++) {
        let sumR = 0, sumG = 0, sumB = 0, count = 0
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            const idx = ((y + dy) * width + (x + dx)) * 4
            sumR += copy[idx]
            sumG += copy[idx + 1]
            sumB += copy[idx + 2]
            count++
          }
        }
        const pIdx = (y * width + x) * 4
        data[pIdx] = sumR / count
        data[pIdx + 1] = sumG / count
        data[pIdx + 2] = sumB / count
      }
    }
  }

  // Binarização (Threshold)
  for (let i = 0; i < data.length; i += 4) {
    // Luminância perceptiva (Rec. 709)
    const gray = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]
    let val = gray < threshold ? 0 : 255
    if (invert) {
      val = 255 - val
    }
    data[i] = val
    data[i + 1] = val
    data[i + 2] = val
    data[i + 3] = 255 // opaco
  }

  return imgData
}

/**
 * Converte ImageData ou Imagem em SVG puro otimizado para Impressão 3D e Corte
 * @param {HTMLImageElement|ImageData} input Imagem ou ImageData
 * @param {object} options Opções de vetorização
 * @returns {string} Código SVG
 */
export function imageToSvgString(input, options = {}) {
  const {
    threshold = 200,
    invert = false,
    mode = 'silhouette', // 'silhouette', 'detailed', 'posterized'
    noiseReduction = 1,
    curveSmooth = 1,
    backgroundRemoval = 'white', // 'white', 'black', 'none', 'auto'
    selectedColors = null, // array de cores hex para manter
  } = options

  let imgData = input
  if (input instanceof HTMLImageElement) {
    imgData = preprocessImageToImageData(input, { threshold, invert, noiseReduction })
  }

  let tracerOptions = {
    corsenabled: true,
    ltres: 1 * curveSmooth,
    qtres: 1 * curveSmooth,
    pathomit: 8, // omite ilhas menores que 8px para evitar ruído
    rightangleenhance: true,
    colorsampling: 0,
    numberofcolors: 2,
    mincolorratio: 0.02,
    colorquantcycles: 3,
    scale: 1,
    roundcoords: 2,
    lcpr: 0,
    qcpr: 0,
    desc: false,
    viewbox: true,
    blurradius: 0,
    blurdelta: 10,
  }

  if (mode === 'posterized') {
    tracerOptions.colorsampling = 2
    tracerOptions.numberofcolors = 4
    tracerOptions.colorquantcycles = 5
  } else if (mode === 'detailed') {
    tracerOptions.ltres = 0.5
    tracerOptions.qtres = 0.5
    tracerOptions.pathomit = 2
  }

  // Gera dados brutos de traçado para inspecionar e filtrar camadas de cores
  const tracedata = ImageTracer.imagedataToTracedata(imgData, tracerOptions)
  const checkOptions = ImageTracer.checkoptions(tracerOptions)

  // Filtragem de camadas de fundo
  if (backgroundRemoval !== 'none' || (selectedColors && selectedColors.length > 0)) {
    const keepIndices = []

    tracedata.palette.forEach((color, idx) => {
      const hex = rgbToHex(color.r, color.g, color.b)
      const isWhite = color.r >= 215 && color.g >= 215 && color.b >= 215
      const isBlack = color.r <= 40 && color.g <= 40 && color.b <= 40

      let keep = true

      if (selectedColors && selectedColors.length > 0) {
        keep = selectedColors.some((sel) => sel.toLowerCase() === hex.toLowerCase())
      } else if (backgroundRemoval === 'white') {
        keep = !isWhite
      } else if (backgroundRemoval === 'black') {
        keep = !isBlack
      } else if (backgroundRemoval === 'auto') {
        keep = invert ? !isBlack : !isWhite
      }

      if (keep) {
        keepIndices.push(idx)
      }
    })

    // Se pelo menos uma camada sobrou, gera o SVG filtrado
    if (keepIndices.length > 0 && keepIndices.length < tracedata.palette.length) {
      const filteredTracedata = {
        ...tracedata,
        palette: keepIndices.map((i) => tracedata.palette[i]),
        layers: keepIndices.map((i) => tracedata.layers[i]),
      }
      return ImageTracer.getsvgstring(filteredTracedata, checkOptions)
    }
  }

  return ImageTracer.getsvgstring(tracedata, checkOptions)
}

/**
 * Carrega uma URL de imagem ou DataURL em um objeto HTMLImageElement
 * @param {string} src URL ou base64
 * @returns {Promise<HTMLImageElement>}
 */
export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'Anonymous'
    img.onload = () => resolve(img)
    img.onerror = (err) => reject(new Error('Erro ao carregar imagem: ' + err))
    img.src = src
  })
}
