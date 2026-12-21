import React, { useEffect, useMemo, useState } from 'react'
import {
  Flame,
  Calculator,
  Save,
  Copy,
  Check,
  Pencil,
  Trash2,
  TrendingUp,
  SlidersHorizontal,
  RotateCcw
} from 'lucide-react'
import {
  dbClient,
  formatBRL,
  formatDateTimeFriendly,
  formatDateTimeFull
} from '../services/dbClient'

const LASER_STATUS_OPTIONS = [
  { id: 'concluido', label: 'Concluído (Venda)' },
  { id: 'em_andamento', label: 'Em Andamento' },
  { id: 'orcamento', label: 'Orçamento' },
  { id: 'cancelado', label: 'Cancelado' }
]

const MARGIN_PRESETS = [50, 100, 150, 200]

function formatDuration(hours, minutes, totalMinutes) {
  const mins = Number(totalMinutes) || (Number(hours) || 0) * 60 + (Number(minutes) || 0)
  const h = Math.floor(mins / 60)
  const m = Math.round(mins % 60)
  if (h > 0 && m > 0) return `${h}h ${m}min`
  if (h > 0) return `${h}h`
  return `${m}min`
}

export default function LaserEngravingPage({ onChanged, onNavigate }) {
  const [settings, setSettings] = useState({
    machine_name: 'Gravadora a Laser',
    default_hourly_rate: 30,
    default_profit_margin: 100,
    notes: ''
  })
  const [jobs, setJobs] = useState([])
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [editingId, setEditingId] = useState(null)
  const [toast, setToast] = useState('')
  const [copied, setCopied] = useState(false)
  const [saving, setSaving] = useState(false)

  const [form, setForm] = useState({
    title: '',
    client_name: '',
    material: '',
    quantity: 1,
    engraving_hours: 0,
    engraving_minutes: 30,
    hourly_rate: 30,
    material_cost: 0,
    extra_costs: 0,
    profit_margin: 100,
    custom_sale_price: '',
    status: 'concluido',
    notes: ''
  })

  const showToast = (msg) => {
    setToast(msg)
    setTimeout(() => setToast(''), 4000)
  }

  const loadData = async () => {
    const [cfg, list] = await Promise.all([
      dbClient.getLaserSettings(),
      dbClient.listLaserJobs()
    ])
    if (cfg) {
      setSettings(cfg)
      setForm((prev) =>
        editingId
          ? prev
          : {
              ...prev,
              hourly_rate: Number(cfg.default_hourly_rate) || 30,
              profit_margin: Number(cfg.default_profit_margin) || 100
            }
      )
    }
    setJobs(list || [])
  }

  useEffect(() => {
    loadData()
  }, [])

  const calc = useMemo(() => {
    const qty = Math.max(1, Math.round(Number(form.quantity) || 1))
    const hours = Math.max(0, Number(form.engraving_hours) || 0)
    const minutes = Math.max(0, Number(form.engraving_minutes) || 0)
    const totalMinutesUnit = hours * 60 + minutes
    const decimalHoursUnit = totalMinutesUnit / 60
    const hourlyRate = Math.max(0, Number(form.hourly_rate) || 0)
    const materialCostUnit = Math.max(0, Number(form.material_cost) || 0)
    const extraCostsUnit = Math.max(0, Number(form.extra_costs) || 0)
    const margin = Math.max(0, Number(form.profit_margin) || 0)

    const unitEngravingCost = decimalHoursUnit * hourlyRate
    const engravingCost = unitEngravingCost * qty
    const extraTotal = (materialCostUnit + extraCostsUnit) * qty
    const totalCost = engravingCost + extraTotal
    const suggestedPrice = totalCost * (1 + margin / 100)

    const hasCustom =
      form.custom_sale_price !== '' &&
      form.custom_sale_price !== null &&
      !Number.isNaN(Number(form.custom_sale_price))
    const finalPrice = hasCustom ? Math.max(0, Number(form.custom_sale_price)) : suggestedPrice
    const netProfit = finalPrice - totalCost
    const profitOnSalePercent = finalPrice > 0 ? (netProfit / finalPrice) * 100 : 0

    return {
      qty,
      totalMinutesUnit,
      decimalHoursUnit,
      unitEngravingCost,
      engravingCost,
      extraTotal,
      totalCost,
      suggestedPrice,
      finalPrice,
      netProfit,
      profitOnSalePercent,
      hasCustom
    }
  }, [form])

  const resetForm = (cfgOverride = settings) => {
    setEditingId(null)
    setForm({
      title: '',
      client_name: '',
      material: '',
      quantity: 1,
      engraving_hours: 0,
      engraving_minutes: 30,
      hourly_rate: Number(cfgOverride?.default_hourly_rate) || 30,
      material_cost: 0,
      extra_costs: 0,
      profit_margin: Number(cfgOverride?.default_profit_margin) || 100,
      custom_sale_price: '',
      status: 'concluido',
      notes: ''
    })
  }

  const handleSaveDefaults = async () => {
    const saved = await dbClient.saveLaserSettings({
      machine_name: settings.machine_name || 'Gravadora a Laser',
      default_hourly_rate: Number(form.hourly_rate) || 0,
      default_profit_margin: Number(form.profit_margin) || 0,
      notes: settings.notes || ''
    })
    if (saved) setSettings(saved)
    showToast(
      `Padrão salvo: ${formatBRL(form.hourly_rate)}/h e margem de ${Number(form.profit_margin) || 0}%!`
    )
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (calc.totalMinutesUnit <= 0) {
      showToast('Informe o tempo de gravação (horas ou minutos) maior que zero.')
      return
    }
    setSaving(true)
    try {
      const payload = {
        title: form.title.trim() || 'Gravação a Laser',
        client_name: form.client_name.trim(),
        material: form.material.trim(),
        status: form.status,
        quantity: calc.qty,
        engraving_hours: Math.max(0, Number(form.engraving_hours) || 0),
        engraving_minutes: Math.max(0, Number(form.engraving_minutes) || 0),
        total_time_minutes: Number(calc.totalMinutesUnit.toFixed(2)),
        hourly_rate: Number((Number(form.hourly_rate) || 0).toFixed(2)),
        material_cost: Number((Number(form.material_cost) || 0).toFixed(2)),
        extra_costs: Number((Number(form.extra_costs) || 0).toFixed(2)),
        profit_margin: Number((Number(form.profit_margin) || 0).toFixed(2)),
        sale_price: calc.hasCustom ? Number(calc.finalPrice.toFixed(2)) : Number(calc.suggestedPrice.toFixed(2)),
        notes: form.notes.trim()
      }

      if (editingId) {
        await dbClient.updateLaserJob(editingId, payload)
        showToast('Gravação a laser atualizada com sucesso!')
      } else {
        await dbClient.createLaserJob(payload)
        showToast(
          payload.status === 'concluido'
            ? 'Venda de gravação a laser registrada no histórico!'
            : 'Orçamento de gravação a laser salvo!'
        )
      }
      resetForm()
      await loadData()
      if (onChanged) onChanged()
    } finally {
      setSaving(false)
    }
  }

  const handleEdit = (job) => {
    setEditingId(job.id)
    const suggested = Number(job.total_cost || 0) * (1 + (Number(job.profit_margin) || 0) / 100)
    const isCustom = Math.abs(Number(job.sale_price || 0) - suggested) > 0.05
    setForm({
      title: job.title || '',
      client_name: job.client_name || '',
      material: job.material || '',
      quantity: Number(job.quantity) || 1,
      engraving_hours: Number(job.engraving_hours) || 0,
      engraving_minutes: Number(job.engraving_minutes) || 0,
      hourly_rate: Number(job.hourly_rate) || 30,
      material_cost: Number(job.material_cost) || 0,
      extra_costs: Number(job.extra_costs) || 0,
      profit_margin: Number(job.profit_margin) || 100,
      custom_sale_price: isCustom ? Number(job.sale_price).toFixed(2) : '',
      status: job.status || 'concluido',
      notes: job.notes || ''
    })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const handleStatusChange = async (job, nextStatus) => {
    await dbClient.updateLaserJobStatus(job.id, nextStatus)
    await loadData()
    if (onChanged) onChanged()
  }

  const handleDelete = async (job) => {
    if (!window.confirm(`Excluir a gravação "${job.title}"?`)) return
    await dbClient.deleteLaserJob(job.id)
    if (editingId === job.id) resetForm()
    await loadData()
    if (onChanged) onChanged()
  }

  const handleCopyQuote = async () => {
    const lines = [
      `🔥 *ORÇAMENTO — GRAVAÇÃO A LASER*`,
      `📌 *Serviço:* ${form.title.trim() || 'Gravação a Laser'}`
    ]
    if (form.client_name.trim()) lines.push(`👤 *Cliente:* ${form.client_name.trim()}`)
    if (form.material.trim()) lines.push(`🪵 *Material:* ${form.material.trim()}`)
    lines.push(
      `⏱️ *Tempo:* ${formatDuration(form.engraving_hours, form.engraving_minutes, calc.totalMinutesUnit)} (${calc.qty}x)`,
      `💰 *Custo Base:* ${formatBRL(calc.totalCost)}`,
      `🏷️ *VALOR FINAL:* ${formatBRL(calc.finalPrice)}`
    )
    try {
      await navigator.clipboard.writeText(lines.join('\n'))
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch {
      showToast('Não foi possível copiar para a área de transferência.')
    }
  }

  const filteredJobs = useMemo(() => {
    return jobs.filter((j) => statusFilter === 'ALL' || j.status === statusFilter)
  }, [jobs, statusFilter])

  const laserTotals = useMemo(() => {
    const completed = jobs.filter((j) => j.status === 'concluido')
    return {
      count: completed.length,
      revenue: completed.reduce((acc, j) => acc + (Number(j.sale_price) || 0), 0),
      profit: completed.reduce((acc, j) => acc + (Number(j.net_profit) || 0), 0)
    }
  }, [jobs])

  return (
    <div className="tm-page">
      <div className="tm-page-header">
        <div>
          <span className="tm-eyebrow">PRECIFICAÇÃO &amp; VENDAS DE GRAVAÇÃO</span>
          <h1 className="tm-title">Gravação a Laser</h1>
          <p className="tm-subtitle">
            Calcule o custo pelo tempo de gravação × custo/hora, aplique sua margem de lucro e registre vendas direto no histórico.
          </p>
        </div>
        <div className="tm-header-actions">
          <button
            type="button"
            className="tm-btn tm-btn-secondary"
            onClick={() => onNavigate && onNavigate('sales')}
          >
            <TrendingUp size={16} /> Ver Histórico de Vendas
          </button>
        </div>
      </div>

      {toast && <div className="tm-toast tm-toast-success">{toast}</div>}

      <div className="tm-two-col">
        {/* Formulário de Precificação */}
        <form className="tm-card" onSubmit={handleSubmit}>
          <div className="tm-card-header">
            <h2>
              <Calculator size={18} />{' '}
              {editingId ? `Editando Gravação #${editingId}` : 'Calcular & Registrar Gravação'}
            </h2>
            <button
              type="button"
              className="tm-btn tm-btn-sm tm-btn-secondary"
              onClick={handleSaveDefaults}
              title="Salva o custo/hora e a margem atual como padrão para próximos cálculos"
            >
              <SlidersHorizontal size={14} /> Salvar Padrão
            </button>
          </div>

          <div className="tm-form-grid">
            <div className="tm-field">
              <label>Descrição / Serviço *</label>
              <input
                type="text"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="Ex: Gravação em copo térmico, Placa MDF..."
                required
              />
            </div>

            <div className="tm-field">
              <label>Cliente (opcional)</label>
              <input
                type="text"
                value={form.client_name}
                onChange={(e) => setForm({ ...form, client_name: e.target.value })}
                placeholder="Nome do cliente"
              />
            </div>

            <div className="tm-field">
              <label>Material / Superfície (opcional)</label>
              <input
                type="text"
                value={form.material}
                onChange={(e) => setForm({ ...form, material: e.target.value })}
                placeholder="Ex: MDF, Inox, Acrílico, Couro..."
              />
            </div>

            <div className="tm-field">
              <label>Quantidade</label>
              <input
                type="number"
                min="1"
                step="1"
                value={form.quantity}
                onChange={(e) => setForm({ ...form, quantity: e.target.value })}
              />
            </div>

            <div className="tm-field">
              <label>Tempo de Gravação — Horas (por un.)</label>
              <input
                type="number"
                min="0"
                step="1"
                value={form.engraving_hours}
                onChange={(e) => setForm({ ...form, engraving_hours: e.target.value })}
              />
            </div>

            <div className="tm-field">
              <label>Tempo de Gravação — Minutos (por un.)</label>
              <input
                type="number"
                min="0"
                step="1"
                value={form.engraving_minutes}
                onChange={(e) => setForm({ ...form, engraving_minutes: e.target.value })}
              />
            </div>

            <div className="tm-field">
              <label>Custo por Hora da Laser (R$/h) *</label>
              <input
                type="number"
                min="0"
                step="any"
                value={form.hourly_rate}
                onChange={(e) => setForm({ ...form, hourly_rate: e.target.value })}
                required
              />
            </div>

            <div className="tm-field">
              <label>Margem de Lucro (% Markup)</label>
              <input
                type="number"
                min="0"
                step="any"
                value={form.profit_margin}
                onChange={(e) => setForm({ ...form, profit_margin: e.target.value })}
              />
              <div className="tm-margin-pills">
                {MARGIN_PRESETS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={Number(form.profit_margin) === m ? 'active' : ''}
                    onClick={() => setForm({ ...form, profit_margin: m })}
                  >
                    {m}%
                  </button>
                ))}
              </div>
            </div>

            <div className="tm-field">
              <label>Custo de Material / Peça (R$ un., opcional)</label>
              <input
                type="number"
                min="0"
                step="any"
                value={form.material_cost}
                onChange={(e) => setForm({ ...form, material_cost: e.target.value })}
              />
            </div>

            <div className="tm-field">
              <label>Custos Extras (R$ un., opcional)</label>
              <input
                type="number"
                min="0"
                step="any"
                value={form.extra_costs}
                onChange={(e) => setForm({ ...form, extra_costs: e.target.value })}
              />
            </div>

            <div className="tm-field">
              <label>Preço Final Personalizado (R$ total, opcional)</label>
              <input
                type="number"
                min="0"
                step="any"
                value={form.custom_sale_price}
                onChange={(e) => setForm({ ...form, custom_sale_price: e.target.value })}
                placeholder={`Sugerido: ${calc.suggestedPrice.toFixed(2)}`}
              />
            </div>

            <div className="tm-field">
              <label>Status do Registro</label>
              <select
                className="tm-select"
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
              >
                {LASER_STATUS_OPTIONS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="tm-field" style={{ marginTop: 12 }}>
            <label>Observações (opcional)</label>
            <input
              type="text"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Potência, velocidade, acabamento ou observação do pedido..."
            />
          </div>

          <div className="tm-row-actions" style={{ marginTop: 16 }}>
            <button type="submit" className="tm-btn tm-btn-primary" disabled={saving}>
              <Save size={16} />{' '}
              {editingId
                ? 'Salvar Alterações'
                : form.status === 'concluido'
                  ? 'Registrar Venda de Gravação'
                  : 'Salvar Orçamento'}
            </button>
            {editingId && (
              <button
                type="button"
                className="tm-btn tm-btn-secondary"
                onClick={() => resetForm()}
              >
                <RotateCcw size={15} /> Cancelar Edição
              </button>
            )}
          </div>
        </form>

        {/* Resumo em Tempo Real */}
        <div className="tm-card">
          <div className="tm-card-header">
            <h2>
              <Flame size={18} /> Resumo da Precificação
            </h2>
            <span className="tm-badge">
              {calc.decimalHoursUnit.toFixed(2)} h × {formatBRL(form.hourly_rate)}/h
            </span>
          </div>

          <div className="tm-laser-breakdown">
            <div className="tm-laser-row">
              <span>
                Tempo de gravação ({calc.qty}x de{' '}
                {formatDuration(form.engraving_hours, form.engraving_minutes, calc.totalMinutesUnit)})
              </span>
              <strong>{(calc.decimalHoursUnit * calc.qty).toFixed(2)} h</strong>
            </div>
            <div className="tm-laser-row">
              <span>Custo da gravação (Tempo × Custo/h)</span>
              <strong>{formatBRL(calc.engravingCost)}</strong>
            </div>
            {calc.extraTotal > 0 && (
              <div className="tm-laser-row">
                <span>Material + Custos extras</span>
                <strong>{formatBRL(calc.extraTotal)}</strong>
              </div>
            )}
            <div className="tm-laser-row total">
              <span>Custo Base Total</span>
              <strong>{formatBRL(calc.totalCost)}</strong>
            </div>
            <div className="tm-laser-row">
              <span>Margem de lucro aplicada (Markup)</span>
              <strong>{Number(form.profit_margin) || 0}%</strong>
            </div>
          </div>

          <div className="tm-laser-highlights">
            <div className="tm-laser-highlight-card sale">
              <span>Preço Final de Venda</span>
              <strong className="tm-text-purple">{formatBRL(calc.finalPrice)}</strong>
              <small>
                {calc.qty > 1
                  ? `${formatBRL(calc.finalPrice / calc.qty)} por unidade`
                  : calc.hasCustom
                    ? 'Valor personalizado'
                    : `Sugerido com ${Number(form.profit_margin) || 0}% de margem`}
              </small>
            </div>
            <div className="tm-laser-highlight-card profit">
              <span>Lucro Estimado</span>
              <strong className={calc.netProfit >= 0 ? 'tm-text-green' : 'tm-text-red'}>
                {formatBRL(calc.netProfit)}
              </strong>
              <small>{calc.profitOnSalePercent.toFixed(1)}% de margem líquida sobre a venda</small>
            </div>
          </div>

          <div className="tm-row-actions" style={{ marginTop: 14 }}>
            <button
              type="button"
              className="tm-btn tm-btn-secondary tm-btn-full"
              onClick={handleCopyQuote}
            >
              {copied ? <Check size={15} /> : <Copy size={15} />}{' '}
              {copied ? 'Orçamento Copiado!' : 'Copiar Orçamento para WhatsApp'}
            </button>
          </div>

          <div className="tm-laser-mini-stats">
            <div>
              <span>Vendas Laser Concluídas</span>
              <strong>{laserTotals.count}</strong>
            </div>
            <div>
              <span>Faturamento Laser</span>
              <strong className="tm-text-purple">{formatBRL(laserTotals.revenue)}</strong>
            </div>
            <div>
              <span>Lucro Laser</span>
              <strong className="tm-text-green">{formatBRL(laserTotals.profit)}</strong>
            </div>
          </div>
        </div>
      </div>

      {/* Lista de Gravações Registradas */}
      <div className="tm-card" style={{ marginTop: 20 }}>
        <div className="tm-card-header">
          <h2>Gravações a Laser Registradas ({filteredJobs.length})</h2>
          <div className="tm-segmented">
            <button
              className={statusFilter === 'ALL' ? 'active' : ''}
              onClick={() => setStatusFilter('ALL')}
            >
              Todos ({jobs.length})
            </button>
            {LASER_STATUS_OPTIONS.map((s) => (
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

        {filteredJobs.length === 0 ? (
          <div className="tm-empty-box" style={{ padding: '28px 16px' }}>
            <Flame size={32} />
            <h3>Nenhuma gravação a laser registrada ainda</h3>
            <p>
              Preencha o tempo de gravação, o custo por hora e a margem acima para calcular e registrar sua primeira venda.
            </p>
          </div>
        ) : (
          <div className="tm-jobs-list">
            {filteredJobs.map((job) => (
              <div key={job.id} className="tm-card tm-job-card">
                <div className="tm-job-top">
                  <div>
                    <div className="tm-job-title-row">
                      <h3>
                        #{job.id} — {job.title}
                      </h3>
                      <span className={`tm-status status-${job.status}`}>
                        {LASER_STATUS_OPTIONS.find((s) => s.id === job.status)?.label || job.status}
                      </span>
                    </div>
                    <small className="tm-job-meta">
                      {job.client_name ? `Cliente: ${job.client_name} • ` : ''}
                      {job.material ? `Material: ${job.material} • ` : ''}
                      Qtd: {job.quantity}x • Tempo:{' '}
                      {formatDuration(job.engraving_hours, job.engraving_minutes, job.total_time_minutes)}{' '}
                      × {formatBRL(job.hourly_rate)}/h •{' '}
                      <span title={formatDateTimeFull(job.created_at)}>
                        {formatDateTimeFriendly(job.created_at)}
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
                      {LASER_STATUS_OPTIONS.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="tm-job-metrics">
                  <div>
                    <span>Custo Base</span>
                    <strong>{formatBRL(job.total_cost)}</strong>
                  </div>
                  <div>
                    <span>Preço de Venda</span>
                    <strong className="tm-text-purple">{formatBRL(job.sale_price)}</strong>
                  </div>
                  <div>
                    <span>Lucro</span>
                    <strong className={Number(job.net_profit) >= 0 ? 'tm-text-green' : 'tm-text-red'}>
                      {formatBRL(job.net_profit)}
                    </strong>
                  </div>
                  <div>
                    <span>Margem Aplicada</span>
                    <strong>{Number(job.profit_margin || 0).toFixed(0)}%</strong>
                  </div>
                </div>

                <div className="tm-job-actions">
                  <button
                    type="button"
                    className="tm-btn tm-btn-sm tm-btn-secondary"
                    onClick={() => handleEdit(job)}
                  >
                    <Pencil size={14} /> Editar
                  </button>
                  <button
                    type="button"
                    className="tm-icon-btn danger"
                    title="Excluir gravação"
                    onClick={() => handleDelete(job)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
