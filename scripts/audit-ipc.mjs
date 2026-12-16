import fs from 'node:fs'
import path from 'node:path'

const preload = fs.readFileSync(path.resolve('electron/preload.cjs'), 'utf8')
const main = fs.readFileSync(path.resolve('electron/main.cjs'), 'utf8')

const invoked = [...preload.matchAll(/ipcRenderer\.(?:invoke|send)\(['"]([^'"]+)['"]/g)].map((m) => m[1])
const handled = new Set([...main.matchAll(/ipcMain\.(?:handle|on)\(['"]([^'"]+)['"]/g)].map((m) => m[1]))
const missing = invoked.filter((c) => !handled.has(c))

console.log(`IPC Audit: ${invoked.length} preload channels, ${handled.size} main handlers, ${missing.length} missing`)
if (missing.length > 0) {
  console.error('Missing IPC handlers:', missing)
  process.exit(1)
}
