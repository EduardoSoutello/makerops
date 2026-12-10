import React, { useEffect, useRef, useState } from 'react'
import {
  Cloud,
  Lock,
  Mail,
  LogIn,
  UserPlus,
  AlertTriangle,
  ShieldCheck,
  UploadCloud,
  HardDrive,
  X,
  Users,
  Trash2,
  FileUp
} from 'lucide-react'
import {
  isFirebaseConfigured,
  loginWithEmail,
  registerWithEmail,
  loginWithGoogle,
  logoutFirebase
} from '../services/firebaseConfig'
import { dbClient } from '../services/dbClient'

export default function CloudAuthView({
  mode = 'web-gate',
  user = null,
  storageMode = 'local',
  onClose,
  onAuthChanged,
  onSkipPreview
}) {
  const configured = isFirebaseConfigured()
  const [isRegister, setIsRegister] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [memberEmailInput, setMemberEmailInput] = useState('')
  const [members, setMembers] = useState([])
  const [workspaceInfo, setWorkspaceInfo] = useState(dbClient.getWorkspaceInfo())
  const fileInputRef = useRef(null)

  const refreshSharing = async () => {
    if (!user) return
    setWorkspaceInfo(dbClient.getWorkspaceInfo())
    try {
      const cfg = await dbClient.getSharingConfig()
      setMembers(cfg.memberEmails || [])
    } catch {
      // ignora se sem permissão
    }
  }

  useEffect(() => {
    refreshSharing()
  }, [user?.uid])

  const handleAddMember = async (e) => {
    e.preventDefault()
    setError('')
    setInfo('')
    if (!memberEmailInput.trim()) return
    setLoading(true)
    try {
      const res = await dbClient.addWorkspaceMember(memberEmailInput)
      setMembers(res.memberEmails || [])
      setMemberEmailInput('')
      setInfo('Acesso liberado! Quando essa pessoa entrar com esse e-mail, verá os mesmos dados em tempo real.')
    } catch (err) {
      setError(err?.message || 'Não foi possível adicionar o e-mail.')
    } finally {
      setLoading(false)
    }
  }

  const handleRemoveMember = async (emailToRemove) => {
    setError('')
    setInfo('')
    setLoading(true)
    try {
      const res = await dbClient.removeWorkspaceMember(emailToRemove)
      setMembers(res.memberEmails || [])
      setInfo(`Acesso removido para ${emailToRemove}.`)
    } catch (err) {
      setError(err?.message || 'Não foi possível remover o acesso.')
    } finally {
      setLoading(false)
    }
  }

  const handleSwitchWorkspace = (choice) => {
    const next = dbClient.setWorkspaceChoice(choice)
    setWorkspaceInfo(next)
    setInfo(
      choice === 'shared'
        ? `Conectado ao espaço compartilhado de ${next.ownerEmail}.`
        : 'Alternado para o seu espaço pessoal.'
    )
    if (onAuthChanged) onAuthChanged()
  }

  const handleImportJsonFile = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    setError('')
    setInfo('')
    setLoading(true)
    try {
      const text = await file.text()
      const parsed = JSON.parse(text)
      const res = await dbClient.importSnapshotToCloud(parsed)
      setInfo(
        `Backup importado com sucesso! ${res.filaments} filamento(s), ${res.inventory} item(ns) de estoque e ${res.jobs} impressão(ões) sincronizados.`
      )
      if (onAuthChanged) onAuthChanged()
    } catch (err) {
      setError(err?.message || 'Arquivo JSON inválido ou erro ao importar.')
    } finally {
      setLoading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setInfo('')
    if (!email.trim() || password.length < 6) {
      setError('Informe um e-mail válido e uma senha com pelo menos 6 caracteres.')
      return
    }
    setLoading(true)
    try {
      if (isRegister) {
        await registerWithEmail(email, password)
      } else {
        await loginWithEmail(email, password)
      }
      if (dbClient.isElectron) {
        dbClient.setDesktopStorageMode('firebase')
      }
      if (onAuthChanged) onAuthChanged()
    } catch (err) {
      const code = err?.code || ''
      if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found')) {
        setError('E-mail ou senha incorretos.')
      } else if (code.includes('email-already-in-use')) {
        setError('Este e-mail já está cadastrado. Tente fazer login.')
      } else {
        setError(err?.message || 'Erro ao autenticar no Firebase.')
      }
    } finally {
      setLoading(false)
    }
  }

  const handleGoogle = async () => {
    setError('')
    setInfo('')
    setLoading(true)
    try {
      await loginWithGoogle()
      if (dbClient.isElectron) {
        dbClient.setDesktopStorageMode('firebase')
      }
      if (onAuthChanged) onAuthChanged()
    } catch (err) {
      setError(err?.message || 'Não foi possível entrar com o Google.')
    } finally {
      setLoading(false)
    }
  }

  const handleMigrate = async () => {
    setError('')
    setInfo('')
    setLoading(true)
    try {
      const res = await dbClient.migrateLocalToCloud()
      setInfo(
        'Migração concluída! Enviados: ' +
          res.filaments +
          ' filamentos, ' +
          res.inventory +
          ' itens de estoque e ' +
          res.jobs +
          ' impressões (credenciais da Bambu Lab permaneceram 100% locais).'
      )
      if (onAuthChanged) onAuthChanged()
    } catch (err) {
      setError(err?.message || 'Erro ao migrar dados locais para o Firebase.')
    } finally {
      setLoading(false)
    }
  }

  const handleSwitchMode = (nextMode) => {
    dbClient.setDesktopStorageMode(nextMode)
    if (onAuthChanged) onAuthChanged()
    setInfo(nextMode === 'firebase' ? 'Modo Nuvem (Firebase) ativado.' : 'Modo Local (SQLite) ativado.')
  }

  const isModal = mode === 'desktop-modal'

  return (
    <div
      style={{
        minHeight: isModal ? 'auto' : '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        background: isModal ? 'rgba(0,0,0,0.72)' : 'radial-gradient(circle at top, #1b1635 0%, #0b0c12 65%)',
        position: isModal ? 'fixed' : 'relative',
        inset: isModal ? 0 : 'auto',
        zIndex: isModal ? 1200 : 1
      }}
    >
      <div
        className="tm-card"
        style={{
          width: '100%',
          maxWidth: 460,
          padding: 28,
          position: 'relative',
          border: '1px solid rgba(139,92,246,0.35)',
          boxShadow: '0 20px 60px rgba(0,0,0,0.55)'
        }}
      >
        {isModal && onClose && (
          <button
            type="button"
            className="tm-btn tm-btn-sm tm-btn-secondary"
            onClick={onClose}
            style={{ position: 'absolute', top: 14, right: 14, padding: 6 }}
            title="Fechar"
          >
            <X size={16} />
          </button>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 18 }}>
          <img
            src="./assets/makerops-icon.png"
            alt="MakerOps"
            style={{ width: 44, height: 44, borderRadius: 12, background: '#fff', padding: 2 }}
          />
          <div>
            <h2 style={{ margin: 0, fontSize: 20 }}>MakerOps Cloud</h2>
            <span style={{ fontSize: 12, opacity: 0.75 }}>
              Sincronização em nuvem via Firebase Auth &amp; Firestore
            </span>
          </div>
        </div>

        {!configured ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div
              style={{
                padding: 14,
                borderRadius: 12,
                background: 'rgba(245,158,11,0.12)',
                border: '1px solid rgba(245,158,11,0.35)',
                display: 'flex',
                gap: 10,
                fontSize: 13,
                lineHeight: 1.5
              }}
            >
              <AlertTriangle size={18} style={{ color: '#fbbf24', flexShrink: 0, marginTop: 2 }} />
              <div>
                <strong>Firebase ainda não configurado neste ambiente.</strong>
                <p style={{ margin: '6px 0 0', opacity: 0.9 }}>
                  Configure as variáveis <code>VITE_FIREBASE_*</code> no painel da Vercel (ou em <code>.env.local</code>) para habilitar o login e o banco na nuvem.
                </p>
              </div>
            </div>
            {!isModal && onSkipPreview && (
              <button type="button" className="tm-btn tm-btn-primary" onClick={onSkipPreview}>
                Abrir Ferramentas Lab 3D (Modo Offline/Prévia)
              </button>
            )}
          </div>
        ) : user ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div
              style={{
                padding: 12,
                borderRadius: 10,
                background: 'rgba(34,197,94,0.1)',
                border: '1px solid rgba(34,197,94,0.3)',
                fontSize: 13
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, color: '#4ade80' }}>
                <ShieldCheck size={16} /> Conectado como {user.email}
              </div>
              <div style={{ marginTop: 4, opacity: 0.85 }}>
                Modo ativo: <strong>{storageMode === 'firebase' ? 'Firebase Nuvem' : 'SQLite Local'}</strong>
              </div>
              {workspaceInfo?.isShared && (
                <div style={{ marginTop: 4, color: '#93c5fd' }}>
                  Espaço compartilhado de: <strong>{workspaceInfo.ownerEmail}</strong>
                </div>
              )}
            </div>

            {workspaceInfo?.sharedOffer && (
              <div
                style={{
                  padding: 12,
                  borderRadius: 10,
                  background: 'rgba(59,130,246,0.1)',
                  border: '1px solid rgba(59,130,246,0.3)',
                  fontSize: 12,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8
                }}
              >
                <div>
                  Você tem acesso compartilhado ao estoque de{' '}
                  <strong>{workspaceInfo.sharedOffer.ownerEmail}</strong>.
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <button
                    type="button"
                    className={'tm-btn tm-btn-sm ' + (workspaceInfo.isShared ? 'tm-btn-primary' : 'tm-btn-secondary')}
                    onClick={() => handleSwitchWorkspace('shared')}
                  >
                    Espaço Compartilhado
                  </button>
                  <button
                    type="button"
                    className={'tm-btn tm-btn-sm ' + (!workspaceInfo.isShared ? 'tm-btn-primary' : 'tm-btn-secondary')}
                    onClick={() => handleSwitchWorkspace('own')}
                  >
                    Meu Espaço
                  </button>
                </div>
              </div>
            )}

            {!workspaceInfo?.isShared && (
              <div
                style={{
                  padding: 12,
                  borderRadius: 10,
                  background: 'rgba(139,92,246,0.08)',
                  border: '1px solid rgba(139,92,246,0.28)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: 13 }}>
                  <Users size={15} /> Compartilhar acesso (Equipe)
                </div>
                <small style={{ opacity: 0.78, fontSize: 12 }}>
                  Adicione o e-mail de quem vai acessar e editar o mesmo estoque, filamentos e impressões que você.
                </small>
                <form onSubmit={handleAddMember} style={{ display: 'flex', gap: 8 }}>
                  <input
                    type="email"
                    className="tm-input"
                    placeholder="email@parceira.com"
                    value={memberEmailInput}
                    onChange={(e) => setMemberEmailInput(e.target.value)}
                    style={{ flex: 1 }}
                  />
                  <button type="submit" className="tm-btn tm-btn-sm tm-btn-primary" disabled={loading}>
                    Adicionar
                  </button>
                </form>
                {members.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {members.map((email) => (
                      <div
                        key={email}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '6px 10px',
                          borderRadius: 8,
                          background: 'rgba(255,255,255,0.04)',
                          fontSize: 12
                        }}
                      >
                        <span>{email}</span>
                        <button
                          type="button"
                          className="tm-btn tm-btn-sm tm-btn-secondary"
                          style={{ padding: '4px 8px' }}
                          disabled={loading}
                          onClick={() => handleRemoveMember(email)}
                          title="Remover acesso"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <small style={{ opacity: 0.65, fontSize: 12 }}>Nenhuma outra pessoa com acesso ainda.</small>
                )}
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              style={{ display: 'none' }}
              onChange={handleImportJsonFile}
            />
            <button
              type="button"
              className="tm-btn tm-btn-secondary"
              disabled={loading}
              onClick={() => fileInputRef.current?.click()}
            >
              <FileUp size={15} /> {loading ? 'Importando...' : 'Importar Backup JSON → Nuvem'}
            </button>

            {dbClient.isElectron && (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <button
                    type="button"
                    className={'tm-btn ' + (storageMode !== 'firebase' ? 'tm-btn-primary' : 'tm-btn-secondary')}
                    onClick={() => handleSwitchMode('local')}
                  >
                    <HardDrive size={15} /> Usar SQLite Local
                  </button>
                  <button
                    type="button"
                    className={'tm-btn ' + (storageMode === 'firebase' ? 'tm-btn-primary' : 'tm-btn-secondary')}
                    onClick={() => handleSwitchMode('firebase')}
                  >
                    <Cloud size={15} /> Usar Firebase
                  </button>
                </div>

                <button
                  type="button"
                  className="tm-btn tm-btn-secondary"
                  disabled={loading}
                  onClick={handleMigrate}
                >
                  <UploadCloud size={15} /> {loading ? 'Migrando...' : 'Migrar dados do SQLite Local → Firebase'}
                </button>
                <small style={{ opacity: 0.72, fontSize: 12 }}>
                  Suas credenciais da impressora Bambu Lab (Access Code e caminhos locais) permanecem 100% locais e nunca são enviadas à nuvem.
                </small>
              </>
            )}

            {info && <div style={{ color: '#4ade80', fontSize: 13 }}>{info}</div>}
            {error && <div style={{ color: '#f87171', fontSize: 13 }}>{error}</div>}

            <button
              type="button"
              className="tm-btn tm-btn-secondary"
              onClick={async () => {
                await logoutFirebase()
                if (onAuthChanged) onAuthChanged()
              }}
            >
              Sair da conta Firebase
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="tm-field">
              <label>
                <Mail size={13} /> E-mail
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="voce@exemplo.com"
                required
              />
            </div>

            <div className="tm-field">
              <label>
                <Lock size={13} /> Senha
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Mínimo 6 caracteres"
                required
              />
            </div>

            {error && (
              <div style={{ color: '#f87171', fontSize: 13, background: 'rgba(239,68,68,0.1)', padding: '8px 10px', borderRadius: 8 }}>
                {error}
              </div>
            )}

            <button type="submit" className="tm-btn tm-btn-primary" disabled={loading}>
              {isRegister ? <UserPlus size={16} /> : <LogIn size={16} />}
              {loading ? 'Aguarde...' : isRegister ? 'Criar Conta' : 'Entrar'}
            </button>

            <button type="button" className="tm-btn tm-btn-secondary" disabled={loading} onClick={handleGoogle}>
              <Cloud size={16} /> Entrar com Google
            </button>

            <button
              type="button"
              className="tm-btn tm-btn-sm tm-btn-secondary"
              onClick={() => {
                setIsRegister((v) => !v)
                setError('')
              }}
              style={{ marginTop: 4 }}
            >
              {isRegister ? 'Já tenho conta — fazer login' : 'Não tem conta? Criar conta agora'}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
