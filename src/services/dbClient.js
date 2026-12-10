// Cliente unificado: usa IPC (Electron) no desktop ou HTTP/RPC (/api/rpc) quando acessado via QR Code na rede local

const isElectron = typeof window !== 'undefined' && Boolean(window.tentakDB)

function getLanToken() {
  if (typeof window === 'undefined') return ''
  try {
    const params = new URLSearchParams(window.location.search)
    const fromUrl = params.get('token')
    if (fromUrl) {
      window.localStorage.setItem('makerops_lan_token', fromUrl)
      params.delete('token')
      const cleanQuery = params.toString()
      const cleanUrl = window.location.pathname + (cleanQuery ? `?${cleanQuery}` : '') + window.location.hash
      window.history.replaceState({}, '', cleanUrl)
      return fromUrl
    }
    return window.localStorage.getItem('makerops_lan_token') || ''
  } catch {
    return ''
  }
}

async function callLanRpc(method, args = [], fallbackValue = null) {
  const token = getLanToken()
  if (!token) return fallbackValue
  try {
    const res = await fetch('/api/rpc', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-makerops-token': token
      },
      body: JSON.stringify({ method, args })
    })
    const json = await res.json().catch(() => null)
    if (!res.ok || !json?.ok) {
      if (res.status === 401) {
        console.warn('Token da rede local expirado ou inválido.')
      }
      return fallbackValue
    }
    return json.data
  } catch {
    return fallbackValue
  }
}

const isRemoteLan = !isElectron && typeof window !== 'undefined' && Boolean(getLanToken())

export const dbClient = {
  isElectron,
  isRemoteLan,

  async getDashboard() {
    if (isElectron) return window.tentakDB.getDashboard()
    const remote = await callLanRpc('getDashboard', [], null)
    if (remote) return remote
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

  getEnergy: () => (isElectron ? window.tentakDB.getEnergy() : callLanRpc('getEnergy', [], null)),
  listEnergyHistory: (limit = 30) =>
    isElectron ? window.tentakDB.listEnergyHistory(limit) : callLanRpc('listEnergyHistory', [limit], []),
  saveEnergy: (payload) =>
    isElectron ? window.tentakDB.saveEnergy(payload) : callLanRpc('saveEnergy', [payload], payload),

  listFilaments: (includeInactive = false) =>
    isElectron ? window.tentakDB.listFilaments(includeInactive) : callLanRpc('listFilaments', [includeInactive], []),
  createFilament: (data) =>
    isElectron ? window.tentakDB.createFilament(data) : callLanRpc('createFilament', [data], data),
  updateFilament: (id, data) =>
    isElectron ? window.tentakDB.updateFilament(id, data) : callLanRpc('updateFilament', [id, data], data),
  adjustFilamentWeight: (id, delta, type, notes) =>
    isElectron
      ? window.tentakDB.adjustFilamentWeight(id, delta, type, notes)
      : callLanRpc('adjustFilamentWeight', [id, delta, type, notes], null),
  deleteFilament: (id) =>
    isElectron ? window.tentakDB.deleteFilament(id) : callLanRpc('deleteFilament', [id], { deleted: true }),
  listFilamentMovements: (filamentId = null, limit = 50) =>
    isElectron
      ? window.tentakDB.listFilamentMovements(filamentId, limit)
      : callLanRpc('listFilamentMovements', [filamentId, limit], []),

  listInventory: () => (isElectron ? window.tentakDB.listInventory() : callLanRpc('listInventory', [], [])),
  createInventory: (data) =>
    isElectron ? window.tentakDB.createInventory(data) : callLanRpc('createInventory', [data], data),
  updateInventory: (id, data) =>
    isElectron ? window.tentakDB.updateInventory(id, data) : callLanRpc('updateInventory', [id, data], data),
  adjustInventory: (id, delta, type, notes) =>
    isElectron
      ? window.tentakDB.adjustInventory(id, delta, type, notes)
      : callLanRpc('adjustInventory', [id, delta, type, notes], null),
  restockInventory: (id, data) =>
    isElectron
      ? window.tentakDB.restockInventory(id, data)
      : callLanRpc('restockInventory', [id, data], null),
  listInventoryMovements: (itemId) =>
    isElectron
      ? window.tentakDB.listInventoryMovements(itemId)
      : callLanRpc('listInventoryMovements', [itemId], []),
  deleteInventory: (id) =>
    isElectron ? window.tentakDB.deleteInventory(id) : callLanRpc('deleteInventory', [id], { deleted: true }),

  listPrintJobs: () => (isElectron ? window.tentakDB.listPrintJobs() : callLanRpc('listPrintJobs', [], [])),
  createPrintJob: (data) =>
    isElectron ? window.tentakDB.createPrintJob(data) : callLanRpc('createPrintJob', [data], data),
  updatePrintJobStatus: (id, status) =>
    isElectron
      ? window.tentakDB.updatePrintJobStatus(id, status)
      : callLanRpc('updatePrintJobStatus', [id, status], null),
  deductPrintJobFilaments: (id) =>
    isElectron
      ? window.tentakDB.deductPrintJobFilaments(id)
      : callLanRpc('deductPrintJobFilaments', [id], null),
  restorePrintJobFilaments: (id) =>
    isElectron
      ? window.tentakDB.restorePrintJobFilaments(id)
      : callLanRpc('restorePrintJobFilaments', [id], null),
  deletePrintJob: (id) =>
    isElectron ? window.tentakDB.deletePrintJob(id) : callLanRpc('deletePrintJob', [id], { deleted: true }),

  // Bambu Studio & Impressora LAN
  bambuGetSettings: () =>
    isElectron ? window.tentakDB.bambuGetSettings() : callLanRpc('bambuGetSettings', [], null),
  bambuSaveSettings: (payload) =>
    isElectron
      ? window.tentakDB.bambuSaveSettings(payload)
      : Promise.resolve({ ...payload, error: 'Alteração de configurações Bambu disponível apenas no computador.' }),
  bambuSelectStudioExe: () =>
    isElectron ? window.tentakDB.bambuSelectStudioExe() : Promise.resolve({ canceled: true }),
  bambuSelectWatchFolder: () =>
    isElectron ? window.tentakDB.bambuSelectWatchFolder() : Promise.resolve({ canceled: true }),
  bambuOpenInStudio: (fileName, bytes) =>
    isElectron
      ? window.tentakDB.bambuOpenInStudio(fileName, bytes)
      : Promise.resolve({
          ok: false,
          error: 'Abra o MakerOps no computador para enviar ao Bambu Studio.'
        }),
  bambuOpenExistingInStudio: (filePath) =>
    isElectron
      ? window.tentakDB.bambuOpenExistingInStudio(filePath)
      : Promise.resolve({ ok: false, error: 'Disponível apenas no computador.' }),
  bambuListWatchFiles: () =>
    isElectron ? window.tentakDB.bambuListWatchFiles() : callLanRpc('bambuListWatchFiles', [], []),
  bambuReadLocalFile: (fullPath) =>
    isElectron ? window.tentakDB.bambuReadLocalFile(fullPath) : Promise.resolve({ ok: false }),
  bambuConnectPrinter: (cfg) =>
    isElectron ? window.tentakDB.bambuConnectPrinter(cfg) : Promise.resolve(null),
  bambuDisconnectPrinter: () =>
    isElectron ? window.tentakDB.bambuDisconnectPrinter() : Promise.resolve(null),
  bambuGetPrinterStatus: () =>
    isElectron ? window.tentakDB.bambuGetPrinterStatus() : callLanRpc('bambuGetPrinterStatus', [], null),
  bambuListAmsLinks: () =>
    isElectron ? window.tentakDB.bambuListAmsLinks() : callLanRpc('bambuListAmsLinks', [], []),
  bambuSetAmsLink: (slotKey, filamentId) =>
    isElectron
      ? window.tentakDB.bambuSetAmsLink(slotKey, filamentId)
      : callLanRpc('bambuSetAmsLink', [slotKey, filamentId], []),

  onBambuFileDetected: (cb) =>
    isElectron ? window.tentakDB.onBambuFileDetected(cb) : () => {},
  onBambuPrinterStatus: (cb) =>
    isElectron ? window.tentakDB.onBambuPrinterStatus(cb) : () => {},
  onBambuPrintFinished: (cb) =>
    isElectron ? window.tentakDB.onBambuPrintFinished(cb) : () => {},

  // Servidor LAN / Acesso via QR Code
  lanGetStatus: () =>
    isElectron ? window.tentakDB.lanGetStatus() : Promise.resolve({ running: isRemoteLan, isRemoteClient: true }),
  lanStart: () => (isElectron ? window.tentakDB.lanStart() : Promise.resolve({ running: false })),
  lanStop: () => (isElectron ? window.tentakDB.lanStop() : Promise.resolve({ running: false })),
  lanSelectIp: (ip) => (isElectron ? window.tentakDB.lanSelectIp(ip) : Promise.resolve({ running: false })),
  lanRegenerateToken: () =>
    isElectron ? window.tentakDB.lanRegenerateToken() : Promise.resolve({ running: false }),
  onLanDataChanged: (cb) =>
    isElectron && window.tentakDB.onLanDataChanged ? window.tentakDB.onLanDataChanged(cb) : () => {}
}

export function formatBRL(val) {
  return (Number(val) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

export function formatGrams(g) {
  const n = Number(g) || 0
  if (n >= 1000) return `${(n / 1000).toFixed(2)} kg (${n.toFixed(0)} g)`
  return `${n.toFixed(1)} g`
}
