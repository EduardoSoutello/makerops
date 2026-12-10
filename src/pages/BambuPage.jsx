import React, { useEffect, useState } from 'react'
import {
  Wifi,
  WifiOff,
  FolderSearch,
  ExternalLink,
  Calculator,
  Save,
  RefreshCw,
  CheckCircle2,
  Thermometer,
  Layers
} from 'lucide-react'
import { dbClient } from '../services/dbClient'

export default function BambuPage({
  filaments = [],
  printerStatus,
  detectedFiles = [],
  onImportFileToCalc,
  onSettingsChanged
}) {
  const [form, setForm] = useState({
    studio_exe_path: 'C:\\Program Files\\Bambu Studio\\bambu-studio.exe',
    watch_folder: '',
    watch_enabled: 0,
    printer_name: 'Bambu Lab',
    printer_ip: '',
    printer_serial: '',
    printer_access_code: '',
    auto_connect: 0,
    auto_deduct_on_finish: 1
  })
  const [folderFiles, setFolderFiles] = useState([])
  const [amsLinks, setAmsLinks] = useState([])
  const [hasAccessCode, setHasAccessCode] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [errorMsg, setErrorMsg] = useState('')

  const loadAll = async () => {
    const [cfg, files, links] = await Promise.all([
      dbClient.bambuGetSettings(),
      dbClient.bambuListWatchFiles(),
      dbClient.bambuListAmsLinks()
    ])
    if (cfg) {
      setForm({
        studio_exe_path: cfg.studio_exe_path || cfg.detected_exe_path || '',
        watch_folder: cfg.watch_folder || '',
        watch_enabled: cfg.watch_enabled ? 1 : 0,
        printer_name: cfg.printer_name || 'Bambu Lab',
        printer_ip: cfg.printer_ip || '',
        printer_serial: cfg.printer_serial || '',
        printer_access_code: '',
        auto_connect: cfg.auto_connect ? 1 : 0,
        auto_deduct_on_finish: cfg.auto_deduct_on_finish !== undefined ? (cfg.auto_deduct_on_finish ? 1 : 0) : 1
      })
      setHasAccessCode(Boolean(cfg.has_access_code))
    }
    setFolderFiles(files || [])
    setAmsLinks(links || [])
  }

  useEffect(() => {
    loadAll()
  }, [detectedFiles.length])

  const notify = (msg) => {
    setErrorMsg('')
    setFeedback(msg)
    setTimeout(() => setFeedback(''), 4500)
  }

  const handleSave = async (e) => {
    if (e) e.preventDefault()
    await dbClient.bambuSaveSettings(form)
    await loadAll()
    if (onSettingsChanged) onSettingsChanged()
    notify('Configurações do Bambu Studio e impressora salvas no banco!')
  }

  const handlePickExe = async () => {
    const res = await dbClient.bambuSelectStudioExe()
    if (res && !res.canceled && res.path) {
      const next = { ...form, studio_exe_path: res.path }
      setForm(next)
      await dbClient.bambuSaveSettings(next)
      notify('Caminho do Bambu Studio atualizado.')
    }
  }

  const handlePickFolder = async () => {
    const res = await dbClient.bambuSelectWatchFolder()
    if (res && !res.canceled && res.path) {
      const next = { ...form, watch_folder: res.path, watch_enabled: 1 }
      setForm(next)
      await dbClient.bambuSaveSettings(next)
      await loadAll()
      notify('Pasta monitorada ativada! Novos arquivos .3mf e .gcode serão detectados automaticamente.')
    }
  }

  const handleToggleWatch = async () => {
    const next = { ...form, watch_enabled: form.watch_enabled ? 0 : 1 }
    setForm(next)
    await dbClient.bambuSaveSettings(next)
    await loadAll()
  }

  const handleConnect = async () => {
    setErrorMsg('')
    const res = await dbClient.bambuConnectPrinter(form)
    if (res?.error) setErrorMsg(res.error)
    else notify('Conectando à impressora Bambu Lab via LAN (MQTT TLS)...')
  }

  const handleDisconnect = async () => {
    await dbClient.bambuDisconnectPrinter()
    notify('Impressora desconectada.')
  }

  const handleImportPath = async (fullPath) => {
    const data = await dbClient.bambuReadLocalFile(fullPath)
    if (!data?.ok) {
      setErrorMsg(data?.error || 'Não foi possível ler o arquivo.')
      return
    }
    if (onImportFileToCalc) onImportFileToCalc(data)
  }

  const handleOpenExisting = async (fullPath) => {
    const res = await dbClient.bambuOpenExistingInStudio(fullPath)
    if (!res?.ok) setErrorMsg(res?.error || 'Não foi possível abrir no Bambu Studio.')
  }

  const handleLinkAms = async (slotKey, filamentId) => {
    const updated = await dbClient.bambuSetAmsLink(slotKey, filamentId ? Number(filamentId) : null)
    setAmsLinks(updated || [])
  }

  const isConnected = Boolean(printerStatus?.connected)
  const isConnecting = Boolean(printerStatus?.connecting)

  return (
    <div className="tm-page">
      <div className="tm-page-header">
        <div>
          <span className="tm-eyebrow">INTEGRAÇÃO DIRETA BAMBU STUDIO &amp; BAMBU LAB</span>
          <h1 className="tm-title">Bambu Studio &amp; Impressora</h1>
          <p className="tm-subtitle">
            Abra peças 3MF direto no Bambu Studio, monitore pastas de projetos fatiados e acompanhe sua impressora/AMS na rede local.
          </p>
        </div>
      </div>

      {feedback && <div className="tm-toast tm-toast-success">{feedback}</div>}
      {(errorMsg || printerStatus?.error) && (
        <div className="tm-toast tm-toast-danger">{errorMsg || printerStatus?.error}</div>
      )}

      {/* 1. BAMBU STUDIO LOCAL + 2. PASTA MONITORADA */}
      <div className="tm-two-col">
        <div className="tm-card">
          <div className="tm-card-header">
            <h2>
              <ExternalLink size={18} /> 1. Abrir no Bambu Studio (1 clique)
            </h2>
            <span className="tm-pill ok">Ativo no Lab 3D</span>
          </div>
          <p className="tm-subtitle" style={{ marginTop: 0, marginBottom: 12 }}>
            Os módulos <strong>Extrusor SVG → 3MF</strong> e <strong>Criador de Chaveiros</strong> já possuem botão para gerar e abrir o <code>.3mf</code> direto no Bambu Studio.
          </p>
          <div className="tm-field">
            <label>Executável do Bambu Studio</label>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                style={{ flex: 1 }}
                value={form.studio_exe_path}
                onChange={(e) => setForm({ ...form, studio_exe_path: e.target.value })}
                placeholder="C:\Program Files\Bambu Studio\bambu-studio.exe"
              />
              <button type="button" className="tm-btn tm-btn-secondary" onClick={handlePickExe}>
                Procurar
              </button>
            </div>
          </div>
          <button
            type="button"
            className="tm-btn tm-btn-primary tm-btn-sm"
            style={{ marginTop: 12 }}
            onClick={handleSave}
          >
            <Save size={14} /> Salvar Caminho
          </button>
        </div>

        <div className="tm-card">
          <div className="tm-card-header">
            <h2>
              <FolderSearch size={18} /> 2. Pasta Monitorada (.3mf / .gcode)
            </h2>
            <span className={`tm-pill ${form.watch_enabled && form.watch_folder ? 'ok' : 'warn'}`}>
              {form.watch_enabled && form.watch_folder ? 'Monitorando' : 'Desativada'}
            </span>
          </div>
          <p className="tm-subtitle" style={{ marginTop: 0, marginBottom: 12 }}>
            Sempre que você exportar um <code>.3mf</code> fatiado do Bambu Studio nessa pasta, o MakerOps detecta e oferece importar na Calculadora 3D.
          </p>
          <div className="tm-field">
            <label>Pasta de Exports / Projetos</label>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                style={{ flex: 1 }}
                readOnly
                value={form.watch_folder || 'Nenhuma pasta selecionada'}
              />
              <button type="button" className="tm-btn tm-btn-secondary" onClick={handlePickFolder}>
                Escolher Pasta
              </button>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <button
              type="button"
              className="tm-btn tm-btn-sm tm-btn-primary"
              disabled={!form.watch_folder}
              onClick={handleToggleWatch}
            >
              {form.watch_enabled ? 'Pausar Monitoramento' : 'Ativar Monitoramento'}
            </button>
            <button type="button" className="tm-btn tm-btn-sm tm-btn-secondary" onClick={loadAll}>
              <RefreshCw size={14} /> Atualizar Lista
            </button>
          </div>
        </div>
      </div>

      {/* Arquivos recentes da pasta monitorada */}
      {form.watch_folder && (
        <div className="tm-card">
          <div className="tm-card-header">
            <h2>Projetos Recentes na Pasta Monitorada</h2>
            <span className="tm-badge">{folderFiles.length} arquivo(s)</span>
          </div>
          {folderFiles.length === 0 ? (
            <p className="tm-empty">
              Nenhum arquivo <code>.3mf</code> ou <code>.gcode</code> encontrado nessa pasta ainda.
            </p>
          ) : (
            <div className="tm-list">
              {folderFiles.slice(0, 8).map((f) => (
                <div key={f.fullPath} className="tm-list-row">
                  <div>
                    <strong>{f.fileName}</strong>
                    <small>
                      {(f.sizeBytes / 1024).toFixed(0)} KB • Atualizado em {f.modifiedAt}
                    </small>
                  </div>
                  <div className="tm-row-actions">
                    <button
                      type="button"
                      className="tm-btn tm-btn-sm tm-btn-primary"
                      onClick={() => handleImportPath(f.fullPath)}
                    >
                      <Calculator size={14} /> Calcular Custo
                    </button>
                    <button
                      type="button"
                      className="tm-btn tm-btn-sm tm-btn-secondary"
                      onClick={() => handleOpenExisting(f.fullPath)}
                    >
                      <ExternalLink size={14} /> Bambu Studio
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 3. IMPRESSORA BAMBU LAB (LAN / MQTT + AMS) */}
      <div className="tm-card">
        <div className="tm-card-header">
          <h2>
            {isConnected ? <Wifi size={18} className="tm-text-green" /> : <WifiOff size={18} />} 3.
            Conexão Direta com Impressora Bambu Lab (LAN / MQTT)
          </h2>
          <span className={`tm-pill ${isConnected ? 'ok' : isConnecting ? 'warn' : 'danger'}`}>
            {isConnected
              ? `Conectada • ${printerStatus.gcodeState}`
              : isConnecting
                ? 'Conectando...'
                : 'Desconectada'}
          </span>
        </div>

        <form onSubmit={handleSave}>
          <div className="tm-form-grid">
            <div className="tm-field">
              <label>Nome da Impressora</label>
              <input
                value={form.printer_name}
                onChange={(e) => setForm({ ...form, printer_name: e.target.value })}
                placeholder="Ex: Bambu A1 / P1S / X1C"
              />
            </div>
            <div className="tm-field">
              <label>IP na Rede Local (LAN)</label>
              <input
                value={form.printer_ip}
                onChange={(e) => setForm({ ...form, printer_ip: e.target.value })}
                placeholder="Ex: 192.168.0.50"
              />
            </div>
            <div className="tm-field">
              <label>Número de Série (Serial)</label>
              <input
                value={form.printer_serial}
                onChange={(e) => setForm({ ...form, printer_serial: e.target.value })}
                placeholder="Ex: 01P00A..."
              />
            </div>
            <div className="tm-field">
              <label>Código de Acesso LAN (Access Code)</label>
              <input
                type="password"
                value={form.printer_access_code}
                onChange={(e) => setForm({ ...form, printer_access_code: e.target.value })}
                placeholder={hasAccessCode ? "•••••••• (salvo — deixe vazio para manter)" : "8 dígitos na tela da impressora"}
              />
            </div>
          </div>

          <div style={{ display: 'flex', gap: 18, marginTop: 12, flexWrap: 'wrap' }}>
            <label className="tm-checkbox-row">
              <input
                type="checkbox"
                checked={Boolean(form.auto_connect)}
                onChange={(e) => setForm({ ...form, auto_connect: e.target.checked ? 1 : 0 })}
              />
              <span>Conectar automaticamente ao abrir o MakerOps</span>
            </label>
            <label className="tm-checkbox-row">
              <input
                type="checkbox"
                checked={Boolean(form.auto_deduct_on_finish)}
                onChange={(e) =>
                  setForm({ ...form, auto_deduct_on_finish: e.target.checked ? 1 : 0 })
                }
              />
              <span>Dar baixa automática nos gramas do estoque quando a impressão concluir</span>
            </label>
          </div>

          <div style={{ display: 'flex', gap: 10, marginTop: 14, flexWrap: 'wrap' }}>
            <button type="submit" className="tm-btn tm-btn-secondary">
              <Save size={15} /> Salvar Dados
            </button>
            {!isConnected ? (
              <button type="button" className="tm-btn tm-btn-primary" onClick={handleConnect}>
                <Wifi size={15} /> Conectar Impressora
              </button>
            ) : (
              <button type="button" className="tm-btn tm-btn-danger-soft" onClick={handleDisconnect}>
                <WifiOff size={15} /> Desconectar
              </button>
            )}
          </div>
        </form>

        {/* Telemetria ao vivo */}
        {isConnected && (
          <div style={{ marginTop: 18 }}>
            <div className="tm-job-metrics">
              <div>
                <span>Trabalho Atual</span>
                <strong>{printerStatus.jobName || 'Em espera'}</strong>
              </div>
              <div>
                <span>Progresso</span>
                <strong className="tm-text-purple">
                  {printerStatus.progress || 0}% ({printerStatus.remainingMinutes || 0} min rest.)
                </strong>
              </div>
              <div>
                <span>
                  <Layers size={12} /> Camadas
                </span>
                <strong>
                  {printerStatus.layerNum || 0} / {printerStatus.totalLayers || 0}
                </strong>
              </div>
              <div>
                <span>
                  <Thermometer size={12} /> Bico / Mesa
                </span>
                <strong>
                  {Math.round(printerStatus.nozzleTemp || 0)}°C /{' '}
                  {Math.round(printerStatus.bedTemp || 0)}°C
                </strong>
              </div>
            </div>

            {/* Slots do AMS */}
            <div className="tm-card-header" style={{ marginTop: 14 }}>
              <h2>Slots do AMS (Vinculação com Estoque de Filamentos)</h2>
              <span className="tm-badge">{printerStatus.amsTrays?.length || 0} slot(s)</span>
            </div>

            {!printerStatus.amsTrays || printerStatus.amsTrays.length === 0 ? (
              <p className="tm-empty">
                Aguardando telemetria do AMS (ou impressora sem AMS conectado).
              </p>
            ) : (
              <div className="tm-spool-grid">
                {printerStatus.amsTrays.map((tray) => {
                  const linked = amsLinks.find((l) => l.slot_key === tray.slotKey)
                  return (
                    <div key={tray.slotKey} className="tm-spool-card">
                      <div className="tm-spool-top">
                        <div className="tm-spool-title">
                          <span className="tm-color-swatch" style={{ background: tray.colorHex }} />
                          <div>
                            <h3>{tray.label}</h3>
                            <small>
                              {tray.material} {tray.subBrand ? `• ${tray.subBrand}` : ''}
                            </small>
                          </div>
                        </div>
                        {tray.remainPercent !== null && (
                          <span className="tm-pill ok">{tray.remainPercent}%</span>
                        )}
                      </div>

                      <div className="tm-field">
                        <label>Bobina vinculada no MakerOps</label>
                        <select
                          value={linked?.filament_id || ''}
                          onChange={(e) => handleLinkAms(tray.slotKey, e.target.value)}
                        >
                          <option value="">-- Não vinculado --</option>
                          {filaments.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.name} ({f.material}) — {Number(f.remaining_weight_g).toFixed(0)}g
                            </option>
                          ))}
                        </select>
                      </div>
                      {linked?.filament_id && (
                        <small className="tm-text-green" style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
                          <CheckCircle2 size={13} /> Sincronizado com o estoque
                        </small>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
