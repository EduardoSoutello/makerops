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
  KeyRound
} from 'lucide-react'
import DashboardPage from './pages/DashboardPage'
import EnergyPage from './pages/EnergyPage'
import FilamentsPage from './pages/FilamentsPage'
import InventoryPage from './pages/InventoryPage'
import PrintJobsPage from './pages/PrintJobsPage'
import Calculadora3DPage from './pages/Calculadora3DPage'
import LabVectorizer from './components/LabVectorizer'
import LabSvg3MF from './components/LabSvg3MF'
import LabKeychain from './components/LabKeychain'
import { dbClient } from './services/dbClient'

const NAV_GROUPS = [
  {
    title: 'Gestão & Estoque',
    items: [
      { id: 'dashboard', label: 'Painel Geral', icon: LayoutDashboard },
      { id: 'energy', label: 'Energia (kW/h)', icon: Zap },
      { id: 'filaments', label: 'Filamentos (g)', icon: Disc3 },
      { id: 'inventory', label: 'Estoque Geral', icon: Package },
      { id: 'jobs', label: 'Impressões 3D', icon: Printer }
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
  }
]

export default function App() {
  const [activeTab, setActiveTab] = useState('dashboard')
  const [refreshSignal, setRefreshSignal] = useState(0)
  const [energySettings, setEnergySettings] = useState(null)
  const [filaments, setFilaments] = useState([])
  const [sharedSvg, setSharedSvg] = useState('')
  const [sharedName, setSharedName] = useState('')
  const [calcInitialData, setCalcInitialData] = useState(null)

  const reloadSharedDb = async () => {
    const [energy, fils] = await Promise.all([
      dbClient.getEnergy(),
      dbClient.listFilaments(false)
    ])
    setEnergySettings(energy)
    setFilaments(fils || [])
    setRefreshSignal((s) => s + 1)
  }

  useEffect(() => {
    reloadSharedDb()
  }, [])

  const handleSendTo3mf = (svg, name) => {
    setSharedSvg(svg)
    if (name) setSharedName(name)
    setActiveTab('svg3mf')
  }

  const handleSendToKeychain = (svg, name) => {
    setSharedSvg(svg)
    if (name) setSharedName(name)
    setActiveTab('keychain')
  }

  const handleCalculateCost = (data) => {
    setCalcInitialData(data)
    setActiveTab('calc')
  }

  return (
    <div className="tm-shell">
      <aside className="tm-sidebar">
        <div className="tm-brand">
          <div className="tm-brand-mark">M</div>
          <div>
            <strong>MakerOps</strong>
            <span>Estoque • Custos • Lab 3D</span>
          </div>
        </div>

        <nav className="tm-nav">
          {NAV_GROUPS.map((group) => (
            <div key={group.title} className="tm-nav-group">
              <span className="tm-nav-group-title">{group.title}</span>
              {group.items.map((item) => {
                const Icon = item.icon
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`tm-nav-item ${activeTab === item.id ? 'active' : ''}`}
                    onClick={() => setActiveTab(item.id)}
                  >
                    <Icon size={17} />
                    <span>{item.label}</span>
                  </button>
                )
              })}
            </div>
          ))}
        </nav>

        <div className="tm-sidebar-footer">
          <div className="tm-kwh-chip" onClick={() => setActiveTab('energy')}>
            <Zap size={14} />
            <span>
              kW/h: <strong>R$ {Number(energySettings?.calculated_kwh_price || 0.95).toFixed(4)}</strong>
            </span>
          </div>
          <small>SQLite Local • v1.0.0</small>
        </div>
      </aside>

      <main className="tm-main">
        {activeTab === 'dashboard' && (
          <DashboardPage onNavigate={setActiveTab} refreshSignal={refreshSignal} />
        )}
        {activeTab === 'energy' && <EnergyPage onEnergyUpdated={reloadSharedDb} />}
        {activeTab === 'filaments' && <FilamentsPage onChanged={reloadSharedDb} />}
        {activeTab === 'inventory' && <InventoryPage onChanged={reloadSharedDb} />}
        {activeTab === 'jobs' && (
          <PrintJobsPage onNavigate={setActiveTab} onChanged={reloadSharedDb} />
        )}
        {activeTab === 'calc' && (
          <div className="tm-lab-host">
            <Calculadora3DPage
              initialData={calcInitialData}
              isEmbeddedInLab={true}
              dbEnergy={energySettings}
              dbFilaments={filaments}
              onSaveJobToDb={async (payload) => {
                await dbClient.createPrintJob(payload)
                await reloadSharedDb()
              }}
              onNavigateToJobs={() => setActiveTab('jobs')}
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
    </div>
  )
}
