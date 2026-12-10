import { isFirebaseConfigured } from './firebaseConfig'
import { firestoreClient } from './firestoreClient'

// Cliente unificado:
// 1) Desktop Electron: SQLite local como padrão (ou Firebase Firestore se o usuário ativar o modo Nuvem)
// 2) Rede Local (QR Code): HTTP/RPC (/api/rpc) conectado ao SQLite do computador
// 3) Web (Vercel): Firebase Firestore + Firebase Auth isolado em users/{uid}/...
// Importante: bambu_settings (incluindo printer_access_code) NUNCA vai para a nuvem.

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
      const cleanUrl = window.location.pathname + (cleanQuery ? '?' + cleanQuery : '') + window.location.hash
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
const isWebMode = !isElectron && !isRemoteLan

let activeCloudUser = null
let preferredDesktopMode =
  typeof window !== 'undefined' ? window.localStorage.getItem('makerops_storage_mode') || 'local' : 'local'

function useFirestore() {
  if (!activeCloudUser || !isFirebaseConfigured()) return false
  if (isWebMode) return true
  if (isElectron && preferredDesktopMode === 'firebase') return true
  return false
}

const EMPTY_DASHBOARD = {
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

export const dbClient = {
  isElectron,
  isRemoteLan,
  isWebMode,
  isFirebaseConfigured,

  setCloudUser(user) {
    activeCloudUser = user || null
  },

  getCloudUser() {
    return activeCloudUser
  },

  getStorageMode() {
    if (useFirestore()) return 'firebase'
    if (isRemoteLan) return 'lan'
    if (isElectron) return 'local'
    return 'web-unauth'
  },

  setDesktopStorageMode(mode) {
    preferredDesktopMode = mode === 'firebase' ? 'firebase' : 'local'
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem('makerops_storage_mode', preferredDesktopMode)
      } catch {
        // ignore
      }
    }
  },

  async migrateLocalToCloud() {
    if (!isElectron) throw new Error('Migração disponível apenas no aplicativo Desktop.')
    if (!activeCloudUser) throw new Error('Faça login no Firebase antes de migrar.')
    const [energy, filaments, inventory, jobs] = await Promise.all([
      window.tentakDB.getEnergy(),
      window.tentakDB.listFilaments(true),
      window.tentakDB.listInventory(),
      window.tentakDB.listPrintJobs()
    ])
    // bambu_settings nunca é incluído na migração
    return firestoreClient.migrateLocalSnapshot(activeCloudUser.uid, {
      energy,
      filaments: filaments || [],
      inventory: inventory || [],
      jobs: jobs || []
    })
  },

  async getDashboard() {
    if (useFirestore()) return firestoreClient.getDashboard(activeCloudUser.uid)
    if (isElectron) return window.tentakDB.getDashboard()
    const remote = await callLanRpc('getDashboard', [], null)
    return remote || EMPTY_DASHBOARD
  },

  openDbFolder: () => (isElectron && !useFirestore() ? window.tentakDB.openDbFolder() : Promise.resolve(false)),

  exportBackup: () => {
    if (useFirestore()) return firestoreClient.exportBackup(activeCloudUser.uid)
    if (isElectron) return window.tentakDB.exportBackup()
    return Promise.resolve({ canceled: true })
  },

  getEnergy: () => {
    if (useFirestore()) return firestoreClient.getEnergy(activeCloudUser.uid)
    if (isElectron) return window.tentakDB.getEnergy()
    return callLanRpc('getEnergy', [], EMPTY_DASHBOARD.energy)
  },

  listEnergyHistory: (limit = 30) => {
    if (useFirestore()) return firestoreClient.listEnergyHistory(activeCloudUser.uid, limit)
    if (isElectron) return window.tentakDB.listEnergyHistory(limit)
    return callLanRpc('listEnergyHistory', [limit], [])
  },

  saveEnergy: (payload) => {
    if (useFirestore()) return firestoreClient.saveEnergy(activeCloudUser.uid, payload)
    if (isElectron) return window.tentakDB.saveEnergy(payload)
    return callLanRpc('saveEnergy', [payload], payload)
  },

  listFilaments: (includeInactive = false) => {
    if (useFirestore()) return firestoreClient.listFilaments(activeCloudUser.uid, includeInactive)
    if (isElectron) return window.tentakDB.listFilaments(includeInactive)
    return callLanRpc('listFilaments', [includeInactive], [])
  },

  createFilament: (data) => {
    if (useFirestore()) return firestoreClient.createFilament(activeCloudUser.uid, data)
    if (isElectron) return window.tentakDB.createFilament(data)
    return callLanRpc('createFilament', [data], data)
  },

  updateFilament: (id, data) => {
    if (useFirestore()) return firestoreClient.updateFilament(activeCloudUser.uid, id, data)
    if (isElectron) return window.tentakDB.updateFilament(id, data)
    return callLanRpc('updateFilament', [id, data], data)
  },

  adjustFilamentWeight: (id, delta, type, notes) => {
    if (useFirestore()) return firestoreClient.adjustFilamentWeight(activeCloudUser.uid, id, delta, type, notes)
    if (isElectron) return window.tentakDB.adjustFilamentWeight(id, delta, type, notes)
    return callLanRpc('adjustFilamentWeight', [id, delta, type, notes], null)
  },

  deleteFilament: (id) => {
    if (useFirestore()) return firestoreClient.deleteFilament(activeCloudUser.uid, id)
    if (isElectron) return window.tentakDB.deleteFilament(id)
    return callLanRpc('deleteFilament', [id], { deleted: true })
  },

  listFilamentMovements: (filamentId, limit = 50) => {
    if (useFirestore()) return firestoreClient.listFilamentMovements(activeCloudUser.uid, filamentId, limit)
    if (isElectron) return window.tentakDB.listFilamentMovements(filamentId, limit)
    return callLanRpc('listFilamentMovements', [filamentId, limit], [])
  },

  listInventory: () => {
    if (useFirestore()) return firestoreClient.listInventory(activeCloudUser.uid)
    if (isElectron) return window.tentakDB.listInventory()
    return callLanRpc('listInventory', [], [])
  },

  createInventory: (data) => {
    if (useFirestore()) return firestoreClient.createInventory(activeCloudUser.uid, data)
    if (isElectron) return window.tentakDB.createInventory(data)
    return callLanRpc('createInventory', [data], data)
  },

  updateInventory: (id, data) => {
    if (useFirestore()) return firestoreClient.updateInventory(activeCloudUser.uid, id, data)
    if (isElectron) return window.tentakDB.updateInventory(id, data)
    return callLanRpc('updateInventory', [id, data], data)
  },

  adjustInventory: (id, delta, type, notes) => {
    if (useFirestore()) return firestoreClient.adjustInventory(activeCloudUser.uid, id, delta, type, notes)
    if (isElectron) return window.tentakDB.adjustInventory(id, delta, type, notes)
    return callLanRpc('adjustInventory', [id, delta, type, notes], null)
  },

  restockInventory: (id, data) => {
    if (useFirestore()) return firestoreClient.restockInventory(activeCloudUser.uid, id, data)
    if (isElectron) return window.tentakDB.restockInventory(id, data)
    return callLanRpc('restockInventory', [id, data], null)
  },

  listInventoryMovements: (itemId) => {
    if (useFirestore()) return firestoreClient.listInventoryMovements(activeCloudUser.uid, itemId)
    if (isElectron) return window.tentakDB.listInventoryMovements(itemId)
    return callLanRpc('listInventoryMovements', [itemId], [])
  },

  deleteInventory: (id) => {
    if (useFirestore()) return firestoreClient.deleteInventory(activeCloudUser.uid, id)
    if (isElectron) return window.tentakDB.deleteInventory(id)
    return callLanRpc('deleteInventory', [id], { deleted: true })
  },

  listPrintJobs: () => {
    if (useFirestore()) return firestoreClient.listPrintJobs(activeCloudUser.uid)
    if (isElectron) return window.tentakDB.listPrintJobs()
    return callLanRpc('listPrintJobs', [], [])
  },

  createPrintJob: (data) => {
    if (useFirestore()) return firestoreClient.createPrintJob(activeCloudUser.uid, data)
    if (isElectron) return window.tentakDB.createPrintJob(data)
    return callLanRpc('createPrintJob', [data], data)
  },

  updatePrintJobStatus: (id, status) => {
    if (useFirestore()) return firestoreClient.updatePrintJobStatus(activeCloudUser.uid, id, status)
    if (isElectron) return window.tentakDB.updatePrintJobStatus(id, status)
    return callLanRpc('updatePrintJobStatus', [id, status], null)
  },

  deductPrintJobFilaments: (id) => {
    if (useFirestore()) return firestoreClient.deductPrintJobFilaments(activeCloudUser.uid, id)
    if (isElectron) return window.tentakDB.deductPrintJobFilaments(id)
    return callLanRpc('deductPrintJobFilaments', [id], null)
  },

  restorePrintJobFilaments: (id) => {
    if (useFirestore()) return firestoreClient.restorePrintJobFilaments(activeCloudUser.uid, id)
    if (isElectron) return window.tentakDB.restorePrintJobFilaments(id)
    return callLanRpc('restorePrintJobFilaments', [id], null)
  },

  deletePrintJob: (id) => {
    if (useFirestore()) return firestoreClient.deletePrintJob(activeCloudUser.uid, id)
    if (isElectron) return window.tentakDB.deletePrintJob(id)
    return callLanRpc('deletePrintJob', [id], { deleted: true })
  },

  // Bambu Studio & Impressora LAN — SEMPRE local/Desktop (nunca vai para o Firebase)
  bambuGetSettings: () =>
    isElectron
      ? window.tentakDB.bambuGetSettings()
      : isRemoteLan
        ? callLanRpc('bambuGetSettings', [], null)
        : Promise.resolve(null),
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
    isElectron
      ? window.tentakDB.bambuListWatchFiles()
      : isRemoteLan
        ? callLanRpc('bambuListWatchFiles', [], [])
        : Promise.resolve([]),
  bambuReadLocalFile: (fullPath) =>
    isElectron ? window.tentakDB.bambuReadLocalFile(fullPath) : Promise.resolve({ ok: false }),
  bambuConnectPrinter: (cfg) =>
    isElectron ? window.tentakDB.bambuConnectPrinter(cfg) : Promise.resolve(null),
  bambuDisconnectPrinter: () =>
    isElectron ? window.tentakDB.bambuDisconnectPrinter() : Promise.resolve(null),
  bambuGetPrinterStatus: () =>
    isElectron
      ? window.tentakDB.bambuGetPrinterStatus()
      : isRemoteLan
        ? callLanRpc('bambuGetPrinterStatus', [], null)
        : Promise.resolve(null),
  bambuListAmsLinks: () =>
    isElectron
      ? window.tentakDB.bambuListAmsLinks()
      : isRemoteLan
        ? callLanRpc('bambuListAmsLinks', [], [])
        : Promise.resolve([]),
  bambuSetAmsLink: (slotKey, filamentId) =>
    isElectron
      ? window.tentakDB.bambuSetAmsLink(slotKey, filamentId)
      : isRemoteLan
        ? callLanRpc('bambuSetAmsLink', [slotKey, filamentId], [])
        : Promise.resolve([]),

  onBambuFileDetected: (cb) => (isElectron ? window.tentakDB.onBambuFileDetected(cb) : () => {}),
  onBambuPrinterStatus: (cb) => (isElectron ? window.tentakDB.onBambuPrinterStatus(cb) : () => {}),
  onBambuPrintFinished: (cb) => (isElectron ? window.tentakDB.onBambuPrintFinished(cb) : () => {}),

  // Servidor LAN / Acesso via QR Code — SEMPRE Desktop
  lanGetStatus: () =>
    isElectron ? window.tentakDB.lanGetStatus() : Promise.resolve({ running: isRemoteLan, isRemoteClient: true }),
  lanStart: () => (isElectron ? window.tentakDB.lanStart() : Promise.resolve({ running: false })),
  lanStop: () => (isElectron ? window.tentakDB.lanStop() : Promise.resolve({ running: false })),
  lanSelectIp: (ip) => (isElectron ? window.tentakDB.lanSelectIp(ip) : Promise.resolve({ running: false })),
  lanRegenerateToken: () => (isElectron ? window.tentakDB.lanRegenerateToken() : Promise.resolve({ running: false })),
  onLanDataChanged: (cb) =>
    isElectron && window.tentakDB.onLanDataChanged ? window.tentakDB.onLanDataChanged(cb) : () => {}
}

export function formatBRL(val) {
  return (Number(val) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

export function formatGrams(g) {
  const n = Number(g) || 0
  if (n >= 1000) return (n / 1000).toFixed(2) + ' kg (' + n.toFixed(0) + ' g)'
  return n.toFixed(1) + ' g'
}
