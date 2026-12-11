import React, { useEffect, useMemo, useState } from 'react'
import { History, Search, RefreshCw, ArrowDownRight, ArrowUpRight, Cpu, Disc3, Package } from 'lucide-react'
import { dbClient, formatGrams } from '../services/dbClient'

function formatDateTimeBR(raw) {
  if (!raw) return '—'
  const d = new Date(raw)
  if (!Number.isNaN(d.getTime()) && String(raw).includes('T')) {
    return d.toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    })
  }
  return String(raw)
}

function classifyOrigin(movementType, notes) {
  const n = String(notes || '').toLowerCase()
  const t = String(movementType || '').toLowerCase()
  if (n.includes('automática') || n.includes('automatica') || n.includes('bambu') || n.includes('ams')) {
    return { label: 'Automática (AMS)', isAuto: true }
  }
  if (t.includes('impress') || n.includes('impress')) {
    return { label: 'Impressão 3D', isAuto: false }
  }
  if (t === 'entrada' || t === 'estorno' || t === 'reposicao') {
    return { label: t === 'estorno' ? 'Estorno' : 'Entrada / Reposição', isAuto: false }
  }
  return { label: 'Saída Manual', isAuto: false }
}

export default function StockHistoryPage({ refreshSignal = 0 }) {
  const [filMovements, setFilMovements] = useState([])
  const [invMovements, setInvMovements] = useState([])
  const [loading, setLoading] = useState(true)
  const [filterMode, setFilterMode] = useState('saidas') // saidas | auto | filaments | inventory | all
  const [search, setSearch] = useState('')

  const loadData = async () => {
    setLoading(true)
    try {
      const [fMovs, iMovs] = await Promise.all([
        dbClient.listFilamentMovements(null, 200),
        dbClient.listInventoryMovements(null, 200)
      ])
      setFilMovements(fMovs || [])
      setInvMovements(iMovs || [])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [refreshSignal])

  const unified = useMemo(() => {
    const fRows = (filMovements || []).map((m) => {
      const delta = Number(m.grams_delta) || 0
      const origin = classifyOrigin(m.movement_type, m.notes)
      return {
        id: `fil-${m.id}`,
        category: 'filament',
        createdAt: m.created_at || '',
        itemName: m.filament_name || 'Filamento',
        colorHex: m.color_hex || '#7C3AED',
        delta,
        unit: 'g',
        balanceAfter: m.weight_after_g != null ? Number(m.weight_after_g) : null,
        isOut: delta < 0,
        originLabel: origin.label,
        isAuto: origin.isAuto,
        notes: m.notes || ''
      }
    })

    const iRows = (invMovements || []).map((m) => {
      const delta = Number(m.qty_delta) || 0
      const origin = classifyOrigin(m.movement_type, m.notes)
      return {
        id: `inv-${m.id}`,
        category: 'inventory',
        createdAt: m.created_at || '',
        itemName: m.item_name || 'Item de Estoque',
        colorHex: null,
        delta,
        unit: m.unit || 'un',
        balanceAfter: m.qty_after != null ? Number(m.qty_after) : null,
        isOut: delta < 0,
        originLabel: origin.label,
        isAuto: origin.isAuto,
        notes: m.notes || ''
      }
    })

    return [...fRows, ...iRows].sort((a, b) =>
      String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
    )
  }, [filMovements, invMovements])

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim()
    return unified.filter((row) => {
      if (filterMode === 'saidas' && !row.isOut) return false
      if (filterMode === 'auto' && !(row.isOut && row.isAuto)) return false
      if (filterMode === 'filaments' && row.category !== 'filament') return false
      if (filterMode === 'inventory' && row.category !== 'inventory') return false
      if (!q) return true
      return (
        row.itemName.toLowerCase().includes(q) ||
        row.notes.toLowerCase().includes(q) ||
        row.originLabel.toLowerCase().includes(q)
      )
    })
  }, [unified, filterMode, search])

  const stats = useMemo(() => {
    let totalFilamentOutG = 0
    let totalInventoryOutCount = 0
    let totalAutoOutCount = 0
    for (const r of unified) {
      if (!r.isOut) continue
      if (r.category === 'filament') totalFilamentOutG += Math.abs(r.delta)
      else totalInventoryOutCount += Math.abs(r.delta)
      if (r.isAuto) totalAutoOutCount += 1
    }
    return {
      totalFilamentOutG,
      totalInventoryOutCount,
      totalAutoOutCount,
      totalOutCount: unified.filter((r) => r.isOut).length
    }
  }, [unified])

  return (
    <div className="tm-page">
      <div className="tm-page-header">
        <div>
          <span className="tm-eyebrow">RASTREABILIDADE COMPLETA DE CONSUMO</span>
          <h1 className="tm-title">Histórico de Saídas de Estoque</h1>
          <p className="tm-subtitle">
            Acompanhe todas as baixas automáticas da Bambu Lab / AMS, consumos de impressões 3D e retiradas do estoque geral.
          </p>
        </div>
        <button type="button" className="tm-btn tm-btn-secondary" onClick={loadData}>
          <RefreshCw size={15} /> Atualizar
        </button>
      </div>

      <div className="tm-kpi-grid" style={{ marginBottom: 16 }}>
        <div className="tm-kpi-card">
          <div className="tm-kpi-icon purple">
            <Disc3 size={20} />
          </div>
          <div>
            <span>Filamento Consumido</span>
            <strong>{formatGrams(stats.totalFilamentOutG)}</strong>
          </div>
        </div>
        <div className="tm-kpi-card">
          <div className="tm-kpi-icon blue">
            <Cpu size={20} />
          </div>
          <div>
            <span>Baixas Automáticas (AMS)</span>
            <strong>{stats.totalAutoOutCount}</strong>
          </div>
        </div>
        <div className="tm-kpi-card">
          <div className="tm-kpi-icon amber">
            <Package size={20} />
          </div>
          <div>
            <span>Itens Baixados (Geral)</span>
            <strong>{stats.totalInventoryOutCount.toFixed(0)} un</strong>
          </div>
        </div>
        <div className="tm-kpi-card">
          <div className="tm-kpi-icon green">
            <History size={20} />
          </div>
          <div>
            <span>Total de Saídas</span>
            <strong>{stats.totalOutCount}</strong>
          </div>
        </div>
      </div>

      <div className="tm-toolbar" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div className="tm-search">
          <Search size={16} />
          <input
            type="text"
            placeholder="Buscar por filamento, item, peça impressa ou slot..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {[
            { id: 'saidas', label: 'Somente Saídas' },
            { id: 'auto', label: 'Automáticas (AMS)' },
            { id: 'filaments', label: 'Filamentos (g)' },
            { id: 'inventory', label: 'Estoque Geral' },
            { id: 'all', label: 'Todas (Entradas + Saídas)' }
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`tm-btn tm-btn-sm ${filterMode === tab.id ? 'tm-btn-primary' : 'tm-btn-secondary'}`}
              onClick={() => setFilterMode(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="tm-card">
        <div className="tm-card-header">
          <h2>
            <History size={18} /> Registro de Movimentações
          </h2>
          <span className="tm-badge">{filtered.length} registro(s)</span>
        </div>

        {loading ? (
          <p className="tm-empty">Carregando histórico...</p>
        ) : filtered.length === 0 ? (
          <p className="tm-empty">Nenhuma movimentação encontrada para este filtro.</p>
        ) : (
          <div className="tm-table-wrap">
            <table className="tm-table">
              <thead>
                <tr>
                  <th>Data / Hora</th>
                  <th>Categoria</th>
                  <th>Item / Bobina</th>
                  <th>Origem</th>
                  <th>Quantidade</th>
                  <th>Saldo Após</th>
                  <th>Peça / Observação</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => (
                  <tr key={row.id}>
                    <td style={{ whiteSpace: 'nowrap' }}>{formatDateTimeBR(row.createdAt)}</td>
                    <td>
                      <span className={`tm-pill ${row.category === 'filament' ? 'ok' : 'warn'}`}>
                        {row.category === 'filament' ? 'Filamento' : 'Estoque Geral'}
                      </span>
                    </td>
                    <td>
                      {row.colorHex && (
                        <span className="tm-color-dot" style={{ background: row.colorHex }} />
                      )}{' '}
                      <strong>{row.itemName}</strong>
                    </td>
                    <td>
                      <span className="tm-chip">{row.originLabel}</span>
                    </td>
                    <td className={row.isOut ? 'tm-text-red' : 'tm-text-green'} style={{ whiteSpace: 'nowrap', fontWeight: 600 }}>
                      {row.isOut ? <ArrowDownRight size={13} style={{ verticalAlign: 'middle' }} /> : <ArrowUpRight size={13} style={{ verticalAlign: 'middle' }} />}{' '}
                      {row.delta > 0 ? '+' : ''}
                      {row.category === 'filament'
                        ? `${row.delta.toFixed(1)} g`
                        : `${row.delta} ${row.unit}`}
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {row.balanceAfter != null
                        ? row.category === 'filament'
                          ? `${row.balanceAfter.toFixed(1)} g`
                          : `${row.balanceAfter} ${row.unit}`
                        : '—'}
                    </td>
                    <td>{row.notes || '—'}</td>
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
