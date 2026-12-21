import { isFirebaseConfigured } from './firebaseConfig'
import { firestoreClient } from './firestoreClient'

// Cliente unificado:
// 1) Desktop Electron: SQLite local como padrão (ou Firebase Firestore se o usuário ativar o modo Nuvem)
// 2) Rede Local (QR Code): HTTP/RPC (/api/rpc) conectado ao SQLite do computador
// 3) Web (Vercel): Firebase Firestore + Firebase Auth isolado em users/{uid}/...
// Importante: bambu_settings sincroniza na nuvem apenas com printer_access_code criptografado (AES-256-GCM).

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
let activeWorkspaceInfo = {
  activeUid: null,
  ownUid: null,
  ownerEmail: '',
  isShared: false,
  sharedOffer: null
}
let workspaceChoice =
  typeof window !== 'undefined' ? window.localStorage.getItem('makerops_workspace_choice') || 'shared' : 'shared'
let preferredDesktopMode =
  typeof window !== 'undefined' ? window.localStorage.getItem('makerops_storage_mode') || 'local' : 'local'

function useFirestore() {
  if (!activeCloudUser || !isFirebaseConfigured()) return false
  if (isWebMode) return true
  if (isElectron && preferredDesktopMode === 'firebase') return true
  return false
}

function getWorkspaceUid() {
  if (!activeCloudUser) return null
  if (workspaceChoice === 'own') return activeCloudUser.uid
  return activeWorkspaceInfo.activeUid || activeCloudUser.uid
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
    printRevenue: 0,
    printProfit: 0,
    totalLaserJobs: 0,
    completedLaserCount: 0,
    laserRevenue: 0,
    laserProfit: 0,
    totalRevenue: 0,
    totalProfit: 0
  },
  lowFilaments: [],
  lowItems: [],
  recentJobs: [],
  recentLaserJobs: []
}

export const dbClient = {
  isElectron,
  isRemoteLan,
  isWebMode,
  isFirebaseConfigured,

  setCloudUser(user) {
    activeCloudUser = user || null
    if (!activeCloudUser) {
      activeWorkspaceInfo = {
        activeUid: null,
        ownUid: null,
        ownerEmail: '',
        isShared: false,
        sharedOffer: null
      }
    } else if (activeWorkspaceInfo.ownUid !== activeCloudUser.uid) {
      activeWorkspaceInfo = {
        activeUid: activeCloudUser.uid,
        ownUid: activeCloudUser.uid,
        ownerEmail: activeCloudUser.email || '',
        isShared: false,
        sharedOffer: null
      }
    }
  },

  async resolveCloudWorkspace() {
    if (!activeCloudUser || !isFirebaseConfigured()) return activeWorkspaceInfo
    const resolved = await firestoreClient.resolveWorkspace(activeCloudUser)
    activeWorkspaceInfo = resolved
    return this.getWorkspaceInfo()
  },

  getWorkspaceInfo() {
    const usingShared = Boolean(activeWorkspaceInfo.sharedOffer && workspaceChoice !== 'own')
    return {
      ...activeWorkspaceInfo,
      activeUid: usingShared ? activeWorkspaceInfo.sharedOffer.ownerUid : activeCloudUser?.uid || null,
      isShared: usingShared,
      ownerEmail: usingShared
        ? activeWorkspaceInfo.sharedOffer.ownerEmail
        : activeCloudUser?.email || ''
    }
  },

  setWorkspaceChoice(choice) {
    workspaceChoice = choice === 'own' ? 'own' : 'shared'
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem('makerops_workspace_choice', workspaceChoice)
      } catch {
        // ignore
      }
    }
    return this.getWorkspaceInfo()
  },

  async getSharingConfig() {
    if (!activeCloudUser) return { ownerUid: '', ownerEmail: '', memberEmails: [] }
    return firestoreClient.getSharingConfig(activeCloudUser.uid)
  },

  async addWorkspaceMember(email) {
    if (!activeCloudUser) throw new Error('Faça login no Firebase primeiro.')
    return firestoreClient.addWorkspaceMember(activeCloudUser.uid, activeCloudUser.email || '', email)
  },

  async removeWorkspaceMember(email) {
    if (!activeCloudUser) throw new Error('Faça login no Firebase primeiro.')
    return firestoreClient.removeWorkspaceMember(activeCloudUser.uid, email)
  },

  async importSnapshotToCloud(snapshot) {
    if (!activeCloudUser) throw new Error('Faça login no Firebase antes de importar.')
    const targetUid = getWorkspaceUid()
    return firestoreClient.migrateLocalSnapshot(targetUid, {
      energy: snapshot?.energy || null,
      energyHistory: Array.isArray(snapshot?.energyHistory) ? snapshot.energyHistory : [],
      filaments: Array.isArray(snapshot?.filaments) ? snapshot.filaments : [],
      filamentMovements: Array.isArray(snapshot?.filamentMovements) ? snapshot.filamentMovements : [],
      inventory: Array.isArray(snapshot?.inventory) ? snapshot.inventory : [],
      inventoryMovements: Array.isArray(snapshot?.inventoryMovements) ? snapshot.inventoryMovements : [],
      jobs: Array.isArray(snapshot?.jobs) ? snapshot.jobs : [],
      laserSettings: snapshot?.laserSettings || null,
      laserJobs: Array.isArray(snapshot?.laserJobs) ? snapshot.laserJobs : []
    })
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
    const [energy, filaments, inventory, jobs, laserSettings, laserJobs] = await Promise.all([
      window.tentakDB.getEnergy(),
      window.tentakDB.listFilaments(true),
      window.tentakDB.listInventory(),
      window.tentakDB.listPrintJobs(),
      window.tentakDB.getLaserSettings(),
      window.tentakDB.listLaserJobs()
    ])
    // bambu_settings nunca é incluído na migração
    return firestoreClient.migrateLocalSnapshot(getWorkspaceUid(), {
      energy,
      filaments: filaments || [],
      inventory: inventory || [],
      jobs: jobs || [],
      laserSettings: laserSettings || null,
      laserJobs: laserJobs || []
    })
  },

  async getDashboard() {
    if (useFirestore()) return firestoreClient.getDashboard(getWorkspaceUid())
    if (isElectron) return window.tentakDB.getDashboard()
    const remote = await callLanRpc('getDashboard', [], null)
    return remote || EMPTY_DASHBOARD
  },

  openDbFolder: () => (isElectron && !useFirestore() ? window.tentakDB.openDbFolder() : Promise.resolve(false)),

  exportBackup: () => {
    if (useFirestore()) return firestoreClient.exportBackup(getWorkspaceUid())
    if (isElectron) return window.tentakDB.exportBackup()
    return Promise.resolve({ canceled: true })
  },

  getEnergy: () => {
    if (useFirestore()) return firestoreClient.getEnergy(getWorkspaceUid())
    if (isElectron) return window.tentakDB.getEnergy()
    return callLanRpc('getEnergy', [], EMPTY_DASHBOARD.energy)
  },

  listEnergyHistory: (limit = 30) => {
    if (useFirestore()) return firestoreClient.listEnergyHistory(getWorkspaceUid(), limit)
    if (isElectron) return window.tentakDB.listEnergyHistory(limit)
    return callLanRpc('listEnergyHistory', [limit], [])
  },

  saveEnergy: (payload) => {
    if (useFirestore()) return firestoreClient.saveEnergy(getWorkspaceUid(), payload)
    if (isElectron) return window.tentakDB.saveEnergy(payload)
    return callLanRpc('saveEnergy', [payload], payload)
  },

  listFilaments: (includeInactive = false) => {
    if (useFirestore()) return firestoreClient.listFilaments(getWorkspaceUid(), includeInactive)
    if (isElectron) return window.tentakDB.listFilaments(includeInactive)
    return callLanRpc('listFilaments', [includeInactive], [])
  },

  createFilament: (data) => {
    if (useFirestore()) return firestoreClient.createFilament(getWorkspaceUid(), data)
    if (isElectron) return window.tentakDB.createFilament(data)
    return callLanRpc('createFilament', [data], data)
  },

  updateFilament: (id, data) => {
    if (useFirestore()) return firestoreClient.updateFilament(getWorkspaceUid(), id, data)
    if (isElectron) return window.tentakDB.updateFilament(id, data)
    return callLanRpc('updateFilament', [id, data], data)
  },

  adjustFilamentWeight: (id, delta, type, notes) => {
    if (useFirestore()) return firestoreClient.adjustFilamentWeight(getWorkspaceUid(), id, delta, type, notes)
    if (isElectron) return window.tentakDB.adjustFilamentWeight(id, delta, type, notes)
    return callLanRpc('adjustFilamentWeight', [id, delta, type, notes], null)
  },

  deleteFilament: (id) => {
    if (useFirestore()) return firestoreClient.deleteFilament(getWorkspaceUid(), id)
    if (isElectron) return window.tentakDB.deleteFilament(id)
    return callLanRpc('deleteFilament', [id], { deleted: true })
  },

  listFilamentMovements: (filamentId, limit = 50) => {
    if (useFirestore()) return firestoreClient.listFilamentMovements(getWorkspaceUid(), filamentId, limit)
    if (isElectron) return window.tentakDB.listFilamentMovements(filamentId, limit)
    return callLanRpc('listFilamentMovements', [filamentId, limit], [])
  },

  listInventory: () => {
    if (useFirestore()) return firestoreClient.listInventory(getWorkspaceUid())
    if (isElectron) return window.tentakDB.listInventory()
    return callLanRpc('listInventory', [], [])
  },

  createInventory: (data) => {
    if (useFirestore()) return firestoreClient.createInventory(getWorkspaceUid(), data)
    if (isElectron) return window.tentakDB.createInventory(data)
    return callLanRpc('createInventory', [data], data)
  },

  updateInventory: (id, data) => {
    if (useFirestore()) return firestoreClient.updateInventory(getWorkspaceUid(), id, data)
    if (isElectron) return window.tentakDB.updateInventory(id, data)
    return callLanRpc('updateInventory', [id, data], data)
  },

  adjustInventory: (id, delta, type, notes) => {
    if (useFirestore()) return firestoreClient.adjustInventory(getWorkspaceUid(), id, delta, type, notes)
    if (isElectron) return window.tentakDB.adjustInventory(id, delta, type, notes)
    return callLanRpc('adjustInventory', [id, delta, type, notes], null)
  },

  restockInventory: (id, data) => {
    if (useFirestore()) return firestoreClient.restockInventory(getWorkspaceUid(), id, data)
    if (isElectron) return window.tentakDB.restockInventory(id, data)
    return callLanRpc('restockInventory', [id, data], null)
  },

  listInventoryMovements: (itemId = null, limit = 150) => {
    if (useFirestore()) return firestoreClient.listInventoryMovements(getWorkspaceUid(), itemId, limit)
    if (isElectron) return window.tentakDB.listInventoryMovements(itemId, limit)
    return callLanRpc('listInventoryMovements', [itemId, limit], [])
  },

  deleteInventory: (id) => {
    if (useFirestore()) return firestoreClient.deleteInventory(getWorkspaceUid(), id)
    if (isElectron) return window.tentakDB.deleteInventory(id)
    return callLanRpc('deleteInventory', [id], { deleted: true })
  },

  listPrintJobs: () => {
    if (useFirestore()) return firestoreClient.listPrintJobs(getWorkspaceUid())
    if (isElectron) return window.tentakDB.listPrintJobs()
    return callLanRpc('listPrintJobs', [], [])
  },

  createPrintJob: (data) => {
    if (useFirestore()) return firestoreClient.createPrintJob(getWorkspaceUid(), data)
    if (isElectron) return window.tentakDB.createPrintJob(data)
    return callLanRpc('createPrintJob', [data], data)
  },

  updatePrintJob: (id, data) => {
    if (useFirestore()) return firestoreClient.updatePrintJob(getWorkspaceUid(), id, data)
    if (isElectron) return window.tentakDB.updatePrintJob(id, data)
    return callLanRpc('updatePrintJob', [id, data], null)
  },

    updatePrintJobStatus: (id, status) => {
    if (useFirestore()) return firestoreClient.updatePrintJobStatus(getWorkspaceUid(), id, status)
    if (isElectron) return window.tentakDB.updatePrintJobStatus(id, status)
    return callLanRpc('updatePrintJobStatus', [id, status], null)
  },

  deductPrintJobFilaments: (id) => {
    if (useFirestore()) return firestoreClient.deductPrintJobFilaments(getWorkspaceUid(), id)
    if (isElectron) return window.tentakDB.deductPrintJobFilaments(id)
    return callLanRpc('deductPrintJobFilaments', [id], null)
  },

  restorePrintJobFilaments: (id) => {
    if (useFirestore()) return firestoreClient.restorePrintJobFilaments(getWorkspaceUid(), id)
    if (isElectron) return window.tentakDB.restorePrintJobFilaments(id)
    return callLanRpc('restorePrintJobFilaments', [id], null)
  },

  deletePrintJob: (id) => {
    if (useFirestore()) return firestoreClient.deletePrintJob(getWorkspaceUid(), id)
    if (isElectron) return window.tentakDB.deletePrintJob(id)
    return callLanRpc('deletePrintJob', [id], { deleted: true })
  },

  // Gravação a Laser
  getLaserSettings: () => {
    if (useFirestore()) return firestoreClient.getLaserSettings(getWorkspaceUid())
    if (isElectron) return window.tentakDB.getLaserSettings()
    return callLanRpc('getLaserSettings', [], {
      id: 1,
      machine_name: 'Gravadora a Laser',
      default_hourly_rate: 30,
      default_profit_margin: 100,
      notes: ''
    })
  },

  saveLaserSettings: (payload) => {
    if (useFirestore()) return firestoreClient.saveLaserSettings(getWorkspaceUid(), payload)
    if (isElectron) return window.tentakDB.saveLaserSettings(payload)
    return callLanRpc('saveLaserSettings', [payload], payload)
  },

  listLaserJobs: () => {
    if (useFirestore()) return firestoreClient.listLaserJobs(getWorkspaceUid())
    if (isElectron) return window.tentakDB.listLaserJobs()
    return callLanRpc('listLaserJobs', [], [])
  },

  createLaserJob: (data) => {
    if (useFirestore()) return firestoreClient.createLaserJob(getWorkspaceUid(), data)
    if (isElectron) return window.tentakDB.createLaserJob(data)
    return callLanRpc('createLaserJob', [data], data)
  },

  updateLaserJob: (id, data) => {
    if (useFirestore()) return firestoreClient.updateLaserJob(getWorkspaceUid(), id, data)
    if (isElectron) return window.tentakDB.updateLaserJob(id, data)
    return callLanRpc('updateLaserJob', [id, data], null)
  },

  updateLaserJobStatus: (id, status) => {
    if (useFirestore()) return firestoreClient.updateLaserJobStatus(getWorkspaceUid(), id, status)
    if (isElectron) return window.tentakDB.updateLaserJobStatus(id, status)
    return callLanRpc('updateLaserJobStatus', [id, status], null)
  },

  deleteLaserJob: (id) => {
    if (useFirestore()) return firestoreClient.deleteLaserJob(getWorkspaceUid(), id)
    if (isElectron) return window.tentakDB.deleteLaserJob(id)
    return callLanRpc('deleteLaserJob', [id], { deleted: true })
  },

  // Bambu Studio & Impressora LAN — local + backup criptografado (AES-256-GCM) no Firebase
  bambuGetSettings: () =>
    isElectron
      ? window.tentakDB.bambuGetSettings()
      : isRemoteLan
        ? callLanRpc('bambuGetSettings', [], null)
        : Promise.resolve(null),
  bambuSaveSettings: async (payload) => {
    if (!isElectron) {
      return { ...payload, error: 'Alteração de configurações Bambu disponível apenas no computador.' }
    }
    const saved = await window.tentakDB.bambuSaveSettings(payload)
    let cloudSynced = false
    if (useFirestore()) {
      try {
        const uid = getWorkspaceUid()
        const cloudPayload = await window.tentakDB.bambuExportCloudSettings(uid)
        if (cloudPayload && (cloudPayload.printer_ip || cloudPayload.printer_serial || cloudPayload.printer_access_code_enc)) {
          await firestoreClient.saveBambuSettings(uid, cloudPayload)
          cloudSynced = true
        }
      } catch {
        // falha temporária de rede não bloqueia salvamento local
      }
    }
    return { ...saved, cloud_synced: cloudSynced }
  },
  bambuSyncFromCloud: async () => {
    if (!isElectron || !useFirestore()) return { synced: false }
    try {
      const uid = getWorkspaceUid()
      const cloudCfg = await firestoreClient.getBambuSettings(uid)
      if (cloudCfg && (cloudCfg.printer_ip || cloudCfg.printer_access_code_enc)) {
        const res = await window.tentakDB.bambuImportCloudSettings(cloudCfg, uid)
        return { synced: true, direction: 'down', applied: Boolean(res?.applied), settings: res?.settings }
      }
      const localExport = await window.tentakDB.bambuExportCloudSettings(uid)
      if (localExport && (localExport.printer_ip || localExport.printer_access_code_enc)) {
        await firestoreClient.saveBambuSettings(uid, localExport)
        return { synced: true, direction: 'up', applied: false }
      }
      return { synced: false }
    } catch {
      return { synced: false }
    }
  },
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
  bambuConnectPrinter: async (cfg) => {
    if (!isElectron) return null
    const res = await window.tentakDB.bambuConnectPrinter(cfg)
    if (cfg && useFirestore()) {
      try {
        const uid = getWorkspaceUid()
        const cloudPayload = await window.tentakDB.bambuExportCloudSettings(uid)
        if (cloudPayload && (cloudPayload.printer_ip || cloudPayload.printer_serial || cloudPayload.printer_access_code_enc)) {
          await firestoreClient.saveBambuSettings(uid, cloudPayload)
        }
      } catch {
        // sincronização em nuvem não deve impedir conexão LAN
      }
    }
    return res
  },
  bambuDisconnectPrinter: () =>
    isElectron ? window.tentakDB.bambuDisconnectPrinter() : Promise.resolve(null),
  bambuGetPrinterStatus: () =>
    isElectron
      ? window.tentakDB.bambuGetPrinterStatus()
      : isRemoteLan
        ? callLanRpc('bambuGetPrinterStatus', [], null)
        : Promise.resolve(null),
  bambuListAmsLinks: () => {
    if (useFirestore()) return firestoreClient.listAmsSlotLinks(getWorkspaceUid())
    if (isElectron) return window.tentakDB.bambuListAmsLinks()
    if (isRemoteLan) return callLanRpc('bambuListAmsLinks', [], [])
    return Promise.resolve([])
  },
  bambuSetAmsLink: (slotKey, filamentId) => {
    if (useFirestore()) return firestoreClient.setAmsSlotLink(getWorkspaceUid(), slotKey, filamentId)
    if (isElectron) return window.tentakDB.bambuSetAmsLink(slotKey, filamentId)
    if (isRemoteLan) return callLanRpc('bambuSetAmsLink', [slotKey, filamentId], [])
    return Promise.resolve([])
  },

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
    isElectron && window.tentakDB.onLanDataChanged ? window.tentakDB.onLanDataChanged(cb) : () => {},

  // Atualizações automáticas — SEMPRE Desktop
  updateGetAppVersion: () =>
    isElectron && window.tentakDB.updateGetAppVersion ? window.tentakDB.updateGetAppVersion() : Promise.resolve('1.0.0'),
  updateCheck: () =>
    isElectron && window.tentakDB.updateCheck
      ? window.tentakDB.updateCheck()
      : Promise.resolve({ currentVersion: '1.0.0', latestVersion: '1.0.0', hasUpdate: false }),
  updateDownloadAndInstall: (info) =>
    isElectron && window.tentakDB.updateDownloadAndInstall
      ? window.tentakDB.updateDownloadAndInstall(info)
      : Promise.resolve({ ok: false, error: 'Disponível apenas no aplicativo desktop.' }),
  updateCancelDownload: () =>
    isElectron && window.tentakDB.updateCancelDownload ? window.tentakDB.updateCancelDownload() : Promise.resolve({ ok: true }),
  updateOpenReleasePage: (url) =>
    isElectron && window.tentakDB.updateOpenReleasePage ? window.tentakDB.updateOpenReleasePage(url) : Promise.resolve({ ok: false }),
  onUpdateProgress: (cb) =>
    isElectron && window.tentakDB.onUpdateProgress ? window.tentakDB.onUpdateProgress(cb) : () => {}
}

export function formatBRL(val) {
  return (Number(val) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

export function formatGrams(g) {
  const n = Number(g) || 0
  if (n >= 1000) return (n / 1000).toFixed(2) + ' kg (' + n.toFixed(0) + ' g)'
  return n.toFixed(1) + ' g'
}

function parseLocalOrIsoDate(value) {
  if (!value) return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
  const raw = String(value).trim()
  if (!raw) return null
  // SQLite "YYYY-MM-DD HH:MM:SS" já está no horário local do sistema
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(raw)) {
    const d = new Date(raw.replace(' ', 'T'))
    return Number.isNaN(d.getTime()) ? null : d
  }
  const d = new Date(raw)
  return Number.isNaN(d.getTime()) ? null : d
}

export function formatDateTimeFull(value) {
  const d = parseLocalOrIsoDate(value)
  if (!d) return String(value || '')
  const datePart = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
  const timePart = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  return `${datePart} às ${timePart}`
}

export function formatDateTimeFriendly(value, { withPreposition = false } = {}) {
  const d = parseLocalOrIsoDate(value)
  if (!d) return String(value || '')
  const now = new Date()
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const startOfDate = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  const diffDays = Math.round((startOfToday.getTime() - startOfDate.getTime()) / 86400000)
  const timePart = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })

  if (diffDays === 0) {
    return withPreposition ? `hoje às ${timePart}` : `Hoje às ${timePart}`
  }
  if (diffDays === 1) {
    return withPreposition ? `ontem às ${timePart}` : `Ontem às ${timePart}`
  }
  const datePart = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
  return withPreposition ? `em ${datePart} às ${timePart}` : `${datePart} às ${timePart}`
}
