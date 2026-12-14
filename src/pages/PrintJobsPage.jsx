import React, { useEffect, useState } from 'react'
import { Printer, CheckCircle2, RotateCcw, Trash2, Calculator, Pencil, Plus, X, AlertTriangle } from 'lucide-react'
import { dbClient, formatBRL } from '../services/dbClient'

const STATUS_OPTIONS = [
  { id: 'orcamento', label: 'Orçamento' },
  { id: 'fila', label: 'Na Fila' },
  { id: 'imprimindo', label: 'Imprimindo' },
  { id: 'concluido', label: 'Concluído' },
  { id: 'cancelado', label: 'Cancelado' }
]

function round2(n) {
  return Number((Number(n) || 0).toFixed(2))
}

function recalculateQuote(draft, { preferSalePrice = false } = {}) {
  const quantity = Math.max(1, Number(draft.quantity) || 1)
  const hours = Math.max(0, Number(draft.print_hours) || 0)
  const minutes = Math.max(0, Number(draft.print_minutes) || 0)
  const powerWatts = Math.max(0, Number(draft.power_watts) || 0)
  const kwhRate = Math.max(0, Number(draft.kwh_rate) || 0)

  const filaments = Array.isArray(draft.filaments) ? draft.filaments : []
  const unitWeightG = filaments.reduce((acc, f) => acc + Math.max(0, Number(f.weight_grams) || 0), 0)
  const totalWeightG = round2(unitWeightG * quantity)

  const filamentCost = round2(
    filaments.reduce(
      (acc, f) => acc + (Math.max(0, Number(f.weight_grams) || 0) / 1000) * Math.max(0, Number(f.price_per_kg) || 0),
      0
    ) * quantity
  )

  const totalHours = (hours + minutes / 60) * quantity
  const energyCost = round2((powerWatts / 1000) * totalHours * kwhRate)

  const suppliesCost = Math.max(0, Number(draft.supplies_cost) || 0)
  const paintingCost = Math.max(0, Number(draft.painting_cost) || 0)
  const additionalCosts = Math.max(0, Number(draft.additional_costs) || 0)

  const totalCost = round2(filamentCost + energyCost + suppliesCost + paintingCost + additionalCosts)

  let profitMargin = Number(draft.profit_margin) || 0
  let salePrice = Number(draft.sale_price) || 0

  if (preferSalePrice) {
    salePrice = round2(Math.max(0, salePrice))
    profitMargin = totalCost > 0 ? round2(((salePrice - totalCost) / totalCost) * 100) : 0
  } else {
    salePrice = round2(totalCost * (1 + profitMargin / 100))
  }

  const netProfit = round2(salePrice - totalCost)

  return {
    ...draft,
    quantity,
    total_weight_g: totalWeightG,
    filament_cost: filamentCost,
    energy_cost: energyCost,
    total_cost: totalCost,
    profit_margin: profitMargin,
    sale_price: salePrice,
    net_profit: netProfit
  }
}

export default function PrintJobsPage({ onNavigate, onChanged }) {
  const [jobs, setJobs] = useState([])
  const [availableFilaments, setAvailableFilaments] = useState([])
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [editingJob, setEditingJob] = useState(null)
  const [editForm, setEditForm] = useState(null)
  const [savingEdit, setSavingEdit] = useState(false)

  const loadData = async () => {
    const [list, fils] = await Promise.all([dbClient.listPrintJobs(), dbClient.listFilaments(true)])
    setJobs(list || [])
    setAvailableFilaments(fils || [])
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

  const openEditModal = (job) => {
    const baseDraft = {
      title: job.title || '',
      client_name: job.client_name || '',
      status: job.status || 'orcamento',
      quantity: Math.max(1, Number(job.quantity) || 1),
      print_hours: Number(job.print_hours) || 0,
      print_minutes: Number(job.print_minutes) || 0,
      power_watts: Number(job.power_watts) || 350,
      kwh_rate: Number(job.kwh_rate) || 0.95,
      supplies_cost: Number(job.supplies_cost) || 0,
      painting_cost: Number(job.painting_cost) || 0,
      additional_costs: Number(job.additional_costs) || 0,
      profit_margin: Number(job.profit_margin) || 0,
      sale_price: Number(job.sale_price) || 0,
      filament_cost: Number(job.filament_cost) || 0,
      energy_cost: Number(job.energy_cost) || 0,
      total_cost: Number(job.total_cost) || 0,
      net_profit: Number(job.net_profit) || 0,
      total_weight_g: Number(job.total_weight_g) || 0,
      file_name: job.file_name || '',
      notes: job.notes || '',
      filaments: (job.filaments || []).map((f, idx) => ({
        _key: `${f.id || idx}-${Date.now()}`,
        filament_id: f.filament_id ? String(f.filament_id) : '',
        filament_name: f.filament_name || f.name || 'Filamento',
        price_per_kg: Number(f.price_per_kg) || 0,
        weight_grams: Number(f.weight_grams) || 0
      }))
    }
    setEditingJob(job)
    setEditForm(baseDraft)
  }

  const closeEditModal = () => {
    setEditingJob(null)
    setEditForm(null)
  }

  const updateEditField = (field, value, opts = {}) => {
    setEditForm((prev) => {
      if (!prev) return prev
      const next = { ...prev, [field]: value }
      if (opts.noRecalc) return next
      return recalculateQuote(next, { preferSalePrice: Boolean(opts.preferSalePrice) })
    })
  }

  const updateFilamentRow = (index, patch) => {
    setEditForm((prev) => {
      if (!prev) return prev
      const nextFilaments = prev.filaments.map((row, idx) => (idx === index ? { ...row, ...patch } : row))
      return recalculateQuote({ ...prev, filaments: nextFilaments })
    })
  }

  const handleSelectStockFilament = (index, selectedId) => {
    const found = availableFilaments.find((f) => String(f.id) === String(selectedId))
    if (found) {
      updateFilamentRow(index, {
        filament_id: String(found.id),
        filament_name: found.name,
        price_per_kg: Number(found.price_per_kg) || 0
      })
    } else {
      updateFilamentRow(index, { filament_id: '' })
    }
  }

  const addFilamentRow = () => {
    setEditForm((prev) => {
      if (!prev) return prev
      const firstStock = availableFilaments[0]
      const newRow = {
        _key: `new-${Date.now()}-${Math.random()}`,
        filament_id: firstStock ? String(firstStock.id) : '',
        filament_name: firstStock ? firstStock.name : 'Filamento',
        price_per_kg: firstStock ? Number(firstStock.price_per_kg) || 0 : 120,
        weight_grams: 0
      }
      return recalculateQuote({ ...prev, filaments: [...prev.filaments, newRow] })
    })
  }

  const removeFilamentRow = (index) => {
    setEditForm((prev) => {
      if (!prev) return prev
      const nextFilaments = prev.filaments.filter((_, idx) => idx !== index)
      return recalculateQuote({ ...prev, filaments: nextFilaments })
    })
  }

  const handleSaveEdit = async (e) => {
    e.preventDefault()
    if (!editingJob || !editForm || savingEdit) return
    setSavingEdit(true)
    try {
      const payload = {
        title: String(editForm.title || '').trim() || 'Impressão 3D',
        client_name: String(editForm.client_name || '').trim(),
        status: editForm.status || 'orcamento',
        quantity: Math.max(1, Number(editForm.quantity) || 1),
        print_hours: Math.max(0, Number(editForm.print_hours) || 0),
        print_minutes: Math.max(0, Number(editForm.print_minutes) || 0),
        power_watts: Math.max(0, Number(editForm.power_watts) || 0),
        kwh_rate: Math.max(0, Number(editForm.kwh_rate) || 0),
        filament_cost: Number(editForm.filament_cost) || 0,
        energy_cost: Number(editForm.energy_cost) || 0,
        supplies_cost: Math.max(0, Number(editForm.supplies_cost) || 0),
        painting_cost: Math.max(0, Number(editForm.painting_cost) || 0),
        additional_costs: Math.max(0, Number(editForm.additional_costs) || 0),
        total_cost: Number(editForm.total_cost) || 0,
        profit_margin: Number(editForm.profit_margin) || 0,
        sale_price: Number(editForm.sale_price) || 0,
        net_profit: Number(editForm.net_profit) || 0,
        total_weight_g: Number(editForm.total_weight_g) || 0,
        file_name: String(editForm.file_name || '').trim(),
        notes: String(editForm.notes || '').trim(),
        filaments: (editForm.filaments || []).map((f) => ({
          filament_id: f.filament_id ? f.filament_id : null,
          filament_name: String(f.filament_name || 'Filamento').trim(),
          price_per_kg: Number(f.price_per_kg) || 0,
          weight_grams: Math.max(0, Number(f.weight_grams) || 0)
        }))
      }
      await dbClient.updatePrintJob(editingJob.id, payload)
      await loadData()
      if (onChanged) onChanged()
      closeEditModal()
    } finally {
      setSavingEdit(false)
    }
  }

  const filtered = jobs.filter((j) => statusFilter === 'ALL' || j.status === statusFilter)

  return (
    <div className="tm-page">
      <div className="tm-page-header">
        <div>
          <span className="tm-eyebrow">GESTÃO DE PRODUÇÃO &amp; ORÇAMENTOS</span>
          <h1 className="tm-title">Impressões 3D</h1>
          <p className="tm-subtitle">
            Acompanhe e edite orçamentos em qualquer etapa, altere status e dê baixa automática nas bobinas de filamento.
          </p>
        </div>
        <button className="tm-btn tm-btn-primary" onClick={() => onNavigate('calc')}>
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
          <button className="tm-btn tm-btn-primary" onClick={() => onNavigate('calc')}>
            Ir para Calculadora 3D
          </button>
        </div>
      ) : (
        <div className="tm-jobs-list">
          {filtered.map((job) => {
            const hasLinkedFilament = (job.filaments || []).some((f) => f.filament_id)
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
                      {Number(job.total_weight_g || 0).toFixed(1)} g • Criado em {job.created_at}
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
                    <span>Energia ({Number(job.kwh_rate).toFixed(3)}/kWh)</span>
                    <strong>{formatBRL(job.energy_cost)}</strong>
                  </div>
                </div>

                {job.filaments && job.filaments.length > 0 && (
                  <div className="tm-job-filaments">
                    {job.filaments.map((f, idx) => (
                      <span key={f.id || idx} className="tm-chip">
                        {f.filament_name}: {(Number(f.weight_grams) * job.quantity).toFixed(1)} g
                        {f.filament_id ? ' (vinculado)' : ' (avulso)'}
                      </span>
                    ))}
                  </div>
                )}

                <div className="tm-job-actions">
                  <button
                    className="tm-btn tm-btn-sm tm-btn-secondary"
                    title="Editar orçamento"
                    onClick={() => openEditModal(job)}
                  >
                    <Pencil size={14} /> Editar Orçamento
                  </button>
                  {hasLinkedFilament && !job.filament_deducted && (
                    <button className="tm-btn tm-btn-sm tm-btn-primary" onClick={() => handleDeduct(job)}>
                      <CheckCircle2 size={14} /> Dar Baixa no Estoque de Filamento
                    </button>
                  )}
                  {hasLinkedFilament && Boolean(job.filament_deducted) && (
                    <>
                      <span className="tm-pill ok">Filamento baixado no estoque</span>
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

      {/* Modal de Edição de Orçamento (disponível em qualquer etapa) */}
      {editingJob && editForm && (
        <div className="tm-modal-backdrop" onClick={closeEditModal}>
          <form
            className="tm-modal"
            style={{ maxWidth: 760, maxHeight: '90vh', overflowY: 'auto' }}
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveEdit}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h2 style={{ margin: 0 }}>Editar Orçamento #{editingJob.id}</h2>
              <button type="button" className="tm-icon-btn" onClick={closeEditModal} title="Fechar">
                <X size={18} />
              </button>
            </div>

            {Boolean(editingJob.filament_deducted) && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '10px 12px',
                  marginBottom: 14,
                  borderRadius: 10,
                  background: 'rgba(245, 158, 11, 0.14)',
                  border: '1px solid rgba(245, 158, 11, 0.35)',
                  fontSize: '0.85rem'
                }}
              >
                <AlertTriangle size={16} />
                <span>
                  Este registro já teve baixa de filamento no estoque. Se alterar pesos ou bobinas, estorne e dê baixa novamente após salvar.
                </span>
              </div>
            )}

            <div className="tm-form-grid">
              <div className="tm-field">
                <label>Título da Peça / Orçamento</label>
                <input
                  type="text"
                  required
                  value={editForm.title}
                  onChange={(e) => updateEditField('title', e.target.value, { noRecalc: true })}
                />
              </div>

              <div className="tm-field">
                <label>Cliente</label>
                <input
                  type="text"
                  value={editForm.client_name}
                  placeholder="Opcional"
                  onChange={(e) => updateEditField('client_name', e.target.value, { noRecalc: true })}
                />
              </div>

              <div className="tm-field">
                <label>Etapa / Status</label>
                <select
                  value={editForm.status}
                  onChange={(e) => updateEditField('status', e.target.value, { noRecalc: true })}
                >
                  {STATUS_OPTIONS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="tm-field">
                <label>Quantidade (un.)</label>
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={editForm.quantity}
                  onChange={(e) => updateEditField('quantity', e.target.value)}
                />
              </div>

              <div className="tm-field">
                <label>Tempo — Horas (por unidade)</label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={editForm.print_hours}
                  onChange={(e) => updateEditField('print_hours', e.target.value)}
                />
              </div>

              <div className="tm-field">
                <label>Tempo — Minutos (por unidade)</label>
                <input
                  type="number"
                  min="0"
                  max="59"
                  step="1"
                  value={editForm.print_minutes}
                  onChange={(e) => updateEditField('print_minutes', e.target.value)}
                />
              </div>

              <div className="tm-field">
                <label>Potência (W)</label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={editForm.power_watts}
                  onChange={(e) => updateEditField('power_watts', e.target.value)}
                />
              </div>

              <div className="tm-field">
                <label>Tarifa Energia (R$/kWh)</label>
                <input
                  type="number"
                  min="0"
                  step="0.001"
                  value={editForm.kwh_rate}
                  onChange={(e) => updateEditField('kwh_rate', e.target.value)}
                />
              </div>
            </div>

            {/* Seção de Filamentos */}
            <div style={{ marginTop: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <strong style={{ fontSize: '0.9rem' }}>Filamentos (peso por unidade)</strong>
                <button type="button" className="tm-btn tm-btn-sm tm-btn-secondary" onClick={addFilamentRow}>
                  <Plus size={14} /> Adicionar Filamento
                </button>
              </div>

              {editForm.filaments.length === 0 ? (
                <p style={{ fontSize: '0.85rem', opacity: 0.75, margin: '6px 0 12px' }}>
                  Nenhum filamento listado. Clique em "Adicionar Filamento" se quiser vincular uma bobina.
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
                  {editForm.filaments.map((row, idx) => (
                    <div
                      key={row._key || idx}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '1.3fr 1.1fr 0.8fr 0.8fr auto',
                        gap: 8,
                        alignItems: 'end'
                      }}
                    >
                      <div className="tm-field" style={{ margin: 0 }}>
                        <label style={{ fontSize: '0.75rem' }}>Bobina do Estoque</label>
                        <select
                          value={row.filament_id}
                          onChange={(e) => handleSelectStockFilament(idx, e.target.value)}
                        >
                          <option value="">Avulso (sem vínculo)</option>
                          {availableFilaments.map((f) => (
                            <option key={f.id} value={String(f.id)}>
                              {f.name} ({Number(f.remaining_weight_g || 0).toFixed(0)}g)
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="tm-field" style={{ margin: 0 }}>
                        <label style={{ fontSize: '0.75rem' }}>Nome</label>
                        <input
                          type="text"
                          value={row.filament_name}
                          onChange={(e) => updateFilamentRow(idx, { filament_name: e.target.value })}
                        />
                      </div>
                      <div className="tm-field" style={{ margin: 0 }}>
                        <label style={{ fontSize: '0.75rem' }}>R$/kg</label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={row.price_per_kg}
                          onChange={(e) => updateFilamentRow(idx, { price_per_kg: e.target.value })}
                        />
                      </div>
                      <div className="tm-field" style={{ margin: 0 }}>
                        <label style={{ fontSize: '0.75rem' }}>Gramas/un</label>
                        <input
                          type="number"
                          min="0"
                          step="0.1"
                          value={row.weight_grams}
                          onChange={(e) => updateFilamentRow(idx, { weight_grams: e.target.value })}
                        />
                      </div>
                      <button
                        type="button"
                        className="tm-icon-btn danger"
                        title="Remover filamento"
                        onClick={() => removeFilamentRow(idx)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Custos Extras e Precificação */}
            <div className="tm-form-grid" style={{ marginTop: 8 }}>
              <div className="tm-field">
                <label>Insumos (R$)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={editForm.supplies_cost}
                  onChange={(e) => updateEditField('supplies_cost', e.target.value)}
                />
              </div>

              <div className="tm-field">
                <label>Pintura / Acabamento (R$)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={editForm.painting_cost}
                  onChange={(e) => updateEditField('painting_cost', e.target.value)}
                />
              </div>

              <div className="tm-field">
                <label>Custos Adicionais (R$)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={editForm.additional_costs}
                  onChange={(e) => updateEditField('additional_costs', e.target.value)}
                />
              </div>

              <div className="tm-field">
                <label>Margem de Lucro (%)</label>
                <input
                  type="number"
                  step="0.1"
                  value={editForm.profit_margin}
                  onChange={(e) => updateEditField('profit_margin', e.target.value)}
                />
              </div>

              <div className="tm-field">
                <label>Preço de Venda Final (R$)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={editForm.sale_price}
                  onChange={(e) => updateEditField('sale_price', e.target.value, { preferSalePrice: true })}
                />
              </div>

              <div className="tm-field">
                <label>Arquivo (.3mf / .stl)</label>
                <input
                  type="text"
                  value={editForm.file_name}
                  placeholder="Opcional"
                  onChange={(e) => updateEditField('file_name', e.target.value, { noRecalc: true })}
                />
              </div>
            </div>

            <div className="tm-field" style={{ marginTop: 10 }}>
              <label>Observações</label>
              <textarea
                rows={2}
                value={editForm.notes}
                placeholder="Detalhes de acabamento, prazo, entrega..."
                onChange={(e) => updateEditField('notes', e.target.value, { noRecalc: true })}
              />
            </div>

            {/* Resumo ao vivo */}
            <div className="tm-job-metrics" style={{ marginTop: 14 }}>
              <div>
                <span>Peso Total</span>
                <strong>{Number(editForm.total_weight_g || 0).toFixed(1)} g</strong>
              </div>
              <div>
                <span>Custo Produção</span>
                <strong>{formatBRL(editForm.total_cost)}</strong>
              </div>
              <div>
                <span>Preço de Venda</span>
                <strong className="tm-text-purple">{formatBRL(editForm.sale_price)}</strong>
              </div>
              <div>
                <span>Lucro Líquido</span>
                <strong className="tm-text-green">{formatBRL(editForm.net_profit)}</strong>
              </div>
            </div>

            <div className="tm-modal-actions">
              <button type="button" className="tm-btn tm-btn-secondary" onClick={closeEditModal}>
                Cancelar
              </button>
              <button type="submit" className="tm-btn tm-btn-primary" disabled={savingEdit}>
                {savingEdit ? 'Salvando...' : 'Salvar Alterações'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
