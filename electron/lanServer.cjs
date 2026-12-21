const http = require('http')
const fs = require('fs')
const path = require('path')
const os = require('os')
const crypto = require('crypto')
const QRCode = require('qrcode')

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf'
}

const VIRTUAL_IFACE_RE = /(vethernet|wsl|docker|virtualbox|vmware|hyper-v|vbox|tailscale|zerotier|loopback|teredo)/i

function listLocalIPv4Addresses() {
  const ifaces = os.networkInterfaces()
  const list = []
  for (const [name, entries] of Object.entries(ifaces)) {
    if (!Array.isArray(entries)) continue
    for (const entry of entries) {
      if (entry.family !== 'IPv4' || entry.internal) continue
      if (entry.address.startsWith('169.254.')) continue
      const isVirtual = VIRTUAL_IFACE_RE.test(name)
      let priority = 50
      if (!isVirtual && entry.address.startsWith('192.168.')) priority = 1
      else if (!isVirtual && entry.address.startsWith('10.')) priority = 2
      else if (!isVirtual && /^172\.(1[6-9]|2\d|3[0-1])\./.test(entry.address)) priority = 3
      else if (!isVirtual) priority = 10
      else priority = 90
      list.push({ name, address: entry.address, isVirtual, priority })
    }
  }
  list.sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name))
  return list
}

class LanServer {
  constructor({ distDir, getDb, getBambu, onDataChanged }) {
    this.distDir = distDir
    this.getDb = getDb
    this.getBambu = getBambu
    this.onDataChanged = onDataChanged
    this.server = null
    this.port = 3847
    this.running = false
    this.token = crypto.randomBytes(12).toString('hex')
    this.preferredIp = null
    this.authFailures = new Map()
  }

  _buildRpcTable() {
    const db = this.getDb()
    const bambu = this.getBambu ? this.getBambu() : null
    return {
      getDashboard: () => db.getDashboardSummary(),
      getEnergy: () => db.getEnergySettings(),
      listEnergyHistory: (limit = 30) => db.listEnergyHistory(limit),
      saveEnergy: (payload) => db.saveEnergySettings(payload),

      listFilaments: (includeInactive) => db.listFilaments(Boolean(includeInactive)),
      createFilament: (data) => db.createFilament(data),
      updateFilament: (id, data) => db.updateFilament(id, data),
      adjustFilamentWeight: (id, delta, type, notes) => db.adjustFilamentWeight(id, delta, type, notes),
      deleteFilament: (id) => db.deleteFilament(id),
      listFilamentMovements: (filamentId, limit = 50) => db.listFilamentMovements(filamentId, limit),

      listInventory: () => db.listInventoryItems(),
      createInventory: (data) => db.createInventoryItem(data),
      updateInventory: (id, data) => db.updateInventoryItem(id, data),
      adjustInventory: (id, delta, type, notes) => db.adjustInventoryQuantity(id, delta, type, notes),
      restockInventory: (id, data) => db.restockInventoryItem(id, data),
      listInventoryMovements: (itemId) => db.listInventoryMovements(itemId),
      deleteInventory: (id) => db.deleteInventoryItem(id),

      listPrintJobs: () => db.listPrintJobs(),
      createPrintJob: (data) => db.createPrintJob(data),
      updatePrintJob: (id, data) => db.updatePrintJob(id, data),
      updatePrintJobStatus: (id, status) => db.updatePrintJobStatus(id, status),
      deductPrintJobFilaments: (id) => db.deductPrintJobFilaments(id),
      restorePrintJobFilaments: (id) => db.restorePrintJobFilaments(id),
      deletePrintJob: (id) => db.deletePrintJob(id),

      getLaserSettings: () => db.getLaserSettings(),
      saveLaserSettings: (payload) => db.saveLaserSettings(payload),
      listLaserJobs: () => db.listLaserJobs(),
      createLaserJob: (data) => db.createLaserJob(data),
      updateLaserJob: (id, data) => db.updateLaserJob(id, data),
      updateLaserJobStatus: (id, status) => db.updateLaserJobStatus(id, status),
      deleteLaserJob: (id) => db.deleteLaserJob(id),

      bambuGetSettings: () => {
        const cfg = db.getBambuSettings()
        if (!cfg) return null
        return {
          ...cfg,
          printer_access_code: '',
          has_access_code: Boolean(cfg.printer_access_code)
        }
      },
      bambuGetPrinterStatus: () => (bambu ? bambu.getPrinterStatus() : { connected: false, state: 'DISCONNECTED' }),
      bambuListAmsLinks: () => db.listAmsSlotLinks(),
      bambuSetAmsLink: (slotKey, filamentId) => db.setAmsSlotLink(slotKey, filamentId),
      bambuListWatchFiles: () => {
        const cfg = db.getBambuSettings()
        return bambu && cfg?.watch_folder ? bambu.listWatchFolderFiles(cfg.watch_folder) : []
      }
    }
  }

  _readJsonBody(req, maxBytes = 25 * 1024 * 1024) {
    return new Promise((resolve, reject) => {
      const chunks = []
      let total = 0
      req.on('data', (chunk) => {
        total += chunk.length
        if (total > maxBytes) {
          reject(new Error('Payload excede o limite permitido.'))
          req.destroy()
          return
        }
        chunks.push(chunk)
      })
      req.on('end', () => {
        try {
          const raw = Buffer.concat(chunks).toString('utf8')
          resolve(raw ? JSON.parse(raw) : {})
        } catch {
          reject(new Error('JSON inválido na requisição.'))
        }
      })
      req.on('error', reject)
    })
  }

  _isValidToken(providedToken) {
    const a = Buffer.from(String(providedToken || ''), 'utf8')
    const b = Buffer.from(String(this.token || ''), 'utf8')
    if (a.length === 0 || a.length !== b.length) return false
    return crypto.timingSafeEqual(a, b)
  }

  _isRateLimited(ip) {
    const key = String(ip || 'unknown')
    const now = Date.now()
    const entry = this.authFailures.get(key)
    if (!entry || now - entry.windowStart > 60_000) return false
    return entry.count >= 30
  }

  _recordAuthFailure(ip) {
    const key = String(ip || 'unknown')
    const now = Date.now()
    const entry = this.authFailures.get(key)
    if (!entry || now - entry.windowStart > 60_000) {
      this.authFailures.set(key, { count: 1, windowStart: now })
    } else {
      entry.count += 1
    }
  }

  _clearAuthFailure(ip) {
    this.authFailures.delete(String(ip || 'unknown'))
  }

  _sendJson(res, statusCode, payload) {
    const body = JSON.stringify(payload)
    res.writeHead(statusCode, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'SAMEORIGIN',
      'Referrer-Policy': 'no-referrer'
    })
    res.end(body)
  }

  async _handleRequest(req, res) {
    let urlObj
    let pathname
    try {
      urlObj = new URL(req.url || '/', 'http://localhost')
      pathname = decodeURIComponent(urlObj.pathname)
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' })
      return res.end('Bad Request')
    }

    if (pathname === '/api/health' && req.method === 'GET') {
      return this._sendJson(res, 200, { ok: true, app: 'MakerOps', version: '1.0.0' })
    }

    if (pathname === '/api/rpc' && req.method === 'POST') {
      const clientIp = req.socket?.remoteAddress || 'unknown'
      if (this._isRateLimited(clientIp)) {
        return this._sendJson(res, 429, {
          ok: false,
          error: 'Muitas tentativas inválidas. Aguarde 1 minuto e tente novamente.'
        })
      }
      const providedToken = req.headers['x-makerops-token'] || urlObj.searchParams.get('token') || ''
      if (!this._isValidToken(providedToken)) {
        this._recordAuthFailure(clientIp)
        return this._sendJson(res, 401, {
          ok: false,
          error: 'Token inválido ou expirado. Escaneie novamente o QR Code no MakerOps do computador.'
        })
      }
      this._clearAuthFailure(clientIp)

      try {
        const body = await this._readJsonBody(req)
        const method = String(body.method || '')
        const args = Array.isArray(body.args) ? body.args : []
        const table = this._buildRpcTable()
        if (!Object.prototype.hasOwnProperty.call(table, method)) {
          return this._sendJson(res, 404, { ok: false, error: `Método não suportado: ${method}` })
        }
        const data = await table[method](...args)
        const isMutation = /^(save|create|update|adjust|restock|delete|deduct|restore)/i.test(method)
        if (isMutation && this.onDataChanged) {
          this.onDataChanged(method)
        }
        return this._sendJson(res, 200, { ok: true, data })
      } catch (err) {
        return this._sendJson(res, 400, { ok: false, error: err?.message || 'Erro ao executar operação.' })
      }
    }

    // Servir arquivos estáticos do frontend compilado (dist/)
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405)
      return res.end('Method Not Allowed')
    }

    const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '')
    const resolvedDist = path.resolve(this.distDir)
    let targetPath = path.resolve(resolvedDist, relPath)

    const distPrefix = resolvedDist.endsWith(path.sep) ? resolvedDist : resolvedDist + path.sep
    if (targetPath !== resolvedDist && !targetPath.startsWith(distPrefix)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' })
      return res.end('Forbidden')
    }

    if (!fs.existsSync(targetPath) || fs.statSync(targetPath).isDirectory()) {
      targetPath = path.join(resolvedDist, 'index.html')
    }

    if (!fs.existsSync(targetPath)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      return res.end('Frontend ainda não compilado. Execute npm run build.')
    }

    const ext = path.extname(targetPath).toLowerCase()
    const contentType = MIME_TYPES[ext] || 'application/octet-stream'
    try {
      const content = fs.readFileSync(targetPath)
      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': content.length,
        'Cache-Control': ext === '.html' ? 'no-store' : 'public, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'SAMEORIGIN',
        'Referrer-Policy': 'no-referrer'
      })
      if (req.method === 'HEAD') return res.end()
      res.end(content)
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end(`Erro ao ler arquivo estático: ${err?.message || 'desconhecido'}`)
    }
  }

  async start(preferredPort = 3847) {
    if (this.running && this.server) {
      return this.getStatus()
    }

    let lastErr = null
    for (let p = preferredPort; p < preferredPort + 12; p++) {
      try {
        await new Promise((resolve, reject) => {
          const srv = http.createServer((req, res) => {
            this._handleRequest(req, res)
          })
          srv.once('error', reject)
          srv.listen(p, '0.0.0.0', () => {
            srv.removeListener('error', reject)
            this.server = srv
            this.port = p
            this.running = true
            resolve()
          })
        })
        lastErr = null
        break
      } catch (err) {
        lastErr = err
        if (err.code !== 'EADDRINUSE') break
      }
    }

    if (lastErr) {
      throw lastErr
    }

    return this.getStatus()
  }

  async stop() {
    if (!this.server) {
      this.running = false
      return this.getStatus()
    }
    await new Promise((resolve) => {
      this.server.close(() => resolve())
    })
    this.server = null
    this.running = false
    return this.getStatus()
  }

  setPreferredIp(ip) {
    this.preferredIp = ip ? String(ip).trim() : null
  }

  regenerateToken() {
    this.token = crypto.randomBytes(12).toString('hex')
  }

  async getStatus() {
    const addresses = listLocalIPv4Addresses()
    let activeIp = this.preferredIp
    if (!activeIp || !addresses.some((a) => a.address === activeIp)) {
      activeIp = addresses.length > 0 ? addresses[0].address : '127.0.0.1'
    }
    const baseUrl = `http://${activeIp}:${this.port}`
    const url = `${baseUrl}/?token=${this.token}`
    let qrDataUrl = ''
    if (this.running) {
      try {
        qrDataUrl = await QRCode.toDataURL(url, {
          width: 280,
          margin: 2,
          color: { dark: '#0b0c12', light: '#ffffff' }
        })
      } catch {
        qrDataUrl = ''
      }
    }

    return {
      running: this.running,
      port: this.port,
      token: this.token,
      addresses,
      activeIp,
      baseUrl,
      url,
      qrDataUrl
    }
  }
}

module.exports = { LanServer, listLocalIPv4Addresses }