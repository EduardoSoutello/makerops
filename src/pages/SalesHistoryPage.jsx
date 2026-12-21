import React, { useEffect, useMemo, useState } from 'react'
import {
  TrendingUp,
  Flame,
  Printer,
  Search,
  RefreshCw,
  DollarSign
} from 'lucide-react'
import {
  dbClient,
  formatBRL,
  formatDateTimeFriendly,
  formatDateTimeFull
} from '../services/dbClient'

const STATUS_LABELS = {
  orcamento: 'Orçamento',
  fila: 'Na Fila',
  imprimindo: 'Imprimindo',
  em_andamento: 'Em Andamento',
  concluido: 'Concluído',
  cancelado: 'Cancelado'
}

function formatLaserDuration(job) {
  const mins = Number(job.total_time_minutes) || (Number(job.engraving_hours) || 0) * 60 + (Number(job.engraving_minutes) || 0)
  const h = Math.floor(mins / 60)
  const m = Math.round(mins % 60)
  if (h > 0 && m > 0) return `${h}h ${m}min`
  if (h > 0) return `${h}h`
  return `${m}min`
}

export default function SalesHistoryPage({ refreshSignal = 0, onNavigate }) {
  const [laserJobs, setLaserJobs] = useState([])
  const [printJobs, setPrintJobs] = useState([])
  const [loading, setLoading] = useState(true)
  const [typeFilter, setTypeFilter] = useState('ALL') // ALL | laser | print3d
  const [statusFilter, setStatusFilter] = useState('concluido') // concluido | ALL | orcamento
  const [search, setSearch] = useState('')

  const loadData = async () => {
    setLoading(true)
    try {
      const [lasers, prints] = await Promise.all([
        dbClient.listLaserJobs(),
        dbClient.listPrintJobs()
      ])
      setLaserJobs(lasers || [])
      setPrintJobs(prints || [])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [refreshSignal])

  const unified = useMemo(() => {
    const laserRows = (laserJobs || []).map((j) => {
      const sale = Number(j.sale_price) || 0
      const cost = Number(j.total_cost) || 0
      const profit = j.net_profit != null ? Number(j.net_profit) || 0 : sale - cost
      return {
        uid: `laser-${j.id}`,
        id: j.id,
        type: 'laser',
        typeLabel: 'Gravação a Laser',
        title: j.title || 'Gravação a Laser',
        clientName: j.client_name || '',
        detail: `${j.quantity || 1}x • ${formatLaserDuration(j)} × ${formatBRL(j.hourly_rate)}/h${j.material ? ` • ${j.material}` : ''}`,
        totalCost: cost,
        salePrice: sale,
        netProfit: profit,
        marginOnSale: sale > 0 ? (profit / sale) * 100 : 0,
        status: j.status || 'concluido',
        notes: j.notes || '',
        createdAt: j.created_at || ''
      }
    })

    const printRows = (printJobs || []).map((j) => {
      const sale = Number(j.sale_price ?? j.suggested_price) || 0
      const cost = Number(j.total_cost) || 0
      const profit = j.net_profit != null ? Number(j.net_profit) || 0 : sale - cost
      return {
        uid: `print-${j.id}`,
        id: j.id,
        type: 'print3d',
        typeLabel: 'Impressão 3D',
        title: j.title || 'Impressão 3D',
        clientName: j.client_name || '',
        detail: `${j.quantity || 1}x • ${Number(j.total_weight_g || 0).toFixed(0)} g • ${j.print_hours || 0}h ${j.print_minutes || 0}min`,
        totalCost: cost,
        salePrice: sale,
        netProfit: profit,
        marginOnSale: sale > 0 ? (profit / sale) * 100 : 0,
        status: j.status || 'orcamento',
        notes: j.notes || '',
        createdAt: j.created_at || ''
      }
    })

    return [...laserRows, ...printRows].sort((a, b) =>
      String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
    )
  }, [laserJobs, printJobs])

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim()
    return unified.filter((row) => {
      if (typeFilter !== 'ALL' && row.type !== typeFilter) return false
      if (statusFilter === 'concluido' && row.status !== 'concluido') return false
      if (statusFilter === 'orcamento' && row.status !== 'orcamento') return false
      if (!q) return true
      return (
        row.title.toLowerCase().includes(q) ||
        row.clientName.toLowerCase().includes(q) ||
        row.detail.toLowerCase().includes(q) ||
        row.notes.toLowerCase().includes(q)
      )
    })
  }, [unified, typeFilter, statusFilter, search])

  const summary = useMemo(() => {
    const completed = unified.filter((r) => r.status === 'concluido')
    const completedLaser = completed.filter((r) => r.type === 'laser')
    const completedPrint = completed.filter((r) => r.type === 'print3d')

    const totalRevenue = completed.reduce((acc, r) => acc + r.salePrice, 0)
    const totalProfit = completed.reduce((acc, r) => acc + r.netProfit, 0)
    const laserRevenue = completedLaser.reduce((acc, r) => acc + r.salePrice, 0)
    const laserProfit = completedLaser.reduce((acc, r) => acc + r.netProfit, 0)
    const printRevenue = completedPrint.reduce((acc, r) => acc + r.salePrice, 0)
    const printProfit = completedPrint.reduce((acc, r) => acc + r.netProfit, 0)
    const avgMargin = totalRevenue > 0 ? (totalProfit / totalRevenue) * 100 : 0

    return {
      totalCount: completed.length,
      totalRevenue,
      totalProfit,
      avgMargin,
      laserCount: completedLaser.length,
      laserRevenue,
      laserProfit,
      printCount: completedPrint.length,
      printRevenue,
      printProfit
    }
  }, [unified])

  const filteredTotals = useMemo(() => {
    return {
      cost: filtered.reduce((acc, r) => acc + r.totalCost, 0),
      sale: filtered.reduce((acc, r) => acc + r.salePrice, 0),
      profit: filtered.reduce((acc, r) => acc + r.netProfit, 0)
    }
  }, [filtered])

  return (
    <div className="tm-page">
      <div className="tm-page-header">
        <div>
          <span className="tm-eyebrow">RESULTADOS FINANCEIROS &amp; LUCRATIVIDADE</span>
          <h1 className="tm-title">Histórico de Vendas &amp; Lucro</h1>
          <p className="tm-subtitle">
            Acompanhe todas as vendas concluídas de Gravação a Laser e Impressão 3D com custo base, faturamento e lucro líquido.
          </p>
        </div>
        <div className="tm-header-actions">
          <button
            type="button"
            className="tm-btn tm-btn-primary"
            onClick={() => onNavigate && onNavigate('laser')}
          >
            <Flame size={15} /> Nova Gravação a Laser
          </button>
          <button
            type="button"
            className="tm-btn tm-btn-secondary"
            onClick={loadData}
          >
            <RefreshCw size={15} /> Atualizar
          </button>
        </div>
      </div>

      <div className="tm-kpi-grid">
        <div className="tm-kpi-card">
          <div className="tm-kpi-icon purple">
            <DollarSign size={20} />
          </div>
          <div>
            <span className="tm-kpi-label">Faturamento Concluído</span>
            <strong className="tm-kpi-value">{formatBRL(summary.totalRevenue)}</strong>
            <span className="tm-kpi-sub">{summary.totalCount} venda(s) concluída(s)</span>
          </div>
        </div>

        <div className="tm-kpi-card">
          <div className="tm-kpi-icon green">
            <TrendingUp size={20} />
          </div>
          <div>
            <span className="tm-kpi-label">Lucro Total Acumulado</span>
            <strong className="tm-kpi-value">{formatBRL(summary.totalProfit)}</strong>
            <span className="tm-kpi-sub">
              Margem líquida média: {summary.avgMargin.toFixed(1)}%
            </span>
          </div>
        </div>

        <div className="tm-kpi-card clickable" onClick={() => setTypeFilter('laser')}>
          <div className="tm-kpi-icon amber">
            <Flame size={20} />
          </div>
          <div>
            <span className="tm-kpi-label">Lucro — Gravação a Laser</span>
            <strong className="tm-kpi-value">{formatBRL(summary.laserProfit)}</strong>
            <span className="tm-kpi-sub">
              {summary.laserCount} venda(s) • Fat.: {formatBRL(summary.laserRevenue)}
            </span>
          </div>
        </div>

        <div className="tm-kpi-card clickable" onClick={() => setTypeFilter('print3d')}>
          <div className="tm-kpi-icon blue">
            <Printer size={20} />
          </div>
          <div>
            <span className="tm-kpi-label">Lucro — Impressão 3D</span>
            <strong className="tm-kpi-value">{formatBRL(summary.printProfit)}</strong>
            <span className="tm-kpi-sub">
              {summary.printCount} venda(s) • Fat.: {formatBRL(summary.printRevenue)}
            </span>
          </div>
        </div>
      </div>

      <div className="tm-toolbar" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div className="tm-segmented">
          <button
            className={typeFilter === 'ALL' ? 'active' : ''}
            onClick={() => setTypeFilter('ALL')}
          >
            Todos
          </button>
          <button
            className={typeFilter === 'laser' ? 'active' : ''}
            onClick={() => setTypeFilter('laser')}
          >
            Gravação a Laser
          </button>
          <button
            className={typeFilter === 'print3d' ? 'active' : ''}
            onClick={() => setTypeFilter('print3d')}
          >
            Impressão 3D
          </button>
        </div>

        <div className="tm-segmented">
          <button
            className={statusFilter === 'concluido' ? 'active' : ''}
            onClick={() => setStatusFilter('concluido')}
          >
            Vendas Concluídas
          </button>
          <button
            className={statusFilter === 'ALL' ? 'active' : ''}
            onClick={() => setStatusFilter('ALL')}
          >
            Todos os Status
          </button>
          <button
            className={statusFilter === 'orcamento' ? 'active' : ''}
            onClick={() => setStatusFilter('orcamento')}
          >
            Orçamentos
          </button>
        </div>

        <div className="tm-search">
          <Search size={15} />
          <input
            type="text"
            placeholder="Buscar por serviço, cliente ou material..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      <div className="tm-card">
        <div className="tm-card-header">
          <h2>Registros de Vendas ({filtered.length})</h2>
          <span className="tm-badge">
            Venda: {formatBRL(filteredTotals.sale)} • Lucro: {formatBRL(filteredTotals.profit)}
          </span>
        </div>

        {loading ? (
          <p className="tm-empty">Carregando histórico de vendas...</p>
        ) : filtered.length === 0 ? (
          <div className="tm-empty-box" style={{ padding: '28px 16px' }}>
            <TrendingUp size={32} />
            <h3>Nenhuma venda encontrada neste filtro</h3>
            <p>
              Registre uma gravação a laser ou conclua uma impressão 3D para acompanhar faturamento e lucro por aqui.
            </p>
          </div>
        ) : (
          <div className="tm-table-wrap">
            <table className="tm-table">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Tipo</th>
                  <th>Serviço / Cliente</th>
                  <th>Detalhes</th>
                  <th>Custo Base</th>
                  <th>Venda</th>
                  <th>Lucro</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => (
                  <tr key={row.uid}>
                    <td title={formatDateTimeFull(row.createdAt)}>
                      {formatDateTimeFriendly(row.createdAt)}
                    </td>
                    <td>
                      <span className={`tm-pill ${row.type === 'laser' ? 'laser' : 'print3d'}`}>
                        {row.type === 'laser' ? 'Laser' : '3D'}
                      </span>
                    </td>
                    <td>
                      <strong>{row.title}</strong>
                      {row.clientName && (
                        <div style={{ fontSize: 12, color: 'var(--tm-muted)' }}>
                          {row.clientName}
                        </div>
                      )}
                    </td>
                    <td style={{ fontSize: 12.5, color: 'var(--tm-muted)' }}>{row.detail}</td>
                    <td>{formatBRL(row.totalCost)}</td>
                    <td className="tm-text-purple" style={{ fontWeight: 600 }}>
                      {formatBRL(row.salePrice)}
                    </td>
                    <td>
                      <strong className={row.netProfit >= 0 ? 'tm-text-green' : 'tm-text-red'}>
                        {formatBRL(row.netProfit)}
                      </strong>
                      <div style={{ fontSize: 11, color: 'var(--tm-muted)' }}>
                        {row.marginOnSale.toFixed(0)}% s/ venda
                      </div>
                    </td>
                    <td>
                      <span className={`tm-status status-${row.status}`}>
                        {STATUS_LABELS[row.status] || row.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
