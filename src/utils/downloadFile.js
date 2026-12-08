/**
 * Dispara o download de um arquivo no navegador garantindo que o nome e a extensão (.svg, .3mf, .stl)
 * sejam rigorosamente respeitados, evitando que navegadores Chromium/Edge salvem o arquivo
 * com o UUID do blob (ex: add322ec-673f-...) e sem extensão.
 * 
 * @param {string|Blob|Uint8Array} content Conteúdo do arquivo
 * @param {string} fileName Nome do arquivo para salvar (ex: 'LogoTentak.svg')
 * @param {string} mimeType Tipo MIME do arquivo
 */
export async function downloadFile(content, fileName, mimeType = 'application/octet-stream') {
  let cleanName = (fileName || 'arquivo')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    .trim()

  // Garante que o nome do arquivo tenha extensão
  const baseMime = mimeType.split(';')[0].trim()
  let defaultExt = '.bin'
  if (baseMime.includes('svg')) defaultExt = '.svg'
  else if (baseMime.includes('3mf')) defaultExt = '.3mf'
  else if (baseMime.includes('stl')) defaultExt = '.stl'

  if (!cleanName.includes('.')) {
    cleanName += defaultExt
  }

  // Se o navegador suportar a File System Access API nativa do Windows (Chrome/Edge desktop)
  // isso abre o diálogo nativo "Salvar Como" com o nome da imagem e extensão .svg garantidos
  if (typeof window !== 'undefined' && 'showSaveFilePicker' in window) {
    try {
      const ext = '.' + cleanName.split('.').pop()
      const handle = await window.showSaveFilePicker({
        suggestedName: cleanName,
        types: [{
          description: `Arquivo ${ext.toUpperCase()}`,
          accept: { [baseMime]: [ext] },
        }],
      })
      const writable = await handle.createWritable()
      await writable.write(content)
      await writable.close()
      return true
    } catch (err) {
      if (err.name === 'AbortError') {
        // Usuário cancelou a janela Salvar Como
        return false
      }
      // Se não tiver permissão ou falhar, continua para o download tradicional
    }
  }

  // Fallback padrão via Data URI (nunca gera UUID de blob)
  if (typeof content === 'string') {
    const dataUrl = `data:${baseMime};charset=utf-8,${encodeURIComponent(content)}`
    triggerAnchorDownload(dataUrl, cleanName)
    return true
  }

  // Para binários (Blob, ArrayBuffer, Uint8Array)
  const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType })

  const reader = new FileReader()
  reader.onloadend = () => {
    if (reader.result) {
      triggerAnchorDownload(reader.result, cleanName)
    } else {
      fallbackBlobDownload(blob, cleanName)
    }
  }
  reader.onerror = () => {
    fallbackBlobDownload(blob, cleanName)
  }
  reader.readAsDataURL(blob)
  return true
}

function triggerAnchorDownload(url, fileName) {
  const a = document.createElement('a')
  a.style.display = 'none'
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  setTimeout(() => {
    if (a.parentNode) {
      document.body.removeChild(a)
    }
  }, 1000)
}

function fallbackBlobDownload(blob, fileName) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.style.display = 'none'
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  setTimeout(() => {
    if (a.parentNode) {
      document.body.removeChild(a)
    }
    URL.revokeObjectURL(url)
  }, 40000)
}
