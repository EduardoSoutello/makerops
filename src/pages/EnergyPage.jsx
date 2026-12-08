import React, { useEffect, useMemo, useState } from 'react'
import { Zap, Save, History, Calculator } from 'lucide-react'
import { dbClient, formatBRL } from '../services/dbClient'

export default function EnergyPage({ onEnergyUpdated }) {
  const [form, setForm] = useState({
    provider_name: 'Concessionária Local',
    calculation_mode: 'bill',
    total_bill_brl: 285,
    total_kwh_consumed: 300,
    extra_taxes_brl: 0,
    calculated_kwh_price: 0.95,
    default_printer_watts: 350,
    reference_label: new Date().toLocaleDateString('pt-BR', { month: '2-digit', year: 'numeric' }),
    notes: ''
  })
  const [history, setHistory] = useState([])
  const [savedMsg, setSavedMsg] = useState('')

  const loadData = async () => {
    const [settings, hist] = await Promise.all([
      dbClient.getEnergy(),
      dbClient.listEnergyHistory(25)
    ])
    if (settings) {
      setForm((prev) => ({
        ...prev,
        ...settings,
        reference_label: new Date().toLocaleDateString('pt-BR', {
          month: '2-digit',
          year: 'numeric'
        })
      }))
    }
    setHistory(hist || [])
  }

  useEffect(() => {
    loadData()
  }, [])

  const computedKwh = useMemo(() => {
    if (form.calculation_mode === 'manual') {
      return Math.max(0, Number(form.calculated_kwh_price) || 0)
    }
    const bill = Math.max(0, Number(form.total_bill_brl) || 0)
    const taxes = Math.max(0, Number(form.extra_taxes_brl) || 0)
    const kwh = Math.max(0, Number(form.total_kwh_consumed) || 0)
    if (kwh <= 0) return 0
    return (bill + taxes) / kwh
  }, [form])

  const costPerHour = useMemo(() => {
    const watts = Math.max(0, Number(form.default_printer_watts) || 0)
    return (watts / 1000) * computedKwh
  }, [form.default_printer_watts, computedKwh])

  const handleSave = async (e) => {
    e.preventDefault()
    const saved = await dbClient.saveEnergy({
      ...form,
      calculated_kwh_price: Number(computedKwh.toFixed(4))
    })
    setSavedMsg(`Valor de R$ ${Number(saved.calculated_kwh_price).toFixed(4)} / kWh salvo no banco!`)
    setTimeout(() => setSavedMsg(''), 4000)
    await loadData()
    if (onEnergyUpdated) onEnergyUpdated(saved)
  }

  return (
    <div className="tm-page">
      <div className="tm-page-header">
        <div>
          <span className="tm-eyebrow">ENERGIA ELÉTRICA &amp; TARIFA REAL</span>
          <h1 className="tm-title">Cálculo e Cadastro do kW/h</h1>
          <p className="tm-subtitle">
            Calcule o custo real do kW/h pela sua conta de luz (ou informe manualmente). O valor salvo é aplicado automaticamente na Calculadora 3D.
          </p>
        </div>
      </div>

      {savedMsg && <div className="tm-toast tm-toast-success">{savedMsg}</div>}

      <div className="tm-two-col">
        <form className="tm-card" onSubmit={handleSave}>
          <div className="tm-card-header">
            <h2>
              <Calculator size={18} /> Calcular Tarifa
            </h2>
            <div className="tm-segmented">
              <button
                type="button"
                className={form.calculation_mode === 'bill' ? 'active' : ''}
                onClick={() => setForm({ ...form, calculation_mode: 'bill' })}
              >
                Pela Conta de Luz
              </button>
              <button
                type="button"
                className={form.calculation_mode === 'manual' ? 'active' : ''}
                onClick={() => setForm({ ...form, calculation_mode: 'manual' })}
              >
                Valor Manual
              </button>
            </div>
          </div>

          <div className="tm-form-grid">
            <div className="tm-field">
              <label>Concessionária / Origem</label>
              <input
                type="text"
                value={form.provider_name}
                onChange={(e) => setForm({ ...form, provider_name: e.target.value })}
                placeholder="Ex: Copel, Enel, Cemig..."
              />
            </div>

            <div className="tm-field">
              <label>Mês de Referência</label>
              <input
                type="text"
                value={form.reference_label}
                onChange={(e) => setForm({ ...form, reference_label: e.target.value })}
                placeholder="Ex: 12/2026"
              />
            </div>

            {form.calculation_mode === 'bill' ? (
              <>
                <div className="tm-field">
                  <label>Valor Total da Conta (R$)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.total_bill_brl}
                    onChange={(e) => setForm({ ...form, total_bill_brl: e.target.value })}
                    required
                  />
                </div>
                <div className="tm-field">
                  <label>Consumo Total da Conta (kWh)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    value={form.total_kwh_consumed}
                    onChange={(e) => setForm({ ...form, total_kwh_consumed: e.target.value })}
                    required
                  />
                </div>
                <div className="tm-field">
                  <label>Bandeira / Taxas Extras (R$, opcional)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.extra_taxes_brl}
                    onChange={(e) => setForm({ ...form, extra_taxes_brl: e.target.value })}
                  />
                </div>
              </>
            ) : (
              <div className="tm-field">
                <label>Valor Direto do kW/h (R$)</label>
                <input
                  type="number"
                  step="0.0001"
                  min="0.01"
                  value={form.calculated_kwh_price}
                  onChange={(e) => setForm({ ...form, calculated_kwh_price: e.target.value })}
                  required
                />
              </div>
            )}

            <div className="tm-field">
              <label>Potência Padrão da Impressora (Watts)</label>
              <input
                type="number"
                step="10"
                min="10"
                value={form.default_printer_watts}
                onChange={(e) => setForm({ ...form, default_printer_watts: e.target.value })}
              />
            </div>
          </div>

          <div className="tm-field" style={{ marginTop: 12 }}>
            <label>Observações</label>
            <input
              type="text"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Ex: Bandeira amarela, tarifa residencial com ICMS incluso"
            />
          </div>

          <div className="tm-energy-preview">
            <div>
              <span>Valor Efetivo do kW/h</span>
              <strong>R$ {computedKwh.toFixed(4)} / kWh</strong>
            </div>
            <div>
              <span>Custo por Hora ({form.default_printer_watts}W)</span>
              <strong>{formatBRL(costPerHour)} / h</strong>
            </div>
            <div>
              <span>Impressão de 10 horas</span>
              <strong>{formatBRL(costPerHour * 10)}</strong>
            </div>
          </div>

          <button type="submit" className="tm-btn tm-btn-primary tm-btn-full">
            <Save size={16} />
            Salvar kW/h no Banco e Aplicar na Calculadora
          </button>
        </form>

        <div className="tm-card">
          <div className="tm-card-header">
            <h2>
              <History size={18} /> Histórico de Tarifas Salvas
            </h2>
            <span className="tm-badge">{history.length} registro(s)</span>
          </div>

          {history.length === 0 ? (
            <p className="tm-empty">
              Salve seu primeiro cálculo ao lado para acompanhar a evolução do preço da energia.
            </p>
          ) : (
            <div className="tm-table-wrap">
              <table className="tm-table">
                <thead>
                  <tr>
                    <th>Ref.</th>
                    <th>Concessionária</th>
                    <th>Fatura / kWh</th>
                    <th>R$/kWh</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((h) => (
                    <tr key={h.id}>
                      <td>{h.reference_label}</td>
                      <td>{h.provider_name || '—'}</td>
                      <td>
                        {h.total_kwh_consumed > 0
                          ? `${formatBRL(h.total_bill_brl)} / ${h.total_kwh_consumed} kWh`
                          : 'Manual'}
                      </td>
                      <td>
                        <strong className="tm-text-purple">
                          R$ {Number(h.kwh_price).toFixed(4)}
                        </strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
