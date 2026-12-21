const fs = require('fs')
const path = require('path')
const initSqlJs = require('sql.js')

class TentakDatabase {
  constructor(dbPath, wasmPath) {
    this.dbPath = dbPath
    this.wasmPath = wasmPath
    this.db = null
  }

  async init() {
    const SQL = await initSqlJs({
      locateFile: (file) => {
        if (this.wasmPath && fs.existsSync(this.wasmPath)) {
          return this.wasmPath
        }
        return path.join(__dirname, '..', 'node_modules', 'sql.js', 'dist', file)
      }
    })

    const dir = path.dirname(this.dbPath)
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true })
    }

    if (fs.existsSync(this.dbPath)) {
      const buffer = fs.readFileSync(this.dbPath)
      this.db = new SQL.Database(new Uint8Array(buffer))
    } else {
      this.db = new SQL.Database()
    }

    this.db.run('PRAGMA foreign_keys = ON;')
    this._createSchema()
    this._ensureInventoryMovementColumns()
    this._seedDefaults()
    this.persist()
    return this
  }

  persist() {
    if (!this.db) return
    const data = this.db.export()
    const tmpPath = `${this.dbPath}.tmp`
    fs.writeFileSync(tmpPath, Buffer.from(data))
    fs.renameSync(tmpPath, this.dbPath)
  }

  _all(sql, params = []) {
    const stmt = this.db.prepare(sql)
    try {
      stmt.bind(params)
      const rows = []
      while (stmt.step()) {
        rows.push(stmt.getAsObject())
      }
      return rows
    } finally {
      stmt.free()
    }
  }

  _get(sql, params = []) {
    const rows = this._all(sql, params)
    return rows.length > 0 ? rows[0] : null
  }

  _run(sql, params = []) {
    this.db.run(sql, params)
    const row = this._get('SELECT last_insert_rowid() AS id')
    return row ? Number(row.id) : 0
  }

  _createSchema() {
    this.db.run(`
      CREATE TABLE IF NOT EXISTS energy_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        provider_name TEXT DEFAULT 'Concessionária Local',
        calculation_mode TEXT DEFAULT 'bill',
        total_bill_brl REAL DEFAULT 0,
        total_kwh_consumed REAL DEFAULT 0,
        extra_taxes_brl REAL DEFAULT 0,
        calculated_kwh_price REAL NOT NULL DEFAULT 0.95,
        default_printer_watts REAL NOT NULL DEFAULT 350,
        notes TEXT DEFAULT '',
        updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
      );

      CREATE TABLE IF NOT EXISTS energy_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        reference_label TEXT NOT NULL,
        provider_name TEXT DEFAULT '',
        total_bill_brl REAL DEFAULT 0,
        total_kwh_consumed REAL DEFAULT 0,
        extra_taxes_brl REAL DEFAULT 0,
        kwh_price REAL NOT NULL,
        notes TEXT DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
      );

      CREATE TABLE IF NOT EXISTS filaments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        brand TEXT DEFAULT '',
        material TEXT NOT NULL DEFAULT 'PLA',
        color_name TEXT DEFAULT 'Preto',
        color_hex TEXT DEFAULT '#7C3AED',
        diameter_mm REAL DEFAULT 1.75,
        price_per_kg REAL NOT NULL DEFAULT 89.9,
        initial_weight_g REAL NOT NULL DEFAULT 1000,
        remaining_weight_g REAL NOT NULL DEFAULT 1000,
        min_alert_g REAL NOT NULL DEFAULT 150,
        supplier TEXT DEFAULT '',
        location TEXT DEFAULT '',
        notes TEXT DEFAULT '',
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
      );

      CREATE TABLE IF NOT EXISTS filament_movements (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        filament_id INTEGER NOT NULL,
        movement_type TEXT NOT NULL,
        grams_delta REAL NOT NULL,
        weight_before_g REAL NOT NULL,
        weight_after_g REAL NOT NULL,
        print_job_id INTEGER,
        notes TEXT DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
        FOREIGN KEY (filament_id) REFERENCES filaments(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS inventory_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'Outros',
        sku TEXT DEFAULT '',
        unit TEXT NOT NULL DEFAULT 'un',
        quantity REAL NOT NULL DEFAULT 0,
        min_quantity REAL NOT NULL DEFAULT 1,
        unit_cost REAL NOT NULL DEFAULT 0,
        supplier TEXT DEFAULT '',
        location TEXT DEFAULT '',
        notes TEXT DEFAULT '',
        updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
      );

      CREATE TABLE IF NOT EXISTS inventory_movements (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        item_id INTEGER NOT NULL,
        movement_type TEXT NOT NULL,
        qty_delta REAL NOT NULL,
        qty_before REAL NOT NULL,
        qty_after REAL NOT NULL,
        unit_cost REAL DEFAULT NULL,
        total_cost REAL DEFAULT NULL,
        supplier TEXT DEFAULT '',
        notes TEXT DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
        FOREIGN KEY (item_id) REFERENCES inventory_items(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS print_jobs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        client_name TEXT DEFAULT '',
        status TEXT NOT NULL DEFAULT 'orcamento',
        quantity INTEGER NOT NULL DEFAULT 1,
        print_hours REAL NOT NULL DEFAULT 0,
        print_minutes REAL NOT NULL DEFAULT 0,
        power_watts REAL NOT NULL DEFAULT 350,
        kwh_rate REAL NOT NULL DEFAULT 0.95,
        filament_cost REAL NOT NULL DEFAULT 0,
        energy_cost REAL NOT NULL DEFAULT 0,
        painting_cost REAL NOT NULL DEFAULT 0,
        additional_costs REAL NOT NULL DEFAULT 0,
        total_cost REAL NOT NULL DEFAULT 0,
        profit_margin REAL NOT NULL DEFAULT 100,
        sale_price REAL NOT NULL DEFAULT 0,
        net_profit REAL NOT NULL DEFAULT 0,
        total_weight_g REAL NOT NULL DEFAULT 0,
        filament_deducted INTEGER NOT NULL DEFAULT 0,
        file_name TEXT DEFAULT '',
        notes TEXT DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
      );

      CREATE TABLE IF NOT EXISTS print_job_filaments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        print_job_id INTEGER NOT NULL,
        filament_id INTEGER,
        filament_name TEXT NOT NULL,
        price_per_kg REAL NOT NULL DEFAULT 0,
        weight_grams REAL NOT NULL DEFAULT 0,
        FOREIGN KEY (print_job_id) REFERENCES print_jobs(id) ON DELETE CASCADE,
        FOREIGN KEY (filament_id) REFERENCES filaments(id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS print_job_inventory_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        print_job_id INTEGER NOT NULL,
        inventory_item_id INTEGER,
        item_name TEXT NOT NULL,
        unit TEXT NOT NULL DEFAULT 'un',
        unit_cost REAL NOT NULL DEFAULT 0,
        quantity_used REAL NOT NULL DEFAULT 0,
        FOREIGN KEY (print_job_id) REFERENCES print_jobs(id) ON DELETE CASCADE,
        FOREIGN KEY (inventory_item_id) REFERENCES inventory_items(id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS bambu_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        studio_exe_path TEXT DEFAULT 'C:\Program Files\Bambu Studio\bambu-studio.exe',
        watch_folder TEXT DEFAULT '',
        watch_enabled INTEGER NOT NULL DEFAULT 0,
        printer_name TEXT DEFAULT 'Bambu Lab',
        printer_ip TEXT DEFAULT '',
        printer_serial TEXT DEFAULT '',
        printer_access_code TEXT DEFAULT '',
        auto_connect INTEGER NOT NULL DEFAULT 0,
        auto_deduct_on_finish INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
      );

      CREATE TABLE IF NOT EXISTS ams_slot_links (
        slot_key TEXT PRIMARY KEY,
        filament_id INTEGER,
        updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
        FOREIGN KEY (filament_id) REFERENCES filaments(id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS laser_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        machine_name TEXT DEFAULT 'Gravadora a Laser',
        default_hourly_rate REAL NOT NULL DEFAULT 30,
        default_profit_margin REAL NOT NULL DEFAULT 100,
        notes TEXT DEFAULT '',
        updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
      );

      CREATE TABLE IF NOT EXISTS laser_jobs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        client_name TEXT DEFAULT '',
        material TEXT DEFAULT '',
        status TEXT NOT NULL DEFAULT 'concluido',
        quantity INTEGER NOT NULL DEFAULT 1,
        engraving_hours REAL NOT NULL DEFAULT 0,
        engraving_minutes REAL NOT NULL DEFAULT 0,
        total_time_minutes REAL NOT NULL DEFAULT 0,
        hourly_rate REAL NOT NULL DEFAULT 30,
        engraving_cost REAL NOT NULL DEFAULT 0,
        material_cost REAL NOT NULL DEFAULT 0,
        extra_costs REAL NOT NULL DEFAULT 0,
        total_cost REAL NOT NULL DEFAULT 0,
        profit_margin REAL NOT NULL DEFAULT 100,
        sale_price REAL NOT NULL DEFAULT 0,
        net_profit REAL NOT NULL DEFAULT 0,
        notes TEXT DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
      );
    `)
  }

  _seedDefaults() {
    const energy = this._get('SELECT id FROM energy_settings WHERE id = 1')
    if (!energy) {
      this._run(
        `INSERT INTO energy_settings (id, provider_name, calculation_mode, total_bill_brl, total_kwh_consumed, extra_taxes_brl, calculated_kwh_price, default_printer_watts, notes)
         VALUES (1, ?, 'bill', 285.00, 300, 0, 0.95, 350, 'Valor inicial padrão — atualize com sua conta de luz')`,
        ['Concessionária Local']
      )
    }
    const bambu = this._get('SELECT id FROM bambu_settings WHERE id = 1')
    if (!bambu) {
      this._run(
        `INSERT INTO bambu_settings (id, studio_exe_path, watch_folder, watch_enabled, printer_name)
         VALUES (1, 'C:\\Program Files\\Bambu Studio\\bambu-studio.exe', '', 0, 'Bambu Lab')`
      )
    }
    const laser = this._get('SELECT id FROM laser_settings WHERE id = 1')
    if (!laser) {
      this._run(
        `INSERT INTO laser_settings (id, machine_name, default_hourly_rate, default_profit_margin, notes)
         VALUES (1, 'Gravadora a Laser', 30, 100, 'Custo/hora padrão inicial — ajuste conforme sua máquina')`
      )
    }
  }

  // ==================== ENERGIA (kW/h) ====================
  getEnergySettings() {
    return this._get('SELECT * FROM energy_settings WHERE id = 1')
  }

  listEnergyHistory(limit = 30) {
    return this._all('SELECT * FROM energy_history ORDER BY id DESC LIMIT ?', [limit])
  }

  saveEnergySettings(payload) {
    const mode = payload.calculation_mode === 'manual' ? 'manual' : 'bill'
    const provider = String(payload.provider_name || 'Concessionária Local').trim()
    const totalBill = Math.max(0, Number(payload.total_bill_brl) || 0)
    const totalKwh = Math.max(0, Number(payload.total_kwh_consumed) || 0)
    const extraTaxes = Math.max(0, Number(payload.extra_taxes_brl) || 0)
    const printerWatts = Math.max(1, Number(payload.default_printer_watts) || 350)
    const notes = String(payload.notes || '').trim()

    let kwhPrice = Number(payload.calculated_kwh_price) || 0
    if (mode === 'bill' && totalKwh > 0) {
      kwhPrice = Number(((totalBill + extraTaxes) / totalKwh).toFixed(4))
    } else {
      kwhPrice = Number(Math.max(0.01, kwhPrice).toFixed(4))
    }

    this._run(
      `UPDATE energy_settings
       SET provider_name = ?,
           calculation_mode = ?,
           total_bill_brl = ?,
           total_kwh_consumed = ?,
           extra_taxes_brl = ?,
           calculated_kwh_price = ?,
           default_printer_watts = ?,
           notes = ?,
           updated_at = datetime('now', 'localtime')
       WHERE id = 1`,
      [provider, mode, totalBill, totalKwh, extraTaxes, kwhPrice, printerWatts, notes]
    )

    if (payload.save_history !== false) {
      const refLabel = String(
        payload.reference_label ||
          new Date().toLocaleDateString('pt-BR', { month: '2-digit', year: 'numeric' })
      )
      this._run(
        `INSERT INTO energy_history (reference_label, provider_name, total_bill_brl, total_kwh_consumed, extra_taxes_brl, kwh_price, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [refLabel, provider, totalBill, totalKwh, extraTaxes, kwhPrice, notes]
      )
    }

    this.persist()
    return this.getEnergySettings()
  }

  // ==================== FILAMENTOS ====================
  listFilaments(includeInactive = false) {
    const where = includeInactive ? '' : 'WHERE active = 1'
    return this._all(
      `SELECT * FROM filaments ${where} ORDER BY active DESC, remaining_weight_g ASC, name ASC`
    )
  }

  createFilament(data) {
    const initialG = Math.max(1, Number(data.initial_weight_g) || 1000)
    const remainingG =
      data.remaining_weight_g !== undefined && data.remaining_weight_g !== ''
        ? Math.max(0, Number(data.remaining_weight_g))
        : initialG

    const id = this._run(
      `INSERT INTO filaments (name, brand, material, color_name, color_hex, diameter_mm, price_per_kg, initial_weight_g, remaining_weight_g, min_alert_g, supplier, location, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        String(data.name || 'Filamento Sem Nome').trim(),
        String(data.brand || '').trim(),
        String(data.material || 'PLA').trim(),
        String(data.color_name || 'Preto').trim(),
        String(data.color_hex || '#7C3AED').trim(),
        Number(data.diameter_mm) || 1.75,
        Math.max(0, Number(data.price_per_kg) || 0),
        initialG,
        remainingG,
        Math.max(0, Number(data.min_alert_g) || 150),
        String(data.supplier || '').trim(),
        String(data.location || '').trim(),
        String(data.notes || '').trim()
      ]
    )

    this._run(
      `INSERT INTO filament_movements (filament_id, movement_type, grams_delta, weight_before_g, weight_after_g, notes)
       VALUES (?, 'entrada', ?, 0, ?, 'Cadastro inicial da bobina')`,
      [id, remainingG, remainingG]
    )

    this.persist()
    return this._get('SELECT * FROM filaments WHERE id = ?', [id])
  }

  updateFilament(id, data) {
    const current = this._get('SELECT * FROM filaments WHERE id = ?', [Number(id)])
    if (!current) throw new Error('Filamento não encontrado')

    const nextRemaining =
      data.remaining_weight_g !== undefined
        ? Math.max(0, Number(data.remaining_weight_g))
        : current.remaining_weight_g

    this._run(
      `UPDATE filaments
       SET name = ?, brand = ?, material = ?, color_name = ?, color_hex = ?, diameter_mm = ?,
           price_per_kg = ?, initial_weight_g = ?, remaining_weight_g = ?, min_alert_g = ?,
           supplier = ?, location = ?, notes = ?, active = ?, updated_at = datetime('now', 'localtime')
       WHERE id = ?`,
      [
        String(data.name ?? current.name).trim(),
        String(data.brand ?? current.brand).trim(),
        String(data.material ?? current.material).trim(),
        String(data.color_name ?? current.color_name).trim(),
        String(data.color_hex ?? current.color_hex).trim(),
        Number(data.diameter_mm ?? current.diameter_mm) || 1.75,
        Math.max(0, Number(data.price_per_kg ?? current.price_per_kg) || 0),
        Math.max(1, Number(data.initial_weight_g ?? current.initial_weight_g) || 1000),
        nextRemaining,
        Math.max(0, Number(data.min_alert_g ?? current.min_alert_g) || 0),
        String(data.supplier ?? current.supplier).trim(),
        String(data.location ?? current.location).trim(),
        String(data.notes ?? current.notes).trim(),
        data.active !== undefined ? (data.active ? 1 : 0) : current.active,
        Number(id)
      ]
    )

    if (Math.abs(nextRemaining - current.remaining_weight_g) > 0.001) {
      const delta = Number((nextRemaining - current.remaining_weight_g).toFixed(2))
      this._run(
        `INSERT INTO filament_movements (filament_id, movement_type, grams_delta, weight_before_g, weight_after_g, notes)
         VALUES (?, 'ajuste', ?, ?, ?, 'Edição manual do saldo')`,
        [Number(id), delta, current.remaining_weight_g, nextRemaining]
      )
    }

    this.persist()
    return this._get('SELECT * FROM filaments WHERE id = ?', [Number(id)])
  }

  adjustFilamentWeight(id, gramsDelta, movementType = 'ajuste', notes = '', printJobId = null) {
    const current = this._get('SELECT * FROM filaments WHERE id = ?', [Number(id)])
    if (!current) throw new Error('Filamento não encontrado')

    const delta = Number(gramsDelta) || 0
    const before = Number(current.remaining_weight_g) || 0
    const after = Math.max(0, Number((before + delta).toFixed(2)))
    const appliedDelta = Number((after - before).toFixed(2))

    this._run(
      `UPDATE filaments SET remaining_weight_g = ?, updated_at = datetime('now', 'localtime') WHERE id = ?`,
      [after, Number(id)]
    )

    this._run(
      `INSERT INTO filament_movements (filament_id, movement_type, grams_delta, weight_before_g, weight_after_g, print_job_id, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        Number(id),
        movementType,
        appliedDelta,
        before,
        after,
        printJobId ? Number(printJobId) : null,
        String(notes || '')
      ]
    )

    this.persist()
    return this._get('SELECT * FROM filaments WHERE id = ?', [Number(id)])
  }

  deleteFilament(id) {
    this._run('DELETE FROM filaments WHERE id = ?', [Number(id)])
    this.persist()
    return { deleted: true }
  }

  listFilamentMovements(filamentId = null, limit = 50) {
    if (filamentId) {
      return this._all(
        `SELECT m.*, f.name AS filament_name, f.material, f.color_hex
         FROM filament_movements m
         JOIN filaments f ON f.id = m.filament_id
         WHERE m.filament_id = ?
         ORDER BY m.id DESC LIMIT ?`,
        [Number(filamentId), limit]
      )
    }
    return this._all(
      `SELECT m.*, f.name AS filament_name, f.material, f.color_hex
       FROM filament_movements m
       JOIN filaments f ON f.id = m.filament_id
       ORDER BY m.id DESC LIMIT ?`,
      [limit]
    )
  }

  // ==================== ESTOQUE GERAL (OUTROS INSUMOS) ====================
  _ensureInventoryMovementColumns() {
    const cols = this._all('PRAGMA table_info(inventory_movements)').map((c) => c.name)
    if (!cols.includes('unit_cost')) {
      this._run('ALTER TABLE inventory_movements ADD COLUMN unit_cost REAL DEFAULT NULL')
    }
    if (!cols.includes('total_cost')) {
      this._run('ALTER TABLE inventory_movements ADD COLUMN total_cost REAL DEFAULT NULL')
    }
    if (!cols.includes('supplier')) {
      this._run("ALTER TABLE inventory_movements ADD COLUMN supplier TEXT DEFAULT ''")
    }
    const jobCols = this._all('PRAGMA table_info(print_jobs)').map((c) => c.name)
    if (!jobCols.includes('supplies_cost')) {
      this._run('ALTER TABLE print_jobs ADD COLUMN supplies_cost REAL NOT NULL DEFAULT 0')
    }
  }

  listInventoryItems() {
    return this._all('SELECT * FROM inventory_items ORDER BY category ASC, name ASC')
  }

  createInventoryItem(data) {
    const qty = Math.max(0, Number(data.quantity) || 0)
    const id = this._run(
      `INSERT INTO inventory_items (name, category, sku, unit, quantity, min_quantity, unit_cost, supplier, location, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        String(data.name || 'Item Sem Nome').trim(),
        String(data.category || 'Outros').trim(),
        String(data.sku || '').trim(),
        String(data.unit || 'un').trim(),
        qty,
        Math.max(0, Number(data.min_quantity) || 1),
        Math.max(0, Number(data.unit_cost) || 0),
        String(data.supplier || '').trim(),
        String(data.location || '').trim(),
        String(data.notes || '').trim()
      ]
    )

    if (qty > 0) {
      const initUnitCost = Math.max(0, Number(data.unit_cost) || 0)
      const initTotalCost = Number((qty * initUnitCost).toFixed(2))
      this._run(
        `INSERT INTO inventory_movements (item_id, movement_type, qty_delta, qty_before, qty_after, unit_cost, total_cost, supplier, notes)
         VALUES (?, 'compra', ?, 0, ?, ?, ?, ?, 'Saldo inicial')`,
        [id, qty, qty, initUnitCost, initTotalCost, String(data.supplier || '').trim()]
      )
    }

    this.persist()
    return this._get('SELECT * FROM inventory_items WHERE id = ?', [id])
  }

  updateInventoryItem(id, data) {
    const current = this._get('SELECT * FROM inventory_items WHERE id = ?', [Number(id)])
    if (!current) throw new Error('Item não encontrado')

    const nextQty = data.quantity !== undefined ? Math.max(0, Number(data.quantity)) : current.quantity

    this._run(
      `UPDATE inventory_items
       SET name = ?, category = ?, sku = ?, unit = ?, quantity = ?, min_quantity = ?,
           unit_cost = ?, supplier = ?, location = ?, notes = ?, updated_at = datetime('now', 'localtime')
       WHERE id = ?`,
      [
        String(data.name ?? current.name).trim(),
        String(data.category ?? current.category).trim(),
        String(data.sku ?? current.sku).trim(),
        String(data.unit ?? current.unit).trim(),
        nextQty,
        Math.max(0, Number(data.min_quantity ?? current.min_quantity) || 0),
        Math.max(0, Number(data.unit_cost ?? current.unit_cost) || 0),
        String(data.supplier ?? current.supplier).trim(),
        String(data.location ?? current.location).trim(),
        String(data.notes ?? current.notes).trim(),
        Number(id)
      ]
    )

    if (Math.abs(nextQty - current.quantity) > 0.001) {
      const delta = Number((nextQty - current.quantity).toFixed(2))
      this._run(
        `INSERT INTO inventory_movements (item_id, movement_type, qty_delta, qty_before, qty_after, notes)
         VALUES (?, 'ajuste', ?, ?, ?, 'Edição manual')`,
        [Number(id), delta, current.quantity, nextQty]
      )
    }

    this.persist()
    return this._get('SELECT * FROM inventory_items WHERE id = ?', [Number(id)])
  }

  adjustInventoryQuantity(id, qtyDelta, movementType = 'ajuste', notes = '') {
    const current = this._get('SELECT * FROM inventory_items WHERE id = ?', [Number(id)])
    if (!current) throw new Error('Item não encontrado')

    const before = Number(current.quantity) || 0
    const after = Math.max(0, Number((before + (Number(qtyDelta) || 0)).toFixed(2)))
    const appliedDelta = Number((after - before).toFixed(2))

    this._run(
      `UPDATE inventory_items SET quantity = ?, updated_at = datetime('now', 'localtime') WHERE id = ?`,
      [after, Number(id)]
    )

    this._run(
      `INSERT INTO inventory_movements (item_id, movement_type, qty_delta, qty_before, qty_after, notes)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [Number(id), movementType, appliedDelta, before, after, String(notes || '')]
    )

    this.persist()
    return this._get('SELECT * FROM inventory_items WHERE id = ?', [Number(id)])
  }

  restockInventoryItem(id, data = {}) {
    const current = this._get('SELECT * FROM inventory_items WHERE id = ?', [Number(id)])
    if (!current) throw new Error('Item não encontrado')

    const addQty = Math.max(0, Number(data.quantity) || 0)
    if (addQty <= 0) throw new Error('Informe uma quantidade maior que zero para reposição')

    let entryUnitCost = Number(data.unit_cost)
    let entryTotalCost = Number(data.total_cost)

    if (data.price_mode === 'total' && Number.isFinite(entryTotalCost) && entryTotalCost >= 0) {
      entryTotalCost = Number(entryTotalCost.toFixed(2))
      entryUnitCost = Number((entryTotalCost / addQty).toFixed(4))
    } else if (Number.isFinite(entryUnitCost) && entryUnitCost >= 0) {
      entryUnitCost = Number(entryUnitCost.toFixed(4))
      entryTotalCost = Number((addQty * entryUnitCost).toFixed(2))
    } else if (Number.isFinite(entryTotalCost) && entryTotalCost >= 0) {
      entryTotalCost = Number(entryTotalCost.toFixed(2))
      entryUnitCost = Number((entryTotalCost / addQty).toFixed(4))
    } else {
      entryUnitCost = Math.max(0, Number(current.unit_cost) || 0)
      entryTotalCost = Number((addQty * entryUnitCost).toFixed(2))
    }

    const oldQty = Math.max(0, Number(current.quantity) || 0)
    const oldUnitCost = Math.max(0, Number(current.unit_cost) || 0)
    const newQty = Number((oldQty + addQty).toFixed(4))
    const newWeightedUnitCost =
      newQty > 0
        ? Number((((oldQty * oldUnitCost) + entryTotalCost) / newQty).toFixed(4))
        : entryUnitCost

    const nextSupplier =
      data.supplier && String(data.supplier).trim()
        ? String(data.supplier).trim()
        : String(current.supplier || '')

    this._run(
      `UPDATE inventory_items
       SET quantity = ?, unit_cost = ?, supplier = ?, updated_at = datetime('now', 'localtime')
       WHERE id = ?`,
      [newQty, newWeightedUnitCost, nextSupplier, Number(id)]
    )

    this._run(
      `INSERT INTO inventory_movements (item_id, movement_type, qty_delta, qty_before, qty_after, unit_cost, total_cost, supplier, notes)
       VALUES (?, 'compra', ?, ?, ?, ?, ?, ?, ?)`,
      [
        Number(id),
        addQty,
        oldQty,
        newQty,
        entryUnitCost,
        entryTotalCost,
        String(data.supplier || '').trim(),
        String(data.notes || 'Reposição de estoque').trim()
      ]
    )

    this.persist()
    return this._get('SELECT * FROM inventory_items WHERE id = ?', [Number(id)])
  }

  listInventoryMovements(itemId = null, limit = 150) {
    if (itemId) {
      return this._all(
        `SELECT m.*, i.name AS item_name, i.unit
         FROM inventory_movements m
         LEFT JOIN inventory_items i ON i.id = m.item_id
         WHERE m.item_id = ?
         ORDER BY m.id DESC LIMIT ?`,
        [Number(itemId), Number(limit) || 100]
      )
    }
    return this._all(
      `SELECT m.*, i.name AS item_name, i.unit
       FROM inventory_movements m
       LEFT JOIN inventory_items i ON i.id = m.item_id
       ORDER BY m.id DESC LIMIT ?`,
      [Number(limit) || 150]
    )
  }

  deleteInventoryItem(id) {
    this._run('DELETE FROM inventory_items WHERE id = ?', [Number(id)])
    this.persist()
    return { deleted: true }
  }

  // ==================== IMPRESSÕES 3D & ORÇAMENTOS ====================
  listPrintJobs() {
    const jobs = this._all('SELECT * FROM print_jobs ORDER BY id DESC')
    return jobs.map((job) => ({
      ...job,
      filaments: this._all('SELECT * FROM print_job_filaments WHERE print_job_id = ?', [job.id]),
      inventory_items: this._all('SELECT * FROM print_job_inventory_items WHERE print_job_id = ?', [job.id])
    }))
  }

  createPrintJob(data) {
    const quantity = Math.max(1, Number(data.quantity) || 1)
    const filaments = Array.isArray(data.filaments) ? data.filaments : []
    const inventoryItems = Array.isArray(data.inventory_items) ? data.inventory_items : []
    const totalWeightG =
      filaments.reduce((acc, f) => acc + (Number(f.weight_grams) || 0), 0) * quantity

    const id = this._run(
      `INSERT INTO print_jobs (
        title, client_name, status, quantity, print_hours, print_minutes, power_watts, kwh_rate,
        filament_cost, energy_cost, supplies_cost, painting_cost, additional_costs, total_cost, profit_margin,
        sale_price, net_profit, total_weight_g, filament_deducted, file_name, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      [
        String(data.title || 'Impressão 3D').trim(),
        String(data.client_name || '').trim(),
        String(data.status || 'orcamento').trim(),
        quantity,
        Number(data.print_hours) || 0,
        Number(data.print_minutes) || 0,
        Number(data.power_watts) || 350,
        Number(data.kwh_rate) || 0.95,
        Number(data.filament_cost) || 0,
        Number(data.energy_cost) || 0,
        Number(data.supplies_cost) || 0,
        Number(data.painting_cost) || 0,
        Number(data.additional_costs) || 0,
        Number(data.total_cost) || 0,
        Number(data.profit_margin) || 100,
        Number(data.sale_price) || 0,
        Number(data.net_profit) || 0,
        Number(totalWeightG.toFixed(2)),
        String(data.file_name || '').trim(),
        String(data.notes || '').trim()
      ]
    )

    for (const f of filaments) {
      this._run(
        `INSERT INTO print_job_filaments (print_job_id, filament_id, filament_name, price_per_kg, weight_grams)
         VALUES (?, ?, ?, ?, ?)`,
        [
          id,
          f.filament_id ? Number(f.filament_id) : null,
          String(f.filament_name || f.name || 'Filamento'),
          Number(f.price_per_kg) || 0,
          Number(f.weight_grams) || 0
        ]
      )
    }

    for (const inv of inventoryItems) {
      const usedQty = Math.max(0, Number(inv.quantity_used) || 0)
      if (usedQty <= 0) continue
      this._run(
        `INSERT INTO print_job_inventory_items (print_job_id, inventory_item_id, item_name, unit, unit_cost, quantity_used)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          id,
          inv.inventory_item_id ? Number(inv.inventory_item_id) : null,
          String(inv.item_name || inv.name || 'Insumo'),
          String(inv.unit || 'un'),
          Number(inv.unit_cost) || 0,
          usedQty
        ]
      )
    }

    if (data.deduct_filaments) {
      this.deductPrintJobFilaments(id)
    } else {
      this.persist()
    }

    const created = this._get('SELECT * FROM print_jobs WHERE id = ?', [id])
    created.filaments = this._all('SELECT * FROM print_job_filaments WHERE print_job_id = ?', [id])
    created.inventory_items = this._all('SELECT * FROM print_job_inventory_items WHERE print_job_id = ?', [id])
    return created
  }

  updatePrintJob(id, data) {
    const jobId = Number(id)
    const existing = this._get('SELECT * FROM print_jobs WHERE id = ?', [jobId])
    if (!existing) return null

    const quantity = Math.max(1, Number(data.quantity ?? existing.quantity) || 1)
    const hasFilaments = Array.isArray(data.filaments)
    const filaments = hasFilaments
      ? data.filaments
      : this._all('SELECT * FROM print_job_filaments WHERE print_job_id = ?', [jobId])
    const hasInventoryItems = Array.isArray(data.inventory_items)
    const inventoryItems = hasInventoryItems
      ? data.inventory_items
      : this._all('SELECT * FROM print_job_inventory_items WHERE print_job_id = ?', [jobId])

    const computedWeightG =
      filaments.reduce((acc, f) => acc + (Number(f.weight_grams) || 0), 0) * quantity
    const totalWeightG =
      data.total_weight_g !== undefined && !hasFilaments
        ? Number(data.total_weight_g) || 0
        : Number(computedWeightG.toFixed(2))

    this._run(
      `UPDATE print_jobs SET
        title = ?,
        client_name = ?,
        status = ?,
        quantity = ?,
        print_hours = ?,
        print_minutes = ?,
        power_watts = ?,
        kwh_rate = ?,
        filament_cost = ?,
        energy_cost = ?,
        supplies_cost = ?,
        painting_cost = ?,
        additional_costs = ?,
        total_cost = ?,
        profit_margin = ?,
        sale_price = ?,
        net_profit = ?,
        total_weight_g = ?,
        file_name = ?,
        notes = ?,
        updated_at = datetime('now', 'localtime')
       WHERE id = ?`,
      [
        String(data.title ?? existing.title ?? 'Impressão 3D').trim() || 'Impressão 3D',
        String(data.client_name ?? existing.client_name ?? '').trim(),
        String(data.status ?? existing.status ?? 'orcamento').trim(),
        quantity,
        Number(data.print_hours ?? existing.print_hours) || 0,
        Number(data.print_minutes ?? existing.print_minutes) || 0,
        Number(data.power_watts ?? existing.power_watts) || 350,
        Number(data.kwh_rate ?? existing.kwh_rate) || 0.95,
        Number(data.filament_cost ?? existing.filament_cost) || 0,
        Number(data.energy_cost ?? existing.energy_cost) || 0,
        Number(data.supplies_cost ?? existing.supplies_cost) || 0,
        Number(data.painting_cost ?? existing.painting_cost) || 0,
        Number(data.additional_costs ?? existing.additional_costs) || 0,
        Number(data.total_cost ?? existing.total_cost) || 0,
        Number(data.profit_margin ?? existing.profit_margin) || 0,
        Number(data.sale_price ?? existing.sale_price) || 0,
        Number(data.net_profit ?? existing.net_profit) || 0,
        totalWeightG,
        String(data.file_name ?? existing.file_name ?? '').trim(),
        String(data.notes ?? existing.notes ?? '').trim(),
        jobId
      ]
    )

    if (hasFilaments) {
      this._run('DELETE FROM print_job_filaments WHERE print_job_id = ?', [jobId])
      for (const f of filaments) {
        const w = Math.max(0, Number(f.weight_grams) || 0)
        if (!f.filament_name && !f.name && w <= 0) continue
        this._run(
          `INSERT INTO print_job_filaments (print_job_id, filament_id, filament_name, price_per_kg, weight_grams)
           VALUES (?, ?, ?, ?, ?)`,
          [
            jobId,
            f.filament_id ? Number(f.filament_id) : null,
            String(f.filament_name || f.name || 'Filamento').trim(),
            Number(f.price_per_kg) || 0,
            w
          ]
        )
      }
    }

    if (hasInventoryItems) {
      this._run('DELETE FROM print_job_inventory_items WHERE print_job_id = ?', [jobId])
      for (const inv of inventoryItems) {
        const usedQty = Math.max(0, Number(inv.quantity_used) || 0)
        if (usedQty <= 0) continue
        this._run(
          `INSERT INTO print_job_inventory_items (print_job_id, inventory_item_id, item_name, unit, unit_cost, quantity_used)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            jobId,
            inv.inventory_item_id ? Number(inv.inventory_item_id) : null,
            String(inv.item_name || inv.name || 'Insumo').trim(),
            String(inv.unit || 'un').trim(),
            Number(inv.unit_cost) || 0,
            usedQty
          ]
        )
      }
    }

    this.persist()
    const updated = this._get('SELECT * FROM print_jobs WHERE id = ?', [jobId])
    if (updated) {
      updated.filaments = this._all('SELECT * FROM print_job_filaments WHERE print_job_id = ?', [jobId])
      updated.inventory_items = this._all(
        'SELECT * FROM print_job_inventory_items WHERE print_job_id = ?',
        [jobId]
      )
    }
    return updated
  }

    updatePrintJobStatus(id, status) {
    this._run(
      `UPDATE print_jobs SET status = ?, updated_at = datetime('now', 'localtime') WHERE id = ?`,
      [String(status || 'orcamento'), Number(id)]
    )
    this.persist()
    const job = this._get('SELECT * FROM print_jobs WHERE id = ?', [Number(id)])
    if (job) {
      job.filaments = this._all('SELECT * FROM print_job_filaments WHERE print_job_id = ?', [job.id])
    }
    return job
  }

  deductPrintJobFilaments(id) {
    const job = this._get('SELECT * FROM print_jobs WHERE id = ?', [Number(id)])
    if (!job) throw new Error('Impressão não encontrada')
    if (job.filament_deducted) {
      return {
        ...job,
        filaments: this._all('SELECT * FROM print_job_filaments WHERE print_job_id = ?', [job.id])
      }
    }

    const items = this._all('SELECT * FROM print_job_filaments WHERE print_job_id = ?', [job.id])
    const qty = Math.max(1, Number(job.quantity) || 1)
    for (const item of items) {
      if (item.filament_id && item.weight_grams > 0) {
        const totalGrams = Number((item.weight_grams * qty).toFixed(2))
        this.adjustFilamentWeight(
          item.filament_id,
          -totalGrams,
          'uso_impressao',
          `Baixa da impressão #${job.id}: ${job.title}`,
          job.id
        )
      }
    }

    const invItems = this._all('SELECT * FROM print_job_inventory_items WHERE print_job_id = ?', [job.id])
    for (const inv of invItems) {
      if (inv.inventory_item_id && inv.quantity_used > 0) {
        const totalUsed = Number((inv.quantity_used * qty).toFixed(4))
        this.adjustInventoryQuantity(
          inv.inventory_item_id,
          -totalUsed,
          'uso_impressao',
          `Baixa da impressão #${job.id}: ${job.title}`
        )
      }
    }

    this._run(
      `UPDATE print_jobs SET filament_deducted = 1, updated_at = datetime('now', 'localtime') WHERE id = ?`,
      [job.id]
    )
    this.persist()
    const updated = this._get('SELECT * FROM print_jobs WHERE id = ?', [job.id])
    updated.filaments = items
    updated.inventory_items = invItems
    return updated
  }

  restorePrintJobFilaments(id) {
    const job = this._get('SELECT * FROM print_jobs WHERE id = ?', [Number(id)])
    if (!job) throw new Error('Impressão não encontrada')
    if (!job.filament_deducted) {
      return {
        ...job,
        filaments: this._all('SELECT * FROM print_job_filaments WHERE print_job_id = ?', [job.id])
      }
    }

    const items = this._all('SELECT * FROM print_job_filaments WHERE print_job_id = ?', [job.id])
    const qty = Math.max(1, Number(job.quantity) || 1)
    for (const item of items) {
      if (item.filament_id && item.weight_grams > 0) {
        const totalGrams = Number((item.weight_grams * qty).toFixed(2))
        this.adjustFilamentWeight(
          item.filament_id,
          totalGrams,
          'entrada',
          `Estorno da impressão #${job.id}: ${job.title}`,
          job.id
        )
      }
    }

    const invItems = this._all('SELECT * FROM print_job_inventory_items WHERE print_job_id = ?', [job.id])
    for (const inv of invItems) {
      if (inv.inventory_item_id && inv.quantity_used > 0) {
        const totalUsed = Number((inv.quantity_used * qty).toFixed(4))
        this.adjustInventoryQuantity(
          inv.inventory_item_id,
          totalUsed,
          'entrada',
          `Estorno da impressão #${job.id}: ${job.title}`
        )
      }
    }

    this._run(
      `UPDATE print_jobs SET filament_deducted = 0, updated_at = datetime('now', 'localtime') WHERE id = ?`,
      [job.id]
    )
    this.persist()
    const updated = this._get('SELECT * FROM print_jobs WHERE id = ?', [job.id])
    updated.filaments = items
    updated.inventory_items = invItems
    return updated
  }

  deletePrintJob(id) {
    this._run('DELETE FROM print_jobs WHERE id = ?', [Number(id)])
    this.persist()
    return { deleted: true }
  }

  // ==================== BAMBU STUDIO & IMPRESSORA LAN ====================
  getBambuSettings() {
    return this._get('SELECT * FROM bambu_settings WHERE id = 1')
  }

  saveBambuSettings(payload) {
    const current = this.getBambuSettings() || {}
    this._run(
      `UPDATE bambu_settings
       SET studio_exe_path = ?, watch_folder = ?, watch_enabled = ?,
           printer_name = ?, printer_ip = ?, printer_serial = ?, printer_access_code = ?,
           auto_connect = ?, auto_deduct_on_finish = ?, updated_at = datetime('now', 'localtime')
       WHERE id = 1`,
      [
        String(payload.studio_exe_path ?? current.studio_exe_path ?? '').trim(),
        String(payload.watch_folder ?? current.watch_folder ?? '').trim(),
        payload.watch_enabled ? 1 : 0,
        String(payload.printer_name ?? current.printer_name ?? 'Bambu Lab').trim(),
        String(payload.printer_ip ?? current.printer_ip ?? '').trim(),
        String(payload.printer_serial ?? current.printer_serial ?? '').trim(),
        String(payload.printer_access_code ?? current.printer_access_code ?? '').trim(),
        payload.auto_connect ? 1 : 0,
        payload.auto_deduct_on_finish !== undefined ? (payload.auto_deduct_on_finish ? 1 : 0) : 1
      ]
    )
    this.persist()
    return this.getBambuSettings()
  }

  listAmsSlotLinks() {
    return this._all(
      `SELECT a.slot_key, a.filament_id, f.name AS filament_name, f.material, f.remaining_weight_g, f.color_hex
       FROM ams_slot_links a
       LEFT JOIN filaments f ON f.id = a.filament_id`
    )
  }

  setAmsSlotLink(slotKey, filamentId) {
    const parsedId = Number(filamentId)
    if (!filamentId || !Number.isFinite(parsedId) || parsedId <= 0) {
      this._run('DELETE FROM ams_slot_links WHERE slot_key = ?', [String(slotKey)])
    } else {
      this._run(
        `INSERT INTO ams_slot_links (slot_key, filament_id, updated_at)
         VALUES (?, ?, datetime('now', 'localtime'))
         ON CONFLICT(slot_key) DO UPDATE SET filament_id = excluded.filament_id, updated_at = excluded.updated_at`,
        [String(slotKey), parsedId]
      )
    }
    this.persist()
    return this.listAmsSlotLinks()
  }

  // ==================== GRAVAÇÃO A LASER ====================
  getLaserSettings() {
    return this._get('SELECT * FROM laser_settings WHERE id = 1')
  }

  saveLaserSettings(payload = {}) {
    const current = this.getLaserSettings() || {}
    const machineName = String(payload.machine_name ?? current.machine_name ?? 'Gravadora a Laser').trim() || 'Gravadora a Laser'
    const hourlyRate = Math.max(0, Number(payload.default_hourly_rate ?? current.default_hourly_rate ?? 30) || 0)
    const profitMargin = Math.max(0, Number(payload.default_profit_margin ?? current.default_profit_margin ?? 100) || 0)
    const notes = String(payload.notes ?? current.notes ?? '').trim()

    this._run(
      `UPDATE laser_settings
       SET machine_name = ?,
           default_hourly_rate = ?,
           default_profit_margin = ?,
           notes = ?,
           updated_at = datetime('now', 'localtime')
       WHERE id = 1`,
      [machineName, Number(hourlyRate.toFixed(2)), Number(profitMargin.toFixed(2)), notes]
    )
    this.persist()
    return this.getLaserSettings()
  }

  _normalizeLaserPayload(data = {}, fallback = {}) {
    const qty = Math.max(1, Math.round(Number(data.quantity ?? fallback.quantity ?? 1) || 1))
    const hours = Math.max(0, Number(data.engraving_hours ?? fallback.engraving_hours ?? 0) || 0)
    const minutes = Math.max(0, Number(data.engraving_minutes ?? fallback.engraving_minutes ?? 0) || 0)
    const totalTimeMinutes =
      data.total_time_minutes !== undefined && data.total_time_minutes !== null && data.total_time_minutes !== ''
        ? Math.max(0, Number(data.total_time_minutes) || 0)
        : Number((hours * 60 + minutes).toFixed(2))
    const hourlyRate = Math.max(0, Number(data.hourly_rate ?? fallback.hourly_rate ?? 30) || 0)
    const materialCost = Math.max(0, Number(data.material_cost ?? fallback.material_cost ?? 0) || 0)
    const extraCosts = Math.max(0, Number(data.extra_costs ?? fallback.extra_costs ?? 0) || 0)
    const profitMargin = Math.max(0, Number(data.profit_margin ?? fallback.profit_margin ?? 100) || 0)

    const unitEngravingCost = (totalTimeMinutes / 60) * hourlyRate
    const engravingCost = Number((unitEngravingCost * qty).toFixed(2))
    const totalCost = Number(((unitEngravingCost + materialCost + extraCosts) * qty).toFixed(2))
    const suggestedSalePrice = Number((totalCost * (1 + profitMargin / 100)).toFixed(2))
    const hasCustomSale =
      data.sale_price !== undefined && data.sale_price !== null && data.sale_price !== ''
    const salePrice = hasCustomSale
      ? Number(Math.max(0, Number(data.sale_price) || 0).toFixed(2))
      : suggestedSalePrice
    const netProfit = Number((salePrice - totalCost).toFixed(2))

    return {
      title: String(data.title ?? fallback.title ?? 'Gravação a Laser').trim() || 'Gravação a Laser',
      client_name: String(data.client_name ?? fallback.client_name ?? '').trim(),
      material: String(data.material ?? fallback.material ?? '').trim(),
      status: String(data.status ?? fallback.status ?? 'concluido').trim() || 'concluido',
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
      notes: String(data.notes ?? fallback.notes ?? '').trim()
    }
  }

  listLaserJobs() {
    return this._all('SELECT * FROM laser_jobs ORDER BY id DESC')
  }

  createLaserJob(data = {}) {
    const n = this._normalizeLaserPayload(data)
    const id = this._run(
      `INSERT INTO laser_jobs (
        title, client_name, material, status, quantity,
        engraving_hours, engraving_minutes, total_time_minutes,
        hourly_rate, engraving_cost, material_cost, extra_costs,
        total_cost, profit_margin, sale_price, net_profit, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        n.title,
        n.client_name,
        n.material,
        n.status,
        n.quantity,
        n.engraving_hours,
        n.engraving_minutes,
        n.total_time_minutes,
        n.hourly_rate,
        n.engraving_cost,
        n.material_cost,
        n.extra_costs,
        n.total_cost,
        n.profit_margin,
        n.sale_price,
        n.net_profit,
        n.notes
      ]
    )
    this.persist()
    return this._get('SELECT * FROM laser_jobs WHERE id = ?', [id])
  }

  updateLaserJob(id, data = {}) {
    const existing = this._get('SELECT * FROM laser_jobs WHERE id = ?', [Number(id)])
    if (!existing) throw new Error('Gravação a laser não encontrada.')
    const n = this._normalizeLaserPayload(data, existing)
    this._run(
      `UPDATE laser_jobs
       SET title = ?, client_name = ?, material = ?, status = ?, quantity = ?,
           engraving_hours = ?, engraving_minutes = ?, total_time_minutes = ?,
           hourly_rate = ?, engraving_cost = ?, material_cost = ?, extra_costs = ?,
           total_cost = ?, profit_margin = ?, sale_price = ?, net_profit = ?, notes = ?,
           updated_at = datetime('now', 'localtime')
       WHERE id = ?`,
      [
        n.title,
        n.client_name,
        n.material,
        n.status,
        n.quantity,
        n.engraving_hours,
        n.engraving_minutes,
        n.total_time_minutes,
        n.hourly_rate,
        n.engraving_cost,
        n.material_cost,
        n.extra_costs,
        n.total_cost,
        n.profit_margin,
        n.sale_price,
        n.net_profit,
        n.notes,
        Number(id)
      ]
    )
    this.persist()
    return this._get('SELECT * FROM laser_jobs WHERE id = ?', [Number(id)])
  }

  updateLaserJobStatus(id, status) {
    this._run(
      `UPDATE laser_jobs SET status = ?, updated_at = datetime('now', 'localtime') WHERE id = ?`,
      [String(status || 'concluido'), Number(id)]
    )
    this.persist()
    return this._get('SELECT * FROM laser_jobs WHERE id = ?', [Number(id)])
  }

  deleteLaserJob(id) {
    this._run('DELETE FROM laser_jobs WHERE id = ?', [Number(id)])
    this.persist()
    return { deleted: true }
  }

  // ==================== DASHBOARD ====================
  getDashboardSummary() {
    const energy = this.getEnergySettings()
    const filaments = this.listFilaments(false)
    const items = this.listInventoryItems()
    const jobs = this.listPrintJobs()
    const laserJobs = this.listLaserJobs()

    const totalFilamentGrams = filaments.reduce(
      (acc, f) => acc + (Number(f.remaining_weight_g) || 0),
      0
    )
    const totalFilamentValue = filaments.reduce(
      (acc, f) => acc + ((Number(f.remaining_weight_g) || 0) / 1000) * (Number(f.price_per_kg) || 0),
      0
    )
    const lowFilaments = filaments.filter(
      (f) => Number(f.remaining_weight_g) <= Number(f.min_alert_g)
    )
    const lowItems = items.filter((i) => Number(i.quantity) <= Number(i.min_quantity))
    const totalInventoryValue = items.reduce(
      (acc, i) => acc + (Number(i.quantity) || 0) * (Number(i.unit_cost) || 0),
      0
    )

    const completedJobs = jobs.filter((j) => j.status === 'concluido')
    const activeJobs = jobs.filter((j) => j.status === 'fila' || j.status === 'imprimindo')
    const printRevenue = completedJobs.reduce((acc, j) => acc + (Number(j.sale_price) || 0), 0)
    const printProfit = completedJobs.reduce((acc, j) => acc + (Number(j.net_profit) || 0), 0)

    const completedLaserJobs = laserJobs.filter((j) => j.status === 'concluido')
    const laserRevenue = completedLaserJobs.reduce((acc, j) => acc + (Number(j.sale_price) || 0), 0)
    const laserProfit = completedLaserJobs.reduce((acc, j) => acc + (Number(j.net_profit) || 0), 0)

    const totalRevenue = printRevenue + laserRevenue
    const totalProfit = printProfit + laserProfit

    return {
      dbPath: this.dbPath,
      energy,
      stats: {
        filamentCount: filaments.length,
        totalFilamentGrams: Number(totalFilamentGrams.toFixed(1)),
        totalFilamentValue: Number(totalFilamentValue.toFixed(2)),
        lowFilamentCount: lowFilaments.length,
        inventoryItemCount: items.length,
        lowInventoryCount: lowItems.length,
        totalInventoryValue: Number(totalInventoryValue.toFixed(2)),
        totalJobs: jobs.length,
        activeJobsCount: activeJobs.length,
        completedJobsCount: completedJobs.length,
        printRevenue: Number(printRevenue.toFixed(2)),
        printProfit: Number(printProfit.toFixed(2)),
        totalLaserJobs: laserJobs.length,
        completedLaserCount: completedLaserJobs.length,
        laserRevenue: Number(laserRevenue.toFixed(2)),
        laserProfit: Number(laserProfit.toFixed(2)),
        totalRevenue: Number(totalRevenue.toFixed(2)),
        totalProfit: Number(totalProfit.toFixed(2))
      },
      lowFilaments,
      lowItems,
      recentJobs: jobs.slice(0, 6),
      recentLaserJobs: laserJobs.slice(0, 6)
    }
  }
}

module.exports = { TentakDatabase }
