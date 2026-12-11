import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { TentakDatabase } = require('../electron/database.cjs')

test('SQLite persistência: kW/h, filamentos em gramas, estoque geral e baixa de impressão 3D', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tentak-3d-db-'))
  const dbFile = path.join(tmpDir, 'test.sqlite')

  try {
    const db = new TentakDatabase(dbFile)
    await db.init()

    // 1. Cálculo e salvamento do kW/h pela conta de luz
    const savedEnergy = db.saveEnergySettings({
      provider_name: 'Copel',
      calculation_mode: 'bill',
      total_bill_brl: 324.5,
      total_kwh_consumed: 310,
      extra_taxes_brl: 16.5,
      default_printer_watts: 380,
      reference_label: '12/2026'
    })
    assert.equal(savedEnergy.calculated_kwh_price, Number(((324.5 + 16.5) / 310).toFixed(4)))
    assert.equal(savedEnergy.default_printer_watts, 380)
    assert.equal(db.listEnergyHistory().length, 1)

    // 2. Cadastro de filamento e controle de saldo em gramas
    const pla = db.createFilament({
      name: 'PLA Preto Matte',
      brand: '3D Lab',
      material: 'PLA',
      color_name: 'Preto',
      color_hex: '#111827',
      price_per_kg: 95.0,
      initial_weight_g: 1000,
      remaining_weight_g: 1000,
      min_alert_g: 200
    })
    assert.equal(pla.remaining_weight_g, 1000)

    // 3. Criar impressão vinculada ao filamento com baixa automática (2 peças x 125g = 250g)
    const job = db.createPrintJob({
      title: 'Suporte Controle DualSense',
      client_name: 'Eduardo',
      status: 'imprimindo',
      quantity: 2,
      print_hours: 3,
      print_minutes: 30,
      power_watts: 380,
      kwh_rate: savedEnergy.calculated_kwh_price,
      filament_cost: 23.75,
      energy_cost: 1.46,
      total_cost: 25.21,
      profit_margin: 100,
      sale_price: 50.42,
      net_profit: 25.21,
      deduct_filaments: true,
      filaments: [
        {
          filament_id: pla.id,
          filament_name: pla.name,
          price_per_kg: pla.price_per_kg,
          weight_grams: 125
        }
      ]
    })
    assert.equal(job.filament_deducted, 1)

    const [plaAfterPrint] = db.listFilaments()
    assert.equal(plaAfterPrint.remaining_weight_g, 750)

    // 4. Estornar baixa da impressão e confirmar retorno para 1000g
    db.restorePrintJobFilaments(job.id)
    const [plaAfterRestore] = db.listFilaments()
    assert.equal(plaAfterRestore.remaining_weight_g, 1000)

    // 5. Estoque geral (outros insumos)
    const item = db.createInventoryItem({
      name: 'Argola de Chaveiro 25mm',
      category: 'Ferragem / Chaveiros',
      unit: 'un',
      quantity: 50,
      min_quantity: 10,
      unit_cost: 0.45
    })
    const updatedItem = db.adjustInventoryQuantity(item.id, -8, 'saida', 'Pedido chaveiros')
    assert.equal(updatedItem.quantity, 42)

    // 6. Reabrir o mesmo arquivo SQLite do disco para provar persistência real
    const dbReloaded = new TentakDatabase(dbFile)
    await dbReloaded.init()
    const summary = dbReloaded.getDashboardSummary()
    assert.equal(summary.energy.calculated_kwh_price, savedEnergy.calculated_kwh_price)
    assert.equal(summary.stats.filamentCount, 1)
    assert.equal(summary.stats.totalFilamentGrams, 1000)
    assert.equal(summary.stats.inventoryItemCount, 1)
    assert.equal(summary.stats.totalJobs, 1)
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('Estoque geral: reposição com preço diferente calcula custo médio ponderado e salva histórico de lotes', async () => {
  const tmpFile = path.join(os.tmpdir(), `makerops-test-restock-${Date.now()}.sqlite`)
  const wasmFile = path.resolve('node_modules/sql.js/dist/sql-wasm.wasm')
  const db = new TentakDatabase(tmpFile, wasmFile)
  await db.init()

  const item = db.createInventoryItem({
    name: 'Argola de Chaveiro 25mm',
    category: 'Ferragem / Chaveiros',
    unit: 'un',
    quantity: 50,
    min_quantity: 10,
    unit_cost: 0.4,
    supplier: 'Fornecedor A'
  })

  const restocked = db.restockInventoryItem(item.id, {
    quantity: 100,
    price_mode: 'total',
    total_cost: 30,
    supplier: 'Fornecedor B',
    notes: 'Lote promocional'
  })

  assert.equal(restocked.quantity, 150)
  // (50 * 0.40 + 30.00) / 150 = 50 / 150 = 0.3333
  assert.equal(restocked.unit_cost, 0.3333)

  const movements = db.listInventoryMovements(item.id)
  assert.equal(movements.length, 2)
  assert.equal(movements[0].unit_cost, 0.3)
  assert.equal(movements[0].total_cost, 30)
  assert.equal(movements[0].supplier, 'Fornecedor B')
  assert.equal(movements[1].unit_cost, 0.4)
  assert.equal(movements[1].total_cost, 20)

  fs.rmSync(tmpFile, { force: true })
})

test('Impressão 3D: baixa e estorno automático de insumos do Estoque Geral', async () => {
  const tmpFile = path.join(os.tmpdir(), `makerops-test-job-supplies-${Date.now()}.sqlite`)
  const wasmFile = path.resolve('node_modules/sql.js/dist/sql-wasm.wasm')
  const db = new TentakDatabase(tmpFile, wasmFile)
  await db.init()

  const argola = db.createInventoryItem({
    name: 'Argola 25mm',
    category: 'Ferragem / Chaveiros',
    unit: 'un',
    quantity: 50,
    min_quantity: 5,
    unit_cost: 0.35
  })

  const job = db.createPrintJob({
    title: 'Lote 10 Chaveiros Tentak',
    quantity: 10,
    supplies_cost: 3.5,
    total_cost: 12.0,
    sale_price: 40.0,
    net_profit: 28.0,
    deduct_filaments: true,
    filaments: [],
    inventory_items: [
      {
        inventory_item_id: argola.id,
        item_name: argola.name,
        unit: argola.unit,
        unit_cost: argola.unit_cost,
        quantity_used: 1
      }
    ]
  })

  assert.equal(job.supplies_cost, 3.5)
  assert.equal(job.inventory_items.length, 1)

  const afterDeduct = db.listInventoryItems().find((i) => i.id === argola.id)
  assert.equal(afterDeduct.quantity, 40)

  db.restorePrintJobFilaments(job.id)
  const afterRestore = db.listInventoryItems().find((i) => i.id === argola.id)
  assert.equal(afterRestore.quantity, 50)

  fs.rmSync(tmpFile, { force: true })
})

test('Servidor LAN + QR Code: autentica por token, executa RPC no SQLite e gera QR Code PNG', async () => {
  const { LanServer } = require('../electron/lanServer.cjs')
  const tmpFile = path.join(os.tmpdir(), `makerops-test-lan-${Date.now()}.sqlite`)
  const wasmFile = path.resolve('node_modules/sql.js/dist/sql-wasm.wasm')
  const db = new TentakDatabase(tmpFile, wasmFile)
  await db.init()

  const srv = new LanServer({
    distDir: path.resolve('dist'),
    getDb: () => db
  })

  const status = await srv.start(3947)
  assert.equal(status.running, true)
  assert.ok(status.qrDataUrl.startsWith('data:image/png;base64,'))

  const base = `http://127.0.0.1:${status.port}`
  const healthRes = await fetch(`${base}/api/health`)
  assert.equal(healthRes.status, 200)

  const unauthRes = await fetch(`${base}/api/rpc`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ method: 'listInventory', args: [] })
  })
  assert.equal(unauthRes.status, 401)

  const createRes = await fetch(`${base}/api/rpc`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-makerops-token': status.token
    },
    body: JSON.stringify({
      method: 'createInventory',
      args: [{ name: 'Imã Neodímio 8x3mm', category: 'Eletrônica / Ímãs', unit: 'un', quantity: 20, unit_cost: 0.8 }]
    })
  })
  const createdJson = await createRes.json()
  assert.equal(createRes.status, 200)
  assert.equal(createdJson.ok, true)
  assert.equal(createdJson.data.name, 'Imã Neodímio 8x3mm')

  const listRes = await fetch(`${base}/api/rpc`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-makerops-token': status.token
    },
    body: JSON.stringify({ method: 'listInventory', args: [] })
  })
  const listJson = await listRes.json()
  assert.equal(listJson.data.length, 1)
  assert.equal(listJson.data[0].quantity, 20)

  await srv.stop()
  fs.rmSync(tmpFile, { force: true })
})

test('Segurança LAN e BambuService: bloqueia RCE via LAN, mascara Access Code, valida path traversal e watch_folder', async () => {
  const { LanServer } = require('../electron/lanServer.cjs')
  const { BambuService } = require('../electron/bambuService.cjs')
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'makerops-sec-'))
  const tmpDb = path.join(tmpDir, 'test.sqlite')
  const watchDir = path.join(tmpDir, 'watch')
  const outsideFile = path.join(tmpDir, 'secret.txt')
  const valid3mf = path.join(watchDir, 'peca.3mf')
  const badExtInWatch = path.join(watchDir, 'nota.txt')

  fs.mkdirSync(watchDir, { recursive: true })
  fs.writeFileSync(outsideFile, 'segredo')
  fs.writeFileSync(valid3mf, 'PK-fake-3mf')
  fs.writeFileSync(badExtInWatch, 'texto')

  const wasmFile = path.resolve('node_modules/sql.js/dist/sql-wasm.wasm')
  const db = new TentakDatabase(tmpDb, wasmFile)
  await db.init()
  db.saveBambuSettings({
    printer_ip: '192.168.0.50',
    printer_serial: 'TESTSERIAL',
    printer_access_code: '12345678',
    watch_folder: watchDir
  })

  const bambu = new BambuService(tmpDir)
  // 1. BambuService bloqueia leitura fora da watch_folder e extensões não permitidas
  const blockedOutside = bambu.readLocalFileBase64(outsideFile, [watchDir])
  assert.equal(blockedOutside.ok, false)
  const blockedExt = bambu.readLocalFileBase64(badExtInWatch, [watchDir])
  assert.equal(blockedExt.ok, false)
  const allowedInside = bambu.readLocalFileBase64(valid3mf, [watchDir])
  assert.equal(allowedInside.ok, true)
  assert.equal(allowedInside.fileName, 'peca.3mf')

  // 2. Servidor LAN bloqueia bambuSaveSettings e bambuOpenInStudio, mascara Access Code e bloqueia URL malformada
  const srv = new LanServer({
    distDir: path.resolve('dist'),
    getDb: () => db,
    getBambu: () => bambu
  })
  const status = await srv.start(3967)
  const base = `http://127.0.0.1:${status.port}`

  const saveBlocked = await fetch(`${base}/api/rpc`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-makerops-token': status.token },
    body: JSON.stringify({ method: 'bambuSaveSettings', args: [{ studio_exe_path: 'cmd.exe' }] })
  })
  assert.equal(saveBlocked.status, 404)

  const openBlocked = await fetch(`${base}/api/rpc`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-makerops-token': status.token },
    body: JSON.stringify({ method: 'bambuOpenInStudio', args: ['x.3mf', [1, 2, 3]] })
  })
  assert.equal(openBlocked.status, 404)

  const cfgRes = await fetch(`${base}/api/rpc`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-makerops-token': status.token },
    body: JSON.stringify({ method: 'bambuGetSettings', args: [] })
  })
  const cfgJson = await cfgRes.json()
  assert.equal(cfgRes.status, 200)
  assert.equal(cfgJson.data.printer_access_code, '')
  assert.equal(cfgJson.data.has_access_code, true)

  const badUrlRes = await fetch(`${base}/%E0%A4%A`)
  assert.equal(badUrlRes.status, 400)

  await srv.stop()
  fs.rmSync(tmpDir, { recursive: true, force: true })
})


test('BambuService extrai gramas exatos de 3MF/GCODE com amsMapping e historico geral de estoque', async () => {
  const JSZip = (await import('jszip')).default
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tentak-ams-auto-'))
  const { BambuService } = require('../electron/bambuService.cjs')
  const db = new TentakDatabase(path.join(tmpDir, 'test.sqlite'))
  await db.init()
  const bambu = new BambuService(tmpDir)

  // 1) 3MF com slice_info.config e amsMapping [2, 0] (filamento 1 no slot 3, filamento 2 no slot 1)
  const zip = new JSZip()
  zip.file(
    'Metadata/slice_info.config',
    `<?xml version="1.0" encoding="UTF-8"?>
<config>
  <plate>
    <filament id="1" type="PLA" color="#000000" used_m="10.5" used_g="31.4" />
    <filament id="2" type="PETG" color="#FFFFFF" used_m="4.2" used_g="12.6" />
  </plate>
</config>`
  )
  const zipBuf = await zip.generateAsync({ type: 'nodebuffer' })
  const usage3mf = await bambu.extractUsageFromBuffer(zipBuf, 'chaveiro.3mf', [2, 0], null, '3MF da Bambu Lab')
  assert.equal(usage3mf.length, 2)
  assert.equal(usage3mf[0].slotKey, '0-2')
  assert.equal(usage3mf[0].grams, 31.4)
  assert.equal(usage3mf[1].slotKey, '0-0')
  assert.equal(usage3mf[1].grams, 12.6)

  // 2) GCODE simples usando activeTray = 1 (AMS 1 • Slot 2)
  const gcodeBuf = Buffer.from('; filament used [g] = 18.75\nG28\n', 'utf8')
  const usageGcode = await bambu.extractUsageFromBuffer(gcodeBuf, 'peca.gcode', null, 1, 'Pasta Monitorada')
  assert.equal(usageGcode.length, 1)
  assert.equal(usageGcode[0].slotKey, '0-1')
  assert.equal(usageGcode[0].grams, 18.75)

  // 3) Histórico geral de saídas do Estoque Geral (itemId = null)
  const item = db.createInventoryItem({ name: 'Argola Chaveiro', unit: 'un', quantity: 50, unit_cost: 0.4 })
  db.adjustInventoryQuantity(item.id, -5, 'uso_impressao', 'Pedido teste')
  const allMovs = db.listInventoryMovements(null, 50)
  assert.ok(allMovs.some((m) => m.item_name === 'Argola Chaveiro' && Number(m.qty_delta) === -5))

  fs.rmSync(tmpDir, { recursive: true, force: true })
})
