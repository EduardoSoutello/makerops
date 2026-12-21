import React, { useEffect, useState } from 'react'
import {
  Zap,
  Disc3,
  Package,
  Printer,
  AlertTriangle,
  Database,
  Download,
  FolderOpen,
  Calculator,
  Wand2,
  Box,
  KeyRound,
  Flame,
  TrendingUp
} from 'lucide-react'
import { dbClient, formatBRL, formatGrams } from '../services/dbClient'

const STATUS_LABELS = {
  orcamento: 'Orçamento',
  fila: 'Na Fila',
  imprimindo: 'Imprimindo',
  concluido: 'Concluído',
  cancelado: 'Cancelado'
}

export default function DashboardPage({ onNavigate, refreshSignal }) {
  const [summary, setSummary] = useState(null)
  const [backupMsg, setBackupMsg] = useState('')

  useEffect(() => {
    dbClient.getDashboard().then(setSummary)
  }, [refreshSignal])

  const handleBackup = async () => {
    const res = await dbClient.exportBackup()
    if (res && !res.canceled) {
      setBackupMsg(`Backup salvo em: ${res.filePath}`)
      setTimeout(() => setBackupMsg(''), 5000)
    }
  }

  if (!summary) {
    return <div className="tm-loading">Carregando dados do banco local SQLite...</div>
  }

  const { stats, energy, lowFilaments, lowItems, recentJobs, dbPath } = summary

  return (
    <div className="tm-page">
      <div className="tm-page-header">
        <div>
          <span className="tm-eyebrow">CENTRAL DE GESTÃO &amp; MANUFATURA 3D</span>
          <h1 className="tm-title">Painel Geral</h1>
          <p className="tm-subtitle">
            Visão em tempo real do seu estoque de filamentos, insumos, tarifa de energia e impressões 3D.
          </p>
        </div>
        <div className="tm-header-actions">
          <button className="tm-btn tm-btn-primary" onClick={handleBackup}>
            <Download size={16} />
            Backup SQLite
          </button>
        </div>
      </div>

      {backupMsg && <div className="tm-toast tm-toast-success">{backupMsg}</div>}

      <div className="tm-kpi-grid">
        <div className="tm-kpi-card clickable" onClick={() => onNavigate('energy')}>
          <div className="tm-kpi-icon purple">
            <Zap size={20} />
          </div>
          <div>
            <span className="tm-kpi-label">Tarifa Atual (kW/h)</span>
            <strong className="tm-kpi-value">
              R$ {Number(energy?.calculated_kwh_price || 0).toFixed(4)}
            </strong>
            <span className="tm-kpi-sub">
              Impressora padrão: {energy?.default_printer_watts || 350}W
            </span>
          </div>
        </div>

        <div className="tm-kpi-card clickable" onClick={() => onNavigate('filaments')}>
          <div className="tm-kpi-icon blue">
            <Disc3 size={20} />
          </div>
          <div>
            <span className="tm-kpi-label">Filamentos em Estoque</span>
            <strong className="tm-kpi-value">{formatGrams(stats.totalFilamentGrams)}</strong>
            <span className="tm-kpi-sub">
              {stats.filamentCount} bobina(s) • {formatBRL(stats.totalFilamentValue)}
            </span>
          </div>
        </div>

        <div className="tm-kpi-card clickable" onClick={() => onNavigate('inventory')}>
          <div className="tm-kpi-icon amber">
            <Package size={20} />
          </div>
          <div>
            <span className="tm-kpi-label">Outros Insumos</span>
            <strong className="tm-kpi-value">{stats.inventoryItemCount} itens</strong>
            <span className="tm-kpi-sub">
              Valor total: {formatBRL(stats.totalInventoryValue)}
            </span>
          </div>
        </div>

        <div className="tm-kpi-card clickable" onClick={() => onNavigate('sales')}>
          <div className="tm-kpi-icon green">
            <TrendingUp size={20} />
          </div>
          <div>
            <span className="tm-kpi-label">Vendas &amp; Lucro Total</span>
            <strong className="tm-kpi-value">{formatBRL(stats.totalProfit)}</strong>
            <span className="tm-kpi-sub">
              {stats.completedJobsCount} 3D • {stats.completedLaserCount || 0} Laser • Fat.:{' '}
              {formatBRL(stats.totalRevenue)}
            </span>
          </div>
        </div>
      </div>

      {/* Atalhos para Ferramentas Lab 3D */}
      <div className="tm-card">
        <div className="tm-card-header">
          <h2>Ferramentas do Laboratório 3D Tentak</h2>
          <span className="tm-badge">Integrado ao SQLite</span>
        </div>
        <div className="tm-quick-tools">
          <button className="tm-tool-tile" onClick={() => onNavigate('calc')}>
            <Calculator size={22} />
            <strong>Calculadora 3D</strong>
            <span>Usa seu kW/h salvo e filamentos do estoque</span>
          </button>
          <button className="tm-tool-tile" onClick={() => onNavigate('laser')}>
            <Flame size={22} />
            <strong>Gravação a Laser</strong>
            <span>Precificação por tempo × hora, margem e lucro</span>
          </button>
          <button className="tm-tool-tile" onClick={() => onNavigate('vectorizer')}>
            <Wand2 size={22} />
            <strong>Imagem → SVG</strong>
            <span>Vetorizador automático de logos e artes</span>
          </button>
          <button className="tm-tool-tile" onClick={() => onNavigate('svg3mf')}>
            <Box size={22} />
            <strong>Extrusor SVG → 3MF</strong>
            <span>Converte vetores em peças 3D multicolor</span>
          </button>
          <button className="tm-tool-tile" onClick={() => onNavigate('keychain')}>
            <KeyRound size={22} />
            <strong>Criador de Chaveiros</strong>
            <span>Modelagem rápida com argola e exportação 3MF</span>
          </button>
        </div>
      </div>

      <div className="tm-two-col">
        {/* Alertas de Estoque Baixo */}
        <div className="tm-card">
          <div className="tm-card-header">
            <h2>
              <AlertTriangle size={18} className="tm-icon-warn" /> Alertas de Estoque Baixo
            </h2>
            <span className="tm-badge warn">
              {lowFilaments.length + lowItems.length} alerta(s)
            </span>
          </div>
          {lowFilaments.length === 0 && lowItems.length === 0 ? (
            <p className="tm-empty">
              Tudo em ordem! Nenhum filamento ou insumo abaixo do nível mínimo.
            </p>
          ) : (
            <div className="tm-list">
              {lowFilaments.map((f) => (
                <div key={`f-${f.id}`} className="tm-list-row">
                  <div className="tm-row-main">
                    <span className="tm-color-dot" style={{ background: f.color_hex }} />
                    <div>
                      <strong>{f.name}</strong>
                      <small>
                        {f.material} • Mínimo: {f.min_alert_g} g
                      </small>
                    </div>
                  </div>
                  <span className="tm-pill danger">{Number(f.remaining_weight_g).toFixed(0)} g</span>
                </div>
              ))}
              {lowItems.map((i) => (
                <div key={`i-${i.id}`} className="tm-list-row">
                  <div className="tm-row-main">
                    <Package size={16} />
                    <div>
                      <strong>{i.name}</strong>
                      <small>
                        {i.category} • Mínimo: {i.min_quantity} {i.unit}
                      </small>
                    </div>
                  </div>
                  <span className="tm-pill warn">
                    {i.quantity} {i.unit}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Impressões Recentes */}
        <div className="tm-card">
          <div className="tm-card-header">
            <h2>Impressões &amp; Orçamentos Recentes</h2>
            <button className="tm-link-btn" onClick={() => onNavigate('jobs')}>
              Ver todos →
            </button>
          </div>
          {recentJobs.length === 0 ? (
            <p className="tm-empty">
              Nenhuma impressão registrada ainda. Use a Calculadora 3D para salvar o primeiro orçamento!
            </p>
          ) : (
            <div className="tm-list">
              {recentJobs.map((j) => (
                <div key={j.id} className="tm-list-row">
                  <div>
                    <strong>{j.title}</strong>
                    <small>
                      {j.client_name ? `${j.client_name} • ` : ''}
                      {j.quantity}x • {Number(j.total_weight_g || 0).toFixed(0)} g
                    </small>
                  </div>
                  <div className="tm-row-right">
                    <strong>{formatBRL(j.sale_price)}</strong>
                    <span className={`tm-status status-${j.status}`}>
                      {STATUS_LABELS[j.status] || j.status}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>


    </div>
  )
}
