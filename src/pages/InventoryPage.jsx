import React, { useEffect, useState } from 'react'
import { Plus, Minus, Edit3, Trash2, Search, Package } from 'lucide-react'
import { dbClient, formatBRL } from '../services/dbClient'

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
  quantity: 0,
  min_quantity: 5,
  unit_cost: 0,
  supplier: '',
  location: '',
  notes: ''
}

export default function InventoryPage({ onChanged }) {
  const [items, setItems] = useState([])
  const [search, setSearch] = useState('')
  const [catFilter, setCatFilter] = useState('ALL')
  const [showForm, setShowForm] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [form, setForm] = useState(EMPTY_FORM)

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
    setEditingId(item.id)
    setForm({
      name: item.name,
      category: item.category || 'Outros',
      sku: item.sku || '',
      unit: item.unit || 'un',
      quantity: item.quantity,
      min_quantity: item.min_quantity,
      unit_cost: item.unit_cost,
      supplier: item.supplier || '',
      location: item.location || '',
      notes: item.notes || ''
    })
    setShowForm(true)
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (editingId) {
      await dbClient.updateInventory(editingId, form)
    } else {
      await dbClient.createInventory(form)
    }
    setShowForm(false)
    await loadData()
    if (onChanged) onChanged()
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

  return (
    <div className="tm-page">
      <div className="tm-page-header">
        <div>
          <span className="tm-eyebrow">INSUMOS, FERRAGENS &amp; MATERIAIS GERAIS</span>
          <h1 className="tm-title">Estoque Geral</h1>
          <p className="tm-subtitle">
            Controle argolas de chaveiro, ímãs, tintas, bicos, embalagens, resinas e qualquer outro insumo da sua oficina.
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
                  <th>Custo Unit.</th>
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
                      </td>
                      <td>{item.category}</td>
                      <td>
                        <span className={`tm-pill ${isLow ? 'danger' : 'ok'}`}>
                          {item.quantity} {item.unit}
                        </span>
                      </td>
                      <td>{formatBRL(item.unit_cost)}</td>
                      <td>{formatBRL((Number(item.quantity) || 0) * (Number(item.unit_cost) || 0))}</td>
                      <td>{item.location || '—'}</td>
                      <td>
                        <div className="tm-row-actions">
                          <button
                            className="tm-icon-btn"
                            title="Retirar 1"
                            onClick={() => handleQuickAdjust(item, -1)}
                          >
                            <Minus size={14} />
                          </button>
                          <button
                            className="tm-icon-btn"
                            title="Adicionar 1"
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
                  onChange={(e) => setForm({ ...form, quantity: e.target.value })}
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
                <label>Custo Unitário (R$)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.unit_cost}
                  onChange={(e) => setForm({ ...form, unit_cost: e.target.value })}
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
    </div>
  )
}
