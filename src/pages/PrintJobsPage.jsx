import React, { useEffect, useState } from 'react'
import { Printer, CheckCircle2, RotateCcw, Trash2, Calculator, Pencil } from 'lucide-react'
import { dbClient, formatBRL, formatDateTimeFriendly, formatDateTimeFull } from '../services/dbClient'

const STATUS_OPTIONS = [
  { id: 'orcamento', label: 'Orçamento' },
  { id: 'fila', label: 'Na Fila' },
  { id: 'imprimindo', label: 'Imprimindo' },
  { id: 'concluido', label: 'Concluído' },
  { id: 'cancelado', label: 'Cancelado' }
]

export default function PrintJobsPage({ onNavigate, onEditJob, onChanged }) {
  const [jobs, setJobs] = useState([])
  const [statusFilter, setStatusFilter] = useState('ALL')

  const loadData = async () => {
    const list = await dbClient.listPrintJobs()
    setJobs(list || [])
  }

  useEffect(() => {
    loadData()
  }, [])

  const handleStatusChange = async (job, nextStatus) => {
    await dbClient.updatePrintJobStatus(job.id, nextStatus)
    await loadData()
    if (onChanged) onChanged()
  }

  const handleDeduct = async (job) => {
    await dbClient.deductPrintJobFilaments(job.id)
    await loadData()
    if (onChanged) onChanged()
  }

  const handleRestore = async (job) => {
    await dbClient.restorePrintJobFilaments(job.id)
    await loadData()
    if (onChanged) onChanged()
  }

  const handleDelete = async (job) => {
    if (!window.confirm(`Excluir o registro "${job.title}"?`)) return
    await dbClient.deletePrintJob(job.id)
    await loadData()
    if (onChanged) onChanged()
  }

  const filtered = jobs.filter((j) => statusFilter === 'ALL' || j.status === statusFilter)

  return (
    <div className="tm-page">
      <div className="tm-page-header">
        <div>
          <span className="tm-eyebrow">GESTÃO DE PRODUÇÃO &amp; ORÇAMENTOS</span>
          <h1 className="tm-title">Impressões 3D</h1>
          <p className="tm-subtitle">
            Acompanhe e edite orçamentos na Calculadora 3D em qualquer etapa, altere status e dê baixa automática nas bobinas e insumos.
          </p>
        </div>
        <button className="tm-btn tm-btn-primary" onClick={() => onNavigate && onNavigate('calc')}>
          <Calculator size={16} /> Novo Orçamento na Calculadora
        </button>
      </div>

      <div className="tm-toolbar">
        <div className="tm-segmented">
          <button className={statusFilter === 'ALL' ? 'active' : ''} onClick={() => setStatusFilter('ALL')}>
            Todos ({jobs.length})
          </button>
          {STATUS_OPTIONS.map((s) => (
            <button
              key={s.id}
              className={statusFilter === s.id ? 'active' : ''}
              onClick={() => setStatusFilter(s.id)}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="tm-card tm-empty-box">
          <Printer size={36} />
          <h3>Nenhuma impressão encontrada</h3>
          <p>Calcule uma peça na Calculadora 3D e clique em "Salvar no MakerOps" para acompanhar produção e dar baixa no filamento.</p>
          <button className="tm-btn tm-btn-primary" onClick={() => onNavigate && onNavigate('calc')}>
            Ir para Calculadora 3D
          </button>
        </div>
      ) : (
        <div className="tm-jobs-list">
          {filtered.map((job) => {
            const hasLinkedFilament = (job.filaments || []).some((f) => f.filament_id)
            const hasLinkedInventory = (job.inventory_items || []).some((i) => i.inventory_item_id)
            const hasLinkedStock = hasLinkedFilament || hasLinkedInventory
            return (
              <div key={job.id} className="tm-card tm-job-card">
                <div className="tm-job-top">
                  <div>
                    <div className="tm-job-title-row">
                      <h3>
                        #{job.id} — {job.title}
                      </h3>
                      <span className={`tm-status status-${job.status}`}>
                        {STATUS_OPTIONS.find((s) => s.id === job.status)?.label || job.status}
                      </span>
                    </div>
                    <small className="tm-job-meta">
                      {job.client_name ? `Cliente: ${job.client_name} • ` : ''}
                      Qtd: {job.quantity}x • Tempo: {job.print_hours}h {job.print_minutes}min • Peso total:{' '}
                      {Number(job.total_weight_g || 0).toFixed(1)} g •{' '}
                      <span title={formatDateTimeFull(job.created_at)}>
                        Criado {formatDateTimeFriendly(job.created_at, { withPreposition: true })}
                      </span>
                    </small>
                    {job.notes && (
                      <small className="tm-job-meta" style={{ display: 'block', marginTop: 4, opacity: 0.9 }}>
                        Obs.: {job.notes}
                      </small>
                    )}
                  </div>
                  <div className="tm-job-status-select">
                    <select
                      className="tm-select"
                      value={job.status}
                      onChange={(e) => handleStatusChange(job, e.target.value)}
                    >
                      {STATUS_OPTIONS.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="tm-job-metrics">
                  <div>
                    <span>Custo Produção</span>
                    <strong>{formatBRL(job.total_cost)}</strong>
                  </div>
                  <div>
                    <span>Preço de Venda</span>
                    <strong className="tm-text-purple">{formatBRL(job.sale_price)}</strong>
                  </div>
                  <div>
                    <span>Lucro Líquido</span>
                    <strong className="tm-text-green">{formatBRL(job.net_profit)}</strong>
                  </div>
                  <div>
                    <span>{Number(job.kwh_rate) > 0 ? `Energia (${Number(job.kwh_rate).toFixed(3)}/kWh)` : 'Energia'}</span>
                    <strong>{formatBRL(job.energy_cost)}</strong>
                  </div>
                </div>

                {((job.filaments && job.filaments.length > 0) ||
                  (job.inventory_items && job.inventory_items.length > 0)) && (
                  <div className="tm-job-filaments">
                    {(job.filaments || []).map((f, idx) => (
                      <span key={f.id || `fil-${idx}`} className="tm-chip">
                        {f.filament_name}: {(Number(f.weight_grams) * job.quantity).toFixed(1)} g
                        {f.filament_id ? ' (vinculado)' : ' (avulso)'}
                      </span>
                    ))}
                    {(job.inventory_items || []).map((inv, idx) => (
                      <span key={inv.id || `inv-${idx}`} className="tm-chip">
                        Insumo: {inv.item_name} ({Number(inv.quantity_used) * job.quantity} {inv.unit || 'un'})
                      </span>
                    ))}
                  </div>
                )}

                <div className="tm-job-actions">
                  <button
                    className="tm-btn tm-btn-sm tm-btn-secondary"
                    title="Abrir na Calculadora 3D para editar este orçamento"
                    onClick={() => onEditJob && onEditJob(job)}
                  >
                    <Pencil size={14} /> Editar Orçamento
                  </button>
                  {hasLinkedStock && !job.filament_deducted && (
                    <button className="tm-btn tm-btn-sm tm-btn-primary" onClick={() => handleDeduct(job)}>
                      <CheckCircle2 size={14} /> Dar Baixa no Estoque
                    </button>
                  )}
                  {hasLinkedStock && Boolean(job.filament_deducted) && (
                    <>
                      <span className="tm-pill ok">Estoque baixado</span>
                      <button className="tm-btn tm-btn-sm tm-btn-secondary" onClick={() => handleRestore(job)}>
                        <RotateCcw size={14} /> Estornar Baixa
                      </button>
                    </>
                  )}
                  <button className="tm-icon-btn danger" title="Excluir" onClick={() => handleDelete(job)}>
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
