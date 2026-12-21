import React, { useEffect, useState } from 'react'
import {
  LayoutDashboard,
  Zap,
  Disc3,
  Package,
  Printer,
  Calculator,
  Wand2,
  Box,
  KeyRound,
  Cpu,
  QrCode,
  Info,
  Menu,
  X,
  Cloud,
  Users,
  LogOut,
  History,
  RefreshCw,
  Sparkles,
  Flame,
  TrendingUp
} from 'lucide-react'
import DashboardPage from './pages/DashboardPage'
import EnergyPage from './pages/EnergyPage'
import FilamentsPage from './pages/FilamentsPage'
import InventoryPage from './pages/InventoryPage'
import PrintJobsPage from './pages/PrintJobsPage'
import LaserEngravingPage from './pages/LaserEngravingPage'
import SalesHistoryPage from './pages/SalesHistoryPage'
import BambuPage from './pages/BambuPage'
import StockHistoryPage from './pages/StockHistoryPage'
import MobileAccessPage from './pages/MobileAccessPage'
import AboutPage from './pages/AboutPage'
import Calculadora3DPage from './pages/Calculadora3DPage'
import LabVectorizer from './components/LabVectorizer'
import LabSvg3MF from './components/LabSvg3MF'
import LabKeychain from './components/LabKeychain'
import CloudAuthView from './components/CloudAuthView'
import UpdateModal from './components/UpdateModal'
import { dbClient } from './services/dbClient'
import { subscribeAuth, logoutFirebase, isFirebaseConfigured } from './services/firebaseConfig'

const NAV_GROUPS = [
  {
    title: 'Gestão & Estoque',
    items: [
      { id: 'dashboard', label: 'Painel Geral', icon: LayoutDashboard },
      { id: 'energy', label: 'Energia (kW/h)', icon: Zap },
      { id: 'filaments', label: 'Filamentos (g)', icon: Disc3 },
      { id: 'inventory', label: 'Estoque Geral', icon: Package },
      { id: 'jobs', label: 'Impressões 3D', icon: Printer },
      { id: 'laser', label: 'Gravação a Laser', icon: Flame },
      { id: 'sales', label: 'Histórico de Vendas', icon: TrendingUp },
      { id: 'history', label: 'Histórico de Saídas', icon: History },
      { id: 'bambu', label: 'Bambu Studio & Lab', icon: Cpu }
    ]
  },
  {
    title: 'Lab 3D Tentak',
    items: [
      { id: 'calc', label: 'Calculadora 3D', icon: Calculator },
      { id: 'vectorizer', label: 'Imagem → SVG', icon: Wand2 },
      { id: 'svg3mf', label: 'Extrusor SVG → 3MF', icon: Box },
      { id: 'keychain', label: 'Criador de Chaveiros', icon: KeyRound }
    ]
  },
  {
    title: 'Rede & Institucional',
    items: [
      { id: 'mobile', label: 'Acesso Mobile (QR)', icon: QrCode },
      { id: 'about', label: 'Quem Somos Nós', icon: Info }
    ]
  }
]

function base64ToFile(base64, fileName) {
  const binary = atob(base64)
  const len = binary.length
  const bytes = new Uint8Array(len)
  for (let i = 0; i < len; i++) bytes[i] = binary.charCodeAt(i)
  return new File([bytes], fileName, { type: 'application/octet-stream' })
}

export default function App() {
  const [activeTab, setActiveTab] = useState('dashboard')
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [refreshSignal, setRefreshSignal] = useState(0)
  const [energySettings, setEnergySettings] = useState(null)
  const [filaments, setFilaments] = useState([])
  const [inventoryItems, setInventoryItems] = useState([])
  const [amsLinks, setAmsLinks] = useState([])
  const [sharedSvg, setSharedSvg] = useState('')
  const [sharedName, setSharedName] = useState('')
  const [calcInitialData, setCalcInitialData] = useState(null)
  const [externalCalcFile, setExternalCalcFile] = useState(null)
  const [editingJob, setEditingJob] = useState(null)
  const [printerStatus, setPrinterStatus] = useState(null)
  const [detectedFiles, setDetectedFiles] = useState([])
  const [globalBanner, setGlobalBanner] = useState(null)
  const [cloudUser, setCloudUser] = useState(null)
  const [authReady, setAuthReady] = useState(!dbClient.isWebMode || !isFirebaseConfigured())
  const [cloudModalOpen, setCloudModalOpen] = useState(false)
  const [webPreviewBypass, setWebPreviewBypass] = useState(false)
  const [appVersion, setAppVersion] = useState('1.0.0')
  const [updateInfo, setUpdateInfo] = useState(null)
  const [updateModalOpen, setUpdateModalOpen] = useState(false)
  const [updateProgress, setUpdateProgress] = useState(null)
  const [updateError, setUpdateError] = useState('')
  const [checkingUpdate, setCheckingUpdate] = useState(false)
  const [updateStatusNote, setUpdateStatusNote] = useState('')

  const reloadSharedDb = async () => {
    const [energy, fils, invs, pStatus, links] = await Promise.all([
      dbClient.getEnergy(),
      dbClient.listFilaments(false),
      dbClient.listInventory(),
      dbClient.bambuGetPrinterStatus(),
      dbClient.bambuListAmsLinks()
    ])
    setEnergySettings(energy)
    setFilaments(fils || [])
    setInventoryItems(invs || [])
    setAmsLinks(links || [])
    if (pStatus) setPrinterStatus(pStatus)
    setRefreshSignal((s) => s + 1)
  }

  useEffect(() => {
    const unsubAuth = subscribeAuth(async (user) => {
      dbClient.setCloudUser(user)
      setCloudUser(user)
      if (user) {
        try {
          await dbClient.resolveCloudWorkspace()
        } catch {
          // fallback para espaço próprio
        }
        try {
          await dbClient.bambuSyncFromCloud()
        } catch {
          // sincronização da Bambu Lab opcional em caso de rede offline
        }
      }
      setAuthReady(true)
      reloadSharedDb()
    })
    return () => unsubAuth()
  }, [])

  const runUpdateCheck = async ({ manual = false } = {}) => {
    if (!dbClient.isElectron || checkingUpdate) return
    setCheckingUpdate(true)
    setUpdateError('')
    if (manual) setUpdateStatusNote('Verificando...')
    try {
      const res = await dbClient.updateCheck()
      if (res?.currentVersion) setAppVersion(res.currentVersion)
      if (res?.hasUpdate) {
        setUpdateInfo(res)
        setUpdateStatusNote('')
        const ignored = window.localStorage.getItem('makerops_ignored_update_version')
        if (manual || ignored !== res.latestVersion) {
          setUpdateModalOpen(true)
        }
      } else if (manual) {
        setUpdateStatusNote(res?.error ? 'Falha ao verificar' : `Você está na última versão (v${res?.currentVersion || appVersion})`)
        setTimeout(() => setUpdateStatusNote(''), 4500)
      }
    } catch {
      if (manual) {
        setUpdateStatusNote('Sem conexão para verificar')
        setTimeout(() => setUpdateStatusNote(''), 4500)
      }
    } finally {
      setCheckingUpdate(false)
    }
  }

  const handleAcceptUpdate = async () => {
    if (!updateInfo) return
    setUpdateError('')
    setUpdateProgress({
      stage: 'downloading',
      percent: 0,
      downloadedBytes: 0,
      totalBytes: updateInfo.assetSize || 0,
      message: 'Iniciando download...'
    })
    const res = await dbClient.updateDownloadAndInstall(updateInfo)
    if (!res?.ok) {
      setUpdateProgress(null)
      setUpdateError(res?.error || 'Não foi possível concluir a atualização.')
    }
  }

  const handleCancelUpdateDownload = async () => {
    await dbClient.updateCancelDownload()
    setUpdateProgress(null)
    setUpdateError('Download cancelado.')
  }

  const handleIgnoreUpdateVersion = (ver) => {
    try {
      window.localStorage.setItem('makerops_ignored_update_version', String(ver || ''))
    } catch {}
    setUpdateModalOpen(false)
  }

  useEffect(() => {
    if (!dbClient.isElectron) return
    dbClient.updateGetAppVersion().then((v) => {
      if (v) setAppVersion(v)
    })
    const unsubProgress = dbClient.onUpdateProgress((payload) => {
      setUpdateProgress(payload)
      if (payload?.stage === 'error') {
        setUpdateError(payload.message || 'Erro ao baixar atualização.')
      }
    })
    const timer = setTimeout(() => {
      runUpdateCheck({ manual: false })
    }, 3500)
    return () => {
      clearTimeout(timer)
      unsubProgress()
    }
  }, [])

  useEffect(() => {
    reloadSharedDb()

    const unsubFile = dbClient.onBambuFileDetected((info) => {
      setDetectedFiles((prev) => [info, ...prev.slice(0, 14)])
      setGlobalBanner({
        type: 'file',
        text: `Novo projeto detectado na pasta monitorada: ${info.fileName}`,
        fileInfo: info
      })
    })

    const unsubStatus = dbClient.onBambuPrinterStatus((status) => {
      setPrinterStatus(status)
    })

    const unsubFinished = dbClient.onBambuPrintFinished(async ({ status, autoDeductEnabled }) => {
      let bannerText = `Impressão "${status?.jobName || '3D'}" concluída na Bambu Lab!`
      let didAutoDeduct = false

      if (autoDeductEnabled !== false) {
        try {
          const jobs = (await dbClient.listPrintJobs()) || []
          const jobNameLower = String(status?.jobName || '').toLowerCase()
          const match =
            jobs.find(
              (j) =>
                !j.filament_deducted &&
                (j.status === 'imprimindo' || j.status === 'fila') &&
                jobNameLower &&
                (jobNameLower.includes(String(j.title || '').toLowerCase()) ||
                  String(j.file_name || '').toLowerCase().includes(jobNameLower))
            ) ||
            jobs.find((j) => !j.filament_deducted && j.status === 'imprimindo')

          if (match) {
            await dbClient.updatePrintJobStatus(match.id, 'concluido')
            await dbClient.deductPrintJobFilaments(match.id)
            didAutoDeduct = true
            bannerText = `Baixa automática realizada em "${match.title}" (impressão concluída na Bambu Lab).`
          } else {
            const autoSlots =
              Array.isArray(status?.autoUsageSlots) && status.autoUsageSlots.length > 0
                ? status.autoUsageSlots
                : Array.isArray(status?.amsUsageEstimate)
                  ? status.amsUsageEstimate
                  : []
            const links = (await dbClient.bambuListAmsLinks()) || []
            const deductedSlots = []
            for (const est of autoSlots) {
              const link = links.find((l) => String(l.slot_key) === String(est.slotKey) && l.filament_id)
              if (link && Number(est.grams) > 0) {
                await dbClient.adjustFilamentWeight(
                  link.filament_id,
                  -Number(est.grams),
                  'uso_impressao',
                  `Baixa automática AMS (${est.label} • ${est.source || 'Bambu Lab'}) — ${status?.jobName || 'Impressão 3D'}`
                )
                deductedSlots.push(`${link.filament_name || est.label}: -${Number(est.grams).toFixed(1)}g`)
              }
            }
            if (deductedSlots.length > 0) {
              didAutoDeduct = true
              bannerText = `Baixa automática aplicada (${status?.jobName || 'Impressão 3D'}): ${deductedSlots.join(', ')}.`
            }
          }
        } catch (err) {
          console.error('Erro ao aplicar baixa automática:', err)
        }
      }

      await reloadSharedDb()
      if (didAutoDeduct) {
        setGlobalBanner({
          type: 'finish-history',
          text: bannerText
        })
      }
    })

    const unsubLan = dbClient.onLanDataChanged(() => {
      reloadSharedDb()
    })

    return () => {
      unsubFile()
      unsubStatus()
      unsubFinished()
      unsubLan()
    }
  }, [])

  const navigateTab = (id) => {
    setActiveTab(id)
    setMobileMenuOpen(false)
  }

  const handleEditJob = (job) => {
    reloadSharedDb()
    setEditingJob(job)
    navigateTab('calc')
  }

  const handleImportFileToCalc = (fileData) => {
    setEditingJob(null)
    if (!fileData?.contentBase64) return
    const file = base64ToFile(fileData.contentBase64, fileData.fileName)
    setExternalCalcFile({ file, ts: Date.now() })
    setGlobalBanner(null)
    navigateTab('calc')
  }

  const handleSendTo3mf = (svg, name) => {
    setSharedSvg(svg)
    if (name) setSharedName(name)
    navigateTab('svg3mf')
  }

  const handleSendToKeychain = (svg, name) => {
    setSharedSvg(svg)
    if (name) setSharedName(name)
    navigateTab('keychain')
  }

  const handleCalculateCost = (data) => {
    setCalcInitialData(data)
    navigateTab('calc')
  }

  if (dbClient.isWebMode && !authReady) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#0b0c12',
          color: '#e5e7eb',
          fontSize: 15
        }}
      >
        Conectando ao MakerOps Cloud...
      </div>
    )
  }

  if (dbClient.isWebMode && !cloudUser && !webPreviewBypass) {
    return (
      <CloudAuthView
        mode="web-gate"
        user={null}
        storageMode={dbClient.getStorageMode()}
        onAuthChanged={() => reloadSharedDb()}
        onSkipPreview={() => setWebPreviewBypass(true)}
      />
    )
  }

  return (
    <div className="tm-shell">
      {/* Barra superior visível apenas em telas mobile */}
      <header className="tm-mobile-topbar">
        <button
          type="button"
          className="tm-mobile-menu-btn"
          aria-label="Abrir menu"
          onClick={() => setMobileMenuOpen((v) => !v)}
        >
          {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
        <div className="tm-mobile-brand">
          <img
            src="./assets/makerops-icon.png"
            alt="MakerOps"
            style={{ width: 28, height: 28, borderRadius: 7, background: '#fff', padding: 1 }}
          />
          <strong>MakerOps</strong>
        </div>
        {dbClient.isRemoteLan && (
          <span className="tm-pill ok" style={{ fontSize: 11 }}>
            Wi-Fi LAN
          </span>
        )}
      </header>

      {mobileMenuOpen && (
        <div className="tm-mobile-backdrop" onClick={() => setMobileMenuOpen(false)} />
      )}

      <aside className={`tm-sidebar ${mobileMenuOpen ? 'open' : ''}`}>
        <div className="tm-brand">
          <img
            className="tm-brand-mark"
            src="./assets/makerops-icon.png"
            alt="MakerOps"
            style={{ width: 40, height: 40, borderRadius: 10, objectFit: 'cover', background: '#fff', padding: 2 }}
          />
          <div>
            <strong>MakerOps</strong>
            <span>Estoque • Custos • Lab 3D</span>
          </div>
        </div>

        <nav className="tm-nav">
          {NAV_GROUPS.map((group) => {
            const visibleItems = dbClient.isWebMode
              ? group.items.filter((it) => it.id !== 'bambu' && it.id !== 'mobile')
              : group.items
            if (visibleItems.length === 0) return null
            return (
            <div key={group.title} className="tm-nav-group">
              <span className="tm-nav-group-title">{group.title}</span>
              {visibleItems.map((item) => {
                const Icon = item.icon
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`tm-nav-item ${activeTab === item.id ? 'active' : ''}`}
                    onClick={() => navigateTab(item.id)}
                  >
                    <Icon size={17} />
                    <span>{item.label}</span>
                    {item.id === 'bambu' && printerStatus?.connected && (
                      <span className="tm-live-dot" title="Impressora conectada" />
                    )}
                  </button>
                )
              })}
            </div>
            )
          })}
        </nav>

        <div className="tm-sidebar-footer">
          <div className="tm-kwh-chip" onClick={() => navigateTab('energy')}>
            <Zap size={14} />
            <span>
              kW/h:{' '}
              <strong>R$ {Number(energySettings?.calculated_kwh_price || 0.95).toFixed(4)}</strong>
            </span>
          </div>
          {isFirebaseConfigured() && (dbClient.isElectron || dbClient.isWebMode) && (
            <>
              <button
                type="button"
                className="tm-btn tm-btn-sm tm-btn-secondary"
                style={{ width: '100%', justifyContent: 'center', marginTop: 8, marginBottom: 6 }}
                onClick={() => {
                  if (dbClient.isElectron || cloudUser) setCloudModalOpen(true)
                  else setWebPreviewBypass(false)
                }}
              >
                {dbClient.isElectron ? (
                  <>
                    <Cloud size={14} />{' '}
                    {dbClient.getStorageMode() === 'firebase' ? 'Equipe & Nuvem' : 'Nuvem (SQLite Local)'}
                  </>
                ) : cloudUser ? (
                  <>
                    <Users size={14} /> Equipe &amp; Nuvem
                  </>
                ) : (
                  <>
                    <Cloud size={14} /> Entrar na Nuvem
                  </>
                )}
              </button>
              {!dbClient.isElectron && cloudUser && (
                <button
                  type="button"
                  className="tm-btn tm-btn-sm tm-btn-secondary"
                  style={{ width: '100%', justifyContent: 'center', marginBottom: 6, opacity: 0.85 }}
                  onClick={() => logoutFirebase()}
                >
                  <LogOut size={14} /> Sair ({cloudUser?.email?.split('@')[0]})
                </button>
              )}
            </>
          )}
          {dbClient.isElectron && (
            <button
              type="button"
              className={`tm-btn tm-btn-sm ${updateInfo?.hasUpdate ? 'tm-btn-primary' : 'tm-btn-secondary'}`}
              style={{ width: '100%', justifyContent: 'center', marginBottom: 6 }}
              disabled={checkingUpdate}
              onClick={() => {
                if (updateInfo?.hasUpdate) {
                  setUpdateModalOpen(true)
                } else {
                  runUpdateCheck({ manual: true })
                }
              }}
            >
              {updateInfo?.hasUpdate ? (
                <>
                  <Sparkles size={14} /> Atualização v{updateInfo.latestVersion}
                </>
              ) : (
                <>
                  <RefreshCw size={14} /> {checkingUpdate ? 'Verificando...' : 'Verificar atualizações'}
                </>
              )}
            </button>
          )}
          {updateStatusNote && (
            <small style={{ display: 'block', marginBottom: 6, opacity: 0.85, textAlign: 'center' }}>
              {updateStatusNote}
            </small>
          )}
          <small>
            MakerOps • v{appVersion}
            {dbClient.getStorageMode() === 'firebase'
              ? dbClient.getWorkspaceInfo().isShared
                ? ' • Equipe'
                : ' • Cloud'
              : dbClient.isRemoteLan
                ? ' • LAN'
                : dbClient.isWebMode
                  ? ' • Web'
                  : ''}
          </small>
        </div>
      </aside>

      <main className="tm-main">
        {globalBanner && (
          <div className="tm-global-banner">
            <span>{globalBanner.text}</span>
            <div style={{ display: 'flex', gap: 8 }}>
              {globalBanner.type === 'file' && (
                <button
                  type="button"
                  className="tm-btn tm-btn-sm tm-btn-primary"
                  onClick={() => handleImportFileToCalc(globalBanner.fileInfo)}
                >
                  Abrir na Calculadora 3D
                </button>
              )}
              {globalBanner.type === 'finish-history' && (
                <button
                  type="button"
                  className="tm-btn tm-btn-sm tm-btn-primary"
                  onClick={() => {
                    navigateTab('history')
                    setGlobalBanner(null)
                  }}
                >
                  Ver Histórico de Saídas
                </button>
              )}
              <button
                type="button"
                className="tm-btn tm-btn-sm tm-btn-secondary"
                onClick={() => setGlobalBanner(null)}
              >
                Fechar
              </button>
            </div>
          </div>
        )}

        {activeTab === 'dashboard' && (
          <DashboardPage onNavigate={navigateTab} refreshSignal={refreshSignal} />
        )}

        {activeTab === 'energy' && <EnergyPage onEnergyUpdated={reloadSharedDb} />}

        {activeTab === 'filaments' && <FilamentsPage onChanged={reloadSharedDb} />}

        {activeTab === 'inventory' && <InventoryPage onChanged={reloadSharedDb} />}

        {activeTab === 'jobs' && (
          <PrintJobsPage
            onNavigate={(tab) => {
              if (tab === 'calc') setEditingJob(null)
              navigateTab(tab)
            }}
            onEditJob={handleEditJob}
            onChanged={reloadSharedDb}
          />
        )}

        {activeTab === 'laser' && (
          <LaserEngravingPage onChanged={reloadSharedDb} onNavigate={navigateTab} />
        )}

        {activeTab === 'sales' && (
          <SalesHistoryPage refreshSignal={refreshSignal} onNavigate={navigateTab} />
        )}

        {activeTab === 'history' && <StockHistoryPage refreshSignal={refreshSignal} />}

        {activeTab === 'bambu' && (
          <BambuPage
            filaments={filaments}
            printerStatus={printerStatus}
            detectedFiles={detectedFiles}
            onImportFileToCalc={handleImportFileToCalc}
            onSettingsChanged={reloadSharedDb}
            refreshSignal={refreshSignal}
          />
        )}

        {activeTab === 'mobile' && <MobileAccessPage />}

        {activeTab === 'about' && <AboutPage />}

        {activeTab === 'calc' && (
          <div className="tm-lab-host">
            <Calculadora3DPage
              initialData={calcInitialData}
              externalFile={externalCalcFile}
              editingJob={editingJob}
              isEmbeddedInLab={true}
              dbEnergy={energySettings}
              dbFilaments={filaments}
              dbInventory={inventoryItems}
              amsLinks={amsLinks}
              onSaveJobToDb={async (payload) => {
                await dbClient.createPrintJob(payload)
                await reloadSharedDb()
              }}
              onUpdateJobInDb={async (jobId, payload) => {
                const shouldDeduct = Boolean(payload.deduct_filaments)
                const cleanPayload = { ...payload }
                delete cleanPayload.deduct_filaments
                await dbClient.updatePrintJob(jobId, cleanPayload)
                if (shouldDeduct && !editingJob?.filament_deducted) {
                  await dbClient.deductPrintJobFilaments(jobId)
                }
                await reloadSharedDb()
                setEditingJob(null)
                navigateTab('jobs')
              }}
              onCancelEditJob={() => {
                setEditingJob(null)
                navigateTab('jobs')
              }}
              onNavigateToJobs={() => navigateTab('jobs')}
            />
          </div>
        )}

        {activeTab === 'vectorizer' && (
          <div className="tm-lab-host">
            <LabVectorizer
              onSendTo3mf={handleSendTo3mf}
              onSendToKeychain={handleSendToKeychain}
            />
          </div>
        )}

        {activeTab === 'svg3mf' && (
          <div className="tm-lab-host">
            <LabSvg3MF
              initialSvg={sharedSvg}
              initialName={sharedName}
              onCalculateCost={handleCalculateCost}
            />
          </div>
        )}

        {activeTab === 'keychain' && (
          <div className="tm-lab-host">
            <LabKeychain
              initialSvg={sharedSvg}
              initialName={sharedName}
              onCalculateCost={handleCalculateCost}
            />
          </div>
        )}
      </main>

      {cloudModalOpen && (
        <CloudAuthView
          mode="desktop-modal"
          user={cloudUser}
          storageMode={dbClient.getStorageMode()}
          onClose={() => setCloudModalOpen(false)}
          onAuthChanged={() => reloadSharedDb()}
        />
      )}

      {updateModalOpen && updateInfo && (
        <UpdateModal
          updateInfo={updateInfo}
          progress={updateProgress}
          error={updateError}
          onAccept={handleAcceptUpdate}
          onCancelDownload={handleCancelUpdateDownload}
          onLater={() => setUpdateModalOpen(false)}
          onIgnoreVersion={handleIgnoreUpdateVersion}
          onOpenReleasePage={(url) => dbClient.updateOpenReleasePage(url)}
        />
      )}
    </div>
  )
}