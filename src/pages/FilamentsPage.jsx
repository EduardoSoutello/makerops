import React, { useEffect, useState } from 'react'
import { Plus, Minus, Edit3, Trash2, History, Search, Disc3 } from 'lucide-react'
import { dbClient, formatBRL , formatDateTimeFriendly, formatDateTimeFull } from '../services/dbClient'

const MATERIALS = ['PLA', 'PLA+', 'PLA Silk', 'PETG', 'ABS', 'ASA', 'TPU', 'Nylon', 'Resina', 'Outro']

const EMPTY_FORM = {
  name: '',
  brand: '',
  material: 'PLA',
  color_name: 'Preto',
  color_hex: '#7C3AED',
  diameter_mm: 1.75,
  price_per_kg: 89.9,
  initial_weight_g: 1000,
  remaining_weight_g: 1000,
  min_alert_g: 150,
  supplier: '',
  location: '',
  notes: ''
}

export default function FilamentsPage({ onChanged }) {
  const [filaments, setFilaments] = useState([])
  const [movements, setMovements] = useState([])
  const [search, setSearch] = useState('')
  const [materialFilter, setMaterialFilter] = useState('ALL')
  const [showForm, setShowForm] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [adjustModal, setAdjustModal] = useState(null) // { filament, mode: 'use' | 'add' }
  const [adjustGrams, setAdjustGrams] = useState('')
  const [adjustNotes, setAdjustNotes] = useState('')

  const loadData = async () => {
    const [list, movs] = await Promise.all([
      dbClient.listFilaments(false),
      dbClient.listFilamentMovements(null, 25)
    ])
    setFilaments(list || [])
    setMovements(movs || [])
  }

  useEffect(() => {
    loadData()
  }, [])

  const openNew = () => {
    setEditingId(null)
    setForm(EMPTY_FORM)
    setShowForm(true)
  }

  const openEdit = (f) => {
    setEditingId(f.id)
    setForm({
      name: f.name,
      brand: f.brand || '',
      material: f.material || 'PLA',
      color_name: f.color_name || '',
      color_hex: f.color_hex || '#7C3AED',
      diameter_mm: f.diameter_mm || 1.75,
      price_per_kg: f.price_per_kg,
      initial_weight_g: f.initial_weight_g,
      remaining_weight_g: f.remaining_weight_g,
      min_alert_g: f.min_alert_g,
      supplier: f.supplier || '',
      location: f.location || '',
      notes: f.notes || ''
    })
    setShowForm(true)
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (editingId) {
      await dbClient.updateFilament(editingId, form)
    } else {
      await dbClient.createFilament(form)
    }
    setShowForm(false)
    await loadData()
    if (onChanged) onChanged()
  }

  const handleDelete = async (f) => {
    if (!window.confirm(`Remover o filamento "${f.name}" do estoque?`)) return
    await dbClient.deleteFilament(f.id)
    await loadData()
    if (onChanged) onChanged()
  }

  const handleAdjust = async (e) => {
    e.preventDefault()
    const grams = Math.abs(Number(adjustGrams) || 0)
    if (grams <= 0) return
    const delta = adjustModal.mode === 'use' ? -grams : grams
    const type = adjustModal.mode === 'use' ? 'uso_impressao' : 'entrada'
    await dbClient.adjustFilamentWeight(
      adjustModal.filament.id,
      delta,
      type,
      adjustNotes || (adjustModal.mode === 'use' ? 'Baixa manual de uso' : 'Reposição manual')
    )
    setAdjustModal(null)
    setAdjustGrams('')
    setAdjustNotes('')
    await loadData()
    if (onChanged) onChanged()
  }

  const filtered = filaments.filter((f) => {
    const q = search.toLowerCase().trim()
    const matchText =
      !q ||
      f.name.toLowerCase().includes(q) ||
      (f.brand || '').toLowerCase().includes(q) ||
      (f.color_name || '').toLowerCase().includes(q)
    const matchMat = materialFilter === 'ALL' || f.material === materialFilter
    return matchText && matchMat
  })

  const totalGrams = filtered.reduce((acc, f) => acc + (Number(f.remaining_weight_g) || 0), 0)

  return (
    <div className="tm-page">
      <div className="tm-page-header">
        <div>
          <span className="tm-eyebrow">CONTROLE DE BOBINAS EM GRAMAS</span>
          <h1 className="tm-title">Estoque de Filamentos</h1>
          <p className="tm-subtitle">
            Cadastre suas bobinas, acompanhe exatamente quantos gramas restam em cada uma e dê baixa automática ou manual conforme imprime.
          </p>
        </div>
        <button className="tm-btn tm-btn-primary" onClick={openNew}>
          <Plus size={16} />
          Novo Filamento
        </button>
      </div>

      <div className="tm-toolbar">
        <div className="tm-search">
          <Search size={16} />
          <input
            type="text"
            placeholder="Buscar por nome, marca ou cor..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          className="tm-select"
          value={materialFilter}
          onChange={(e) => setMaterialFilter(e.target.value)}
        >
          <option value="ALL">Todos os Materiais</option>
          {MATERIALS.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <div className="tm-toolbar-stat">
          Total filtrado: <strong>{(totalGrams / 1000).toFixed(2)} kg</strong> ({totalGrams.toFixed(0)} g)
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="tm-card tm-empty-box">
          <Disc3 size={36} />
          <h3>Nenhum filamento cadastrado</h3>
          <p>Cadastre sua primeira bobina para controlar o saldo em gramas e usar direto na Calculadora 3D.</p>
          <button className="tm-btn tm-btn-primary" onClick={openNew}>
            <Plus size={16} /> Cadastrar Primeira Bobina
          </button>
        </div>
      ) : (
        <div className="tm-spool-grid">
          {filtered.map((f) => {
            const pct = Math.min(
              100,
              Math.max(0, ((Number(f.remaining_weight_g) || 0) / Math.max(1, Number(f.initial_weight_g) || 1000)) * 100)
            )
            const isLow = Number(f.remaining_weight_g) <= Number(f.min_alert_g)
            const pricePerGram = (Number(f.price_per_kg) || 0) / 1000

            return (
              <div key={f.id} className={`tm-spool-card ${isLow ? 'low-stock' : ''}`}>
                <div className="tm-spool-top">
                  <div className="tm-spool-title">
                    <span className="tm-color-swatch" style={{ background: f.color_hex }} />
                    <div>
                      <h3>{f.name}</h3>
                      <small>
                        {f.material} • {f.brand || 'Sem marca'} • {f.color_name} ({f.diameter_mm}mm)
                      </small>
                    </div>
                  </div>
                  <span className={`tm-pill ${isLow ? 'danger' : 'ok'}`}>
                    {isLow ? 'Estoque Baixo' : `${pct.toFixed(0)}%`}
                  </span>
                </div>

                <div className="tm-spool-grams">
                  <div>
                    <strong>{Number(f.remaining_weight_g).toFixed(1)} g</strong>
                    <span> de {Number(f.initial_weight_g).toFixed(0)} g</span>
                  </div>
                  <span className="tm-price-tag">
                    {formatBRL(f.price_per_kg)}/kg ({formatBRL(pricePerGram)}/g)
                  </span>
                </div>

                <div className="tm-progress">
                  <div
                    className="tm-progress-bar"
                    style={{
                      width: `${pct}%`,
                      background: isLow ? '#ef4444' : f.color_hex || '#a855f7'
                    }}
                  />
                </div>

                {(f.location || f.supplier) && (
                  <div className="tm-spool-meta">
                    {f.location && <span>Local: {f.location}</span>}
                    {f.supplier && <span>Fornecedor: {f.supplier}</span>}
                  </div>
                )}

                <div className="tm-spool-actions">
                  <button
                    className="tm-btn tm-btn-sm tm-btn-danger-soft"
                    onClick={() => {
                      setAdjustModal({ filament: f, mode: 'use' })
                      setAdjustGrams('')
                      setAdjustNotes('')
                    }}
                  >
                    <Minus size={14} /> Baixa (g)
                  </button>
                  <button
                    className="tm-btn tm-btn-sm tm-btn-secondary"
                    onClick={() => {
                      setAdjustModal({ filament: f, mode: 'add' })
                      setAdjustGrams('')
                      setAdjustNotes('')
                    }}
                  >
                    <Plus size={14} /> Repor (g)
                  </button>
                  <button className="tm-icon-btn" title="Editar" onClick={() => openEdit(f)}>
                    <Edit3 size={15} />
                  </button>
                  <button className="tm-icon-btn danger" title="Excluir" onClick={() => handleDelete(f)}>
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Extrato de Movimentações */}
      <div className="tm-card" style={{ marginTop: 20 }}>
        <div className="tm-card-header">
          <h2>
            <History size={18} /> Últimas Movimentações de Filamento
          </h2>
          <span className="tm-badge">{movements.length}</span>
        </div>
        {movements.length === 0 ? (
          <p className="tm-empty">Nenhuma movimentação registrada ainda.</p>
        ) : (
          <div className="tm-table-wrap">
            <table className="tm-table">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Filamento</th>
                  <th>Tipo</th>
                  <th>Variação</th>
                  <th>Saldo Final</th>
                  <th>Observação</th>
                </tr>
              </thead>
              <tbody>
                {movements.map((m) => (
                  <tr key={m.id}>
                    <td title={formatDateTimeFull(m.created_at)}>{formatDateTimeFriendly(m.created_at)}</td>
                    <td>
                      <span className="tm-color-dot" style={{ background: m.color_hex }} />{' '}
                      {m.filament_name}
                    </td>
                    <td>{m.movement_type}</td>
                    <td className={m.grams_delta < 0 ? 'tm-text-red' : 'tm-text-green'}>
                      {m.grams_delta > 0 ? '+' : ''}
                      {Number(m.grams_delta).toFixed(1)} g
                    </td>
                    <td>
                      <strong>{Number(m.weight_after_g).toFixed(1)} g</strong>
                    </td>
                    <td>{m.notes || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Cadastro / Edição */}
      {showForm && (
        <div className="tm-modal-backdrop" onClick={() => setShowForm(false)}>
          <form
            className="tm-modal"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSubmit}
          >
            <h2>{editingId ? 'Editar Filamento' : 'Cadastrar Novo Filamento'}</h2>
            <div className="tm-form-grid">
              <div className="tm-field">
                <label>Nome / Identificação *</label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Ex: PLA Matte Preto #01"
                />
              </div>
              <div className="tm-field">
                <label>Marca</label>
                <input
                  value={form.brand}
                  onChange={(e) => setForm({ ...form, brand: e.target.value })}
                  placeholder="Ex: 3D Lab, Voolt3D, Bambu..."
                />
              </div>
              <div className="tm-field">
                <label>Material</label>
                <select
                  value={form.material}
                  onChange={(e) => setForm({ ...form, material: e.target.value })}
                >
                  {MATERIALS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div className="tm-field">
                <label>Cor (Nome + Visual)</label>
                <div className="tm-color-input">
                  <input
                    type="color"
                    value={form.color_hex}
                    onChange={(e) => setForm({ ...form, color_hex: e.target.value })}
                  />
                  <input
                    value={form.color_name}
                    onChange={(e) => setForm({ ...form, color_name: e.target.value })}
                    placeholder="Ex: Roxo Neon"
                  />
                </div>
              </div>
              <div className="tm-field">
                <label>Preço por Kg (R$) *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={form.price_per_kg}
                  onChange={(e) => setForm({ ...form, price_per_kg: e.target.value })}
                />
              </div>
              <div className="tm-field">
                <label>Peso Inicial da Bobina (g)</label>
                <input
                  type="number"
                  step="1"
                  min="1"
                  required
                  value={form.initial_weight_g}
                  onChange={(e) => setForm({ ...form, initial_weight_g: e.target.value })}
                />
              </div>
              <div className="tm-field">
                <label>Saldo Disponível Atual (g) *</label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  required
                  value={form.remaining_weight_g}
                  onChange={(e) => setForm({ ...form, remaining_weight_g: e.target.value })}
                />
              </div>
              <div className="tm-field">
                <label>Alerta de Estoque Baixo (g)</label>
                <input
                  type="number"
                  step="10"
                  min="0"
                  value={form.min_alert_g}
                  onChange={(e) => setForm({ ...form, min_alert_g: e.target.value })}
                />
              </div>
              <div className="tm-field">
                <label>Fornecedor</label>
                <input
                  value={form.supplier}
                  onChange={(e) => setForm({ ...form, supplier: e.target.value })}
                  placeholder="Ex: Mercado Livre, Loja Oficial"
                />
              </div>
              <div className="tm-field">
                <label>Localização (Caixa / Prateleira)</label>
                <input
                  value={form.location}
                  onChange={(e) => setForm({ ...form, location: e.target.value })}
                  placeholder="Ex: Drybox 1 / AMS Slot 2"
                />
              </div>
            </div>
            <div className="tm-modal-actions">
              <button type="button" className="tm-btn tm-btn-secondary" onClick={() => setShowForm(false)}>
                Cancelar
              </button>
              <button type="submit" className="tm-btn tm-btn-primary">
                Salvar Filamento
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Ajuste de Gramas */}
      {adjustModal && (
        <div className="tm-modal-backdrop" onClick={() => setAdjustModal(null)}>
          <form className="tm-modal tm-modal-sm" onClick={(e) => e.stopPropagation()} onSubmit={handleAdjust}>
            <h2>
              {adjustModal.mode === 'use' ? 'Dar Baixa em Filamento' : 'Repor Filamento'}
            </h2>
            <p className="tm-subtitle">
              <strong>{adjustModal.filament.name}</strong> — Saldo atual:{' '}
              <strong>{Number(adjustModal.filament.remaining_weight_g).toFixed(1)} g</strong>
            </p>
            <div className="tm-field">
              <label>Quantidade em Gramas (g) *</label>
              <input
                type="number"
                step="0.1"
                min="0.1"
                required
                autoFocus
                value={adjustGrams}
                onChange={(e) => setAdjustGrams(e.target.value)}
                placeholder="Ex: 45.5"
              />
            </div>
            <div className="tm-field" style={{ marginTop: 10 }}>
              <label>Motivo / Observação</label>
              <input
                value={adjustNotes}
                onChange={(e) => setAdjustNotes(e.target.value)}
                placeholder="Ex: Impressão de chaveiros, falha de impressão..."
              />
            </div>
            <div className="tm-modal-actions">
              <button type="button" className="tm-btn tm-btn-secondary" onClick={() => setAdjustModal(null)}>
                Cancelar
              </button>
              <button type="submit" className="tm-btn tm-btn-primary">
                Confirmar
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
