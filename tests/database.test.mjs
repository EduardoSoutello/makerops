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

test('BambuService FTPS: fila preserva banner 220, usa TLSv1.2 com session reuse e le .gcode.3mf em /cache', async () => {
  const { EventEmitter } = await import('node:events')
  const tls = require('tls')
  const JSZip = (await import('jszip')).default
  const { BambuService } = require('../electron/bambuService.cjs')

  const zip = new JSZip()
  zip.file(
    'Metadata/slice_info.config',
    `<?xml version="1.0" encoding="UTF-8"?>
<config><plate><filament id="1" type="PLA" color="#000000" used_g="42.5" /></plate></config>`
  )
  const zipBuf = await zip.generateAsync({ type: 'nodebuffer' })

  const origConnect = tls.connect
  const seenOptions = []
  let nextDataPayload = null

  tls.connect = (opts) => {
    seenOptions.push(opts)
    const sock = new EventEmitter()
    sock.destroyed = false
    sock.destroy = () => { sock.destroyed = true }
    sock.getSession = () => Buffer.from('mock-tls12-session')

    if (opts.port === 990) {
      sock.write = (raw) => {
        const cmd = String(raw).trim()
        setImmediate(() => {
          if (cmd.startsWith('USER ')) sock.emit('data', Buffer.from('331 Password required\r\n'))
          else if (cmd.startsWith('PASS ')) sock.emit('data', Buffer.from('230 Logged in\r\n'))
          else if (cmd === 'PBSZ 0' || cmd === 'PROT P' || cmd === 'TYPE I') sock.emit('data', Buffer.from('200 OK\r\n'))
          else if (cmd === 'PASV') sock.emit('data', Buffer.from('227 Entering Passive Mode (127,0,0,1,195,80).\r\n'))
          else if (cmd === 'LIST /cache') {
            nextDataPayload = Buffer.from('-rw-r--r-- 1 root root 1024 Dec 12 09:00 chaveiro_teste.gcode.3mf\r\n')
            sock.emit('data', Buffer.from('150 Opening data connection\r\n'))
            setTimeout(() => sock.emit('data', Buffer.from('226 Transfer complete\r\n')), 15)
          } else if (cmd.startsWith('LIST ')) {
            nextDataPayload = Buffer.from('')
            sock.emit('data', Buffer.from('150 Opening data connection\r\n'))
            setTimeout(() => sock.emit('data', Buffer.from('226 Transfer complete\r\n')), 15)
          } else if (cmd === 'RETR /cache/chaveiro_teste.gcode.3mf') {
            nextDataPayload = zipBuf
            sock.emit('data', Buffer.from('150 Opening data connection\r\n'))
            setTimeout(() => sock.emit('data', Buffer.from('226 Transfer complete\r\n')), 15)
          }
        })
      }
      // Envia banner 220 ANTES mesmo do secureConnect disparar o await readResp() (simula race condition real do vsftpd)
      setImmediate(() => {
        sock.emit('data', Buffer.from('220 Bambu Lab FTPS ready\r\n'))
        sock.emit('secureConnect')
      })
    } else {
      setTimeout(() => {
        if (nextDataPayload && nextDataPayload.length > 0) sock.emit('data', nextDataPayload)
        sock.emit('end')
      }, 8)
    }
    return sock
  }

  try {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tentak-ftps-mock-'))
    const bambu = new BambuService(tmpDir)
    bambu.lastPrinterConfig = { ip: '127.0.0.1', serial: 'MOCK', accessCode: '12345678' }

    const usage = await bambu.resolveFinishedPrintUsage({
      jobName: 'chaveiro_teste',
      gcodeFile: '/cache/chaveiro_teste.gcode.3mf',
      amsMapping: [1],
      activeTray: 1,
      rfidUsage: []
    })

    assert.equal(usage.length, 1)
    assert.equal(usage[0].slotKey, '0-1')
    assert.equal(usage[0].grams, 42.5)
    assert.equal(usage[0].source, '3MF da Bambu Lab')
    assert.equal(bambu.printerStatus.lastAutoDeductDiag?.status, 'ok')
    assert.equal(bambu.printerStatus.lastAutoDeductDiag?.source, '3MF da Bambu Lab')

    // Confirma maxVersion TLSv1.2 em todas as conexoes e reutilizacao de sessao no PASV
    assert.ok(seenOptions.length >= 2)
    assert.ok(seenOptions.every((o) => o.maxVersion === 'TLSv1.2'))
    const dataConns = seenOptions.filter((o) => o.port !== 990)
    assert.ok(dataConns.length >= 1)
    assert.ok(dataConns.every((o) => Buffer.isBuffer(o.session)))

    fs.rmSync(tmpDir, { recursive: true, force: true })
  } finally {
    tls.connect = origConnect
  }
})

test('BambuService MQTT: gatilho resiliente (RUNNING/PAUSE/PREPARE -> FINISH) e trava anti-duplicidade', async () => {
  const { BambuService } = require('../electron/bambuService.cjs')
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tentak-mqtt-trigger-'))
  try {
    const bambu = new BambuService(tmpDir)
    bambu.resolveFinishedPrintUsage = async () => [{ slotKey: '0-0', label: 'AMS 1 • Slot 1', grams: 15, source: 'Mock' }]

    const events = []
    const onPrintFinished = (ev) => events.push(ev)

    // 1) PAUSE -> FINISH dispara uma vez; segundo FINISH duplicado e bloqueado
    bambu.handleMqttPrintMessage(
      { gcode_state: 'PAUSE', task_id: 'T1', subtask_name: 'Peca A', gcode_file: '/cache/peca_a.gcode.3mf', ams_mapping: [2], ams: { tray_now: '2' } },
      { onPrintFinished }
    )
    assert.deepEqual(bambu.lastAmsMapping, [2])
    assert.equal(bambu.lastActiveTray, 2)
    assert.equal(bambu.lastGcodeFile, '/cache/peca_a.gcode.3mf')

    bambu.handleMqttPrintMessage(
      { gcode_state: 'FINISH', task_id: 'T1', subtask_name: 'Peca A', gcode_file: '/cache/peca_a.gcode.3mf' },
      { onPrintFinished }
    )
    bambu.handleMqttPrintMessage(
      { gcode_state: 'FINISH', task_id: 'T1', subtask_name: 'Peca A', gcode_file: '/cache/peca_a.gcode.3mf' },
      { onPrintFinished }
    )
    await new Promise((r) => setTimeout(r, 25))
    assert.equal(events.length, 1)

    // 2) Novo trabalho via PREPARE -> FINISH dispara normalmente
    bambu.handleMqttPrintMessage(
      { gcode_state: 'PREPARE', task_id: 'T2', subtask_name: 'Peca B', mc_percent: 0 },
      { onPrintFinished }
    )
    bambu.handleMqttPrintMessage(
      { gcode_state: 'FINISH', task_id: 'T2', subtask_name: 'Peca B', mc_percent: 100 },
      { onPrintFinished }
    )
    await new Promise((r) => setTimeout(r, 25))
    assert.equal(events.length, 2)
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('Firestore client aceita deduct_filaments e deductNow na criacao de print_job', () => {
  const firestoreSrc = fs.readFileSync(path.resolve('src/services/firestoreClient.js'), 'utf8')
  assert.match(firestoreSrc, /ifs*(s*data.deduct_filamentss*||s*data.deductNows*)/)
})

test('bambuCrypto criptografa e descriptografa Access Code com AES-256-GCM por workspaceUid', () => {
  const { encryptCloudSecret, decryptCloudSecret, CLOUD_CIPHER_PREFIX } = require('../electron/bambuCrypto.cjs')
  const secret = '12345678'
  const uidA = 'user-uid-alpha-001'
  const uidB = 'user-uid-beta-002'

  const enc1 = encryptCloudSecret(secret, uidA)
  const enc2 = encryptCloudSecret(secret, uidA)

  assert.ok(enc1.startsWith(CLOUD_CIPHER_PREFIX))
  assert.notEqual(enc1, enc2, 'IV/salt aleatórios devem gerar ciphertexts distintos')
  assert.equal(enc1.includes(secret), false, 'segredo nunca pode aparecer em texto claro')
  assert.equal(decryptCloudSecret(enc1, uidA), secret)
  assert.equal(decryptCloudSecret(enc2, uidA), secret)
  assert.equal(decryptCloudSecret(enc1, uidB), '', 'outro workspaceUid não pode descriptografar')
  assert.equal(decryptCloudSecret(enc1 + 'x', uidA), '', 'payload adulterado deve falhar autenticação GCM')
})

test('updatePrintJob edita orçamento em qualquer etapa preservando status de baixa de estoque', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'makerops-edit-job-'))
  const db = new TentakDatabase(path.join(dir, 'test.sqlite'))
  await db.init()

  const fil = db.createFilament({
    name: 'PLA Preto',
    material: 'PLA',
    price_per_kg: 120,
    initial_weight_g: 1000,
    remaining_weight_g: 1000
  })

  const job = db.createPrintJob({
    title: 'Suporte Inicial',
    client_name: 'Cliente A',
    status: 'orcamento',
    quantity: 1,
    print_hours: 2,
    print_minutes: 0,
    power_watts: 350,
    kwh_rate: 1.0,
    filament_cost: 12,
    energy_cost: 0.7,
    total_cost: 12.7,
    profit_margin: 100,
    sale_price: 25.4,
    net_profit: 12.7,
    filaments: [{ filament_id: fil.id, filament_name: 'PLA Preto', price_per_kg: 120, weight_grams: 100 }],
    deduct_filaments: true
  })

  assert.equal(job.filament_deducted, 1)

  // Avança para concluido e edita o orçamento mesmo nessa etapa
  const edited = db.updatePrintJob(job.id, {
    title: 'Suporte Revisado',
    client_name: 'Cliente B',
    status: 'concluido',
    quantity: 2,
    print_hours: 3,
    print_minutes: 30,
    power_watts: 350,
    kwh_rate: 1.0,
    filament_cost: 36,
    energy_cost: 2.45,
    supplies_cost: 5,
    painting_cost: 10,
    additional_costs: 4,
    total_cost: 57.45,
    profit_margin: 80,
    sale_price: 103.41,
    net_profit: 45.96,
    notes: 'Ajustado após aprovação final',
    filaments: [{ filament_id: fil.id, filament_name: 'PLA Preto', price_per_kg: 120, weight_grams: 150 }]
  })

  assert.equal(edited.title, 'Suporte Revisado')
  assert.equal(edited.client_name, 'Cliente B')
  assert.equal(edited.status, 'concluido')
  assert.equal(edited.quantity, 2)
  assert.equal(edited.total_weight_g, 300)
  assert.equal(edited.sale_price, 103.41)
  assert.equal(edited.filament_deducted, 1, 'baixa de estoque anterior deve permanecer preservada')
  assert.equal(edited.filaments.length, 1)
  assert.equal(edited.filaments[0].weight_grams, 150)

  fs.rmSync(dir, { recursive: true, force: true })
})


test('Firestore client persiste tempo, potencia, kwh_rate e precificacao no createPrintJob', () => {
  const firestoreSrc = fs.readFileSync(path.resolve('src/services/firestoreClient.js'), 'utf8')
  const createBlock = firestoreSrc.slice(
    firestoreSrc.indexOf('async createPrintJob('),
    firestoreSrc.indexOf('async updatePrintJob(')
  )
  assert.match(createBlock, /print_hours:/)
  assert.match(createBlock, /print_minutes:/)
  assert.match(createBlock, /print_time_minutes:/)
  assert.match(createBlock, /power_watts:/)
  assert.match(createBlock, /kwh_rate:/)
  assert.match(createBlock, /sale_price:/)
  assert.match(createBlock, /profit_margin:/)
  assert.match(createBlock, /additional_costs:/)
  assert.match(createBlock, /painting_cost:/)
})


test('Firestore client gera timestamps com fuso local do usuario e nao UTC', () => {
  const firestoreSrc = fs.readFileSync(path.resolve('src/services/firestoreClient.js'), 'utf8')
  const nowIsoBlock = firestoreSrc.slice(
    firestoreSrc.indexOf('function nowIso()'),
    firestoreSrc.indexOf('function toTimestampMs(')
  )
  assert.doesNotMatch(nowIsoBlock, /toISOString\s*\(/)
  assert.match(nowIsoBlock, /getTimezoneOffset/)
})


test('UpdateService compara semver, detecta release, baixa instalador e valida SHA-256', async () => {
  const http = require('http')
  const crypto = require('crypto')
  const { UpdateService, compareSemver } = require('../electron/updateService.cjs')

  assert.equal(compareSemver('1.0.1', '1.0.0'), 1)
  assert.equal(compareSemver('1.10.0', '1.2.0'), 1)
  assert.equal(compareSemver('v1.0.0', '1.0.0'), 0)
  assert.equal(compareSemver('0.9.9', '1.0.0'), -1)

  const fakeExeContent = Buffer.from('MZ-FAKE-MAKEROPS-INSTALLER-PAYLOAD-FOR-TEST')
  const validSha = crypto.createHash('sha256').update(fakeExeContent).digest('hex')
  let serveCorruptedSha = false

  const server = http.createServer((req, res) => {
    const addr = server.address()
    const base = `http://127.0.0.1:${addr.port}`
    if (req.url === '/repos/EduardoSoutello/makerops/releases/latest') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({
          tag_name: 'v1.1.0',
          name: 'MakerOps v1.1.0',
          body: '### Novidades\n- Pop-up de atualização automática\n- Verificação SHA-256',
          html_url: 'https://github.com/EduardoSoutello/makerops/releases/tag/v1.1.0',
          published_at: '2026-12-16T22:00:00Z',
          assets: [
            {
              name: 'MakerOps-Setup-1.1.0.exe',
              size: fakeExeContent.length,
              browser_download_url: `${base}/download/MakerOps-Setup-1.1.0.exe`
            },
            {
              name: 'SHA256SUMS.txt',
              size: 120,
              browser_download_url: `${base}/download/SHA256SUMS.txt`
            }
          ]
        })
      )
      return
    }
    if (req.url === '/download/MakerOps-Setup-1.1.0.exe') {
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': fakeExeContent.length
      })
      res.end(fakeExeContent)
      return
    }
    if (req.url === '/download/SHA256SUMS.txt') {
      res.writeHead(200, { 'Content-Type': 'text/plain' })
      const hashToSend = serveCorruptedSha ? '0'.repeat(64) : validSha
      res.end(`${hashToSend}  MakerOps-Setup-1.1.0.exe\n`)
      return
    }
    res.writeHead(404)
    res.end('not found')
  })

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'makerops-upd-test-'))

  try {
    const svc = new UpdateService({
      currentVersion: '1.0.0',
      apiBaseUrl: `http://127.0.0.1:${port}`,
      allowLocalHttp: true
    })

    const info = await svc.checkForUpdates()
    assert.equal(info.hasUpdate, true)
    assert.equal(info.latestVersion, '1.1.0')
    assert.match(info.releaseNotes, /Pop-up de atualização automática/)

    const stages = []
    const downloaded = await svc.downloadInstaller(info, {
      destDir: tmpDir,
      onProgress: (p) => stages.push(p.stage)
    })
    assert.equal(downloaded.sha256, validSha)
    assert.equal(fs.existsSync(downloaded.filePath), true)
    assert.ok(stages.includes('downloading'))
    assert.ok(stages.includes('verifying'))

    // Deve rejeitar quando o SHA-256 não bater
    serveCorruptedSha = true
    await assert.rejects(
      () => svc.downloadInstaller(info, { destDir: tmpDir }),
      /SHA-256/i
    )
  } finally {
    server.close()
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})


test('Gravação a Laser: precificação por tempo x custo/hora, margem, lucro, persistência e Dashboard consolidado', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'makerops-laser-db-'))
  const dbFile = path.join(tmpDir, 'laser-test.sqlite')
  const wasmFile = path.resolve('node_modules/sql.js/dist/sql-wasm.wasm')

  try {
    const db = new TentakDatabase(dbFile, wasmFile)
    await db.init()

    // 1. Padrões iniciais e atualização de configurações da laser
    const initialCfg = db.getLaserSettings()
    assert.equal(initialCfg.default_hourly_rate, 30)
    assert.equal(initialCfg.default_profit_margin, 100)

    const updatedCfg = db.saveLaserSettings({
      machine_name: 'Laser CO2 60W',
      default_hourly_rate: 40,
      default_profit_margin: 120
    })
    assert.equal(updatedCfg.machine_name, 'Laser CO2 60W')
    assert.equal(updatedCfg.default_hourly_rate, 40)
    assert.equal(updatedCfg.default_profit_margin, 120)

    // 2. Precificação simples: 45 min (0.75h) x R$ 40/h = R$ 30 custo -> 100% margem = R$ 60 venda / R$ 30 lucro
    const laser1 = db.createLaserJob({
      title: 'Gravação Copo Térmico',
      client_name: 'Carlos',
      material: 'Inox',
      status: 'concluido',
      quantity: 1,
      engraving_hours: 0,
      engraving_minutes: 45,
      hourly_rate: 40,
      profit_margin: 100
    })
    assert.equal(laser1.total_time_minutes, 45)
    assert.equal(laser1.engraving_cost, 30)
    assert.equal(laser1.total_cost, 30)
    assert.equal(laser1.sale_price, 60)
    assert.equal(laser1.net_profit, 30)

    // 3. Precificação com quantidade + material + extras: 2x (0.75h*40 + 5 + 2.5) = 75 custo -> 80% margem = 135 venda / 60 lucro
    const laser2 = db.createLaserJob({
      title: 'Placas MDF Personalizadas',
      client_name: 'Ana',
      material: 'MDF 3mm',
      status: 'orcamento',
      quantity: 2,
      engraving_hours: 0,
      engraving_minutes: 45,
      hourly_rate: 40,
      material_cost: 5,
      extra_costs: 2.5,
      profit_margin: 80
    })
    assert.equal(laser2.engraving_cost, 60)
    assert.equal(laser2.total_cost, 75)
    assert.equal(laser2.sale_price, 135)
    assert.equal(laser2.net_profit, 60)

    // 4. Edição com preço final personalizado e troca de status para concluido
    const editedLaser2 = db.updateLaserJob(laser2.id, {
      sale_price: 150,
      status: 'concluido'
    })
    assert.equal(editedLaser2.sale_price, 150)
    assert.equal(editedLaser2.net_profit, 75)
    assert.equal(editedLaser2.status, 'concluido')

    // 5. Impressão 3D concluída para validar soma consolidada no Dashboard
    db.createPrintJob({
      title: 'Chaveiro Tentak',
      status: 'concluido',
      quantity: 1,
      total_cost: 10,
      profit_margin: 100,
      sale_price: 25,
      net_profit: 15
    })

    // 6. Reabrir banco do disco e conferir Dashboard + persistência
    const dbReloaded = new TentakDatabase(dbFile, wasmFile)
    await dbReloaded.init()
    const summary = dbReloaded.getDashboardSummary()
    assert.equal(summary.stats.totalLaserJobs, 2)
    assert.equal(summary.stats.completedLaserCount, 2)
    assert.equal(summary.stats.laserRevenue, 210)
    assert.equal(summary.stats.laserProfit, 105)
    assert.equal(summary.stats.printRevenue, 25)
    assert.equal(summary.stats.printProfit, 15)
    assert.equal(summary.stats.totalRevenue, 235)
    assert.equal(summary.stats.totalProfit, 120)

    // 7. Exclusão
    dbReloaded.deleteLaserJob(laser2.id)
    assert.equal(dbReloaded.listLaserJobs().length, 1)
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('Firestore client e LanServer expõem operações completas de gravação a laser', () => {
  const firestoreSrc = fs.readFileSync(path.resolve('src/services/firestoreClient.js'), 'utf8')
  for (const fn of [
    'async getLaserSettings(',
    'async saveLaserSettings(',
    'async listLaserJobs(',
    'async createLaserJob(',
    'async updateLaserJob(',
    'async updateLaserJobStatus(',
    'async deleteLaserJob('
  ]) {
    assert.ok(firestoreSrc.includes(fn), `firestoreClient.js deve conter ${fn}`)
  }

  const lanSrc = fs.readFileSync(path.resolve('electron/lanServer.cjs'), 'utf8')
  for (const rpc of [
    'getLaserSettings:',
    'saveLaserSettings:',
    'listLaserJobs:',
    'createLaserJob:',
    'updateLaserJob:',
    'updateLaserJobStatus:',
    'deleteLaserJob:'
  ]) {
    assert.ok(lanSrc.includes(rpc), `lanServer.cjs deve conter ${rpc}`)
  }
})
