import React, { useEffect, useState } from 'react'
import { QrCode, Wifi, Copy, Check, RefreshCw, Power, ShieldAlert, Smartphone } from 'lucide-react'
import { dbClient } from '../services/dbClient'

export default function MobileAccessPage() {
  const [status, setStatus] = useState(null)
  const [loading, setLoading] = useState(true)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')

  const loadStatus = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await dbClient.lanGetStatus()
      setStatus(res || { running: false, addresses: [] })
    } catch (err) {
      setError(err?.message || 'Não foi possível consultar o servidor LAN.')
      setStatus({ running: false, addresses: [] })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadStatus()
  }, [])

  const handleToggle = async () => {
    setLoading(true)
    setError('')
    try {
      const res = status?.running ? await dbClient.lanStop() : await dbClient.lanStart()
      setStatus(res)
    } catch (err) {
      setError(err?.message || 'Erro ao alterar estado do servidor LAN.')
    } finally {
      setLoading(false)
    }
  }

  const handleSelectIp = async (ip) => {
    setError('')
    try {
      const res = await dbClient.lanSelectIp(ip)
      setStatus(res)
    } catch (err) {
      setError(err?.message || 'Erro ao selecionar IP.')
    }
  }

  const handleRegenerate = async () => {
    setError('')
    try {
      const res = await dbClient.lanRegenerateToken()
      setStatus(res)
    } catch (err) {
      setError(err?.message || 'Erro ao gerar novo token.')
    }
  }

  const handleCopy = () => {
    if (!status?.url) return
    navigator.clipboard.writeText(status.url)
    setCopied(true)
    setTimeout(() => setCopied(false), 2500)
  }

  if (status?.isRemoteClient || !dbClient.isElectron) {
    return (
      <div className="tm-page">
        <div className="tm-page-header">
          <div>
            <span className="tm-eyebrow">ACESSO VIA REDE LOCAL</span>
            <h1 className="tm-title">Conectado pelo Navegador</h1>
            <p className="tm-subtitle">
              Você já está usando o MakerOps conectado em tempo real ao banco SQLite do seu computador na mesma rede Wi-Fi.
            </p>
          </div>
        </div>
        <div className="tm-card" style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <Smartphone size={28} style={{ color: '#22c55e', flexShrink: 0 }} />
          <div>
            <strong>Sessão Mobile / Rede Local ativa</strong>
            <p style={{ margin: '4px 0 0', fontSize: 13, opacity: 0.8 }}>
              Todas as alterações feitas aqui (estoque, filamentos, kW/h, impressões e orçamentos) são gravadas direto no banco de dados do computador.
            </p>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="tm-page">
      <div className="tm-page-header">
        <div>
          <span className="tm-eyebrow">ACESSO MOBILE &amp; REDE LOCAL (WI-FI / LAN)</span>
          <h1 className="tm-title">Acesso via QR Code</h1>
          <p className="tm-subtitle">
            Escaneie o QR Code com o celular ou tablet conectado no mesmo Wi-Fi para consultar e editar estoque, filamentos, kW/h, impressões e usar o Lab 3D em tempo real.
          </p>
        </div>
        <button
          className={`tm-btn ${status?.running ? 'tm-btn-secondary' : 'tm-btn-primary'}`}
          onClick={handleToggle}
          disabled={loading}
        >
          <Power size={16} /> {status?.running ? 'Pausar Servidor LAN' : 'Ativar Servidor LAN'}
        </button>
      </div>

      {error && (
        <div
          className="tm-card"
          style={{
            marginBottom: 16,
            borderColor: 'rgba(239,68,68,0.4)',
            background: 'rgba(239,68,68,0.1)',
            color: '#fca5a5',
            fontSize: 13
          }}
        >
          {error}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 20 }}>
        {/* Card do QR Code */}
        <div className="tm-card" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <QrCode size={18} />
            <strong>Aponte a câmera do celular</strong>
          </div>

          {status?.running && status?.qrDataUrl ? (
            <div style={{ background: '#ffffff', padding: 14, borderRadius: 16, boxShadow: '0 8px 30px rgba(0,0,0,0.35)' }}>
              <img
                src={status.qrDataUrl}
                alt="QR Code de acesso MakerOps na rede local"
                style={{ width: 240, height: 240, display: 'block' }}
              />
            </div>
          ) : (
            <div style={{ width: 240, height: 240, borderRadius: 16, border: '1px dashed rgba(255,255,255,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: 0.7, padding: 16 }}>
              {loading ? 'Iniciando servidor...' : 'Servidor LAN pausado. Clique em "Ativar Servidor LAN".'}
            </div>
          )}

          <span className={`tm-pill ${status?.running ? 'ok' : 'danger'}`}>
            <Wifi size={12} style={{ marginRight: 5 }} />
            {status?.running ? `Online na porta ${status.port}` : 'Offline'}
          </span>

          {status?.running && (
            <div style={{ width: '100%', display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
              <button className="tm-btn tm-btn-primary" onClick={handleCopy}>
                {copied ? <Check size={15} /> : <Copy size={15} />}
                {copied ? 'Link Copiado!' : 'Copiar Link'}
              </button>
              <button className="tm-btn tm-btn-secondary" onClick={handleRegenerate} title="Gera um novo token e desconecta sessões antigas">
                <RefreshCw size={15} /> Novo Token
              </button>
            </div>
          )}
        </div>

        {/* Card de Configuração de Rede & Firewall */}
        <div className="tm-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <h3 style={{ margin: 0 }}>Configuração da Rede Local</h3>

          <div className="tm-field">
            <label>Endereço IP do Computador (Wi-Fi / Ethernet)</label>
            <select
              className="tm-select"
              value={status?.activeIp || ''}
              onChange={(e) => handleSelectIp(e.target.value)}
              style={{ width: '100%' }}
            >
              {(status?.addresses || []).map((a) => (
                <option key={`${a.name}-${a.address}`} value={a.address}>
                  {a.address} — {a.name}{a.isVirtual ? ' (virtual)' : ''}
                </option>
              ))}
            </select>
            <small style={{ opacity: 0.7, fontSize: 12 }}>
              Escolha o IP da rede Wi-Fi / cabo onde o seu celular também está conectado (geralmente começa com 192.168...).
            </small>
          </div>

          {status?.running && (
            <div className="tm-field">
              <label>URL de Acesso Direto (com token seguro)</label>
              <input
                readOnly
                value={status.url || ''}
                onFocus={(e) => e.target.select()}
                style={{ fontFamily: 'monospace', fontSize: 12 }}
              />
            </div>
          )}

          <div
            style={{
              padding: 12,
              borderRadius: 10,
              background: 'rgba(245, 158, 11, 0.1)',
              border: '1px solid rgba(245, 158, 11, 0.3)',
              fontSize: 13,
              lineHeight: 1.5
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, marginBottom: 4, color: '#fbbf24' }}>
              <ShieldAlert size={16} /> Dica sobre Firewall do Windows
            </div>
            Na primeira vez que o celular tentar abrir o link, o Windows Defender pode exibir um aviso pedindo permissão para o <strong>MakerOps</strong>. Marque <strong>Redes privadas</strong> e clique em <strong>Permitir acesso</strong>. O link funciona apenas dentro da sua rede local e usa token único por sessão.
          </div>
        </div>
      </div>
    </div>
  )
}