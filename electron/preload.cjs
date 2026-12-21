const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('tentakDB', {
  getDashboard: () => ipcRenderer.invoke('db:getDashboard'),
  getDbPath: () => ipcRenderer.invoke('db:getDbPath'),
  openDbFolder: () => ipcRenderer.invoke('db:openDbFolder'),
  exportBackup: () => ipcRenderer.invoke('db:exportBackup'),

  getEnergy: () => ipcRenderer.invoke('db:getEnergy'),
  listEnergyHistory: (limit) => ipcRenderer.invoke('db:listEnergyHistory', limit),
  saveEnergy: (payload) => ipcRenderer.invoke('db:saveEnergy', payload),

  listFilaments: (includeInactive) => ipcRenderer.invoke('db:listFilaments', includeInactive),
  createFilament: (data) => ipcRenderer.invoke('db:createFilament', data),
  updateFilament: (id, data) => ipcRenderer.invoke('db:updateFilament', id, data),
  adjustFilamentWeight: (id, delta, type, notes) =>
    ipcRenderer.invoke('db:adjustFilamentWeight', id, delta, type, notes),
  deleteFilament: (id) => ipcRenderer.invoke('db:deleteFilament', id),
  listFilamentMovements: (filamentId, limit) =>
    ipcRenderer.invoke('db:listFilamentMovements', filamentId, limit),

  listInventory: () => ipcRenderer.invoke('db:listInventory'),
  createInventory: (data) => ipcRenderer.invoke('db:createInventory', data),
  updateInventory: (id, data) => ipcRenderer.invoke('db:updateInventory', id, data),
  adjustInventory: (id, delta, type, notes) =>
    ipcRenderer.invoke('db:adjustInventory', id, delta, type, notes),
  restockInventory: (id, data) => ipcRenderer.invoke('db:restockInventory', id, data),
  listInventoryMovements: (itemId, limit) => ipcRenderer.invoke('db:listInventoryMovements', itemId, limit),
  deleteInventory: (id) => ipcRenderer.invoke('db:deleteInventory', id),

  lanGetStatus: () => ipcRenderer.invoke('lan:getStatus'),
  lanStart: () => ipcRenderer.invoke('lan:start'),
  lanStop: () => ipcRenderer.invoke('lan:stop'),
  lanSelectIp: (ip) => ipcRenderer.invoke('lan:selectIp', ip),
  lanRegenerateToken: () => ipcRenderer.invoke('lan:regenerateToken'),
  onLanDataChanged: (cb) => {
    const handler = (_, data) => cb(data)
    ipcRenderer.on('lan:dataChanged', handler)
    return () => ipcRenderer.removeListener('lan:dataChanged', handler)
  },

  listPrintJobs: () => ipcRenderer.invoke('db:listPrintJobs'),
  createPrintJob: (data) => ipcRenderer.invoke('db:createPrintJob', data),
  updatePrintJob: (id, data) => ipcRenderer.invoke('db:updatePrintJob', id, data),
  updatePrintJobStatus: (id, status) => ipcRenderer.invoke('db:updatePrintJobStatus', id, status),
  deductPrintJobFilaments: (id) => ipcRenderer.invoke('db:deductPrintJobFilaments', id),
  restorePrintJobFilaments: (id) => ipcRenderer.invoke('db:restorePrintJobFilaments', id),
  deletePrintJob: (id) => ipcRenderer.invoke('db:deletePrintJob', id),

  getLaserSettings: () => ipcRenderer.invoke('db:getLaserSettings'),
  saveLaserSettings: (payload) => ipcRenderer.invoke('db:saveLaserSettings', payload),
  listLaserJobs: () => ipcRenderer.invoke('db:listLaserJobs'),
  createLaserJob: (data) => ipcRenderer.invoke('db:createLaserJob', data),
  updateLaserJob: (id, data) => ipcRenderer.invoke('db:updateLaserJob', id, data),
  updateLaserJobStatus: (id, status) => ipcRenderer.invoke('db:updateLaserJobStatus', id, status),
  deleteLaserJob: (id) => ipcRenderer.invoke('db:deleteLaserJob', id),

  // Bambu Studio & LAN MQTT
  bambuGetSettings: () => ipcRenderer.invoke('bambu:getSettings'),
  bambuSaveSettings: (payload) => ipcRenderer.invoke('bambu:saveSettings', payload),
  bambuSelectStudioExe: () => ipcRenderer.invoke('bambu:selectStudioExe'),
  bambuSelectWatchFolder: () => ipcRenderer.invoke('bambu:selectWatchFolder'),
  bambuOpenInStudio: (fileName, bytes) => ipcRenderer.invoke('bambu:openInStudio', fileName, bytes),
  bambuOpenExistingInStudio: (filePath) =>
    ipcRenderer.invoke('bambu:openExistingInStudio', filePath),
  bambuListWatchFiles: () => ipcRenderer.invoke('bambu:listWatchFiles'),
  bambuReadLocalFile: (fullPath) => ipcRenderer.invoke('bambu:readLocalFile', fullPath),
  bambuConnectPrinter: (cfg) => ipcRenderer.invoke('bambu:connectPrinter', cfg),
  bambuDisconnectPrinter: () => ipcRenderer.invoke('bambu:disconnectPrinter'),
  bambuGetPrinterStatus: () => ipcRenderer.invoke('bambu:getPrinterStatus'),
  bambuListAmsLinks: () => ipcRenderer.invoke('bambu:listAmsLinks'),
  bambuSetAmsLink: (slotKey, filamentId) => ipcRenderer.invoke('bambu:setAmsLink', slotKey, filamentId),
  bambuExportCloudSettings: (workspaceUid) => ipcRenderer.invoke('bambu:exportCloudSettings', workspaceUid),
  bambuImportCloudSettings: (cloudCfg, workspaceUid) =>
    ipcRenderer.invoke('bambu:importCloudSettings', cloudCfg, workspaceUid),

  onBambuFileDetected: (cb) => {
    const listener = (_e, data) => cb(data)
    ipcRenderer.on('bambu:fileDetected', listener)
    return () => ipcRenderer.removeListener('bambu:fileDetected', listener)
  },
  onBambuPrinterStatus: (cb) => {
    const listener = (_e, data) => cb(data)
    ipcRenderer.on('bambu:printerStatus', listener)
    return () => ipcRenderer.removeListener('bambu:printerStatus', listener)
  },
  onBambuPrintFinished: (cb) => {
    const listener = (_e, data) => cb(data)
    ipcRenderer.on('bambu:printFinished', listener)
    return () => ipcRenderer.removeListener('bambu:printFinished', listener)
  },

  // Atualizações automáticas (GitHub Releases)
  updateGetAppVersion: () => ipcRenderer.invoke('update:getAppVersion'),
  updateCheck: () => ipcRenderer.invoke('update:check'),
  updateDownloadAndInstall: (updateInfo) => ipcRenderer.invoke('update:downloadAndInstall', updateInfo),
  updateCancelDownload: () => ipcRenderer.invoke('update:cancelDownload'),
  updateOpenReleasePage: (url) => ipcRenderer.invoke('update:openReleasePage', url),
  onUpdateProgress: (cb) => {
    const listener = (_e, data) => cb(data)
    ipcRenderer.on('update:progress', listener)
    return () => ipcRenderer.removeListener('update:progress', listener)
  }
})
