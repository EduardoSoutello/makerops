import React, { useEffect, useState } from 'react'
import { Plus, Minus, Edit3, Trash2, Search, Package, PackagePlus, History } from 'lucide-react'
import { dbClient, formatBRL , formatDateTimeFriendly, formatDateTimeFull } from '../services/dbClient'

const CATEGORIES = [
  'Ferragem / Chaveiros',
  'Pintura / Acabamento',
  'Peças de Reposição',
  'Resina / Químicos',
  'Embalagens',
  'Eletrônica / Ímãs',
  'Ferramentas',
  'Outros'
]

const EMPTY_FORM = {
  name: '',
  category: 'Ferragem / Chaveiros',
  sku: '',
  unit: 'un',
  quantity: '',
  min_quantity: 5,
  unit_cost: '',
  total_cost: '',
  price_mode: 'unit', // 'unit' | 'total'
  supplier: '',
  location: '',
  notes: ''
}

const EMPTY_RESTOCK = {
  quantity: '',
  unit_cost: '',
  total_cost: '',
  price_mode: 'total',
  supplier: '',
  notes: ''
}

function formatUnitBRL(value) {
  const num = Number(value) || 0
  const hasSubCent = Math.abs(num * 100 - Math.round(num * 100)) > 0.001
  return num.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: hasSubCent ? 4 : 2,
    maximumFractionDigits: hasSubCent ? 4 : 2
  })
}

function roundNum(value, decimals = 4) {
  const factor = Math.pow(10, decimals)
  return Math.round((Number(value) || 0) * factor) / factor
}

export default function InventoryPage({ onChanged }) {
  const [items, setItems] = useState([])
  const [search, setSearch] = useState('')
  const [catFilter, setCatFilter] = useState('ALL')
  const [showForm, setShowForm] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [form, setForm] = useState(EMPTY_FORM)

  const [restockItem, setRestockItem] = useState(null)
  const [restockForm, setRestockForm] = useState(EMPTY_RESTOCK)

  const [historyItem, setHistoryItem] = useState(null)
  const [movements, setMovements] = useState([])

  const loadData = async () => {
    const list = await dbClient.listInventory()
    setItems(list || [])
  }

  useEffect(() => {
    loadData()
  }, [])

  const openNew = () => {
    setEditingId(null)
    setForm(EMPTY_FORM)
    setShowForm(true)
  }

  const openEdit = (item) => {
    const qty = Number(item.quantity) || 0
    const unitCost = Number(item.unit_cost) || 0
    setEditingId(item.id)
    setForm({
      name: item.name,
      category: item.category || 'Outros',
      sku: item.sku || '',
      unit: item.unit || 'un',
      quantity: String(qty),
      min_quantity: item.min_quantity,
      unit_cost: String(unitCost),
      total_cost: qty > 0 ? String(roundNum(qty * unitCost, 2)) : '0',
      price_mode: 'unit',
      supplier: item.supplier || '',
      location: item.location || '',
      notes: item.notes || ''
    })
    setShowForm(true)
  }

  // Sincroniza Quantidade x Valor Unitário x Valor Integral no formulário principal
  const handleFormQtyChange = (rawQty) => {
    const qty = Number(rawQty)
    setForm((prev) => {
      if (!Number.isFinite(qty) || qty <= 0) {
        return {
          ...prev,
          quantity: rawQty,
          total_cost: prev.price_mode === 'unit' ? '0' : prev.total_cost,
          unit_cost: prev.price_mode === 'total' ? '0' : prev.unit_cost
        }
      }
      if (prev.price_mode === 'total') {
        const total = Number(prev.total_cost) || 0
        return {
          ...prev,
          quantity: rawQty,
          unit_cost: String(roundNum(total / qty, 4))
        }
      }
      const unit = Number(prev.unit_cost) || 0
      return {
        ...prev,
        quantity: rawQty,
        total_cost: String(roundNum(qty * unit, 2))
      }
    })
  }

  const handleFormUnitCostChange = (rawUnit) => {
    const unit = Number(rawUnit)
    setForm((prev) => {
      const qty = Number(prev.quantity) || 0
      const total = Number.isFinite(unit) && qty > 0 ? String(roundNum(qty * unit, 2)) : ''
      return {
        ...prev,
        price_mode: 'unit',
        unit_cost: rawUnit,
        total_cost: total
      }
    })
  }

  const handleFormTotalCostChange = (rawTotal) => {
    const total = Number(rawTotal)
    setForm((prev) => {
      const qty = Number(prev.quantity) || 0
      const unit = Number.isFinite(total) && qty > 0 ? String(roundNum(total / qty, 4)) : ''
      return {
        ...prev,
        price_mode: 'total',
        total_cost: rawTotal,
        unit_cost: unit
      }
    })
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    const qty = Math.max(0, Number(form.quantity) || 0)
    let unitCost = Math.max(0, Number(form.unit_cost) || 0)
    if (form.price_mode === 'total' && qty > 0) {
      unitCost = roundNum((Math.max(0, Number(form.total_cost) || 0)) / qty, 4)
    }

    const payload = {
      name: form.name,
      category: form.category,
      sku: form.sku,
      unit: form.unit || 'un',
      quantity: qty,
      min_quantity: Math.max(0, Number(form.min_quantity) || 0),
      unit_cost: unitCost,
      supplier: form.supplier,
      location: form.location,
      notes: form.notes
    }

    if (editingId) {
      await dbClient.updateInventory(editingId, payload)
    } else {
      await dbClient.createInventory(payload)
    }
    setShowForm(false)
    await loadData()
    if (onChanged) onChanged()
  }

  // Modal de Reposição / Nova Compra (com custo médio ponderado)
  const openRestock = (item) => {
    setRestockItem(item)
    setRestockForm({
      quantity: '',
      unit_cost: '',
      total_cost: '',
      price_mode: 'total',
      supplier: item.supplier || '',
      notes: ''
    })
  }

  const handleRestockQtyChange = (rawQty) => {
    const qty = Number(rawQty)
    setRestockForm((prev) => {
      if (!Number.isFinite(qty) || qty <= 0) {
        return { ...prev, quantity: rawQty }
      }
      if (prev.price_mode === 'total') {
        const total = Number(prev.total_cost)
        return {
          ...prev,
          quantity: rawQty,
          unit_cost: Number.isFinite(total) && prev.total_cost !== '' ? String(roundNum(total / qty, 4)) : ''
        }
      }
      const unit = Number(prev.unit_cost)
      return {
        ...prev,
        quantity: rawQty,
        total_cost: Number.isFinite(unit) && prev.unit_cost !== '' ? String(roundNum(qty * unit, 2)) : ''
      }
    })
  }

  const handleRestockUnitChange = (rawUnit) => {
    const unit = Number(rawUnit)
    setRestockForm((prev) => {
      const qty = Number(prev.quantity) || 0
      return {
        ...prev,
        price_mode: 'unit',
        unit_cost: rawUnit,
        total_cost: Number.isFinite(unit) && qty > 0 && rawUnit !== '' ? String(roundNum(qty * unit, 2)) : ''
      }
    })
  }

  const handleRestockTotalChange = (rawTotal) => {
    const total = Number(rawTotal)
    setRestockForm((prev) => {
      const qty = Number(prev.quantity) || 0
      return {
        ...prev,
        price_mode: 'total',
        total_cost: rawTotal,
        unit_cost: Number.isFinite(total) && qty > 0 && rawTotal !== '' ? String(roundNum(total / qty, 4)) : ''
      }
    })
  }

  const handleRestockSubmit = async (e) => {
    e.preventDefault()
    if (!restockItem) return
    const qty = Number(restockForm.quantity) || 0
    if (qty <= 0) return

    await dbClient.restockInventory(restockItem.id, {
      quantity: qty,
      price_mode: restockForm.price_mode,
      unit_cost: restockForm.unit_cost !== '' ? Number(restockForm.unit_cost) : undefined,
      total_cost: restockForm.total_cost !== '' ? Number(restockForm.total_cost) : undefined,
      supplier: restockForm.supplier,
      notes: restockForm.notes || 'Nova compra / reposição'
    })
    setRestockItem(null)
    await loadData()
    if (onChanged) onChanged()
  }

  // Modal de Histórico de Lotes & Movimentações
  const openHistory = async (item) => {
    setHistoryItem(item)
    const list = await dbClient.listInventoryMovements(item.id)
    setMovements(list || [])
  }

  const handleQuickAdjust = async (item, delta) => {
    await dbClient.adjustInventory(
      item.id,
      delta,
      delta < 0 ? 'saida' : 'entrada',
      delta < 0 ? 'Baixa rápida' : 'Entrada rápida'
    )
    await loadData()
    if (onChanged) onChanged()
  }

  const handleDelete = async (item) => {
    if (!window.confirm(`Remover "${item.name}" do estoque geral?`)) return
    await dbClient.deleteInventory(item.id)
    await loadData()
    if (onChanged) onChanged()
  }

  const filtered = items.filter((i) => {
    const q = search.toLowerCase().trim()
    const matchText =
      !q ||
      i.name.toLowerCase().includes(q) ||
      (i.sku || '').toLowerCase().includes(q) ||
      (i.supplier || '').toLowerCase().includes(q)
    const matchCat = catFilter === 'ALL' || i.category === catFilter
    return matchText && matchCat
  })

  const totalValue = filtered.reduce(
    (acc, i) => acc + (Number(i.quantity) || 0) * (Number(i.unit_cost) || 0),
    0
  )

  // Prévia do custo médio ponderado no modal de reposição
  const restockPreview = (() => {
    if (!restockItem) return null
    const oldQty = Math.max(0, Number(restockItem.quantity) || 0)
    const oldUnit = Math.max(0, Number(restockItem.unit_cost) || 0)
    const addQty = Math.max(0, Number(restockForm.quantity) || 0)
    const entryTotal =
      restockForm.price_mode === 'total'
        ? Math.max(0, Number(restockForm.total_cost) || 0)
        : roundNum(addQty * Math.max(0, Number(restockForm.unit_cost) || 0), 2)
    const entryUnit = addQty > 0 ? roundNum(entryTotal / addQty, 4) : 0
    const newQty = roundNum(oldQty + addQty, 4)
    const newWeightedUnit = newQty > 0 ? roundNum((oldQty * oldUnit + entryTotal) / newQty, 4) : oldUnit
    return { oldQty, oldUnit, addQty, entryTotal, entryUnit, newQty, newWeightedUnit }
  })()

  return (
    <div className="tm-page">
      <div className="tm-page-header">
        <div>
          <span className="tm-eyebrow">INSUMOS, FERRAGENS &amp; MATERIAIS GERAIS</span>
          <h1 className="tm-title">Estoque Geral</h1>
          <p className="tm-subtitle">
            Controle argolas de chaveiro, ímãs, tintas, bicos, embalagens, resinas e qualquer outro insumo da sua oficina — com cálculo automático de valor unitário/integral e custo médio por lote.
          </p>
        </div>
        <button className="tm-btn tm-btn-primary" onClick={openNew}>
          <Plus size={16} /> Novo Item
        </button>
      </div>

      <div className="tm-toolbar">
        <div className="tm-search">
          <Search size={16} />
          <input
            type="text"
            placeholder="Buscar item, código ou fornecedor..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select className="tm-select" value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
          <option value="ALL">Todas as Categorias</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <div className="tm-toolbar-stat">
          Valor em estoque: <strong>{formatBRL(totalValue)}</strong>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="tm-card tm-empty-box">
          <Package size={36} />
          <h3>Nenhum insumo cadastrado</h3>
          <p>Adicione tintas, argolas, ímãs, bicos ou embalagens para manter todo o estoque centralizado no MakerOps.</p>
          <button className="tm-btn tm-btn-primary" onClick={openNew}>
            <Plus size={16} /> Cadastrar Primeiro Item
          </button>
        </div>
      ) : (
        <div className="tm-card">
          <div className="tm-table-wrap">
            <table className="tm-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Categoria</th>
                  <th>Saldo</th>
                  <th>Custo Médio Unit.</th>
                  <th>Valor Total</th>
                  <th>Local</th>
                  <th>Ações</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((item) => {
                  const isLow = Number(item.quantity) <= Number(item.min_quantity)
                  return (
                    <tr key={item.id}>
                      <td>
                        <strong>{item.name}</strong>
                        {item.sku && <small className="tm-block-sub">SKU: {item.sku}</small>}
                        {item.supplier && <small className="tm-block-sub">Forn.: {item.supplier}</small>}
                      </td>
                      <td>{item.category}</td>
                      <td>
                        <span className={`tm-pill ${isLow ? 'danger' : 'ok'}`}>
                          {item.quantity} {item.unit}
                        </span>
                      </td>
                      <td>{formatUnitBRL(item.unit_cost)}</td>
                      <td>{formatBRL((Number(item.quantity) || 0) * (Number(item.unit_cost) || 0))}</td>
                      <td>{item.location || '—'}</td>
                      <td>
                        <div className="tm-row-actions">
                          <button
                            className="tm-icon-btn"
                            title="Repor / Nova Compra (com preço diferente)"
                            onClick={() => openRestock(item)}
                            style={{ color: '#22c55e' }}
                          >
                            <PackagePlus size={14} />
                          </button>
                          <button
                            className="tm-icon-btn"
                            title="Histórico de Compras e Lotes"
                            onClick={() => openHistory(item)}
                          >
                            <History size={14} />
                          </button>
                          <button
                            className="tm-icon-btn"
                            title="Retirar 1"
                            onClick={() => handleQuickAdjust(item, -1)}
                          >
                            <Minus size={14} />
                          </button>
                          <button
                            className="tm-icon-btn"
                            title="Adicionar 1 (mesmo custo)"
                            onClick={() => handleQuickAdjust(item, 1)}
                          >
                            <Plus size={14} />
                          </button>
                          <button className="tm-icon-btn" title="Editar" onClick={() => openEdit(item)}>
                            <Edit3 size={14} />
                          </button>
                          <button
                            className="tm-icon-btn danger"
                            title="Excluir"
                            onClick={() => handleDelete(item)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal: Novo Item / Editar Item */}
      {showForm && (
        <div className="tm-modal-backdrop" onClick={() => setShowForm(false)}>
          <form className="tm-modal" onClick={(e) => e.stopPropagation()} onSubmit={handleSubmit}>
            <h2>{editingId ? 'Editar Item de Estoque' : 'Novo Item de Estoque'}</h2>
            <div className="tm-form-grid">
              <div className="tm-field">
                <label>Nome do Item *</label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Ex: Argola de Chaveiro 25mm"
                />
              </div>
              <div className="tm-field">
                <label>Categoria</label>
                <select
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="tm-field">
                <label>Quantidade Atual *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={form.quantity}
                  onChange={(e) => handleFormQtyChange(e.target.value)}
                  placeholder="Ex: 100"
                />
              </div>
              <div className="tm-field">
                <label>Unidade</label>
                <input
                  value={form.unit}
                  onChange={(e) => setForm({ ...form, unit: e.target.value })}
                  placeholder="un, ml, g, cx, m..."
                />
              </div>

              <div className="tm-field">
                <label>
                  Valor Unitário (R$) {form.price_mode === 'unit' ? '• digitado' : '• calculado'}
                </label>
                <input
                  type="number"
                  step="0.0001"
                  min="0"
                  value={form.unit_cost}
                  onChange={(e) => handleFormUnitCostChange(e.target.value)}
                  placeholder="Ex: 0.35"
                />
              </div>
              <div className="tm-field">
                <label>
                  Valor Integral / Total (R$) {form.price_mode === 'total' ? '• digitado' : '• calculado'}
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.total_cost}
                  onChange={(e) => handleFormTotalCostChange(e.target.value)}
                  placeholder="Ex: 35.00"
                />
              </div>

              <div className="tm-field">
                <label>Estoque Mínimo (Alerta)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.min_quantity}
                  onChange={(e) => setForm({ ...form, min_quantity: e.target.value })}
                />
              </div>
              <div className="tm-field">
                <label>Fornecedor</label>
                <input
                  value={form.supplier}
                  onChange={(e) => setForm({ ...form, supplier: e.target.value })}
                  placeholder="Ex: Shopee, Mercado Livre..."
                />
              </div>
              <div className="tm-field">
                <label>SKU / Código</label>
                <input
                  value={form.sku}
                  onChange={(e) => setForm({ ...form, sku: e.target.value })}
                  placeholder="Opcional"
                />
              </div>
              <div className="tm-field">
                <label>Localização</label>
                <input
                  value={form.location}
                  onChange={(e) => setForm({ ...form, location: e.target.value })}
                  placeholder="Ex: Gaveta 2"
                />
              </div>
            </div>

            {Number(form.quantity) > 0 && (
              <div
                style={{
                  marginTop: 12,
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: 'rgba(139, 92, 246, 0.12)',
                  border: '1px solid rgba(139, 92, 246, 0.3)',
                  fontSize: 13
                }}
              >
                Resumo automático: <strong>{Number(form.quantity)} {form.unit || 'un'}</strong> ×{' '}
                <strong>{formatUnitBRL(form.unit_cost)}</strong> ={' '}
                <strong>{formatBRL((Number(form.quantity) || 0) * (Number(form.unit_cost) || 0))}</strong>
              </div>
            )}

            <div className="tm-modal-actions">
              <button type="button" className="tm-btn tm-btn-secondary" onClick={() => setShowForm(false)}>
                Cancelar
              </button>
              <button type="submit" className="tm-btn tm-btn-primary">
                Salvar Item
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Repor Estoque / Nova Compra com Custo Médio Ponderado */}
      {restockItem && (
        <div className="tm-modal-backdrop" onClick={() => setRestockItem(null)}>
          <form className="tm-modal" onClick={(e) => e.stopPropagation()} onSubmit={handleRestockSubmit}>
            <h2>Nova Compra / Reposição — {restockItem.name}</h2>
            <p style={{ fontSize: 13, opacity: 0.8, marginBottom: 12 }}>
              Saldo atual: <strong>{restockItem.quantity} {restockItem.unit}</strong> a{' '}
              <strong>{formatUnitBRL(restockItem.unit_cost)}</strong> cada. Ao registrar uma compra com outro preço, o MakerOps salva esse lote no histórico e recalcula o <strong>custo médio ponderado</strong> automaticamente.
            </p>
            <div className="tm-form-grid">
              <div className="tm-field">
                <label>Quantidade Comprada ({restockItem.unit}) *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={restockForm.quantity}
                  onChange={(e) => handleRestockQtyChange(e.target.value)}
                  placeholder="Ex: 100"
                />
              </div>
              <div className="tm-field">
                <label>Fornecedor (desta compra)</label>
                <input
                  value={restockForm.supplier}
                  onChange={(e) => setRestockForm({ ...restockForm, supplier: e.target.value })}
                  placeholder="Ex: Loja X / Shopee"
                />
              </div>
              <div className="tm-field">
                <label>
                  Valor Unitário (R$) {restockForm.price_mode === 'unit' ? '• digitado' : '• calculado'}
                </label>
                <input
                  type="number"
                  step="0.0001"
                  min="0"
                  value={restockForm.unit_cost}
                  onChange={(e) => handleRestockUnitChange(e.target.value)}
                  placeholder="Ex: 0.30"
                />
              </div>
              <div className="tm-field">
                <label>
                  Valor Integral / Total da Compra (R$) {restockForm.price_mode === 'total' ? '• digitado' : '• calculado'}
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={restockForm.total_cost}
                  onChange={(e) => handleRestockTotalChange(e.target.value)}
                  placeholder="Ex: 30.00"
                />
              </div>
              <div className="tm-field" style={{ gridColumn: '1 / -1' }}>
                <label>Observação do Lote</label>
                <input
                  value={restockForm.notes}
                  onChange={(e) => setRestockForm({ ...restockForm, notes: e.target.value })}
                  placeholder="Ex: Promoção lote maio / frete incluso"
                />
              </div>
            </div>

            {restockPreview && restockPreview.addQty > 0 && (
              <div
                style={{
                  marginTop: 12,
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: 'rgba(34, 197, 94, 0.12)',
                  border: '1px solid rgba(34, 197, 94, 0.35)',
                  fontSize: 13,
                  lineHeight: 1.5
                }}
              >
                <div>
                  Esta compra: <strong>+{restockPreview.addQty} {restockItem.unit}</strong> por{' '}
                  <strong>{formatBRL(restockPreview.entryTotal)}</strong> ({formatUnitBRL(restockPreview.entryUnit)}/{restockItem.unit})
                </div>
                <div>
                  Novo saldo: <strong>{restockPreview.newQty} {restockItem.unit}</strong> • Novo custo médio unitário:{' '}
                  <strong>{formatUnitBRL(restockPreview.newWeightedUnit)}</strong>
                </div>
              </div>
            )}

            <div className="tm-modal-actions">
              <button type="button" className="tm-btn tm-btn-secondary" onClick={() => setRestockItem(null)}>
                Cancelar
              </button>
              <button type="submit" className="tm-btn tm-btn-primary">
                Confirmar Reposição
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Histórico de Lotes & Movimentações */}
      {historyItem && (
        <div className="tm-modal-backdrop" onClick={() => setHistoryItem(null)}>
          <div className="tm-modal" style={{ maxWidth: 720 }} onClick={(e) => e.stopPropagation()}>
            <h2>Histórico de Compras &amp; Lotes — {historyItem.name}</h2>
            <p style={{ fontSize: 13, opacity: 0.8, marginBottom: 12 }}>
              Saldo atual: <strong>{historyItem.quantity} {historyItem.unit}</strong> • Custo médio atual:{' '}
              <strong>{formatUnitBRL(historyItem.unit_cost)}</strong>
            </p>
            {movements.length === 0 ? (
              <p style={{ opacity: 0.7 }}>Nenhuma movimentação registrada ainda para este item.</p>
            ) : (
              <div className="tm-table-wrap" style={{ maxHeight: 360, overflowY: 'auto' }}>
                <table className="tm-table">
                  <thead>
                    <tr>
                      <th>Data</th>
                      <th>Tipo</th>
                      <th>Qtd.</th>
                      <th>Unit. Pago</th>
                      <th>Total Lote</th>
                      <th>Detalhes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {movements.map((m) => (
                      <tr key={m.id}>
                        <td style={{ whiteSpace: 'nowrap', fontSize: 12 }} title={formatDateTimeFull(m.created_at)}>{formatDateTimeFriendly(m.created_at)}</td>
                        <td>
                          <span className={`tm-pill ${m.qty_delta >= 0 ? 'ok' : 'danger'}`}>
                            {m.movement_type}
                          </span>
                        </td>
                        <td>
                          {m.qty_delta > 0 ? `+${m.qty_delta}` : m.qty_delta} {historyItem.unit}
                        </td>
                        <td>{m.unit_cost != null ? formatUnitBRL(m.unit_cost) : '—'}</td>
                        <td>{m.total_cost != null ? formatBRL(m.total_cost) : '—'}</td>
                        <td style={{ fontSize: 12 }}>
                          {m.supplier ? <strong>{m.supplier} — </strong> : null}
                          {m.notes || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="tm-modal-actions">
              <button type="button" className="tm-btn tm-btn-primary" onClick={() => setHistoryItem(null)}>
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}