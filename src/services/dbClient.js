// Cliente unificado para comunicação com o banco SQLite no Electron (window.tentakDB)
// com fallback em memória caso rode isoladamente via Vite no navegador.

const isElectron = typeof window !== 'undefined' && Boolean(window.tentakDB)

export const dbClient = {
  isElectron,
  async getDashboard() {
    if (isElectron) return window.tentakDB.getDashboard()
    return {
      dbPath: 'Modo navegador (rode pelo aplicativo executável para persistência SQLite)',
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
    isElectron ? window.tentakDB.deletePrintJob(id) : Promise.resolve({ deleted: true })
}

export function formatBRL(val) {
  return (Number(val) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

export function formatGrams(g) {
  const n = Number(g) || 0
  if (n >= 1000) return `${(n / 1000).toFixed(2)} kg (${n.toFixed(0)} g)`
  return `${n.toFixed(1)} g`
}
