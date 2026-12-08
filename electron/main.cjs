const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron')
const path = require('path')
const fs = require('fs')
const { TentakDatabase } = require('./database.cjs')

let mainWindow = null
let db = null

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

function resolveDatabasePath() {
  const baseDir = app.isPackaged
    ? path.join(path.dirname(process.execPath), 'data')
    : path.join(__dirname, '..', 'data')
  try {
    if (!fs.existsSync(baseDir)) {
      fs.mkdirSync(baseDir, { recursive: true })
    }
    const probe = path.join(baseDir, '.write-test')
    fs.writeFileSync(probe, 'ok')
    fs.unlinkSync(probe)
    return path.join(baseDir, 'makerops.sqlite')
  } catch {
    return path.join(app.getPath('userData'), 'makerops.sqlite')
  }
}

async function initDatabase() {
  const dbPath = resolveDatabasePath()
  db = new TentakDatabase(dbPath, resolveWasmPath())
  await db.init()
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
  ipcMain.handle('db:deleteInventory', (_e, id) => db.deleteInventoryItem(id))

  // Impressões & Orçamentos
  ipcMain.handle('db:listPrintJobs', () => db.listPrintJobs())
  ipcMain.handle('db:createPrintJob', (_e, data) => db.createPrintJob(data))
  ipcMain.handle('db:updatePrintJobStatus', (_e, id, status) =>
    db.updatePrintJobStatus(id, status)
  )
  ipcMain.handle('db:deductPrintJobFilaments', (_e, id) => db.deductPrintJobFilaments(id))
  ipcMain.handle('db:restorePrintJobFilaments', (_e, id) => db.restorePrintJobFilaments(id))
  ipcMain.handle('db:deletePrintJob', (_e, id) => db.deletePrintJob(id))
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    title: 'MakerOps — Estoque, Precificação & Lab 3D',
    backgroundColor: '#0b0c12',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  const devUrl = process.env.VITE_DEV_SERVER_URL
  if (devUrl) {
    mainWindow.loadURL(devUrl)
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
  }
}

app.whenReady().then(async () => {
  await initDatabase()
  registerIpcHandlers()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

