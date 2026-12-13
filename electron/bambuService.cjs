const fs = require('fs')
const path = require('path')
const { spawn } = require('child_process')
const tls = require('tls')
const mqtt = require('mqtt')
const JSZip = require('jszip')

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
    this.lastPrinterConfig = null
    this.lastAmsMapping = null
    this.lastActiveTray = null
    this.lastGcodeFile = ''
    this.lastTaskId = ''
    this.sawActivePrint = false
    this.lastFinishedSignature = ''
    this.lastFinishedAt = 0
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
      lastAutoDeductDiag: null,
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
    this.lastPrinterConfig = { ip, serial, accessCode }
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
        this.handleMqttPrintMessage(p, { onStatus, onPrintFinished })
      } catch {
        // ignora frames MQTT não JSON
      }
    })

    return this.printerStatus
  }

  _normalizeJobBase(name) {
    return String(name || '')
      .toLowerCase()
      .replace(/\.gcode\.3mf$/i, '')
      .replace(/\.(3mf|gcode)$/i, '')
      .trim()
  }

  handleMqttPrintMessage(p, { onStatus, onPrintFinished } = {}) {
    if (!p || typeof p !== 'object') return

    const prevState = this.lastState
    const nextState = p.gcode_state || this.printerStatus.gcodeState

    if (p.gcode_file) {
      this.lastGcodeFile = String(p.gcode_file)
    }
    if (p.task_id !== undefined && p.task_id !== null && String(p.task_id).trim() !== '') {
      this.lastTaskId = String(p.task_id).trim()
    } else if (p.subtask_id !== undefined && p.subtask_id !== null && String(p.subtask_id).trim() !== '') {
      this.lastTaskId = String(p.subtask_id).trim()
    }
    const rawMapping = Array.isArray(p.ams_mapping)
      ? p.ams_mapping
      : Array.isArray(p.ams?.ams_mapping)
        ? p.ams.ams_mapping
        : Array.isArray(p.mapping)
          ? p.mapping
          : null
    if (rawMapping && rawMapping.length > 0) {
      this.lastAmsMapping = rawMapping.map((v) => Number(v))
    }
    if (p.ams && p.ams.tray_now !== undefined && p.ams.tray_now !== null && String(p.ams.tray_now) !== '') {
      const trayNowNum = Number(p.ams.tray_now)
      if (Number.isFinite(trayNowNum) && trayNowNum >= 0 && trayNowNum < 254) {
        this.lastActiveTray = trayNowNum
      }
    }
    if (this.lastActiveTray === null && p.ams && p.ams.tray_pre !== undefined && p.ams.tray_pre !== null && String(p.ams.tray_pre) !== '') {
      const trayPreNum = Number(p.ams.tray_pre)
      if (Number.isFinite(trayPreNum) && trayPreNum >= 0 && trayPreNum < 254) {
        this.lastActiveTray = trayPreNum
      }
    }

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

    const activeStates = new Set(['RUNNING', 'PREPARE', 'PAUSE'])
    const isEnteringActive = !activeStates.has(prevState) && activeStates.has(nextState)
    if (activeStates.has(nextState)) {
      this.sawActivePrint = true
      if (isEnteringActive || !Array.isArray(this.printStartTrays)) {
        this.printStartTrays = (amsTrays || []).map((t) => ({
          slotKey: t.slotKey,
          label: t.label,
          remainPercent: t.remainPercent,
          weightGrams: Number(t.weightGrams || 1000)
        }))
      }
      if (
        isEnteringActive &&
        (prevState === 'FINISH' ||
          prevState === 'IDLE' ||
          prevState === 'FAILED' ||
          this.printerStatus.progress < 15)
      ) {
        this.lastFinishedSignature = ''
      }
    }

    this.lastState = nextState
    if (onStatus) onStatus(this.printerStatus)

    const canTriggerFinish =
      nextState === 'FINISH' && (activeStates.has(prevState) || this.sawActivePrint)

    if (canTriggerFinish && onPrintFinished) {
      const signature = [
        this.lastTaskId || '',
        this._normalizeJobBase(this.lastGcodeFile || ''),
        this._normalizeJobBase(this.printerStatus.jobName || '')
      ].join('|')
      const nowMs = Date.now()
      const isDuplicate =
        signature &&
        this.lastFinishedSignature === signature &&
        nowMs - this.lastFinishedAt < 120000

      if (isDuplicate) {
        this.sawActivePrint = false
        return
      }

      this.lastFinishedSignature = signature
      this.lastFinishedAt = nowMs
      this.sawActivePrint = false

      const rfidUsage = []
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
              rfidUsage.push({
                slotKey: endTray.slotKey,
                label: endTray.label,
                deltaPercent: deltaPct,
                grams: estimatedGrams,
                source: 'AMS RFID'
              })
            }
          }
        }
      }
      const finishedSnapshot = { ...this.printerStatus }
      const amsMappingSnapshot = this.lastAmsMapping ? [...this.lastAmsMapping] : null
      const activeTraySnapshot = this.lastActiveTray
      const gcodeFileSnapshot = this.lastGcodeFile || ''
      this.printStartTrays = null

      this.resolveFinishedPrintUsage({
        jobName: finishedSnapshot.jobName,
        gcodeFile: gcodeFileSnapshot,
        amsMapping: amsMappingSnapshot,
        activeTray: activeTraySnapshot,
        rfidUsage
      })
        .then((autoUsageSlots) => {
          if (onStatus) onStatus(this.printerStatus)
          onPrintFinished({
            ...finishedSnapshot,
            lastAutoDeductDiag: this.printerStatus.lastAutoDeductDiag,
            amsUsageEstimate: rfidUsage,
            autoUsageSlots
          })
        })
        .catch(() => {
          if (onStatus) onStatus(this.printerStatus)
          onPrintFinished({
            ...finishedSnapshot,
            lastAutoDeductDiag: this.printerStatus.lastAutoDeductDiag,
            amsUsageEstimate: rfidUsage,
            autoUsageSlots: rfidUsage
          })
        })
    }
  }

  _trayIndexToSlotInfo(trayIdx) {
    const idx = Math.max(0, Number(trayIdx) || 0)
    const amsId = Math.floor(idx / 4)
    const trayId = idx % 4
    return {
      slotKey: `${amsId}-${trayId}`,
      label: `AMS ${amsId + 1} • Slot ${trayId + 1}`
    }
  }

  _mapExtruderToSlot(extruderIdxZeroBased, totalFilaments, amsMapping, activeTray) {
    if (Array.isArray(amsMapping) && amsMapping[extruderIdxZeroBased] !== undefined) {
      const mapped = Number(amsMapping[extruderIdxZeroBased])
      if (Number.isFinite(mapped) && mapped >= 0 && mapped < 254) {
        return this._trayIndexToSlotInfo(mapped)
      }
    }
    if (totalFilaments === 1 && activeTray !== null && activeTray !== undefined && activeTray >= 0 && activeTray < 254) {
      return this._trayIndexToSlotInfo(activeTray)
    }
    return this._trayIndexToSlotInfo(extruderIdxZeroBased)
  }

  async extractUsageFromBuffer(buffer, fileName = '', amsMapping = null, activeTray = null, source = '3MF') {
    const lower = String(fileName || '').toLowerCase()
    const rawItems = []

    if (lower.endsWith('.gcode')) {
      const text = Buffer.isBuffer(buffer) ? buffer.toString('utf8') : String(buffer || '')
      const match = text.match(/;\s*(?:total\s+)?filament used \[g\]\s*=\s*([^\r\n]+)/i)
      if (match) {
        const parts = match[1].split(',').map((v) => parseFloat(v.trim()) || 0)
        parts.forEach((g, idx) => {
          if (g > 0) rawItems.push({ extruderIdx: idx, grams: Number(g.toFixed(2)) })
        })
      }
    } else {
      const zip = await JSZip.loadAsync(buffer)
      const keys = Object.keys(zip.files)
      const sliceKey = keys.find((k) => /metadata\/slice_info\.config$/i.test(k.replace(/\\/g, '/')))
      if (sliceKey) {
        const xml = await zip.files[sliceKey].async('string')
        const filRegex = /<filament\b([^>]*?)\/?>/gi
        let m
        while ((m = filRegex.exec(xml)) !== null) {
          const attrs = m[1]
          const idMatch = attrs.match(/\bid="(\d+)"/i)
          const gMatch = attrs.match(/\bused_g="([0-9.]+)"/i)
          const grams = gMatch ? parseFloat(gMatch[1]) : 0
          const extruderIdx = idMatch ? Math.max(0, parseInt(idMatch[1], 10) - 1) : rawItems.length
          if (grams > 0) {
            rawItems.push({ extruderIdx, grams: Number(grams.toFixed(2)) })
          }
        }
      }

      if (rawItems.length === 0) {
        const gcodeKey = keys.find((k) => /\.gcode$/i.test(k))
        if (gcodeKey) {
          const text = await zip.files[gcodeKey].async('string')
          const match = text.match(/;\s*(?:total\s+)?filament used \[g\]\s*=\s*([^\r\n]+)/i)
          if (match) {
            const parts = match[1].split(',').map((v) => parseFloat(v.trim()) || 0)
            parts.forEach((g, idx) => {
              if (g > 0) rawItems.push({ extruderIdx: idx, grams: Number(g.toFixed(2)) })
            })
          }
        }
      }
    }

    if (rawItems.length === 0) return []

    // Agrupar por slotKey caso mais de um extrusor aponte para o mesmo slot
    const bySlot = new Map()
    for (const item of rawItems) {
      const slot = this._mapExtruderToSlot(item.extruderIdx, rawItems.length, amsMapping, activeTray)
      const prev = bySlot.get(slot.slotKey)
      if (prev) {
        prev.grams = Number((prev.grams + item.grams).toFixed(2))
      } else {
        bySlot.set(slot.slotKey, {
          slotKey: slot.slotKey,
          label: slot.label,
          grams: item.grams,
          source
        })
      }
    }
    return [...bySlot.values()]
  }

  _ftpsExec(ip, accessCode, actionFn, timeoutMs = 120000, port = 990) {
    return new Promise((resolve, reject) => {
      let settled = false
      const respQueue = []
      const waiters = []
      let lineBuf = ''
      const idleMs = Math.min(timeoutMs, 25000)
      let idleTimer = null

      const flushError = (err) => {
        while (waiters.length > 0) {
          const w = waiters.shift()
          w.rej(err)
        }
      }

      const done = (err, val) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        if (idleTimer) clearTimeout(idleTimer)
        if (err) flushError(err)
        try { ctrl.destroy() } catch {}
        if (err) reject(err)
        else resolve(val)
      }

      const touchActivity = () => {
        if (settled) return
        if (idleTimer) clearTimeout(idleTimer)
        idleTimer = setTimeout(() => done(new Error('FTPS idle timeout')), idleMs)
      }

      const timer = setTimeout(() => done(new Error('FTPS timeout')), timeoutMs)
      touchActivity()
      const ctrl = tls.connect({
        host: ip,
        port,
        rejectUnauthorized: false,
        maxVersion: 'TLSv1.2'
      })

      const enqueueResp = (resp) => {
        if (waiters.length > 0) {
          const w = waiters.shift()
          w.res(resp)
        } else {
          respQueue.push(resp)
        }
      }

      const readResp = () => {
        if (respQueue.length > 0) {
          return Promise.resolve(respQueue.shift())
        }
        return new Promise((res, rej) => {
          if (settled) {
            rej(new Error('FTPS connection closed'))
            return
          }
          waiters.push({ res, rej })
        })
      }

      ctrl.on('data', (chunk) => {
        touchActivity()
        lineBuf += chunk.toString('utf8')
        const lines = lineBuf.split(/\r?\n/)
        lineBuf = lines.pop()
        for (const line of lines) {
          if (/^\d{3}(?: |$)/.test(line)) {
            enqueueResp({ code: parseInt(line.slice(0, 3), 10), line })
          }
        }
      })

      ctrl.on('error', (err) => done(err))
      ctrl.on('close', () => {
        if (!settled) flushError(new Error('FTPS connection closed'))
      })

      const sendCmd = async (cmd) => {
        ctrl.write(cmd + '\r\n')
        return readResp()
      }

      const openPasvData = async (cmd) => {
        const pasv = await sendCmd('PASV')
        if (pasv.code >= 400) throw new Error('PASV failed: ' + pasv.line)
        const m = pasv.line.match(/\((\d+),(\d+),(\d+),(\d+),(\d+),(\d+)\)/)
        if (!m) throw new Error('PASV parse failed: ' + pasv.line)
        const dataPort = parseInt(m[5], 10) * 256 + parseInt(m[6], 10)
        const chunks = []
        let totalBytes = 0
        const maxBytes = 35 * 1024 * 1024

        const dataSock = tls.connect({
          host: ip,
          port: dataPort,
          rejectUnauthorized: false,
          maxVersion: 'TLSv1.2',
          session: ctrl.getSession()
        })

        const dataPromise = new Promise((res, rej) => {
          dataSock.on('data', (d) => {
            touchActivity()
            totalBytes += d.length
            if (totalBytes <= maxBytes) chunks.push(d)
          })
          dataSock.on('end', () => res(Buffer.concat(chunks)))
          dataSock.on('error', (err) => {
            if (chunks.length > 0) res(Buffer.concat(chunks))
            else rej(err)
          })
        })

        const cmdResp = await sendCmd(cmd)
        if (cmdResp.code >= 400) {
          try { dataSock.destroy() } catch {}
          throw new Error('FTPS cmd failed: ' + cmdResp.line)
        }
        const buf = await dataPromise
        await Promise.race([
          readResp().catch(() => null),
          new Promise((r) => setTimeout(r, 500))
        ])
        return buf
      }

      ctrl.once('secureConnect', async () => {
        try {
          const banner = await readResp()
          if (banner.code >= 400) throw new Error('FTPS banner error: ' + banner.line)
          const userResp = await sendCmd('USER bblp')
          if (userResp.code >= 400) throw new Error('FTPS USER failed')
          const passResp = await sendCmd('PASS ' + accessCode)
          if (passResp.code >= 400) throw new Error('FTPS auth failed')
          await sendCmd('PBSZ 0')
          await sendCmd('PROT P')
          await sendCmd('TYPE I')
          const result = await actionFn({ sendCmd, openPasvData })
          try { ctrl.write('QUIT\r\n') } catch {}
          done(null, result)
        } catch (err) {
          done(err)
        }
      })
    })
  }

  async testPrinterFtpsHandshake(config = null) {
    const ip = String(config?.ip || config?.printer_ip || this.lastPrinterConfig?.ip || '').trim()
    const accessCode = String(
      config?.accessCode || config?.printer_access_code || this.lastPrinterConfig?.accessCode || ''
    ).trim()
    const port = Number(config?.port || 990)
    if (!ip || !accessCode) {
      return { ok: false, error: 'IP ou Access Code não configurado.' }
    }
    try {
      const files = await this._ftpsExec(
        ip,
        accessCode,
        async ({ openPasvData }) => {
          const found = []
          for (const dir of ['/cache', '/']) {
            try {
              const listBuf = await openPasvData(`LIST ${dir}`)
              const lines = listBuf.toString('utf8').split(/\r?\n/).filter(Boolean)
              for (const line of lines) {
                const parts = line.trim().split(/\s+/)
                if (parts.length < 9) continue
                const name = parts.slice(8).join(' ')
                const lower = name.toLowerCase()
                if (lower.endsWith('.gcode.3mf') || lower.endsWith('.3mf') || lower.endsWith('.gcode')) {
                  found.push(dir === '/' ? `/${name}` : `${dir}/${name}`)
                }
              }
            } catch {
              // pasta opcional
            }
          }
          return found
        },
        12000,
        port
      )
      return { ok: true, count: files.length, sampleFiles: files.slice(0, 5) }
    } catch (err) {
      return { ok: false, error: err?.message || 'Falha FTPS' }
    }
  }

  async _fetchUsageFromPrinterFtps(jobName, gcodeFile, amsMapping, activeTray) {
    if (!this.lastPrinterConfig?.ip || !this.lastPrinterConfig?.accessCode) {
      return { usage: [], chosenFile: '', reason: 'Impressora não configurada para FTPS' }
    }
    const { ip, accessCode } = this.lastPrinterConfig
    const port = Number(this.lastPrinterConfig.ftpsPort || 990)
    const cleanJob = this._normalizeJobBase(jobName)
    const rawGcodeBase = path.basename(String(gcodeFile || '').replace(/\\/g, '/')).trim()
    const cleanGcode = rawGcodeBase.toLowerCase()
    const cleanGcodeNoExt = this._normalizeJobBase(rawGcodeBase)

    return this._ftpsExec(
      ip,
      accessCode,
      async ({ openPasvData }) => {
        const candidates = []
        for (const dir of ['/cache', '/', '/model']) {
          try {
            const listBuf = await openPasvData(`LIST ${dir}`)
            const lines = listBuf.toString('utf8').split(/\r?\n/).filter(Boolean)
            for (const line of lines) {
              const parts = line.trim().split(/\s+/)
              if (parts.length < 9) continue
              const name = parts.slice(8).join(' ')
              const lower = name.toLowerCase()
              if (!lower.endsWith('.gcode.3mf') && !lower.endsWith('.3mf') && !lower.endsWith('.gcode')) continue
              const baseNoExt = this._normalizeJobBase(name)
              const fullRemote = dir === '/' ? `/${name}` : `${dir}/${name}`
              let score = 0
              if (cleanGcode && lower === cleanGcode) score += 120
              if (cleanGcodeNoExt && baseNoExt === cleanGcodeNoExt) score += 100
              if (cleanJob && baseNoExt === cleanJob) score += 95
              else if (cleanJob && lower.includes(cleanJob)) score += 80
              if (lower.endsWith('.gcode.3mf')) score += 30
              else if (lower.endsWith('.3mf')) score += 20
              if (dir === '/cache') score += 15
              candidates.push({ name, fullRemote, score })
            }
            if (candidates.some((c) => c.score >= 95)) break
          } catch {
            // pasta pode não existir neste modelo
          }
        }

        candidates.sort((a, b) => b.score - a.score)
        const chosen = candidates[0] || null

        const directAttempts = []
        if (!chosen && rawGcodeBase) {
          const lowerBase = rawGcodeBase.toLowerCase()
          if (lowerBase.endsWith('.gcode.3mf') || lowerBase.endsWith('.3mf') || lowerBase.endsWith('.gcode')) {
            directAttempts.push({ name: rawGcodeBase, fullRemote: `/cache/${rawGcodeBase}` })
            directAttempts.push({ name: rawGcodeBase, fullRemote: `/${rawGcodeBase}` })
          }
        }

        const toTry = chosen ? [chosen, ...directAttempts] : directAttempts
        if (toTry.length === 0) {
          return { usage: [], chosenFile: '', reason: 'Nenhum .gcode.3mf/.3mf/.gcode encontrado na impressora' }
        }

        for (const item of toTry) {
          try {
            const fileBuf = await openPasvData(`RETR ${item.fullRemote}`)
            const usage = await this.extractUsageFromBuffer(
              fileBuf,
              item.name,
              amsMapping,
              activeTray,
              '3MF da Bambu Lab'
            )
            if (usage && usage.length > 0) {
              return { usage, chosenFile: item.name, reason: `Lido ${item.name}` }
            }
          } catch {
            // tenta próximo candidato
          }
        }
        return { usage: [], chosenFile: chosen?.name || '', reason: 'Arquivo sem dados de gramas no slice_info/gcode' }
      },
      120000,
      port
    )
  }

  async _fetchUsageFromWatchFolder(jobName, gcodeFile, amsMapping, activeTray) {
    if (!this.watchedFolder || !fs.existsSync(this.watchedFolder)) {
      return { usage: [], chosenFile: '', reason: 'Pasta monitorada não configurada' }
    }
    const files = this.listWatchFolderFiles(this.watchedFolder)
    if (!files || files.length === 0) {
      return { usage: [], chosenFile: '', reason: 'Pasta monitorada vazia' }
    }
    const cleanJob = this._normalizeJobBase(jobName)
    const cleanGcode = path.basename(String(gcodeFile || '').replace(/\\/g, '/')).toLowerCase()
    const cleanGcodeNoExt = this._normalizeJobBase(cleanGcode)
    const match =
      files.find((f) => {
        const lower = String(f.fileName || '').toLowerCase()
        const base = this._normalizeJobBase(lower)
        return (
          (cleanGcode && lower === cleanGcode) ||
          (cleanGcodeNoExt && base === cleanGcodeNoExt) ||
          (cleanJob && (base === cleanJob || lower.includes(cleanJob)))
        )
      }) || null
    if (!match || !fs.existsSync(match.fullPath)) {
      return { usage: [], chosenFile: '', reason: 'Nenhum arquivo correspondente na pasta monitorada' }
    }
    const buf = fs.readFileSync(match.fullPath)
    const usage = await this.extractUsageFromBuffer(buf, match.fileName, amsMapping, activeTray, 'Pasta Monitorada')
    return {
      usage,
      chosenFile: match.fileName,
      reason: usage.length > 0 ? `Lido ${match.fileName}` : `${match.fileName} sem gramas identificáveis`
    }
  }

  async resolveFinishedPrintUsage({ jobName, gcodeFile, amsMapping, activeTray, rfidUsage = [] }) {
    const steps = []
    const safeJob = String(jobName || 'Impressão 3D').trim()
    const at = new Date().toLocaleTimeString('pt-BR')

    try {
      const ftpsRes = await this._fetchUsageFromPrinterFtps(jobName, gcodeFile, amsMapping, activeTray)
      if (ftpsRes?.usage && ftpsRes.usage.length > 0) {
        const totalG = ftpsRes.usage.reduce((s, u) => s + (Number(u.grams) || 0), 0)
        steps.push(`FTPS: OK (${ftpsRes.chosenFile || '3MF'} • ${totalG.toFixed(1)} g)`)
        this.printerStatus = {
          ...this.printerStatus,
          lastAutoDeductDiag: {
            at,
            jobName: safeJob,
            status: 'ok',
            source: '3MF da Bambu Lab',
            summary: `${ftpsRes.usage.length} slot(s) lido(s) via FTPS (${totalG.toFixed(1)} g)`,
            steps
          }
        }
        return ftpsRes.usage
      }
      steps.push(`FTPS: ${ftpsRes?.reason || 'sem dados'}`)
    } catch (err) {
      const cleanErr = String(err?.message || 'erro de conexão').replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, '[LAN]')
      steps.push(`FTPS: falha (${cleanErr})`)
    }

    try {
      const watchRes = await this._fetchUsageFromWatchFolder(jobName, gcodeFile, amsMapping, activeTray)
      if (watchRes?.usage && watchRes.usage.length > 0) {
        const totalG = watchRes.usage.reduce((s, u) => s + (Number(u.grams) || 0), 0)
        steps.push(`Pasta Monitorada: OK (${watchRes.chosenFile} • ${totalG.toFixed(1)} g)`)
        this.printerStatus = {
          ...this.printerStatus,
          lastAutoDeductDiag: {
            at,
            jobName: safeJob,
            status: 'ok',
            source: 'Pasta Monitorada',
            summary: `${watchRes.usage.length} slot(s) lido(s) da Pasta Monitorada (${totalG.toFixed(1)} g)`,
            steps
          }
        }
        return watchRes.usage
      }
      steps.push(`Pasta Monitorada: ${watchRes?.reason || 'sem arquivo'}`)
    } catch {
      steps.push('Pasta Monitorada: erro ao ler arquivo local')
    }

    const rfidList = Array.isArray(rfidUsage) ? rfidUsage : []
    if (rfidList.length > 0) {
      const totalG = rfidList.reduce((s, u) => s + (Number(u.grams) || 0), 0)
      steps.push(`AMS RFID: OK (${totalG.toFixed(1)} g estimados)`)
      this.printerStatus = {
        ...this.printerStatus,
        lastAutoDeductDiag: {
          at,
          jobName: safeJob,
          status: 'ok',
          source: 'AMS RFID',
          summary: `${rfidList.length} slot(s) via estimativa RFID (${totalG.toFixed(1)} g)`,
          steps
        }
      }
      return rfidList
    }

    steps.push('AMS RFID: sem variação de % (bobina sem chip RFID Bambu)')
    this.printerStatus = {
      ...this.printerStatus,
      lastAutoDeductDiag: {
        at,
        jobName: safeJob,
        status: 'empty',
        source: 'Nenhuma',
        summary: 'Não foi possível obter os gramas automaticamente nesta impressão.',
        steps
      }
    }
    return []
  }
}

module.exports = { BambuService }
