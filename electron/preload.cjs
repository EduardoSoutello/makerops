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
  deleteInventory: (id) => ipcRenderer.invoke('db:deleteInventory', id),

  listPrintJobs: () => ipcRenderer.invoke('db:listPrintJobs'),
  createPrintJob: (data) => ipcRenderer.invoke('db:createPrintJob', data),
  updatePrintJobStatus: (id, status) => ipcRenderer.invoke('db:updatePrintJobStatus', id, status),
  deductPrintJobFilaments: (id) => ipcRenderer.invoke('db:deductPrintJobFilaments', id),
  restorePrintJobFilaments: (id) => ipcRenderer.invoke('db:restorePrintJobFilaments', id),
  deletePrintJob: (id) => ipcRenderer.invoke('db:deletePrintJob', id)
})
