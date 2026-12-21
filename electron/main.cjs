const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage } = require('electron')
const http = require('http')
const path = require('path')
const fs = require('fs')
const { TentakDatabase } = require('./database.cjs')
const { BambuService } = require('./bambuService.cjs')
const { UpdateService } = require('./updateService.cjs')
const { encryptCloudSecret, decryptCloudSecret } = require('./bambuCrypto.cjs')
const { LanServer } = require('./lanServer.cjs')

let mainWindow = null
let db = null
let bambu = null
let updateService = null
let lanServer = null
let desktopUiServer = null
let desktopUiOrigin = null

const DESKTOP_MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm'
}

function resolveWasmPath() {
  const unpacked = path.join(
    process.resourcesPath || '',
    'app.asar.unpacked',
    'node_modules',
    'sql.js',
    'dist',
    'sql-wasm.wasm'
  )
  if (fs.existsSync(unpacked)) return unpacked
  return path.join(__dirname, '..', 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm')
}

function migrateLegacyDatabaseIfNeeded(targetPath) {
  try {
    const legacyPath = path.join(path.dirname(process.execPath), 'data', 'makerops.sqlite')
    if (legacyPath === targetPath || !fs.existsSync(legacyPath)) return
    const legacyStat = fs.statSync(legacyPath)
    if (!legacyStat.isFile() || legacyStat.size === 0) return

    const targetDir = path.dirname(targetPath)
    if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true })

    if (!fs.existsSync(targetPath)) {
      fs.copyFileSync(legacyPath, targetPath)
      return
    }
    const targetStat = fs.statSync(targetPath)
    if (legacyStat.mtimeMs > targetStat.mtimeMs && legacyStat.size >= targetStat.size) {
      try {
        fs.copyFileSync(targetPath, targetPath + '.pre-migration.bak')
      } catch {
        // backup opcional
      }
      fs.copyFileSync(legacyPath, targetPath)
    }
  } catch {
    // migração opcional: nunca bloquear inicialização
  }
}

function resolveDatabasePath() {
  if (app.isPackaged) {
    // Versão portátil mantém data/ ao lado do executável portátil
    if (process.env.PORTABLE_EXECUTABLE_DIR) {
      const portableDir = path.join(process.env.PORTABLE_EXECUTABLE_DIR, 'data')
      try {
        if (!fs.existsSync(portableDir)) fs.mkdirSync(portableDir, { recursive: true })
        const probe = path.join(portableDir, '.write-test')
        fs.writeFileSync(probe, 'ok')
        fs.unlinkSync(probe)
        return path.join(portableDir, 'makerops.sqlite')
      } catch {
        // fallback para userData
      }
    }
    // Versão instalada usa sempre userData (AppData/Roaming/MakerOps) para sobreviver a reinstalações
    const userDataDir = app.getPath('userData')
    if (!fs.existsSync(userDataDir)) fs.mkdirSync(userDataDir, { recursive: true })
    const userDataDb = path.join(userDataDir, 'makerops.sqlite')
    migrateLegacyDatabaseIfNeeded(userDataDb)
    return userDataDb
  }

  const devDir = path.join(__dirname, '..', 'data')
  try {
    if (!fs.existsSync(devDir)) fs.mkdirSync(devDir, { recursive: true })
    const probe = path.join(devDir, '.write-test')
    fs.writeFileSync(probe, 'ok')
    fs.unlinkSync(probe)
    return path.join(devDir, 'makerops.sqlite')
  } catch {
    return path.join(app.getPath('userData'), 'makerops.sqlite')
  }
}

function encryptAccessCode(plain) {
  const raw = String(plain || '').trim()
  if (!raw) return ''
  if (raw.startsWith('enc:')) return raw
  try {
    if (safeStorage && safeStorage.isEncryptionAvailable()) {
      return 'enc:' + safeStorage.encryptString(raw).toString('base64')
    }
  } catch {
    // fallback se safeStorage não estiver disponível no ambiente
  }
  return raw
}

function decryptAccessCode(stored) {
  const raw = String(stored || '').trim()
  if (!raw) return ''
  if (!raw.startsWith('enc:')) return raw
  try {
    if (safeStorage && safeStorage.isEncryptionAvailable()) {
      return safeStorage.decryptString(Buffer.from(raw.slice(4), 'base64'))
    }
  } catch {
    return ''
  }
  return ''
}

function maskBambuSettings(cfg) {
  if (!cfg) return null
  return {
    ...cfg,
    printer_access_code: '',
    has_access_code: Boolean(cfg.printer_access_code),
    detected_exe_path: bambu ? bambu.detectBambuStudioExe(cfg.studio_exe_path || '') : ''
  }
}

function isAllowedExternalUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || ''))
    return parsed.protocol === 'https:' || parsed.protocol === 'mailto:'
  } catch {
    return false
  }
}

function isFirebaseAuthPopupUrl(rawUrl) {
  const raw = String(rawUrl || '').trim()
  if (!raw || raw === 'about:blank') return true
  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== 'https:') return false
    const host = parsed.hostname.toLowerCase()
    if (host.endsWith('.firebaseapp.com') && parsed.pathname.startsWith('/__/auth/')) return true
    if (host === 'accounts.google.com') return true
    if (host.endsWith('.google.com') && (parsed.pathname.startsWith('/o/oauth2') || parsed.pathname.startsWith('/signin'))) {
      return true
    }
    return false
  } catch {
    return false
  }
}

function startDesktopUiServer(distDir, preferredPort = 3948) {
  const rootDir = path.resolve(distDir)
  const server = http.createServer((req, res) => {
    try {
      const reqUrl = new URL(req.url || '/', 'http://localhost')
      let pathname = decodeURIComponent(reqUrl.pathname || '/')
      if (pathname === '/') pathname = '/index.html'
      const normalized = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '')
      let filePath = path.resolve(rootDir, '.' + path.sep + normalized)
      if (!filePath.startsWith(rootDir + path.sep) && filePath !== rootDir) {
        res.writeHead(403)
        res.end('Forbidden')
        return
      }
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(rootDir, 'index.html')
      }
      const ext = path.extname(filePath).toLowerCase()
      const contentType = DESKTOP_MIME_TYPES[ext] || 'application/octet-stream'
      const content = fs.readFileSync(filePath)
      res.writeHead(200, {
        'Content-Type': contentType,
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff'
      })
      res.end(content)
    } catch {
      res.writeHead(500)
      res.end('Internal Error')
    }
  })

  return new Promise((resolve, reject) => {
    const tryListen = (port) => {
      server.once('error', (err) => {
        if (err && err.code === 'EADDRINUSE' && port !== 0) {
          tryListen(0)
        } else {
          reject(err)
        }
      })
      server.listen(port, '127.0.0.1', () => {
        const addr = server.address()
        const activePort = typeof addr === 'object' && addr ? addr.port : port
        desktopUiServer = server
        desktopUiOrigin = `http://localhost:${activePort}`
        resolve(desktopUiOrigin)
      })
    }
    tryListen(preferredPort)
  })
}

function sendToRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload)
  }
}

async function initDatabase() {
  const dbPath = resolveDatabasePath()
  db = new TentakDatabase(dbPath, resolveWasmPath())
  await db.init()

  bambu = new BambuService(path.dirname(dbPath))
  const cfg = db.getBambuSettings()
  lanServer = new LanServer({
    distDir: path.join(__dirname, '..', 'dist'),
    getDb: () => db,
    getBambu: () => bambu,
    onDataChanged: (method) => {
      sendToRenderer('lan:dataChanged', { method, at: Date.now() })
    }
  })
  try {
    await lanServer.start(3847)
  } catch (err) {
    console.warn('Servidor LAN não iniciado automaticamente:', err?.message)
  }

  if (cfg) {
    if (!cfg.studio_exe_path) {
      const detected = bambu.detectBambuStudioExe()
      if (detected) db.saveBambuSettings({ ...cfg, studio_exe_path: detected })
    }
    if (cfg.watch_enabled && cfg.watch_folder) {
      bambu.startWatchFolder(cfg.watch_folder, (fileInfo) => {
        sendToRenderer('bambu:fileDetected', fileInfo)
      })
    }
    if (cfg.auto_connect && cfg.printer_ip && cfg.printer_serial && cfg.printer_access_code) {
      startBambuMqtt(cfg)
    }
  }
}

function startBambuMqtt(cfg) {
  const resolvedCfg = {
    ...cfg,
    printer_access_code: decryptAccessCode(cfg?.printer_access_code)
  }
  return bambu.connectPrinter(resolvedCfg, {
    onStatus: (status) => {
      sendToRenderer('bambu:printerStatus', status)
    },
    onPrintFinished: (status) => {
      const currentCfg = db.getBambuSettings()
      sendToRenderer('bambu:printFinished', {
        status,
        autoDeductEnabled: Boolean(currentCfg && currentCfg.auto_deduct_on_finish)
      })
    }
  })
}

function registerIpcHandlers() {
  ipcMain.handle('db:getDashboard', () => db.getDashboardSummary())
  ipcMain.handle('db:getDbPath', () => db.dbPath)
  ipcMain.handle('db:openDbFolder', () => {
    shell.showItemInFolder(db.dbPath)
    return true
  })
  ipcMain.handle('db:exportBackup', async () => {
    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Exportar Backup do Banco SQLite',
      defaultPath: `makerops-backup-${new Date().toISOString().slice(0, 10)}.sqlite`,
      filters: [{ name: 'SQLite Database', extensions: ['sqlite', 'db'] }]
    })
    if (res.canceled || !res.filePath) return { canceled: true }
    db.persist()
    fs.copyFileSync(db.dbPath, res.filePath)
    return { canceled: false, filePath: res.filePath }
  })

  // Energia
  ipcMain.handle('db:getEnergy', () => db.getEnergySettings())
  ipcMain.handle('db:listEnergyHistory', (_e, limit) => db.listEnergyHistory(limit))
  ipcMain.handle('db:saveEnergy', (_e, payload) => db.saveEnergySettings(payload))

  // Filamentos
  ipcMain.handle('db:listFilaments', (_e, includeInactive) => db.listFilaments(includeInactive))
  ipcMain.handle('db:createFilament', (_e, data) => db.createFilament(data))
  ipcMain.handle('db:updateFilament', (_e, id, data) => db.updateFilament(id, data))
  ipcMain.handle('db:adjustFilamentWeight', (_e, id, delta, type, notes) =>
    db.adjustFilamentWeight(id, delta, type, notes)
  )
  ipcMain.handle('db:deleteFilament', (_e, id) => db.deleteFilament(id))
  ipcMain.handle('db:listFilamentMovements', (_e, filamentId, limit) =>
    db.listFilamentMovements(filamentId, limit)
  )

  // Estoque Geral
  ipcMain.handle('db:listInventory', () => db.listInventoryItems())
  ipcMain.handle('db:createInventory', (_e, data) => db.createInventoryItem(data))
  ipcMain.handle('db:updateInventory', (_e, id, data) => db.updateInventoryItem(id, data))
  ipcMain.handle('db:adjustInventory', (_e, id, delta, type, notes) =>
    db.adjustInventoryQuantity(id, delta, type, notes)
  )
  ipcMain.handle('db:restockInventory', (_e, id, data) => db.restockInventoryItem(id, data))
  ipcMain.handle('db:listInventoryMovements', (_e, itemId, limit) => db.listInventoryMovements(itemId, limit))
  ipcMain.handle('db:deleteInventory', (_e, id) => db.deleteInventoryItem(id))

  // Impressões & Orçamentos
  ipcMain.handle('db:listPrintJobs', () => db.listPrintJobs())
  ipcMain.handle('db:createPrintJob', (_e, data) => db.createPrintJob(data))
  ipcMain.handle('db:updatePrintJob', (_e, id, data) => db.updatePrintJob(id, data))
  ipcMain.handle('db:updatePrintJobStatus', (_e, id, status) =>
    db.updatePrintJobStatus(id, status)
  )
  ipcMain.handle('db:deductPrintJobFilaments', (_e, id) => db.deductPrintJobFilaments(id))
  ipcMain.handle('db:restorePrintJobFilaments', (_e, id) => db.restorePrintJobFilaments(id))
  ipcMain.handle('db:deletePrintJob', (_e, id) => db.deletePrintJob(id))

  // Gravação a Laser
  ipcMain.handle('db:getLaserSettings', () => db.getLaserSettings())
  ipcMain.handle('db:saveLaserSettings', (_e, payload) => db.saveLaserSettings(payload))
  ipcMain.handle('db:listLaserJobs', () => db.listLaserJobs())
  ipcMain.handle('db:createLaserJob', (_e, data) => db.createLaserJob(data))
  ipcMain.handle('db:updateLaserJob', (_e, id, data) => db.updateLaserJob(id, data))
  ipcMain.handle('db:updateLaserJobStatus', (_e, id, status) => db.updateLaserJobStatus(id, status))
  ipcMain.handle('db:deleteLaserJob', (_e, id) => db.deleteLaserJob(id))

  // ==================== BAMBU STUDIO & LAN MQTT ====================
  ipcMain.handle('bambu:getSettings', () => {
    return maskBambuSettings(db.getBambuSettings())
  })

  ipcMain.handle('bambu:saveSettings', (_e, payload) => {
    const current = db.getBambuSettings() || {}
    const incomingCode = String(payload?.printer_access_code || '').trim()
    const nextCode = payload?.clear_access_code
      ? ''
      : incomingCode
        ? encryptAccessCode(incomingCode)
        : current.printer_access_code || ''
    const saved = db.saveBambuSettings({ ...payload, printer_access_code: nextCode })
    if (saved.watch_enabled && saved.watch_folder) {
      bambu.startWatchFolder(saved.watch_folder, (fileInfo) => {
        sendToRenderer('bambu:fileDetected', fileInfo)
      })
    } else {
      bambu.stopWatchFolder()
    }
    return maskBambuSettings(saved)
  })

  ipcMain.handle('bambu:selectStudioExe', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Selecionar executável do Bambu Studio',
      filters: [{ name: 'Executável Windows', extensions: ['exe'] }],
      properties: ['openFile']
    })
    if (res.canceled || !res.filePaths?.length) return { canceled: true }
    return { canceled: false, path: res.filePaths[0] }
  })

  ipcMain.handle('bambu:selectWatchFolder', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Selecionar pasta monitorada de projetos (.3mf / .gcode)',
      properties: ['openDirectory']
    })
    if (res.canceled || !res.filePaths?.length) return { canceled: true }
    return { canceled: false, path: res.filePaths[0] }
  })

  ipcMain.handle('bambu:openInStudio', (_e, fileName, bytes) => {
    const cfg = db.getBambuSettings()
    return bambu.openInBambuStudio(fileName, bytes, cfg?.studio_exe_path || '')
  })

  ipcMain.handle('bambu:openExistingInStudio', (_e, filePath) => {
    const cfg = db.getBambuSettings()
    const allowedFolders = [cfg?.watch_folder, path.join(bambu.dataDir, 'exports')].filter(Boolean)
    return bambu.openExistingFileInStudio(filePath, cfg?.studio_exe_path || '', allowedFolders)
  })

  ipcMain.handle('bambu:listWatchFiles', () => {
    const cfg = db.getBambuSettings()
    return bambu.listWatchFolderFiles(cfg?.watch_folder || '')
  })

  ipcMain.handle('bambu:readLocalFile', (_e, fullPath) => {
    const cfg = db.getBambuSettings()
    return bambu.readLocalFileBase64(fullPath, [cfg?.watch_folder].filter(Boolean))
  })

  ipcMain.handle('bambu:connectPrinter', (_e, overrideCfg) => {
    let cfg
    if (overrideCfg) {
      const current = db.getBambuSettings() || {}
      const incomingCode = String(overrideCfg.printer_access_code || '').trim()
      const nextCode = overrideCfg.clear_access_code
        ? ''
        : incomingCode
          ? encryptAccessCode(incomingCode)
          : current.printer_access_code || ''
      cfg = db.saveBambuSettings({ ...overrideCfg, printer_access_code: nextCode })
    } else {
      cfg = db.getBambuSettings()
    }
    return startBambuMqtt(cfg)
  })

  ipcMain.handle('bambu:disconnectPrinter', () => {
    return bambu.disconnectPrinter()
  })

  ipcMain.handle('bambu:getPrinterStatus', () => {
    return bambu.getPrinterStatus()
  })

  ipcMain.handle('bambu:listAmsLinks', () => db.listAmsSlotLinks())
  ipcMain.handle('bambu:setAmsLink', (_e, slotKey, filamentId) =>
    db.setAmsSlotLink(slotKey, filamentId)
  )

  ipcMain.handle('bambu:exportCloudSettings', (_e, workspaceUid) => {
    const uid = String(workspaceUid || '').trim()
    if (!uid) return null
    const cfg = db.getBambuSettings()
    if (!cfg) return null
    const plainCode = decryptAccessCode(cfg.printer_access_code)
    return {
      printer_name: String(cfg.printer_name || 'Bambu Lab').trim(),
      printer_ip: String(cfg.printer_ip || '').trim(),
      printer_serial: String(cfg.printer_serial || '').trim(),
      printer_access_code_enc: plainCode ? encryptCloudSecret(plainCode, uid) : '',
      has_access_code: Boolean(plainCode),
      auto_connect: cfg.auto_connect ? 1 : 0,
      auto_deduct_on_finish:
        cfg.auto_deduct_on_finish !== undefined ? (cfg.auto_deduct_on_finish ? 1 : 0) : 1,
      updated_at: cfg.updated_at || new Date().toISOString()
    }
  })

  ipcMain.handle('bambu:importCloudSettings', (_e, cloudCfg, workspaceUid) => {
    const uid = String(workspaceUid || '').trim()
    if (!uid || !cloudCfg || typeof cloudCfg !== 'object') {
      return { applied: false, settings: maskBambuSettings(db.getBambuSettings()) }
    }
    const local = db.getBambuSettings() || {}
    const cloudIp = String(cloudCfg.printer_ip || '').trim()
    const cloudSerial = String(cloudCfg.printer_serial || '').trim()
    const cloudPlainCode = cloudCfg.printer_access_code_enc
      ? decryptCloudSecret(cloudCfg.printer_access_code_enc, uid)
      : ''

    const localIncomplete =
      !String(local.printer_ip || '').trim() || !String(local.printer_access_code || '').trim()
    const cloudTime = Date.parse(cloudCfg.updated_at || '') || 0
    const localTime = Date.parse(local.updated_at || '') || 0
    const cloudIsNewer = cloudTime > 0 && cloudTime > localTime

    if (!cloudIp || (!localIncomplete && !cloudIsNewer)) {
      return { applied: false, settings: maskBambuSettings(local) }
    }

    const nextAccessCode = cloudPlainCode
      ? encryptAccessCode(cloudPlainCode)
      : local.printer_access_code || ''

    const saved = db.saveBambuSettings({
      studio_exe_path: local.studio_exe_path || '',
      watch_folder: local.watch_folder || '',
      watch_enabled: local.watch_enabled ? 1 : 0,
      printer_name: String(cloudCfg.printer_name || local.printer_name || 'Bambu Lab').trim(),
      printer_ip: cloudIp,
      printer_serial: cloudSerial || String(local.printer_serial || '').trim(),
      printer_access_code: nextAccessCode,
      auto_connect:
        cloudCfg.auto_connect !== undefined
          ? cloudCfg.auto_connect
            ? 1
            : 0
          : local.auto_connect
            ? 1
            : 0,
      auto_deduct_on_finish:
        cloudCfg.auto_deduct_on_finish !== undefined
          ? cloudCfg.auto_deduct_on_finish
            ? 1
            : 0
          : local.auto_deduct_on_finish !== undefined
            ? local.auto_deduct_on_finish
              ? 1
              : 0
            : 1
    })

    if (
      saved.auto_connect &&
      saved.printer_ip &&
      saved.printer_serial &&
      saved.printer_access_code &&
      bambu &&
      !bambu.getPrinterStatus()?.connected
    ) {
      startBambuMqtt(saved)
    }

    return { applied: true, settings: maskBambuSettings(saved) }
  })

  // ==================== SERVIDOR LAN / ACESSO QR CODE ====================
  ipcMain.handle('lan:getStatus', async () => {
    if (!lanServer) return { running: false, addresses: [] }
    return lanServer.getStatus()
  })

  ipcMain.handle('lan:start', async () => {
    if (!lanServer) return { running: false, addresses: [] }
    return lanServer.start(3847)
  })

  ipcMain.handle('lan:stop', async () => {
    if (!lanServer) return { running: false, addresses: [] }
    return lanServer.stop()
  })

  ipcMain.handle('lan:selectIp', async (_e, ip) => {
    if (!lanServer) return { running: false, addresses: [] }
    lanServer.setPreferredIp(ip)
    return lanServer.getStatus()
  })

  ipcMain.handle('lan:regenerateToken', async () => {
    if (!lanServer) return { running: false, addresses: [] }
    lanServer.regenerateToken()
    return lanServer.getStatus()
  })

  // Atualizações automáticas (GitHub Releases + verificação SHA-256)
  if (!updateService) {
    updateService = new UpdateService({ currentVersion: app.getVersion() })
  }
  ipcMain.handle('update:getAppVersion', () => app.getVersion())
  ipcMain.handle('update:check', async () => {
    try {
      return await updateService.checkForUpdates()
    } catch (err) {
      return {
        currentVersion: app.getVersion(),
        latestVersion: app.getVersion(),
        hasUpdate: false,
        error: err?.message || 'Não foi possível verificar atualizações.'
      }
    }
  })
  ipcMain.handle('update:downloadAndInstall', async (_e, updateInfo) => {
    const sendProgress = (payload) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('update:progress', payload)
      }
    }
    try {
      const downloaded = await updateService.downloadInstaller(updateInfo, { onProgress: sendProgress })
      sendProgress({
        stage: 'installing',
        percent: 100,
        downloadedBytes: downloaded.size,
        totalBytes: downloaded.size,
        message: 'Abrindo o instalador da nova versão...'
      })
      const openErr = await shell.openPath(downloaded.filePath)
      if (openErr) {
        throw new Error(`Não foi possível abrir o instalador: ${openErr}`)
      }
      setTimeout(() => {
        app.quit()
      }, 900)
      return { ok: true, filePath: downloaded.filePath, sha256: downloaded.sha256 }
    } catch (err) {
      sendProgress({
        stage: 'error',
        percent: 0,
        message: err?.message || 'Erro ao baixar ou iniciar a atualização.'
      })
      return { ok: false, error: err?.message || 'Erro ao baixar ou iniciar a atualização.' }
    }
  })
  ipcMain.handle('update:cancelDownload', () => {
    if (updateService) updateService.cancelDownload()
    return { ok: true }
  })
  ipcMain.handle('update:openReleasePage', async (_e, url) => {
    const safeUrl = String(url || '').trim()
    if (!/^https:\/\/github\.com\/EduardoSoutello\/makerops\b/i.test(safeUrl)) {
      return { ok: false, error: 'URL de release inválida.' }
    }
    await shell.openExternal(safeUrl)
    return { ok: true }
  })
}

function resolveAppIcon() {
  const ico = path.join(__dirname, '..', 'build', 'icon.ico');
  if (fs.existsSync(ico)) return ico;
  const png = path.join(__dirname, '..', 'dist', 'assets', 'makerops-icon.png');
  if (fs.existsSync(png)) return png;
  return undefined;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    title: 'MakerOps — Estoque, Precificação & Lab 3D',
    icon: resolveAppIcon(),
    backgroundColor: '#0b0c12',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isFirebaseAuthPopupUrl(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 680,
          autoHideMenuBar: true,
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true
          }
        }
      }
    }
    if (isAllowedExternalUrl(url)) {
      shell.openExternal(url)
    }
    return { action: 'deny' }
  })

  const devUrl = process.env.VITE_DEV_SERVER_URL
  const appOrigin = devUrl || desktopUiOrigin
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    const isAllowedLocal = appOrigin
      ? targetUrl.startsWith(appOrigin)
      : targetUrl.startsWith('file://')
    if (!isAllowedLocal) {
      event.preventDefault()
      if (isAllowedExternalUrl(targetUrl)) {
        shell.openExternal(targetUrl)
      }
    }
  })

  if (devUrl) {
    mainWindow.loadURL(devUrl)
  } else if (desktopUiOrigin) {
    mainWindow.loadURL(desktopUiOrigin)
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
  }
}

app.whenReady().then(async () => {
  await initDatabase()
  if (!process.env.VITE_DEV_SERVER_URL) {
    try {
      await startDesktopUiServer(path.join(__dirname, '..', 'dist'), 3948)
    } catch (err) {
      console.warn('Servidor HTTP local da UI não iniciado, usando fallback file://:', err?.message)
    }
  }
  registerIpcHandlers()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (desktopUiServer) {
    try {
      desktopUiServer.close()
    } catch {
      // ignore
    }
    desktopUiServer = null
  }
  if (lanServer) {
    lanServer.stop().catch(() => {})
  }
  if (bambu) {
    bambu.stopWatchFolder()
    bambu.disconnectPrinter()
  }
  if (process.platform !== 'darwin') app.quit()
})
