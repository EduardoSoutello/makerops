import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit as fsLimit,
  runTransaction
} from 'firebase/firestore'
import { getFirebaseDb } from './firebaseConfig'

const DEFAULT_ENERGY = {
  id: 1,
  provider_name: 'Concessionária Local',
  calculation_mode: 'bill',
  total_bill_brl: 285,
  total_kwh_consumed: 300,
  extra_taxes_brl: 0,
  calculated_kwh_price: 0.95,
  default_printer_watts: 350,
  notes: ''
}

function nowIso() {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  const offsetMin = -d.getTimezoneOffset()
  const sign = offsetMin >= 0 ? '+' : '-'
  const absOffset = Math.abs(offsetMin)
  const offH = pad(Math.floor(absOffset / 60))
  const offM = pad(absOffset % 60)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${sign}${offH}:${offM}`
}

function toTimestampMs(val) {
  if (!val) return 0
  const s = String(val).trim()
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(s) ? s.replace(' ', 'T') : s
  const ms = Date.parse(normalized)
  return Number.isNaN(ms) ? 0 : ms
}

function requireDbAndUid(uid) {
  const db = getFirebaseDb()
  if (!db) throw new Error('Firebase Firestore não configurado.')
  if (!uid) throw new Error('Usuário não autenticado no Firebase.')
  return { db, uid: String(uid) }
}

function userCol(db, uid, name) {
  return collection(db, 'users', uid, name)
}

function userDoc(db, uid, colName, docId) {
  return doc(db, 'users', uid, colName, String(docId))
}

function mapDoc(snap) {
  return { id: snap.id, ...snap.data() }
}

export const firestoreClient = {
  // ==================== ENERGIA ====================
  async getEnergy(uid) {
    const { db } = requireDbAndUid(uid)
    const ref = userDoc(db, uid, 'settings', 'energy')
    const snap = await getDoc(ref)
    if (!snap.exists()) return { ...DEFAULT_ENERGY }
    return { ...DEFAULT_ENERGY, ...snap.data(), id: 1 }
  },

  async listEnergyHistory(uid, maxRows = 30) {
    const { db } = requireDbAndUid(uid)
    const q = query(userCol(db, uid, 'energy_history'), orderBy('created_at', 'desc'), fsLimit(Number(maxRows) || 30))
    const snap = await getDocs(q)
    return snap.docs.map(mapDoc)
  },

  async saveEnergy(uid, payload) {
    const { db } = requireDbAndUid(uid)
    const mode = payload.calculation_mode === 'manual' ? 'manual' : 'bill'
    const totalBill = Number(payload.total_bill_brl) || 0
    const totalKwh = Number(payload.total_kwh_consumed) || 0
    const extraTaxes = Number(payload.extra_taxes_brl) || 0
    let kwhPrice = Number(payload.calculated_kwh_price) || 0
    if (mode === 'bill' && totalKwh > 0) {
      kwhPrice = (totalBill + extraTaxes) / totalKwh
    }
    kwhPrice = Math.max(0, Number(kwhPrice.toFixed(4)))

    const record = {
      id: 1,
      provider_name: String(payload.provider_name || 'Concessionária Local').trim(),
      calculation_mode: mode,
      total_bill_brl: totalBill,
      total_kwh_consumed: totalKwh,
      extra_taxes_brl: extraTaxes,
      calculated_kwh_price: kwhPrice,
      default_printer_watts: Number(payload.default_printer_watts) || 350,
      notes: String(payload.notes || '').trim(),
      updated_at: nowIso()
    }

    await setDoc(userDoc(db, uid, 'settings', 'energy'), record, { merge: true })

    if (payload.saveHistory !== false) {
      await addDoc(userCol(db, uid, 'energy_history'), {
        reference_label: String(payload.reference_label || new Date().toLocaleDateString('pt-BR')).trim(),
        provider_name: record.provider_name,
        total_bill_brl: totalBill,
        total_kwh_consumed: totalKwh,
        extra_taxes_brl: extraTaxes,
        kwh_price: kwhPrice,
        notes: record.notes,
        created_at: nowIso()
      })
    }

    return record
  },

  // ==================== FILAMENTOS ====================
  async listFilaments(uid, includeInactive = false) {
    const { db } = requireDbAndUid(uid)
    const snap = await getDocs(userCol(db, uid, 'filaments'))
    let list = snap.docs.map(mapDoc)
    if (!includeInactive) {
      list = list.filter((f) => f.active !== 0 && f.active !== false)
    }
    list.sort((a, b) => {
      const actDiff = (b.active ? 1 : 0) - (a.active ? 1 : 0)
      if (actDiff !== 0) return actDiff
      const remDiff = (Number(a.remaining_weight_g) || 0) - (Number(b.remaining_weight_g) || 0)
      if (remDiff !== 0) return remDiff
      return String(a.name || '').localeCompare(String(b.name || ''))
    })
    return list
  },

  async createFilament(uid, data) {
    const { db } = requireDbAndUid(uid)
    const initial = Number(data.initial_weight_g) || 1000
    const remaining = data.remaining_weight_g !== undefined ? Number(data.remaining_weight_g) : initial
    const now = nowIso()
    const payload = {
      name: String(data.name || 'Filamento Sem Nome').trim(),
      brand: String(data.brand || '').trim(),
      material: String(data.material || 'PLA').trim(),
      color_name: String(data.color_name || '').trim(),
      color_hex: String(data.color_hex || '#8b5cf6').trim(),
      diameter_mm: Number(data.diameter_mm) || 1.75,
      price_per_kg: Number(data.price_per_kg) || 120,
      initial_weight_g: initial,
      remaining_weight_g: Math.max(0, remaining),
      min_alert_g: Number(data.min_alert_g) || 200,
      supplier: String(data.supplier || '').trim(),
      location: String(data.location || '').trim(),
      notes: String(data.notes || '').trim(),
      active: 1,
      created_at: now,
      updated_at: now
    }
    const ref = await addDoc(userCol(db, uid, 'filaments'), payload)
    await addDoc(userCol(db, uid, 'filament_movements'), {
      filament_id: ref.id,
      filament_name: payload.name,
      material: payload.material,
      color_hex: payload.color_hex,
      movement_type: 'entrada',
      grams_delta: remaining,
      weight_before_g: 0,
      weight_after_g: remaining,
      notes: 'Cadastro inicial de bobina',
      created_at: now
    })
    return { id: ref.id, ...payload }
  },

  async updateFilament(uid, id, data) {
    const { db } = requireDbAndUid(uid)
    const ref = userDoc(db, uid, 'filaments', id)
    const snap = await getDoc(ref)
    if (!snap.exists()) throw new Error('Filamento não encontrado.')
    const current = snap.data()
    const nextRem = data.remaining_weight_g !== undefined ? Math.max(0, Number(data.remaining_weight_g)) : current.remaining_weight_g
    const updated = {
      name: String(data.name ?? current.name).trim(),
      brand: String(data.brand ?? current.brand ?? '').trim(),
      material: String(data.material ?? current.material ?? 'PLA').trim(),
      color_name: String(data.color_name ?? current.color_name ?? '').trim(),
      color_hex: String(data.color_hex ?? current.color_hex ?? '#8b5cf6').trim(),
      diameter_mm: Number(data.diameter_mm ?? current.diameter_mm ?? 1.75),
      price_per_kg: Number(data.price_per_kg ?? current.price_per_kg ?? 120),
      initial_weight_g: Number(data.initial_weight_g ?? current.initial_weight_g ?? 1000),
      remaining_weight_g: nextRem,
      min_alert_g: Number(data.min_alert_g ?? current.min_alert_g ?? 200),
      supplier: String(data.supplier ?? current.supplier ?? '').trim(),
      location: String(data.location ?? current.location ?? '').trim(),
      notes: String(data.notes ?? current.notes ?? '').trim(),
      active: data.active !== undefined ? (data.active ? 1 : 0) : (current.active ?? 1),
      updated_at: nowIso()
    }
    await updateDoc(ref, updated)
    if (Math.abs(nextRem - Number(current.remaining_weight_g || 0)) > 0.001) {
      await addDoc(userCol(db, uid, 'filament_movements'), {
        filament_id: String(id),
        filament_name: updated.name,
        material: updated.material,
        color_hex: updated.color_hex,
        movement_type: 'ajuste',
        grams_delta: nextRem - Number(current.remaining_weight_g || 0),
        weight_before_g: Number(current.remaining_weight_g || 0),
        weight_after_g: nextRem,
        notes: 'Edição manual de saldo',
        created_at: nowIso()
      })
    }
    return { id: String(id), ...current, ...updated }
  },

  async adjustFilamentWeight(uid, id, gramsDelta, movementType = 'ajuste', notes = '', printJobId = null) {
    const { db } = requireDbAndUid(uid)
    const ref = userDoc(db, uid, 'filaments', id)
    const delta = Number(gramsDelta) || 0
    const result = await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref)
      if (!snap.exists()) throw new Error('Filamento não encontrado.')
      const current = snap.data()
      const before = Number(current.remaining_weight_g) || 0
      const after = Math.max(0, Number((before + delta).toFixed(2)))
      const updated = { ...current, remaining_weight_g: after, updated_at: nowIso() }
      tx.update(ref, { remaining_weight_g: after, updated_at: updated.updated_at })
      return { id: String(id), updated, before, after }
    })

    await addDoc(userCol(db, uid, 'filament_movements'), {
      filament_id: String(id),
      filament_name: result.updated.name,
      material: result.updated.material,
      color_hex: result.updated.color_hex,
      movement_type: movementType,
      grams_delta: delta,
      weight_before_g: result.before,
      weight_after_g: result.after,
      print_job_id: printJobId,
      notes: String(notes || '').trim(),
      created_at: nowIso()
    })
    return { id: result.id, ...result.updated }
  },

  async deleteFilament(uid, id) {
    const { db } = requireDbAndUid(uid)
    await deleteDoc(userDoc(db, uid, 'filaments', id))
    return { deleted: true }
  },

  async listFilamentMovements(uid, filamentId = null, maxRows = 50) {
    const { db } = requireDbAndUid(uid)
    const colRef = userCol(db, uid, 'filament_movements')
    const q = filamentId
      ? query(colRef, where('filament_id', '==', String(filamentId)), orderBy('created_at', 'desc'), fsLimit(Number(maxRows) || 50))
      : query(colRef, orderBy('created_at', 'desc'), fsLimit(Number(maxRows) || 50))
    try {
      const snap = await getDocs(q)
      return snap.docs.map(mapDoc)
    } catch {
      // Fallback sem índice composto (filtra/ordena no cliente)
      const snap = await getDocs(colRef)
      let rows = snap.docs.map(mapDoc)
      if (filamentId) rows = rows.filter((r) => String(r.filament_id) === String(filamentId))
      rows.sort((a, b) => toTimestampMs(b.created_at) - toTimestampMs(a.created_at))
      return rows.slice(0, Number(maxRows) || 50)
    }
  },

  // ==================== ESTOQUE GERAL ====================
  async listInventory(uid) {
    const { db } = requireDbAndUid(uid)
    const snap = await getDocs(userCol(db, uid, 'inventory_items'))
    const items = snap.docs.map(mapDoc)
    items.sort((a, b) =>
      String(a.category || '').localeCompare(String(b.category || '')) ||
      String(a.name || '').localeCompare(String(b.name || ''))
    )
    return items
  },

  async createInventory(uid, data) {
    const { db } = requireDbAndUid(uid)
    const qty = Math.max(0, Number(data.quantity) || 0)
    const unitCost = Math.max(0, Number(data.unit_cost) || 0)
    const now = nowIso()
    const payload = {
      name: String(data.name || 'Item sem nome').trim(),
      category: String(data.category || 'Insumos').trim(),
      sku: String(data.sku || '').trim(),
      unit: String(data.unit || 'un').trim(),
      quantity: qty,
      min_quantity: Math.max(0, Number(data.min_quantity) || 0),
      unit_cost: unitCost,
      supplier: String(data.supplier || '').trim(),
      location: String(data.location || '').trim(),
      notes: String(data.notes || '').trim(),
      created_at: now,
      updated_at: now
    }
    const ref = await addDoc(userCol(db, uid, 'inventory_items'), payload)
    if (qty > 0) {
      await addDoc(userCol(db, uid, 'inventory_movements'), {
        item_id: ref.id,
        movement_type: 'entrada',
        qty_delta: qty,
        qty_before: 0,
        qty_after: qty,
        unit_cost: unitCost,
        total_cost: Number((qty * unitCost).toFixed(4)),
        supplier: payload.supplier,
        notes: 'Cadastro inicial no estoque',
        created_at: now
      })
    }
    return { id: ref.id, ...payload }
  },

  async updateInventory(uid, id, data) {
    const { db } = requireDbAndUid(uid)
    const ref = userDoc(db, uid, 'inventory_items', id)
    const snap = await getDoc(ref)
    if (!snap.exists()) throw new Error('Item não encontrado.')
    const current = snap.data()
    const nextQty = data.quantity !== undefined ? Math.max(0, Number(data.quantity)) : current.quantity
    const updated = {
      name: String(data.name ?? current.name).trim(),
      category: String(data.category ?? current.category ?? 'Insumos').trim(),
      sku: String(data.sku ?? current.sku ?? '').trim(),
      unit: String(data.unit ?? current.unit ?? 'un').trim(),
      quantity: nextQty,
      min_quantity: Math.max(0, Number(data.min_quantity ?? current.min_quantity ?? 0)),
      unit_cost: Math.max(0, Number(data.unit_cost ?? current.unit_cost ?? 0)),
      supplier: String(data.supplier ?? current.supplier ?? '').trim(),
      location: String(data.location ?? current.location ?? '').trim(),
      notes: String(data.notes ?? current.notes ?? '').trim(),
      updated_at: nowIso()
    }
    await updateDoc(ref, updated)
    if (Math.abs(nextQty - Number(current.quantity || 0)) > 0.0001) {
      await addDoc(userCol(db, uid, 'inventory_movements'), {
        item_id: String(id),
        movement_type: 'ajuste',
        qty_delta: nextQty - Number(current.quantity || 0),
        qty_before: Number(current.quantity || 0),
        qty_after: nextQty,
        unit_cost: updated.unit_cost,
        total_cost: Number((Math.abs(nextQty - Number(current.quantity || 0)) * updated.unit_cost).toFixed(4)),
        supplier: updated.supplier,
        notes: 'Edição manual de saldo',
        created_at: nowIso()
      })
    }
    return { id: String(id), ...current, ...updated }
  },

  async adjustInventory(uid, id, qtyDelta, movementType = 'ajuste', notes = '') {
    const { db } = requireDbAndUid(uid)
    const ref = userDoc(db, uid, 'inventory_items', id)
    const delta = Number(qtyDelta) || 0
    const res = await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref)
      if (!snap.exists()) throw new Error('Item não encontrado.')
      const current = snap.data()
      const before = Number(current.quantity) || 0
      const after = Math.max(0, Number((before + delta).toFixed(3)))
      const updated = { ...current, quantity: after, updated_at: nowIso() }
      tx.update(ref, { quantity: after, updated_at: updated.updated_at })
      return { id: String(id), updated, before, after }
    })

    await addDoc(userCol(db, uid, 'inventory_movements'), {
      item_id: String(id),
      movement_type: movementType,
      qty_delta: delta,
      qty_before: res.before,
      qty_after: res.after,
      unit_cost: Number(res.updated.unit_cost) || 0,
      total_cost: Number((Math.abs(delta) * (Number(res.updated.unit_cost) || 0)).toFixed(4)),
      supplier: res.updated.supplier || '',
      notes: String(notes || '').trim(),
      created_at: nowIso()
    })
    return { id: res.id, ...res.updated }
  },

  async restockInventory(uid, id, data) {
    const { db } = requireDbAndUid(uid)
    const ref = userDoc(db, uid, 'inventory_items', id)
    const addedQty = Number(data.quantity) || 0
    if (addedQty <= 0) throw new Error('Quantidade de reposição deve ser maior que zero.')

    const totalCostInput = data.total_cost !== undefined && data.total_cost !== '' ? Number(data.total_cost) : null
    const unitCostInput = data.unit_cost !== undefined && data.unit_cost !== '' ? Number(data.unit_cost) : null
    const batchUnitCost =
      unitCostInput !== null && unitCostInput >= 0
        ? unitCostInput
        : totalCostInput !== null && totalCostInput >= 0
          ? Number((totalCostInput / addedQty).toFixed(4))
          : 0
    const batchTotalCost =
      totalCostInput !== null && totalCostInput >= 0
        ? Number(totalCostInput.toFixed(4))
        : Number((addedQty * batchUnitCost).toFixed(4))

    const res = await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref)
      if (!snap.exists()) throw new Error('Item não encontrado.')
      const current = snap.data()
      const beforeQty = Math.max(0, Number(current.quantity) || 0)
      const beforeCost = Math.max(0, Number(current.unit_cost) || 0)
      const afterQty = Number((beforeQty + addedQty).toFixed(3))
      const weightedAvgCost =
        afterQty > 0
          ? Number(((beforeQty * beforeCost + addedQty * batchUnitCost) / afterQty).toFixed(4))
          : batchUnitCost
      const nextSupplier = String(data.supplier || current.supplier || '').trim()
      const updatedAt = nowIso()
      tx.update(ref, {
        quantity: afterQty,
        unit_cost: weightedAvgCost,
        supplier: nextSupplier,
        updated_at: updatedAt
      })
      return {
        id: String(id),
        updated: { ...current, quantity: afterQty, unit_cost: weightedAvgCost, supplier: nextSupplier, updated_at: updatedAt },
        beforeQty,
        afterQty,
        nextSupplier
      }
    })

    await addDoc(userCol(db, uid, 'inventory_movements'), {
      item_id: String(id),
      movement_type: 'reposicao',
      qty_delta: addedQty,
      qty_before: res.beforeQty,
      qty_after: res.afterQty,
      unit_cost: batchUnitCost,
      total_cost: batchTotalCost,
      supplier: res.nextSupplier,
      notes: String(data.notes || 'Reposição de lote').trim(),
      created_at: nowIso()
    })
    return { id: res.id, ...res.updated }
  },

  async listInventoryMovements(uid, itemId = null, maxRows = 150) {
    const { db } = requireDbAndUid(uid)
    const colRef = userCol(db, uid, 'inventory_movements')
    const [snap, items] = await Promise.all([
      itemId ? getDocs(query(colRef, where('item_id', '==', String(itemId)))) : getDocs(colRef),
      this.listInventory(uid)
    ])
    const itemMap = new Map(items.map((it) => [String(it.id), it]))
    const rows = snap.docs.map((d) => {
      const row = mapDoc(d)
      const refId = String(row.item_id || row.inventory_item_id || '')
      const it = itemMap.get(refId)
      return {
        ...row,
        item_name: row.item_name || it?.name || 'Item',
        unit: row.unit || it?.unit || 'un'
      }
    })
    rows.sort((a, b) => toTimestampMs(b.created_at) - toTimestampMs(a.created_at))
    return rows.slice(0, Number(maxRows) || 150)
  },

  async deleteInventory(uid, id) {
    const { db } = requireDbAndUid(uid)
    await deleteDoc(userDoc(db, uid, 'inventory_items', id))
    return { deleted: true }
  },

  // ==================== IMPRESSÕES 3D ====================
  async listPrintJobs(uid) {
    const { db } = requireDbAndUid(uid)
    const snap = await getDocs(userCol(db, uid, 'print_jobs'))
    const jobs = snap.docs.map((s) => {
      const d = s.data()
      const totalMins = Number(d.print_time_minutes) || 0
      const printHours =
        d.print_hours !== undefined && d.print_hours !== null
          ? Number(d.print_hours) || 0
          : Math.floor(totalMins / 60)
      const printMinutes =
        d.print_minutes !== undefined && d.print_minutes !== null
          ? Number(d.print_minutes) || 0
          : totalMins % 60
      const quantity = Math.max(1, Number(d.quantity) || 1)
      const filaments = Array.isArray(d.filaments) ? d.filaments : []
      const computedWeightG = Number(
        (filaments.reduce((acc, f) => acc + (Number(f.weight_grams) || 0), 0) * quantity).toFixed(2)
      )
      const totalWeightG = Number(d.total_weight_g) > 0 ? Number(d.total_weight_g) : computedWeightG
      const totalCost = Number(d.total_cost) || 0
      const salePrice =
        d.sale_price !== undefined && d.sale_price !== null
          ? Number(d.sale_price) || 0
          : Number(d.suggested_price) || 0
      const netProfit =
        d.net_profit !== undefined && d.net_profit !== null
          ? Number(d.net_profit) || 0
          : Number((salePrice - totalCost).toFixed(2))
      return {
        id: s.id,
        ...d,
        quantity,
        total_weight_g: totalWeightG,
        print_hours: printHours,
        print_minutes: printMinutes,
        power_watts:
          d.power_watts !== undefined && d.power_watts !== null && Number(d.power_watts) > 0
            ? Number(d.power_watts)
            : null,
        kwh_rate:
          d.kwh_rate !== undefined && d.kwh_rate !== null && Number(d.kwh_rate) > 0
            ? Number(d.kwh_rate)
            : null,
        painting_cost:
          d.painting_cost !== undefined && d.painting_cost !== null
            ? Number(d.painting_cost) || 0
            : Number(d.paint_cost) || 0,
        additional_costs:
          d.additional_costs !== undefined && d.additional_costs !== null
            ? Number(d.additional_costs) || 0
            : Number(d.extras_cost) || 0,
        profit_margin:
          d.profit_margin !== undefined && d.profit_margin !== null
            ? Number(d.profit_margin) || 0
            : Number(d.profit_margin_pct) || 0,
        sale_price: salePrice,
        net_profit: netProfit,
        filaments,
        inventory_items: Array.isArray(d.inventory_items) ? d.inventory_items : []
      }
    })
    jobs.sort((a, b) => toTimestampMs(b.created_at) - toTimestampMs(a.created_at))
    return jobs
  },

  async createPrintJob(uid, data) {
    const { db } = requireDbAndUid(uid)
    const now = nowIso()
    const quantity = Math.max(1, Number(data.quantity) || 1)
    const filaments = Array.isArray(data.filaments) ? data.filaments : []
    const inventoryItems = Array.isArray(data.inventory_items) ? data.inventory_items : []
    const totalMinsFromFields =
      data.print_hours !== undefined || data.print_minutes !== undefined
        ? (Number(data.print_hours) || 0) * 60 + (Number(data.print_minutes) || 0)
        : Number(data.print_time_minutes) || 0
    const printHours =
      data.print_hours !== undefined ? Number(data.print_hours) || 0 : Math.floor(totalMinsFromFields / 60)
    const printMinutes =
      data.print_minutes !== undefined ? Number(data.print_minutes) || 0 : totalMinsFromFields % 60
    const computedWeightG = Number(
      (filaments.reduce((acc, f) => acc + (Number(f.weight_grams) || 0), 0) * quantity).toFixed(2)
    )
    const totalWeightG =
      data.total_weight_g !== undefined && Number(data.total_weight_g) > 0
        ? Number(data.total_weight_g)
        : computedWeightG
    const paintingCost = Number(data.painting_cost ?? data.paint_cost) || 0
    const additionalCosts = Number(data.additional_costs ?? data.extras_cost) || 0
    const totalCost = Number(data.total_cost) || 0
    const profitMargin = Number(data.profit_margin ?? data.profit_margin_pct) || 0
    const salePrice = Number(data.sale_price ?? data.suggested_price) || 0
    const netProfit =
      data.net_profit !== undefined ? Number(data.net_profit) || 0 : Number((salePrice - totalCost).toFixed(2))
    const powerWatts = Number(data.power_watts) > 0 ? Number(data.power_watts) : null
    const kwhRate = Number(data.kwh_rate) > 0 ? Number(data.kwh_rate) : null

    const payload = {
      title: String(data.title || 'Impressão 3D').trim(),
      client_name: String(data.client_name || '').trim(),
      file_name: String(data.file_name || '').trim(),
      status: String(data.status || 'orcamento').trim(),
      quantity,
      print_hours: printHours,
      print_minutes: printMinutes,
      print_time_minutes: printHours * 60 + printMinutes,
      power_watts: powerWatts,
      kwh_rate: kwhRate,
      total_weight_g: totalWeightG,
      filament_cost: Number(data.filament_cost) || 0,
      energy_cost: Number(data.energy_cost) || 0,
      supplies_cost: Number(data.supplies_cost) || 0,
      additional_costs: additionalCosts,
      extras_cost: additionalCosts,
      painting_cost: paintingCost,
      paint_cost: paintingCost,
      total_cost: totalCost,
      profit_margin: profitMargin,
      profit_margin_pct: profitMargin,
      sale_price: salePrice,
      suggested_price: salePrice,
      net_profit: netProfit,
      filament_deducted: 0,
      notes: String(data.notes || '').trim(),
      filaments,
      inventory_items: inventoryItems,
      created_at: now,
      updated_at: now
    }

    const ref = await addDoc(userCol(db, uid, 'print_jobs'), payload)
    let created = { id: ref.id, ...payload }
    if (data.deduct_filaments || data.deductNow) {
      created = await this.deductPrintJobFilaments(uid, ref.id)
    }
    return created
  },

  async updatePrintJob(uid, id, data) {
    const { db } = requireDbAndUid(uid)
    const ref = userDoc(db, uid, 'print_jobs', id)
    const existingSnap = await getDoc(ref)
    if (!existingSnap.exists()) return null
    const existing = existingSnap.data() || {}

    const quantity = Math.max(1, Number(data.quantity ?? existing.quantity) || 1)
    const filaments = Array.isArray(data.filaments)
      ? data.filaments
      : Array.isArray(existing.filaments)
        ? existing.filaments
        : []
    const inventoryItems = Array.isArray(data.inventory_items)
      ? data.inventory_items
      : Array.isArray(existing.inventory_items)
        ? existing.inventory_items
        : []
    const totalWeightG = Number(
      (
        filaments.reduce((acc, f) => acc + (Number(f.weight_grams) || 0), 0) * quantity
      ).toFixed(2)
    )
    const printHours = Number(data.print_hours ?? existing.print_hours) || 0
    const printMinutes = Number(data.print_minutes ?? existing.print_minutes) || 0
    const paintingCost = Number(data.painting_cost ?? existing.painting_cost ?? existing.paint_cost) || 0
    const additionalCosts = Number(data.additional_costs ?? existing.additional_costs ?? existing.extras_cost) || 0
    const totalCost = Number(data.total_cost ?? existing.total_cost) || 0
    const profitMargin = Number(data.profit_margin ?? existing.profit_margin ?? existing.profit_margin_pct) || 0
    const salePrice = Number(data.sale_price ?? existing.sale_price ?? existing.suggested_price) || 0
    const netProfit =
      data.net_profit !== undefined
        ? Number(data.net_profit) || 0
        : Number((salePrice - totalCost).toFixed(2))

    const patch = {
      title: String(data.title ?? existing.title ?? 'Impressão 3D').trim() || 'Impressão 3D',
      client_name: String(data.client_name ?? existing.client_name ?? '').trim(),
      file_name: String(data.file_name ?? existing.file_name ?? '').trim(),
      status: String(data.status ?? existing.status ?? 'orcamento').trim(),
      quantity,
      print_hours: printHours,
      print_minutes: printMinutes,
      print_time_minutes: printHours * 60 + printMinutes,
      power_watts: Number(data.power_watts ?? existing.power_watts) || 350,
      kwh_rate: Number(data.kwh_rate ?? existing.kwh_rate) || 0.95,
      total_weight_g: totalWeightG,
      filament_cost: Number(data.filament_cost ?? existing.filament_cost) || 0,
      energy_cost: Number(data.energy_cost ?? existing.energy_cost) || 0,
      supplies_cost: Number(data.supplies_cost ?? existing.supplies_cost) || 0,
      painting_cost: paintingCost,
      paint_cost: paintingCost,
      additional_costs: additionalCosts,
      extras_cost: additionalCosts,
      total_cost: totalCost,
      profit_margin: profitMargin,
      profit_margin_pct: profitMargin,
      sale_price: salePrice,
      suggested_price: salePrice,
      net_profit: netProfit,
      notes: String(data.notes ?? existing.notes ?? '').trim(),
      filaments,
      inventory_items: inventoryItems,
      updated_at: nowIso()
    }
    await updateDoc(ref, patch)
    const snap = await getDoc(ref)
    return snap.exists() ? mapDoc(snap) : null
  },

    async updatePrintJobStatus(uid, id, status) {
    const { db } = requireDbAndUid(uid)
    const ref = userDoc(db, uid, 'print_jobs', id)
    await updateDoc(ref, { status: String(status), updated_at: nowIso() })
    const snap = await getDoc(ref)
    return snap.exists() ? mapDoc(snap) : null
  },

  async deductPrintJobFilaments(uid, id) {
    const { db } = requireDbAndUid(uid)
    const jobRef = userDoc(db, uid, 'print_jobs', id)
    const snap = await getDoc(jobRef)
    if (!snap.exists()) throw new Error('Impressão não encontrada.')
    const job = mapDoc(snap)
    if (job.filament_deducted) return job

    for (const f of job.filaments || []) {
      const fid = f.filament_id || f.id
      const grams = Number(f.weight_grams || f.grams || 0)
      if (fid && grams > 0) {
        try {
          await this.adjustFilamentWeight(uid, fid, -grams, 'impressao', 'Baixa da impressão: ' + job.title, job.id)
        } catch {
          // filamento pode ter sido removido
        }
      }
    }

    for (const inv of job.inventory_items || []) {
      const itemId = inv.inventory_item_id || inv.id
      const qtyUsed = Number(inv.quantity_used || 0)
      if (itemId && qtyUsed > 0) {
        try {
          await this.adjustInventory(uid, itemId, -qtyUsed, 'impressao', 'Uso na impressão: ' + job.title)
        } catch {
          // item pode ter sido removido
        }
      }
    }

    const updatedAt = nowIso()
    await updateDoc(jobRef, { filament_deducted: 1, updated_at: updatedAt })
    return { ...job, filament_deducted: 1, updated_at: updatedAt }
  },

  async restorePrintJobFilaments(uid, id) {
    const { db } = requireDbAndUid(uid)
    const jobRef = userDoc(db, uid, 'print_jobs', id)
    const snap = await getDoc(jobRef)
    if (!snap.exists()) throw new Error('Impressão não encontrada.')
    const job = mapDoc(snap)
    if (!job.filament_deducted) return job

    for (const f of job.filaments || []) {
      const fid = f.filament_id || f.id
      const grams = Number(f.weight_grams || f.grams || 0)
      if (fid && grams > 0) {
        try {
          await this.adjustFilamentWeight(uid, fid, grams, 'estorno', 'Estorno da impressão: ' + job.title, job.id)
        } catch {
          // ignore
        }
      }
    }

    for (const inv of job.inventory_items || []) {
      const itemId = inv.inventory_item_id || inv.id
      const qtyUsed = Number(inv.quantity_used || 0)
      if (itemId && qtyUsed > 0) {
        try {
          await this.adjustInventory(uid, itemId, qtyUsed, 'estorno', 'Estorno da impressão: ' + job.title)
        } catch {
          // ignore
        }
      }
    }

    const updatedAt = nowIso()
    await updateDoc(jobRef, { filament_deducted: 0, updated_at: updatedAt })
    return { ...job, filament_deducted: 0, updated_at: updatedAt }
  },

  async deletePrintJob(uid, id) {
    const { db } = requireDbAndUid(uid)
    await deleteDoc(userDoc(db, uid, 'print_jobs', id))
    return { deleted: true }
  },

  // ==================== AMS SLOT LINKS ====================
  async listAmsSlotLinks(uid) {
    const { db } = requireDbAndUid(uid)
    const [linksSnap, filaments] = await Promise.all([
      getDocs(userCol(db, uid, 'ams_slot_links')),
      this.listFilaments(uid, true)
    ])
    const filMap = new Map(filaments.map((f) => [String(f.id), f]))
    return linksSnap.docs.map((d) => {
      const data = d.data() || {}
      const slotKey = String(data.slot_key || d.id)
      const filamentId = data.filament_id != null && data.filament_id !== '' ? String(data.filament_id) : null
      const fil = filamentId ? filMap.get(filamentId) : null
      return {
        slot_key: slotKey,
        filament_id: filamentId,
        filament_name: fil?.name || null,
        material: fil?.material || null,
        remaining_weight_g: fil ? Number(fil.remaining_weight_g || 0) : null,
        color_hex: fil?.color_hex || null,
        updated_at: data.updated_at || null
      }
    })
  },

  async setAmsSlotLink(uid, slotKey, filamentId) {
    const { db } = requireDbAndUid(uid)
    const key = String(slotKey)
    const ref = userDoc(db, uid, 'ams_slot_links', key)
    if (filamentId === null || filamentId === undefined || String(filamentId).trim() === '') {
      await deleteDoc(ref)
    } else {
      await setDoc(
        ref,
        {
          slot_key: key,
          filament_id: String(filamentId),
          updated_at: nowIso()
        },
        { merge: true }
      )
    }
    return this.listAmsSlotLinks(uid)
  },

  // ==================== BAMBU LAB (CONEXÃO CRIPTOGRAFADA AES-256-GCM) ====================
  async getBambuSettings(uid) {
    const { db } = requireDbAndUid(uid)
    const snap = await getDoc(userDoc(db, uid, 'settings', 'bambu'))
    if (!snap.exists()) return null
    return snap.data() || null
  },

  async saveBambuSettings(uid, payload) {
    const { db } = requireDbAndUid(uid)
    if (!payload || typeof payload !== 'object') return null
    const record = {
      printer_name: String(payload.printer_name || 'Bambu Lab').trim(),
      printer_ip: String(payload.printer_ip || '').trim(),
      printer_serial: String(payload.printer_serial || '').trim(),
      printer_access_code_enc: String(payload.printer_access_code_enc || '').trim(),
      has_access_code: Boolean(payload.printer_access_code_enc),
      auto_connect: payload.auto_connect ? 1 : 0,
      auto_deduct_on_finish:
        payload.auto_deduct_on_finish !== undefined ? (payload.auto_deduct_on_finish ? 1 : 0) : 1,
      encryption: 'aes-256-gcm-v1',
      updated_at: nowIso()
    }
    await setDoc(userDoc(db, uid, 'settings', 'bambu'), record, { merge: true })
    return record
  },

  // ==================== GRAVAÇÃO A LASER ====================
  async getLaserSettings(uid) {
    const { db } = requireDbAndUid(uid)
    const snap = await getDoc(userDoc(db, uid, 'settings', 'laser'))
    if (!snap.exists()) {
      return {
        id: 1,
        machine_name: 'Gravadora a Laser',
        default_hourly_rate: 30,
        default_profit_margin: 100,
        notes: ''
      }
    }
    return { id: 1, machine_name: 'Gravadora a Laser', default_hourly_rate: 30, default_profit_margin: 100, ...snap.data() }
  },

  async saveLaserSettings(uid, payload = {}) {
    const { db } = requireDbAndUid(uid)
    const record = {
      id: 1,
      machine_name: String(payload.machine_name || 'Gravadora a Laser').trim() || 'Gravadora a Laser',
      default_hourly_rate: Number(Math.max(0, Number(payload.default_hourly_rate) || 0).toFixed(2)),
      default_profit_margin: Number(Math.max(0, Number(payload.default_profit_margin) || 0).toFixed(2)),
      notes: String(payload.notes || '').trim(),
      updated_at: nowIso()
    }
    await setDoc(userDoc(db, uid, 'settings', 'laser'), record, { merge: true })
    return record
  },

  async listLaserJobs(uid) {
    const { db } = requireDbAndUid(uid)
    const snap = await getDocs(userCol(db, uid, 'laser_jobs'))
    const list = snap.docs.map(mapDoc)
    list.sort((a, b) => toTimestampMs(b.created_at) - toTimestampMs(a.created_at))
    return list
  },

  async createLaserJob(uid, data = {}) {
    const { db } = requireDbAndUid(uid)
    const qty = Math.max(1, Math.round(Number(data.quantity) || 1))
    const hours = Math.max(0, Number(data.engraving_hours) || 0)
    const minutes = Math.max(0, Number(data.engraving_minutes) || 0)
    const totalTimeMinutes =
      data.total_time_minutes !== undefined && data.total_time_minutes !== null && data.total_time_minutes !== ''
        ? Math.max(0, Number(data.total_time_minutes) || 0)
        : Number((hours * 60 + minutes).toFixed(2))
    const hourlyRate = Math.max(0, Number(data.hourly_rate) || 0)
    const materialCost = Math.max(0, Number(data.material_cost) || 0)
    const extraCosts = Math.max(0, Number(data.extra_costs) || 0)
    const profitMargin = Math.max(0, Number(data.profit_margin ?? 100) || 0)
    const unitEngravingCost = (totalTimeMinutes / 60) * hourlyRate
    const engravingCost = Number((unitEngravingCost * qty).toFixed(2))
    const totalCost = Number(((unitEngravingCost + materialCost + extraCosts) * qty).toFixed(2))
    const suggestedSalePrice = Number((totalCost * (1 + profitMargin / 100)).toFixed(2))
    const salePrice =
      data.sale_price !== undefined && data.sale_price !== null && data.sale_price !== ''
        ? Number(Math.max(0, Number(data.sale_price) || 0).toFixed(2))
        : suggestedSalePrice
    const netProfit = Number((salePrice - totalCost).toFixed(2))
    const now = nowIso()

    const record = {
      title: String(data.title || 'Gravação a Laser').trim() || 'Gravação a Laser',
      client_name: String(data.client_name || '').trim(),
      material: String(data.material || '').trim(),
      status: String(data.status || 'concluido').trim() || 'concluido',
      quantity: qty,
      engraving_hours: hours,
      engraving_minutes: minutes,
      total_time_minutes: totalTimeMinutes,
      hourly_rate: Number(hourlyRate.toFixed(2)),
      engraving_cost: engravingCost,
      material_cost: Number(materialCost.toFixed(2)),
      extra_costs: Number(extraCosts.toFixed(2)),
      total_cost: totalCost,
      profit_margin: Number(profitMargin.toFixed(2)),
      sale_price: salePrice,
      net_profit: netProfit,
      notes: String(data.notes || '').trim(),
      created_at: now,
      updated_at: now
    }
    const ref = await addDoc(userCol(db, uid, 'laser_jobs'), record)
    return { id: ref.id, ...record }
  },

  async updateLaserJob(uid, id, data = {}) {
    const { db } = requireDbAndUid(uid)
    const ref = userDoc(db, uid, 'laser_jobs', id)
    const snap = await getDoc(ref)
    if (!snap.exists()) throw new Error('Gravação a laser não encontrada.')
    const prev = snap.data() || {}
    const qty = Math.max(1, Math.round(Number(data.quantity ?? prev.quantity ?? 1) || 1))
    const hours = Math.max(0, Number(data.engraving_hours ?? prev.engraving_hours ?? 0) || 0)
    const minutes = Math.max(0, Number(data.engraving_minutes ?? prev.engraving_minutes ?? 0) || 0)
    const totalTimeMinutes =
      data.total_time_minutes !== undefined && data.total_time_minutes !== null && data.total_time_minutes !== ''
        ? Math.max(0, Number(data.total_time_minutes) || 0)
        : Number((hours * 60 + minutes).toFixed(2))
    const hourlyRate = Math.max(0, Number(data.hourly_rate ?? prev.hourly_rate ?? 30) || 0)
    const materialCost = Math.max(0, Number(data.material_cost ?? prev.material_cost ?? 0) || 0)
    const extraCosts = Math.max(0, Number(data.extra_costs ?? prev.extra_costs ?? 0) || 0)
    const profitMargin = Math.max(0, Number(data.profit_margin ?? prev.profit_margin ?? 100) || 0)
    const unitEngravingCost = (totalTimeMinutes / 60) * hourlyRate
    const engravingCost = Number((unitEngravingCost * qty).toFixed(2))
    const totalCost = Number(((unitEngravingCost + materialCost + extraCosts) * qty).toFixed(2))
    const suggestedSalePrice = Number((totalCost * (1 + profitMargin / 100)).toFixed(2))
    const salePrice =
      data.sale_price !== undefined && data.sale_price !== null && data.sale_price !== ''
        ? Number(Math.max(0, Number(data.sale_price) || 0).toFixed(2))
        : suggestedSalePrice
    const netProfit = Number((salePrice - totalCost).toFixed(2))

    const updated = {
      title: String(data.title ?? prev.title ?? 'Gravação a Laser').trim() || 'Gravação a Laser',
      client_name: String(data.client_name ?? prev.client_name ?? '').trim(),
      material: String(data.material ?? prev.material ?? '').trim(),
      status: String(data.status ?? prev.status ?? 'concluido').trim() || 'concluido',
      quantity: qty,
      engraving_hours: hours,
      engraving_minutes: minutes,
      total_time_minutes: totalTimeMinutes,
      hourly_rate: Number(hourlyRate.toFixed(2)),
      engraving_cost: engravingCost,
      material_cost: Number(materialCost.toFixed(2)),
      extra_costs: Number(extraCosts.toFixed(2)),
      total_cost: totalCost,
      profit_margin: Number(profitMargin.toFixed(2)),
      sale_price: salePrice,
      net_profit: netProfit,
      notes: String(data.notes ?? prev.notes ?? '').trim(),
      updated_at: nowIso()
    }
    await updateDoc(ref, updated)
    return { id: String(id), ...prev, ...updated }
  },

  async updateLaserJobStatus(uid, id, status) {
    const { db } = requireDbAndUid(uid)
    const ref = userDoc(db, uid, 'laser_jobs', id)
    await updateDoc(ref, { status: String(status || 'concluido'), updated_at: nowIso() })
    const snap = await getDoc(ref)
    return snap.exists() ? mapDoc(snap) : null
  },

  async deleteLaserJob(uid, id) {
    const { db } = requireDbAndUid(uid)
    await deleteDoc(userDoc(db, uid, 'laser_jobs', id))
    return { deleted: true }
  },

  // ==================== DASHBOARD & BACKUP ====================
  async getDashboard(uid) {
    const [energy, filaments, items, jobs, laserJobs] = await Promise.all([
      this.getEnergy(uid),
      this.listFilaments(uid, false),
      this.listInventory(uid),
      this.listPrintJobs(uid),
      this.listLaserJobs(uid)
    ])

    const totalFilamentGrams = filaments.reduce((s, f) => s + (Number(f.remaining_weight_g) || 0), 0)
    const totalFilamentValue = filaments.reduce(
      (s, f) => s + ((Number(f.remaining_weight_g) || 0) / 1000) * (Number(f.price_per_kg) || 0),
      0
    )
    const lowFilaments = filaments.filter((f) => (Number(f.remaining_weight_g) || 0) <= (Number(f.min_alert_g) || 0))
    const lowItems = items.filter((i) => (Number(i.quantity) || 0) <= (Number(i.min_quantity) || 0))
    const totalInventoryValue = items.reduce(
      (s, i) => s + (Number(i.quantity) || 0) * (Number(i.unit_cost) || 0),
      0
    )

    const completedJobs = jobs.filter((j) => j.status === 'concluido')
    const activeJobs = jobs.filter((j) => j.status === 'fila' || j.status === 'imprimindo')
    const printRevenue = completedJobs.reduce((s, j) => s + (Number(j.sale_price ?? j.suggested_price) || 0), 0)
    const printCost = completedJobs.reduce((s, j) => s + (Number(j.total_cost) || 0), 0)
    const printProfit = completedJobs.reduce(
      (s, j) => s + (j.net_profit != null ? Number(j.net_profit) || 0 : (Number(j.sale_price ?? j.suggested_price) || 0) - (Number(j.total_cost) || 0)),
      0
    )

    const completedLaserJobs = laserJobs.filter((j) => j.status === 'concluido')
    const laserRevenue = completedLaserJobs.reduce((s, j) => s + (Number(j.sale_price) || 0), 0)
    const laserProfit = completedLaserJobs.reduce((s, j) => s + (Number(j.net_profit) || 0), 0)

    return {
      dbPath: 'Firebase Firestore (Nuvem)',
      energy,
      stats: {
        filamentCount: filaments.length,
        totalFilamentGrams,
        totalFilamentValue,
        lowFilamentCount: lowFilaments.length,
        inventoryItemCount: items.length,
        lowInventoryCount: lowItems.length,
        totalInventoryValue,
        totalJobs: jobs.length,
        activeJobsCount: activeJobs.length,
        completedJobsCount: completedJobs.length,
        printRevenue: Number(printRevenue.toFixed(2)),
        printProfit: Number((printProfit || printRevenue - printCost).toFixed(2)),
        totalLaserJobs: laserJobs.length,
        completedLaserCount: completedLaserJobs.length,
        laserRevenue: Number(laserRevenue.toFixed(2)),
        laserProfit: Number(laserProfit.toFixed(2)),
        totalRevenue: Number((printRevenue + laserRevenue).toFixed(2)),
        totalProfit: Number(((printProfit || printRevenue - printCost) + laserProfit).toFixed(2))
      },
      lowFilaments: lowFilaments.slice(0, 6),
      lowItems: lowItems.slice(0, 6),
      recentJobs: jobs.slice(0, 6),
      recentLaserJobs: laserJobs.slice(0, 6)
    }
  },

  async exportBackup(uid) {
    const [energy, energyHistory, filaments, inventory, jobs, laserSettings, laserJobs] = await Promise.all([
      this.getEnergy(uid),
      this.listEnergyHistory(uid, 100),
      this.listFilaments(uid, true),
      this.listInventory(uid),
      this.listPrintJobs(uid),
      this.getLaserSettings(uid),
      this.listLaserJobs(uid)
    ])
    const snapshot = {
      app: 'MakerOps',
      exportedAt: nowIso(),
      source: 'firebase',
      energy,
      energyHistory,
      filaments,
      inventory,
      jobs,
      laserSettings,
      laserJobs
    }
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `makerops-cloud-backup-${nowIso().slice(0, 10)}.json`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    return { canceled: false, filePath: a.download }
  },

  // ==================== EQUIPE / COMPARTILHAMENTO ====================
  async resolveWorkspace(user) {
    const db = getFirebaseDb()
    if (!db || !user?.uid) {
      return {
        activeUid: null,
        ownUid: null,
        ownerEmail: '',
        isShared: false,
        sharedOffer: null
      }
    }

    const emailLower = String(user.email || '').trim().toLowerCase()
    let sharedOffer = null

    if (emailLower) {
      try {
        const inviteRef = doc(db, 'shared_access', emailLower)
        const inviteSnap = await getDoc(inviteRef)
        if (inviteSnap.exists()) {
          const data = inviteSnap.data()
          if (data?.ownerUid && data.ownerUid !== user.uid) {
            sharedOffer = {
              ownerUid: String(data.ownerUid),
              ownerEmail: String(data.ownerEmail || '')
            }
          }
        }
      } catch {
        // Sem convite ativo ou sem permissão
      }
    }

    return {
      activeUid: sharedOffer ? sharedOffer.ownerUid : user.uid,
      ownUid: user.uid,
      ownerEmail: sharedOffer ? sharedOffer.ownerEmail : String(user.email || ''),
      isShared: Boolean(sharedOffer),
      sharedOffer
    }
  },

  async getSharingConfig(ownerUid) {
    const { db } = requireDbAndUid(ownerUid)
    const ref = doc(db, 'users', String(ownerUid))
    const snap = await getDoc(ref)
    if (!snap.exists()) {
      return { ownerUid: String(ownerUid), ownerEmail: '', memberEmails: [] }
    }
    const data = snap.data() || {}
    return {
      ownerUid: String(ownerUid),
      ownerEmail: String(data.ownerEmail || ''),
      memberEmails: Array.isArray(data.memberEmails) ? data.memberEmails : []
    }
  },

  async addWorkspaceMember(ownerUid, ownerEmail, rawEmail) {
    const { db } = requireDbAndUid(ownerUid)
    const memberEmail = String(rawEmail || '').trim().toLowerCase()
    if (!memberEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(memberEmail)) {
      throw new Error('Informe um e-mail válido.')
    }
    const normalizedOwnerEmail = String(ownerEmail || '').trim().toLowerCase()
    if (memberEmail === normalizedOwnerEmail) {
      throw new Error('Você já é o proprietário deste espaço.')
    }

    const rootRef = doc(db, 'users', String(ownerUid))
    const rootSnap = await getDoc(rootRef)
    const existing = rootSnap.exists() && Array.isArray(rootSnap.data()?.memberEmails)
      ? rootSnap.data().memberEmails
      : []
    const nextMembers = Array.from(new Set([...existing.map((e) => String(e).toLowerCase()), memberEmail]))

    await setDoc(
      rootRef,
      {
        ownerUid: String(ownerUid),
        ownerEmail: normalizedOwnerEmail,
        memberEmails: nextMembers,
        updated_at: nowIso()
      },
      { merge: true }
    )

    await setDoc(
      doc(db, 'shared_access', memberEmail),
      {
        ownerUid: String(ownerUid),
        ownerEmail: normalizedOwnerEmail,
        memberEmail,
        updated_at: nowIso()
      },
      { merge: true }
    )

    return { ownerUid: String(ownerUid), ownerEmail: normalizedOwnerEmail, memberEmails: nextMembers }
  },

  async removeWorkspaceMember(ownerUid, rawEmail) {
    const { db } = requireDbAndUid(ownerUid)
    const memberEmail = String(rawEmail || '').trim().toLowerCase()
    const rootRef = doc(db, 'users', String(ownerUid))
    const rootSnap = await getDoc(rootRef)
    const existing = rootSnap.exists() && Array.isArray(rootSnap.data()?.memberEmails)
      ? rootSnap.data().memberEmails
      : []
    const nextMembers = existing.map((e) => String(e).toLowerCase()).filter((e) => e !== memberEmail)

    await setDoc(
      rootRef,
      {
        memberEmails: nextMembers,
        updated_at: nowIso()
      },
      { merge: true }
    )

    try {
      await deleteDoc(doc(db, 'shared_access', memberEmail))
    } catch {
      // ignora se já removido
    }

    return { ownerUid: String(ownerUid), memberEmails: nextMembers }
  },

  // Migra dados locais (SQLite) ou backup JSON para a nuvem — NUNCA inclui bambu_settings / Access Code
  async migrateLocalSnapshot(
    uid,
    { energy, energyHistory = [], filaments = [], filamentMovements = [], inventory = [], inventoryMovements = [], jobs = [], laserSettings = null, laserJobs = [] }
  ) {
    const { db } = requireDbAndUid(uid)
    let migrated = { energy: false, filaments: 0, inventory: 0, jobs: 0, laserJobs: 0, movements: 0 }

    if (energy) {
      await setDoc(userDoc(db, uid, 'settings', 'energy'), { ...energy, id: 1, updated_at: nowIso() }, { merge: true })
      migrated.energy = true
    }

    for (const h of energyHistory) {
      const { id: localId, ...rest } = h
      const docId = localId != null ? `local-${localId}` : `hist-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      await setDoc(userDoc(db, uid, 'energy_history', docId), rest, { merge: true })
    }

    for (const f of filaments) {
      const { id: localId, ...rest } = f
      const docId = String(localId || '').startsWith('local-') ? String(localId) : `local-${localId}`
      await setDoc(userDoc(db, uid, 'filaments', docId), { ...rest, updated_at: nowIso() }, { merge: true })
      migrated.filaments += 1
    }

    for (const m of filamentMovements) {
      const { id: localId, filament_id, ...rest } = m
      const docId = localId != null ? `local-${localId}` : `fmov-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      const mappedFilamentId =
        filament_id != null
          ? String(filament_id).startsWith('local-')
            ? String(filament_id)
            : `local-${filament_id}`
          : null
      await setDoc(
        userDoc(db, uid, 'filament_movements', docId),
        { ...rest, filament_id: mappedFilamentId },
        { merge: true }
      )
      migrated.movements += 1
    }

    for (const item of inventory) {
      const { id: localId, ...rest } = item
      const docId = String(localId || '').startsWith('local-') ? String(localId) : `local-${localId}`
      await setDoc(userDoc(db, uid, 'inventory_items', docId), { ...rest, updated_at: nowIso() }, { merge: true })
      migrated.inventory += 1
    }

    for (const m of inventoryMovements) {
      const { id: localId, inventory_item_id, ...rest } = m
      const docId = localId != null ? `local-${localId}` : `imov-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      const mappedItemId =
        inventory_item_id != null
          ? String(inventory_item_id).startsWith('local-')
            ? String(inventory_item_id)
            : `local-${inventory_item_id}`
          : null
      await setDoc(
        userDoc(db, uid, 'inventory_movements', docId),
        { ...rest, inventory_item_id: mappedItemId },
        { merge: true }
      )
      migrated.movements += 1
    }

    for (const job of jobs) {
      const { id: localId, ...rest } = job
      const docId = String(localId || '').startsWith('local-') ? String(localId) : `local-${localId}`
      await setDoc(userDoc(db, uid, 'print_jobs', docId), { ...rest, updated_at: nowIso() }, { merge: true })
      migrated.jobs += 1
    }

    if (laserSettings) {
      await setDoc(userDoc(db, uid, 'settings', 'laser'), { ...laserSettings, id: 1, updated_at: nowIso() }, { merge: true })
    }

    for (const ljob of laserJobs) {
      const { id: localId, ...rest } = ljob
      const docId = String(localId || '').startsWith('local-') ? String(localId) : `local-${localId}`
      await setDoc(userDoc(db, uid, 'laser_jobs', docId), { ...rest, updated_at: nowIso() }, { merge: true })
      migrated.laserJobs += 1
    }

    return migrated
  }
}
