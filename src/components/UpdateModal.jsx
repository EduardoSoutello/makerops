import React, { useMemo, useState } from 'react'
import { Download, Sparkles, ChevronDown, ChevronUp, ExternalLink, X, ShieldCheck, AlertTriangle } from 'lucide-react'

function formatBytesMB(bytes) {
  const n = Number(bytes) || 0
  if (n <= 0) return ''
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

function formatReleaseDate(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

function renderInlineBold(text) {
  const parts = String(text || '').split(/(\*\*[^*]+\*\*|`[^`]+`)/g)
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={idx}
          style={{
            background: 'rgba(255,255,255,0.08)',
            padding: '1px 5px',
            borderRadius: 4,
            fontSize: '0.84em'
          }}
        >
          {part.slice(1, -1)}
        </code>
      )
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>
  })
}

function ReleaseNotesView({ notes }) {
  const blocks = useMemo(() => {
    const raw = String(notes || '').trim()
    if (!raw) return []
    return raw.split(/\r?\n/).map((line) => line.trim())
  }, [notes])

  if (blocks.length === 0) {
    return (
      <p style={{ margin: 0, opacity: 0.8, fontSize: '0.88rem' }}>
        Esta versão traz melhorias gerais, correções de estabilidade e novos recursos para o MakerOps.
      </p>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: '0.88rem', lineHeight: 1.5 }}>
      {blocks.map((line, idx) => {
        if (!line) return <div key={idx} style={{ height: 4 }} />
        if (line.startsWith('### ')) {
          return (
            <h4 key={idx} style={{ margin: '6px 0 2px', fontSize: '0.92rem', color: '#c084fc' }}>
              {renderInlineBold(line.slice(4))}
            </h4>
          )
        }
        if (line.startsWith('## ')) {
          return (
            <h3 key={idx} style={{ margin: '8px 0 2px', fontSize: '0.98rem', color: '#e9d5ff' }}>
              {renderInlineBold(line.slice(3))}
            </h3>
          )
        }
        if (line.startsWith('- ') || line.startsWith('* ')) {
          return (
            <div key={idx} style={{ display: 'flex', gap: 8, paddingLeft: 4 }}>
              <span style={{ color: '#a855f7', fontWeight: 700 }}>•</span>
              <span>{renderInlineBold(line.slice(2))}</span>
            </div>
          )
        }
        return (
          <p key={idx} style={{ margin: 0, opacity: 0.92 }}>
            {renderInlineBold(line)}
          </p>
        )
      })}
    </div>
  )
}

export default function UpdateModal({
  updateInfo,
  progress,
  error,
  onAccept,
  onCancelDownload,
  onLater,
  onIgnoreVersion,
  onOpenReleasePage
}) {
  const [showDetails, setShowDetails] = useState(false)

  if (!updateInfo) return null

  const isBusy =
    progress && (progress.stage === 'downloading' || progress.stage === 'verifying' || progress.stage === 'installing')
  const percent = Math.max(0, Math.min(100, Number(progress?.percent) || 0))
  const sizeLabel = formatBytesMB(updateInfo.assetSize)
  const dateLabel = formatReleaseDate(updateInfo.publishedAt)

  return (
    <div
      className="tm-modal-backdrop"
      style={{ zIndex: 9999 }}
      onClick={() => {
        if (!isBusy && onLater) onLater()
      }}
    >
      <div
        className="tm-modal"
        style={{
          maxWidth: 560,
          width: '92%',
          border: '1px solid rgba(168, 85, 247, 0.45)',
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.55)'
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div
              style={{
                width: 42,
                height: 42,
                borderRadius: 12,
                background: 'linear-gradient(135deg, rgba(168,85,247,0.3), rgba(56,189,248,0.25))',
                border: '1px solid rgba(168,85,247,0.5)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#d8b4fe',
                flexShrink: 0
              }}
            >
              <Sparkles size={20} />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: '1.15rem' }}>Nova atualização disponível</h2>
              <div style={{ fontSize: '0.84rem', opacity: 0.85, marginTop: 3 }}>
                MakerOps <strong>v{updateInfo.currentVersion}</strong> →{' '}
                <strong style={{ color: '#c084fc' }}>v{updateInfo.latestVersion}</strong>
                {sizeLabel ? ` • ${sizeLabel}` : ''}
                {dateLabel ? ` • ${dateLabel}` : ''}
              </div>
            </div>
          </div>
          {!isBusy && (
            <button type="button" className="tm-icon-btn" onClick={onLater} title="Fechar">
              <X size={18} />
            </button>
          )}
        </div>

        <p style={{ margin: '14px 0 12px', fontSize: '0.92rem', lineHeight: 1.5, opacity: 0.92 }}>
          Uma nova versão do <strong>MakerOps</strong> está pronta para download. Ao aceitar, o instalador será baixado
          automaticamente e executado preservando todos os seus dados, filamentos e configurações.
        </p>

        <div style={{ marginBottom: 14 }}>
          <button
            type="button"
            className="tm-btn tm-btn-sm tm-btn-secondary"
            onClick={() => setShowDetails((prev) => !prev)}
            style={{ width: '100%', justifyContent: 'space-between' }}
          >
            <span>Saiba mais: o que há de novo nesta atualização</span>
            {showDetails ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>

          {showDetails && (
            <div
              style={{
                marginTop: 10,
                padding: '12px 14px',
                borderRadius: 10,
                background: 'rgba(15, 23, 42, 0.65)',
                border: '1px solid rgba(148, 163, 184, 0.2)',
                maxHeight: 240,
                overflowY: 'auto'
              }}
            >
              <ReleaseNotesView notes={updateInfo.releaseNotes} />
              {updateInfo.releaseUrl && onOpenReleasePage && (
                <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid rgba(148,163,184,0.16)' }}>
                  <button
                    type="button"
                    className="tm-link-btn"
                    onClick={() => onOpenReleasePage(updateInfo.releaseUrl)}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.84rem' }}
                  >
                    <ExternalLink size={14} /> Ver página completa da versão no GitHub
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {isBusy && (
          <div
            style={{
              padding: '12px 14px',
              borderRadius: 10,
              background: 'rgba(168, 85, 247, 0.1)',
              border: '1px solid rgba(168, 85, 247, 0.35)',
              marginBottom: 14
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.86rem', marginBottom: 8 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                {progress.stage === 'verifying' ? <ShieldCheck size={15} /> : <Download size={15} />}
                {progress.message || 'Baixando atualização...'}
              </span>
              <strong>{percent}%</strong>
            </div>
            <div
              style={{
                width: '100%',
                height: 8,
                borderRadius: 999,
                background: 'rgba(255,255,255,0.1)',
                overflow: 'hidden'
              }}
            >
              <div
                style={{
                  width: `${percent}%`,
                  height: '100%',
                  background: 'linear-gradient(90deg, #a855f7, #38bdf8)',
                  transition: 'width 150ms ease'
                }}
              />
            </div>
            {progress.totalBytes > 0 && progress.stage === 'downloading' && (
              <div style={{ fontSize: '0.78rem', opacity: 0.78, marginTop: 6 }}>
                {formatBytesMB(progress.downloadedBytes)} de {formatBytesMB(progress.totalBytes)}
              </div>
            )}
          </div>
        )}

        {error && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '10px 12px',
              borderRadius: 10,
              background: 'rgba(239, 68, 68, 0.14)',
              border: '1px solid rgba(239, 68, 68, 0.35)',
              color: '#fca5a5',
              fontSize: '0.85rem',
              marginBottom: 14
            }}
          >
            <AlertTriangle size={16} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {!isBusy ? (
            <button
              type="button"
              className="tm-link-btn"
              style={{ fontSize: '0.82rem', opacity: 0.78 }}
              onClick={() => onIgnoreVersion && onIgnoreVersion(updateInfo.latestVersion)}
            >
              Ignorar v{updateInfo.latestVersion}
            </button>
          ) : (
            <span style={{ fontSize: '0.8rem', opacity: 0.78 }}>
              Não feche o app durante o download.
            </span>
          )}

          <div style={{ display: 'flex', gap: 8 }}>
            {isBusy ? (
              progress.stage === 'downloading' && onCancelDownload && (
                <button type="button" className="tm-btn tm-btn-secondary" onClick={onCancelDownload}>
                  Cancelar
                </button>
              )
            ) : (
              <>
                <button type="button" className="tm-btn tm-btn-secondary" onClick={onLater}>
                  Mais tarde
                </button>
                <button type="button" className="tm-btn tm-btn-primary" onClick={onAccept}>
                  <Download size={16} /> Atualizar agora
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
