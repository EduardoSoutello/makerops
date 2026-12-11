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
              onPrintFinished({
                ...finishedSnapshot,
                amsUsageEstimate: rfidUsage,
                autoUsageSlots
              })
            })
            .catch(() => {
              onPrintFinished({
                ...finishedSnapshot,
                amsUsageEstimate: rfidUsage,
                autoUsageSlots: rfidUsage
              })
            })
        }
      } catch {
        // ignora frames MQTT não JSON
      }
    })

    return this.printerStatus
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

  _ftpsExec(ip, accessCode, actionFn, timeoutMs = 12000) {
    return new Promise((resolve, reject) => {
      let settled = false
      const done = (err, val) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        try { ctrl.destroy() } catch {}
        if (err) reject(err)
        else resolve(val)
      }

      const timer = setTimeout(() => done(new Error('FTPS timeout')), timeoutMs)
      const ctrl = tls.connect({ host: ip, port: 990, rejectUnauthorized: false })
      let lineBuf = ''
      let waiter = null

      const readResp = () =>
        new Promise((res, rej) => {
          waiter = { res, rej }
        })

      ctrl.on('data', (chunk) => {
        lineBuf += chunk.toString('utf8')
        const lines = lineBuf.split(/\r?\n/)
        lineBuf = lines.pop()
        for (const line of lines) {
          if (/^\d{3} /.test(line) && waiter) {
            const w = waiter
            waiter = null
            w.res({ code: parseInt(line.slice(0, 3), 10), line })
          }
        }
      })

      ctrl.on('error', (err) => done(err))

      const sendCmd = async (cmd) => {
        ctrl.write(cmd + '\r\n')
        return readResp()
      }

      const openPasvData = async (cmd) => {
        const pasv = await sendCmd('PASV')
        const m = pasv.line.match(/\((\d+),(\d+),(\d+),(\d+),(\d+),(\d+)\)/)
        if (!m) throw new Error('PASV failed: ' + pasv.line)
        const dataPort = parseInt(m[5], 10) * 256 + parseInt(m[6], 10)
        const chunks = []
        let totalBytes = 0
        const maxBytes = 35 * 1024 * 1024

        const dataSock = tls.connect({
          host: ip,
          port: dataPort,
          rejectUnauthorized: false,
          session: ctrl.getSession()
        })

        const dataPromise = new Promise((res, rej) => {
          dataSock.on('data', (d) => {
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
        // Consome resposta 226 transfer complete sem travar
        await Promise.race([readResp(), new Promise((r) => setTimeout(r, 400))])
        return buf
      }

      ctrl.once('secureConnect', async () => {
        try {
          await readResp() // 220 banner
          await sendCmd('USER bblp')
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

  async _fetchUsageFromPrinterFtps(jobName, gcodeFile, amsMapping, activeTray) {
    if (!this.lastPrinterConfig?.ip || !this.lastPrinterConfig?.accessCode) return []
    const { ip, accessCode } = this.lastPrinterConfig
    const cleanJob = String(jobName || '').toLowerCase().replace(/\.(3mf|gcode)$/i, '').trim()
    const cleanGcode = path.basename(String(gcodeFile || '')).toLowerCase()

    return this._ftpsExec(ip, accessCode, async ({ openPasvData }) => {
      const candidates = []
      for (const dir of ['/cache', '/']) {
        try {
          const listBuf = await openPasvData(`LIST ${dir}`)
          const lines = listBuf.toString('utf8').split(/\r?\n/).filter(Boolean)
          for (const line of lines) {
            const parts = line.trim().split(/\s+/)
            if (parts.length < 9) continue
            const name = parts.slice(8).join(' ')
            const lower = name.toLowerCase()
            if (!lower.endsWith('.3mf') && !lower.endsWith('.gcode')) continue
            const fullRemote = dir === '/' ? `/${name}` : `${dir}/${name}`
            let score = 0
            if (cleanGcode && lower === cleanGcode) score += 100
            if (cleanJob && lower.includes(cleanJob)) score += 80
            if (lower.endsWith('.3mf')) score += 20
            if (dir === '/cache') score += 10
            candidates.push({ name, fullRemote, score })
          }
        } catch {
          // pasta pode não existir neste modelo
        }
      }

      candidates.sort((a, b) => b.score - a.score)
      const chosen = candidates[0]
      if (!chosen) return []

      const fileBuf = await openPasvData(`RETR ${chosen.fullRemote}`)
      return this.extractUsageFromBuffer(fileBuf, chosen.name, amsMapping, activeTray, '3MF da Bambu Lab')
    })
  }

  async _fetchUsageFromWatchFolder(jobName, gcodeFile, amsMapping, activeTray) {
    if (!this.watchedFolder || !fs.existsSync(this.watchedFolder)) return []
    const files = this.listWatchedFiles(this.watchedFolder, 20)
    if (!files || files.length === 0) return []
    const cleanJob = String(jobName || '').toLowerCase().replace(/\.(3mf|gcode)$/i, '').trim()
    const cleanGcode = path.basename(String(gcodeFile || '')).toLowerCase()
    const match =
      files.find((f) => {
        const lower = String(f.fileName || '').toLowerCase()
        return (cleanGcode && lower === cleanGcode) || (cleanJob && lower.includes(cleanJob))
      }) || null
    if (!match || !fs.existsSync(match.fullPath)) return []
    const buf = fs.readFileSync(match.fullPath)
    return this.extractUsageFromBuffer(buf, match.fileName, amsMapping, activeTray, 'Pasta Monitorada')
  }

  async resolveFinishedPrintUsage({ jobName, gcodeFile, amsMapping, activeTray, rfidUsage = [] }) {
    // 1) Tenta baixar o .3mf/.gcode diretamente da impressora Bambu Lab via FTPS local
    try {
      const fromFtps = await this._fetchUsageFromPrinterFtps(jobName, gcodeFile, amsMapping, activeTray)
      if (fromFtps && fromFtps.length > 0) return fromFtps
    } catch {
      // fallback silencioso
    }

    // 2) Tenta ler o arquivo correspondente na pasta monitorada local
    try {
      const fromWatch = await this._fetchUsageFromWatchFolder(jobName, gcodeFile, amsMapping, activeTray)
      if (fromWatch && fromWatch.length > 0) return fromWatch
    } catch {
      // fallback silencioso
    }

    // 3) Fallback para estimativa RFID do AMS (quando disponível)
    return Array.isArray(rfidUsage) ? rfidUsage : []
  }
}

module.exports = { BambuService }
