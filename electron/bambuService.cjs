const fs = require('fs')
const path = require('path')
const { spawn } = require('child_process')
const mqtt = require('mqtt')

const DEFAULT_BAMBU_PATHS = [
  'C:\\Program Files\\Bambu Studio\\bambu-studio.exe',
  'C:\\Program Files (x86)\\Bambu Studio\\bambu-studio.exe'
]

class BambuService {
  constructor(dataDir) {
    this.dataDir = dataDir
    this.watcher = null
    this.watchedFolder = ''
    this.debounceMap = new Map()

    this.mqttClient = null
    this.lastState = null
    this.printStartTrays = null
    this.printerStatus = {
      connected: false,
      connecting: false,
      error: null,
      printerName: '',
      gcodeState: 'OFFLINE',
      progress: 0,
      remainingMinutes: 0,
      layerNum: 0,
      totalLayers: 0,
      nozzleTemp: 0,
      nozzleTarget: 0,
      bedTemp: 0,
      bedTarget: 0,
      jobName: '',
      amsTrays: [],
      updatedAt: null
    }
  }

  _isPathInsideFolder(filePath, folderPath) {
    if (!filePath || !folderPath) return false
    const resolvedFile = path.resolve(String(filePath))
    const resolvedFolder = path.resolve(String(folderPath))
    const a = process.platform === 'win32' ? resolvedFile.toLowerCase() : resolvedFile
    const b = process.platform === 'win32' ? resolvedFolder.toLowerCase() : resolvedFolder
    const prefix = b.endsWith(path.sep) ? b : b + path.sep
    return a.startsWith(prefix)
  }

  _hasAllowed3DExtension(filePath) {
    const ext = path.extname(String(filePath || '')).toLowerCase()
    return ext === '.3mf' || ext === '.gcode'
  }

  detectBambuStudioExe(preferredPath = '') {
    if (preferredPath && fs.existsSync(preferredPath)) return preferredPath
    for (const candidate of DEFAULT_BAMBU_PATHS) {
      if (fs.existsSync(candidate)) return candidate
    }
    return ''
  }

  openInBambuStudio(fileName, bytes, preferredExePath = '') {
    const exePath = this.detectBambuStudioExe(preferredExePath)
    if (!exePath) {
      return {
        ok: false,
        error: 'Executável do Bambu Studio não encontrado. Configure o caminho na aba Bambu Studio.'
      }
    }

    const exportsDir = path.join(this.dataDir, 'exports')
    if (!fs.existsSync(exportsDir)) {
      fs.mkdirSync(exportsDir, { recursive: true })
    }

    const safeName = path.basename(String(fileName || 'modelo-makerops.3mf')).replace(/[<>:"/\\|?*]+/g, '_')
    const finalName = safeName.toLowerCase().endsWith('.3mf') ? safeName : `${safeName}.3mf`
    const targetPath = path.join(exportsDir, finalName)

    const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes)
    fs.writeFileSync(targetPath, buf)

    const child = spawn(exePath, [targetPath], {
      detached: true,
      stdio: 'ignore'
    })
    child.unref()

    return { ok: true, filePath: targetPath, exePath }
  }

  openExistingFileInStudio(filePath, preferredExePath = '', allowedFolders = []) {
    const exePath = this.detectBambuStudioExe(preferredExePath)
    if (!exePath) {
      return { ok: false, error: 'Executável do Bambu Studio não encontrado.' }
    }
    if (!filePath || !this._hasAllowed3DExtension(filePath)) {
      return { ok: false, error: 'Tipo de arquivo não permitido. Apenas .3mf e .gcode são aceitos.' }
    }
    const folders = (Array.isArray(allowedFolders) ? allowedFolders : [allowedFolders]).filter(Boolean)
    if (folders.length === 0 || !folders.some((dir) => this._isPathInsideFolder(filePath, dir))) {
      return { ok: false, error: 'Acesso negado: o arquivo precisa estar dentro da pasta monitorada ou de exportação.' }
    }
    const resolved = path.resolve(filePath)
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
      return { ok: false, error: 'Arquivo não encontrado no disco.' }
    }
    const child = spawn(exePath, [resolved], { detached: true, stdio: 'ignore' })
    child.unref()
    return { ok: true, filePath: resolved, exePath }
  }

  // ==================== PASTA MONITORADA ====================
  stopWatchFolder() {
    if (this.watcher) {
      try {
        this.watcher.close()
      } catch {
        // ignore
      }
      this.watcher = null
    }
    for (const timer of this.debounceMap.values()) clearTimeout(timer)
    this.debounceMap.clear()
    this.watchedFolder = ''
  }

  startWatchFolder(folderPath, onFileDetected) {
    this.stopWatchFolder()
    if (!folderPath || !fs.existsSync(folderPath)) {
      return { watching: false, error: 'Pasta monitorada não encontrada.' }
    }

    this.watchedFolder = folderPath
    this.watcher = fs.watch(folderPath, { persistent: false }, (_eventType, filename) => {
      if (!filename) return
      const lower = filename.toLowerCase()
      if (!lower.endsWith('.3mf') && !lower.endsWith('.gcode')) return

      const fullPath = path.join(folderPath, filename)
      if (this.debounceMap.has(fullPath)) {
        clearTimeout(this.debounceMap.get(fullPath))
      }

      const timer = setTimeout(() => {
        this.debounceMap.delete(fullPath)
        if (!fs.existsSync(fullPath)) return
        try {
          const stat = fs.statSync(fullPath)
          if (!stat.isFile() || stat.size === 0) return
          const contentBase64 = fs.readFileSync(fullPath).toString('base64')
          onFileDetected({
            fileName: filename,
            fullPath,
            sizeBytes: stat.size,
            detectedAt: new Date().toLocaleTimeString('pt-BR'),
            contentBase64
          })
        } catch {
          // arquivo ainda em escrita
        }
      }, 1200)

      this.debounceMap.set(fullPath, timer)
    })

    return { watching: true, folderPath }
  }

  listWatchFolderFiles(folderPath) {
    if (!folderPath || !fs.existsSync(folderPath)) return []
    try {
      return fs
        .readdirSync(folderPath)
        .filter((f) => {
          const l = f.toLowerCase()
          return l.endsWith('.3mf') || l.endsWith('.gcode')
        })
        .map((f) => {
          const fullPath = path.join(folderPath, f)
          const stat = fs.statSync(fullPath)
          return {
            fileName: f,
            fullPath,
            sizeBytes: stat.size,
            modifiedAt: stat.mtime.toLocaleString('pt-BR'),
            mtimeMs: stat.mtimeMs
          }
        })
        .sort((a, b) => b.mtimeMs - a.mtimeMs)
        .slice(0, 20)
    } catch {
      return []
    }
  }

  readLocalFileBase64(fullPath, allowedFolders = []) {
    if (!fullPath || !this._hasAllowed3DExtension(fullPath)) {
      return { ok: false, error: 'Tipo de arquivo não permitido. Apenas .3mf e .gcode são aceitos.' }
    }
    const folders = (Array.isArray(allowedFolders) ? allowedFolders : [allowedFolders]).filter(Boolean)
    if (folders.length === 0 || !folders.some((dir) => this._isPathInsideFolder(fullPath, dir))) {
      return { ok: false, error: 'Acesso negado: o arquivo precisa estar dentro da pasta monitorada.' }
    }
    const resolved = path.resolve(fullPath)
    if (!fs.existsSync(resolved)) {
      return { ok: false, error: 'Arquivo não encontrado.' }
    }
    const stat = fs.statSync(resolved)
    if (!stat.isFile()) {
      return { ok: false, error: 'Caminho informado não é um arquivo válido.' }
    }
    return {
      ok: true,
      fileName: path.basename(resolved),
      fullPath: resolved,
      sizeBytes: stat.size,
      contentBase64: fs.readFileSync(resolved).toString('base64')
    }
  }

  // ==================== MQTT LAN (BAMBU LAB + AMS) ====================
  getPrinterStatus() {
    return this.printerStatus
  }

  disconnectPrinter() {
    if (this.mqttClient) {
      try {
        this.mqttClient.end(true)
      } catch {
        // ignore
      }
      this.mqttClient = null
    }
    this.printerStatus = {
      ...this.printerStatus,
      connected: false,
      connecting: false,
      gcodeState: 'OFFLINE',
      updatedAt: new Date().toLocaleTimeString('pt-BR')
    }
    return this.printerStatus
  }

  connectPrinter(config, { onStatus, onPrintFinished }) {
    this.disconnectPrinter()

    const ip = String(config.printer_ip || '').trim()
    const serial = String(config.printer_serial || '').trim()
    const accessCode = String(config.printer_access_code || '').trim()
    const printerName = String(config.printer_name || 'Bambu Lab').trim()

    if (!ip || !serial || !accessCode) {
      this.printerStatus = {
        ...this.printerStatus,
        connected: false,
        connecting: false,
        error: 'Informe IP da impressora, Serial e Código de Acesso LAN.'
      }
      if (onStatus) onStatus(this.printerStatus)
      return this.printerStatus
    }

    this.printerStatus = {
      ...this.printerStatus,
      printerName,
      connecting: true,
      connected: false,
      error: null
    }
    if (onStatus) onStatus(this.printerStatus)

    const client = mqtt.connect(`mqtts://${ip}:8883`, {
      username: 'bblp',
      password: accessCode,
      rejectUnauthorized: false,
      reconnectPeriod: 5000,
      connectTimeout: 8000,
      clean: true
    })
    this.mqttClient = client

    const reportTopic = `device/${serial}/report`
    const requestTopic = `device/${serial}/request`

    client.on('connect', () => {
      this.printerStatus = {
        ...this.printerStatus,
        connected: true,
        connecting: false,
        error: null,
        updatedAt: new Date().toLocaleTimeString('pt-BR')
      }
      client.subscribe(reportTopic)
      client.publish(
        requestTopic,
        JSON.stringify({ pushing: { sequence_id: '0', command: 'pushall' } })
      )
      if (onStatus) onStatus(this.printerStatus)
    })

    client.on('error', (err) => {
      this.printerStatus = {
        ...this.printerStatus,
        connected: false,
        connecting: false,
        error: err?.message || 'Erro de conexão MQTT com a impressora.'
      }
      if (onStatus) onStatus(this.printerStatus)
    })

    client.on('close', () => {
      this.printerStatus = {
        ...this.printerStatus,
        connected: false,
        connecting: false
      }
      if (onStatus) onStatus(this.printerStatus)
    })

    client.on('message', (_topic, payload) => {
      try {
        const msg = JSON.parse(payload.toString('utf8'))
        const p = msg.print
        if (!p) return

        const prevState = this.lastState
        const nextState = p.gcode_state || this.printerStatus.gcodeState

        const amsTrays = [...(this.printerStatus.amsTrays || [])]
        if (p.ams && Array.isArray(p.ams.ams)) {
          const parsedTrays = []
          for (const unit of p.ams.ams) {
            const amsId = Number(unit.id || 0)
            for (const tray of unit.tray || []) {
              const rawColor = String(tray.tray_color || '').trim()
              const hexColor =
                rawColor.length >= 6 ? `#${rawColor.slice(0, 6).toLowerCase()}` : '#6b7280'
              parsedTrays.push({
                slotKey: `${amsId}-${tray.id}`,
                amsId,
                trayId: Number(tray.id || 0),
                label: `AMS ${amsId + 1} • Slot ${Number(tray.id || 0) + 1}`,
                material: tray.tray_type || 'Vazio',
                subBrand: tray.tray_sub_brands || '',
                colorHex: hexColor,
                remainPercent:
                  tray.remain !== undefined && Number(tray.remain) >= 0
                    ? Number(tray.remain)
                    : null,
                weightGrams: Number(tray.tray_weight || 1000)
              })
            }
          }
          if (parsedTrays.length > 0) {
            amsTrays.length = 0
            amsTrays.push(...parsedTrays)
          }
        }

        this.printerStatus = {
          ...this.printerStatus,
          connected: true,
          connecting: false,
          error: null,
          gcodeState: nextState,
          progress: p.mc_percent !== undefined ? Number(p.mc_percent) : this.printerStatus.progress,
          remainingMinutes:
            p.mc_remaining_time !== undefined
              ? Number(p.mc_remaining_time)
              : this.printerStatus.remainingMinutes,
          layerNum: p.layer_num !== undefined ? Number(p.layer_num) : this.printerStatus.layerNum,
          totalLayers:
            p.total_layer_num !== undefined
              ? Number(p.total_layer_num)
              : this.printerStatus.totalLayers,
          nozzleTemp:
            p.nozzle_temper !== undefined ? Number(p.nozzle_temper) : this.printerStatus.nozzleTemp,
          nozzleTarget:
            p.nozzle_target_temper !== undefined
              ? Number(p.nozzle_target_temper)
              : this.printerStatus.nozzleTarget,
          bedTemp: p.bed_temper !== undefined ? Number(p.bed_temper) : this.printerStatus.bedTemp,
          bedTarget:
            p.bed_target_temper !== undefined
              ? Number(p.bed_target_temper)
              : this.printerStatus.bedTarget,
          jobName: p.subtask_name || p.gcode_file || this.printerStatus.jobName,
          amsTrays,
          updatedAt: new Date().toLocaleTimeString('pt-BR')
        }

        if (prevState !== 'RUNNING' && nextState === 'RUNNING') {
          this.printStartTrays = (amsTrays || []).map((t) => ({
            slotKey: t.slotKey,
            label: t.label,
            remainPercent: t.remainPercent,
            weightGrams: Number(t.weightGrams || 1000)
          }))
        }

        this.lastState = nextState
        if (onStatus) onStatus(this.printerStatus)

        if (prevState === 'RUNNING' && nextState === 'FINISH' && onPrintFinished) {
          const amsUsageEstimate = []
          if (Array.isArray(this.printStartTrays)) {
            for (const endTray of amsTrays || []) {
              const startTray = this.printStartTrays.find((st) => st.slotKey === endTray.slotKey)
              if (
                startTray &&
                startTray.remainPercent !== null &&
                endTray.remainPercent !== null &&
                startTray.remainPercent > endTray.remainPercent
              ) {
                const deltaPct = startTray.remainPercent - endTray.remainPercent
                const spoolWeight = Number(endTray.weightGrams || startTray.weightGrams || 1000)
                const estimatedGrams = Number(((deltaPct / 100) * spoolWeight).toFixed(1))
                if (estimatedGrams > 0) {
                  amsUsageEstimate.push({
                    slotKey: endTray.slotKey,
                    label: endTray.label,
                    deltaPercent: deltaPct,
                    grams: estimatedGrams
                  })
                }
              }
            }
          }
          this.printStartTrays = null
          onPrintFinished({ ...this.printerStatus, amsUsageEstimate })
        }
      } catch {
        // ignora frames MQTT não JSON
      }
    })

    return this.printerStatus
  }
}

module.exports = { BambuService }
