const crypto = require('crypto')
const fs = require('fs')
const http = require('http')
const https = require('https')
const os = require('os')
const path = require('path')

const DEFAULT_REPO = 'EduardoSoutello/makerops'
const ALLOWED_DOWNLOAD_HOSTS = new Set([
  'github.com',
  'api.github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'github-releases.githubusercontent.com'
])

function normalizeVersion(raw) {
  const cleaned = String(raw || '').trim().replace(/^v/i, '')
  const [mainPart, prePart = ''] = cleaned.split('-', 2)
  const nums = mainPart.split('.').map((n) => {
    const parsed = parseInt(n, 10)
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0
  })
  while (nums.length < 3) nums.push(0)
  return { major: nums[0], minor: nums[1], patch: nums[2], pre: prePart }
}

function compareSemver(a, b) {
  const va = normalizeVersion(a)
  const vb = normalizeVersion(b)
  if (va.major !== vb.major) return va.major > vb.major ? 1 : -1
  if (va.minor !== vb.minor) return va.minor > vb.minor ? 1 : -1
  if (va.patch !== vb.patch) return va.patch > vb.patch ? 1 : -1
  if (va.pre === vb.pre) return 0
  if (!va.pre && vb.pre) return 1
  if (va.pre && !vb.pre) return -1
  return va.pre.localeCompare(vb.pre)
}

function isAllowedUrl(urlStr, allowLocalHttp = false) {
  try {
    const u = new URL(urlStr)
    if (allowLocalHttp && u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost')) {
      return true
    }
    if (u.protocol !== 'https:') return false
    return ALLOWED_DOWNLOAD_HOSTS.has(u.hostname.toLowerCase())
  } catch {
    return false
  }
}

function requestStream(urlStr, { headers = {}, maxRedirects = 6, timeoutMs = 20000, allowLocalHttp = false } = {}) {
  return new Promise((resolve, reject) => {
    if (!isAllowedUrl(urlStr, allowLocalHttp)) {
      return reject(new Error(`URL de atualização não autorizada: ${urlStr}`))
    }
    const u = new URL(urlStr)
    const client = u.protocol === 'http:' ? http : https
    const req = client.get(
      urlStr,
      {
        headers: {
          'User-Agent': 'MakerOps-Updater',
          ...headers
        }
      },
      (res) => {
        const status = res.statusCode || 0
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
          res.resume()
          if (maxRedirects <= 0) {
            return reject(new Error('Limite de redirecionamentos excedido ao baixar atualização.'))
          }
          const nextUrl = new URL(res.headers.location, urlStr).toString()
          return requestStream(nextUrl, {
            headers,
            maxRedirects: maxRedirects - 1,
            timeoutMs,
            allowLocalHttp
          })
            .then(resolve)
            .catch(reject)
        }
        resolve({ res, req })
      }
    )
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error('Tempo limite esgotado ao conectar ao servidor de atualizações.'))
    })
    req.on('error', reject)
  })
}

async function fetchText(urlStr, opts = {}) {
  const { res } = await requestStream(urlStr, opts)
  return new Promise((resolve, reject) => {
    const status = res.statusCode || 0
    const chunks = []
    res.on('data', (c) => chunks.push(c))
    res.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8')
      if (status < 200 || status >= 300) {
        return reject(new Error(`Erro HTTP ${status} ao consultar atualizações.`))
      }
      resolve(text)
    })
    res.on('error', reject)
  })
}

function parseSha256Sums(text, fileName) {
  const lines = String(text || '').split(/\r?\n/)
  const targetLower = String(fileName || '').toLowerCase()
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const match = trimmed.match(/^([a-fA-F0-9]{64})\s+\*?(.+)$/)
    if (!match) continue
    const hash = match[1].toLowerCase()
    const name = path.basename(match[2].trim()).toLowerCase()
    if (name === targetLower) return hash
  }
  return null
}

function pickInstallerAsset(assets = []) {
  const list = Array.isArray(assets) ? assets : []
  const setupExe = list.find((a) => /^MakerOps-Setup-.*\.exe$/i.test(String(a?.name || '')))
  if (setupExe) return setupExe
  return list.find((a) => /\.exe$/i.test(String(a?.name || '')) && !/portable/i.test(String(a?.name || ''))) || null
}

class UpdateService {
  constructor({ currentVersion, repo = DEFAULT_REPO, apiBaseUrl = 'https://api.github.com', allowLocalHttp = false } = {}) {
    this.currentVersion = String(currentVersion || '1.0.0').replace(/^v/i, '')
    this.repo = repo
    this.apiBaseUrl = apiBaseUrl.replace(/\/+$/, '')
    this.allowLocalHttp = Boolean(allowLocalHttp)
    this.activeRequest = null
  }

  async checkForUpdates() {
    const url = `${this.apiBaseUrl}/repos/${this.repo}/releases/latest`
    const raw = await fetchText(url, {
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': `MakerOps/${this.currentVersion}`
      },
      timeoutMs: 12000,
      allowLocalHttp: this.allowLocalHttp
    })
    const release = JSON.parse(raw)
    const latestVersion = String(release.tag_name || release.name || '').replace(/^v/i, '').trim()
    const hasUpdate = Boolean(latestVersion) && compareSemver(latestVersion, this.currentVersion) > 0
    const installer = pickInstallerAsset(release.assets)
    const shaAsset = (release.assets || []).find((a) => /^SHA256SUMS\.txt$/i.test(String(a?.name || '')))

    return {
      currentVersion: this.currentVersion,
      latestVersion: latestVersion || this.currentVersion,
      hasUpdate: hasUpdate && Boolean(installer?.browser_download_url),
      releaseName: String(release.name || `MakerOps v${latestVersion}`).trim(),
      releaseNotes: String(release.body || '').trim(),
      releaseUrl: String(release.html_url || `https://github.com/${this.repo}/releases`),
      publishedAt: release.published_at || '',
      assetName: installer?.name || '',
      assetSize: Number(installer?.size) || 0,
      downloadUrl: installer?.browser_download_url || '',
      sha256Url: shaAsset?.browser_download_url || ''
    }
  }

  cancelDownload() {
    if (this.activeRequest) {
      try {
        this.activeRequest.destroy(new Error('Download cancelado pelo usuário.'))
      } catch {
        // ignore
      }
      this.activeRequest = null
    }
  }

  async downloadInstaller(updateInfo, { onProgress, destDir } = {}) {
    if (!updateInfo?.downloadUrl || !updateInfo?.assetName) {
      throw new Error('Link do instalador ausente na release.')
    }
    const safeName = path.basename(String(updateInfo.assetName)).replace(/[^a-zA-Z0-9._-]/g, '_')
    if (!safeName.toLowerCase().endsWith('.exe')) {
      throw new Error('Arquivo de atualização inválido (esperado .exe).')
    }

    const updatesDir = destDir || path.join(os.tmpdir(), 'MakerOps-Updates')
    fs.mkdirSync(updatesDir, { recursive: true })
    const destPath = path.join(updatesDir, safeName)
    const tempPath = `${destPath}.part`

    const emit = (payload) => {
      if (typeof onProgress === 'function') onProgress(payload)
    }

    emit({
      stage: 'downloading',
      percent: 0,
      downloadedBytes: 0,
      totalBytes: Number(updateInfo.assetSize) || 0,
      message: 'Iniciando download da nova versão...'
    })

    const { res, req } = await requestStream(updateInfo.downloadUrl, {
      timeoutMs: 30000,
      allowLocalHttp: this.allowLocalHttp
    })
    this.activeRequest = req

    const status = res.statusCode || 0
    if (status < 200 || status >= 300) {
      res.resume()
      this.activeRequest = null
      throw new Error(`Falha no download da atualização (HTTP ${status}).`)
    }

    const totalBytes = Number(res.headers['content-length']) || Number(updateInfo.assetSize) || 0
    let downloadedBytes = 0
    let lastEmitTs = 0
    const hash = crypto.createHash('sha256')
    const out = fs.createWriteStream(tempPath)

    await new Promise((resolve, reject) => {
      const cleanup = (err) => {
        this.activeRequest = null
        try {
          out.close()
        } catch {}
        try {
          if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath)
        } catch {}
        reject(err)
      }

      res.on('data', (chunk) => {
        downloadedBytes += chunk.length
        hash.update(chunk)
        const now = Date.now()
        if (now - lastEmitTs >= 120 || (totalBytes > 0 && downloadedBytes >= totalBytes)) {
          lastEmitTs = now
          const percent = totalBytes > 0 ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100)) : 0
          emit({
            stage: 'downloading',
            percent,
            downloadedBytes,
            totalBytes,
            message: `Baixando atualização (${percent}%)...`
          })
        }
      })

      res.on('error', cleanup)
      out.on('error', cleanup)
      out.on('finish', () => {
        this.activeRequest = null
        resolve()
      })
      res.pipe(out)
    })

    const computedHash = hash.digest('hex').toLowerCase()

    if (updateInfo.sha256Url) {
      emit({
        stage: 'verifying',
        percent: 100,
        downloadedBytes,
        totalBytes: totalBytes || downloadedBytes,
        message: 'Verificando integridade SHA-256 do instalador...'
      })
      const sumsText = await fetchText(updateInfo.sha256Url, {
        timeoutMs: 12000,
        allowLocalHttp: this.allowLocalHttp
      })
      const expectedHash = parseSha256Sums(sumsText, updateInfo.assetName)
      if (expectedHash && expectedHash !== computedHash) {
        try {
          if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath)
        } catch {}
        throw new Error('Falha na verificação SHA-256: o arquivo baixado está corrompido ou alterado.')
      }
    }

    if (fs.existsSync(destPath)) {
      try {
        fs.unlinkSync(destPath)
      } catch {}
    }
    fs.renameSync(tempPath, destPath)

    return { filePath: destPath, sha256: computedHash, size: downloadedBytes }
  }
}

module.exports = {
  UpdateService,
  compareSemver,
  parseSha256Sums,
  pickInstallerAsset,
  isAllowedUrl
}
