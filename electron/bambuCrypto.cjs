const crypto = require('crypto')

const CLOUD_CIPHER_PREFIX = 'aesgcm:v1:'
const PBKDF2_ITERATIONS = 100000
const KEY_LENGTH = 32
const SALT_BYTES = 16
const IV_BYTES = 12
const APP_PEPPER = 'makerops-bambu-cloud-v1'

function deriveKey(workspaceUid, salt) {
  const uid = String(workspaceUid || '').trim()
  if (!uid) throw new Error('workspaceUid obrigatório para derivação de chave.')
  return crypto.pbkdf2Sync(`${uid}::${APP_PEPPER}`, salt, PBKDF2_ITERATIONS, KEY_LENGTH, 'sha256')
}

function buildAad(workspaceUid) {
  return Buffer.from(`makerops:bambu:${String(workspaceUid || '').trim()}`, 'utf8')
}

function decodeStrictBase64(value) {
  if (!value || !/^[A-Za-z0-9+/]+=*$/.test(value)) return null
  const buf = Buffer.from(value, 'base64')
  return buf.toString('base64') === value ? buf : null
}

function encryptCloudSecret(plainText, workspaceUid) {
  const raw = String(plainText || '').trim()
  const uid = String(workspaceUid || '').trim()
  if (!raw || !uid) return ''
  if (raw.startsWith(CLOUD_CIPHER_PREFIX)) return raw

  const salt = crypto.randomBytes(SALT_BYTES)
  const iv = crypto.randomBytes(IV_BYTES)
  const key = deriveKey(uid, salt)
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(buildAad(uid))
  const encrypted = Buffer.concat([cipher.update(raw, 'utf8'), cipher.final()])
  const authTag = cipher.getAuthTag()

  return `${CLOUD_CIPHER_PREFIX}${salt.toString('base64')}:${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`
}

function decryptCloudSecret(cipherText, workspaceUid) {
  const raw = String(cipherText || '').trim()
  const uid = String(workspaceUid || '').trim()
  if (!raw || !uid || !raw.startsWith(CLOUD_CIPHER_PREFIX)) return ''

  try {
    const payload = raw.slice(CLOUD_CIPHER_PREFIX.length)
    const parts = payload.split(':')
    if (parts.length !== 4) return ''
    const [saltB64, ivB64, tagB64, dataB64] = parts
    const salt = decodeStrictBase64(saltB64)
    const iv = decodeStrictBase64(ivB64)
    const authTag = decodeStrictBase64(tagB64)
    const encrypted = decodeStrictBase64(dataB64)
    if (!salt || !iv || !authTag || !encrypted) return ''
    if (salt.length !== SALT_BYTES || iv.length !== IV_BYTES || authTag.length !== 16) return ''

    const key = deriveKey(uid, salt)
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv)
    decipher.setAAD(buildAad(uid))
    decipher.setAuthTag(authTag)
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()])
    return decrypted.toString('utf8')
  } catch {
    return ''
  }
}

module.exports = {
  CLOUD_CIPHER_PREFIX,
  encryptCloudSecret,
  decryptCloudSecret
}
