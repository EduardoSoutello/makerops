// Cliente unificado para comunicação com o banco SQLite e integrações Bambu no Electron (window.tentakDB)

const isElectron = typeof window !== 'undefined' && Boolean(window.tentakDB)

export const dbClient = {
  isElectron,
  async getDashboard() {
    if (isElectron) return window.tentakDB.getDashboard()
    return {
      dbPath: '',
      energy: {
        provider_name: 'Concessionária Local',
        calculation_mode: 'bill',
        total_bill_brl: 285,
        total_kwh_consumed: 300,
        extra_taxes_brl: 0,
        calculated_kwh_price: 0.95,
        default_printer_watts: 350,
        notes: ''
      },
      stats: {
        filamentCount: 0,
        totalFilamentGrams: 0,
        totalFilamentValue: 0,
        lowFilamentCount: 0,
        inventoryItemCount: 0,
        lowInventoryCount: 0,
        totalInventoryValue: 0,
        totalJobs: 0,
        activeJobsCount: 0,
        completedJobsCount: 0,
        totalRevenue: 0,
        totalProfit: 0
      },
      lowFilaments: [],
      lowItems: [],
      recentJobs: []
    }
  },
  openDbFolder: () => (isElectron ? window.tentakDB.openDbFolder() : Promise.resolve(false)),
  exportBackup: () =>
    isElectron ? window.tentakDB.exportBackup() : Promise.resolve({ canceled: true }),

  getEnergy: () => (isElectron ? window.tentakDB.getEnergy() : Promise.resolve(null)),
  listEnergyHistory: (limit = 30) =>
    isElectron ? window.tentakDB.listEnergyHistory(limit) : Promise.resolve([]),
  saveEnergy: (payload) =>
    isElectron ? window.tentakDB.saveEnergy(payload) : Promise.resolve(payload),

  listFilaments: (includeInactive = false) =>
    isElectron ? window.tentakDB.listFilaments(includeInactive) : Promise.resolve([]),
  createFilament: (data) =>
    isElectron ? window.tentakDB.createFilament(data) : Promise.resolve(data),
  updateFilament: (id, data) =>
    isElectron ? window.tentakDB.updateFilament(id, data) : Promise.resolve(data),
  adjustFilamentWeight: (id, delta, type, notes) =>
    isElectron ? window.tentakDB.adjustFilamentWeight(id, delta, type, notes) : Promise.resolve(null),
  deleteFilament: (id) =>
    isElectron ? window.tentakDB.deleteFilament(id) : Promise.resolve({ deleted: true }),
  listFilamentMovements: (filamentId = null, limit = 50) =>
    isElectron ? window.tentakDB.listFilamentMovements(filamentId, limit) : Promise.resolve([]),

  listInventory: () => (isElectron ? window.tentakDB.listInventory() : Promise.resolve([])),
  createInventory: (data) =>
    isElectron ? window.tentakDB.createInventory(data) : Promise.resolve(data),
  updateInventory: (id, data) =>
    isElectron ? window.tentakDB.updateInventory(id, data) : Promise.resolve(data),
  adjustInventory: (id, delta, type, notes) =>
    isElectron ? window.tentakDB.adjustInventory(id, delta, type, notes) : Promise.resolve(null),
  restockInventory: (id, data) =>
    isElectron ? window.tentakDB.restockInventory(id, data) : Promise.resolve(null),
  listInventoryMovements: (itemId) =>
    isElectron ? window.tentakDB.listInventoryMovements(itemId) : Promise.resolve([]),
  deleteInventory: (id) =>
    isElectron ? window.tentakDB.deleteInventory(id) : Promise.resolve({ deleted: true }),

  listPrintJobs: () => (isElectron ? window.tentakDB.listPrintJobs() : Promise.resolve([])),
  createPrintJob: (data) =>
    isElectron ? window.tentakDB.createPrintJob(data) : Promise.resolve(data),
  updatePrintJobStatus: (id, status) =>
    isElectron ? window.tentakDB.updatePrintJobStatus(id, status) : Promise.resolve(null),
  deductPrintJobFilaments: (id) =>
    isElectron ? window.tentakDB.deductPrintJobFilaments(id) : Promise.resolve(null),
  restorePrintJobFilaments: (id) =>
    isElectron ? window.tentakDB.restorePrintJobFilaments(id) : Promise.resolve(null),
  deletePrintJob: (id) =>
    isElectron ? window.tentakDB.deletePrintJob(id) : Promise.resolve({ deleted: true }),

  // Bambu Studio & Impressora LAN
  bambuGetSettings: () =>
    isElectron ? window.tentakDB.bambuGetSettings() : Promise.resolve(null),
  bambuSaveSettings: (payload) =>
    isElectron ? window.tentakDB.bambuSaveSettings(payload) : Promise.resolve(payload),
  bambuSelectStudioExe: () =>
    isElectron ? window.tentakDB.bambuSelectStudioExe() : Promise.resolve({ canceled: true }),
  bambuSelectWatchFolder: () =>
    isElectron ? window.tentakDB.bambuSelectWatchFolder() : Promise.resolve({ canceled: true }),
  bambuOpenInStudio: (fileName, bytes) =>
    isElectron
      ? window.tentakDB.bambuOpenInStudio(fileName, bytes)
      : Promise.resolve({ ok: false, error: 'Disponível apenas no aplicativo desktop.' }),
  bambuOpenExistingInStudio: (filePath) =>
    isElectron
      ? window.tentakDB.bambuOpenExistingInStudio(filePath)
      : Promise.resolve({ ok: false, error: 'Disponível apenas no aplicativo desktop.' }),
  bambuListWatchFiles: () =>
    isElectron ? window.tentakDB.bambuListWatchFiles() : Promise.resolve([]),
  bambuReadLocalFile: (fullPath) =>
    isElectron ? window.tentakDB.bambuReadLocalFile(fullPath) : Promise.resolve({ ok: false }),
  bambuConnectPrinter: (cfg) =>
    isElectron ? window.tentakDB.bambuConnectPrinter(cfg) : Promise.resolve(null),
  bambuDisconnectPrinter: () =>
    isElectron ? window.tentakDB.bambuDisconnectPrinter() : Promise.resolve(null),
  bambuGetPrinterStatus: () =>
    isElectron ? window.tentakDB.bambuGetPrinterStatus() : Promise.resolve(null),
  bambuListAmsLinks: () =>
    isElectron ? window.tentakDB.bambuListAmsLinks() : Promise.resolve([]),
  bambuSetAmsLink: (slotKey, filamentId) =>
    isElectron ? window.tentakDB.bambuSetAmsLink(slotKey, filamentId) : Promise.resolve([]),

  onBambuFileDetected: (cb) =>
    isElectron ? window.tentakDB.onBambuFileDetected(cb) : () => {},
  onBambuPrinterStatus: (cb) =>
    isElectron ? window.tentakDB.onBambuPrinterStatus(cb) : () => {},
  onBambuPrintFinished: (cb) =>
    isElectron ? window.tentakDB.onBambuPrintFinished(cb) : () => {}
}

export function formatBRL(val) {
  return (Number(val) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

export function formatGrams(g) {
  const n = Number(g) || 0
  if (n >= 1000) return `${(n / 1000).toFixed(2)} kg (${n.toFixed(0)} g)`
  return `${n.toFixed(1)} g`
}
