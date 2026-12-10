import React from 'react'
import { Globe, Mail, Phone, MapPin, Clock, ExternalLink, Sparkles, Code2, Palette } from 'lucide-react'

const CONTACTS = [
  {
    label: 'WhatsApp',
    value: '+55 (41) 9720-8372',
    href: 'https://wa.me/554197208372',
    icon: Phone,
    accent: '#22c55e'
  },
  {
    label: 'Instagram',
    value: '@tentak.tec',
    href: 'https://www.instagram.com/tentak.tec/',
    icon: Globe,
    accent: '#e879f9'
  },
  {
    label: 'E-mail Oficial',
    value: 'contato@tentak.group',
    href: 'mailto:contato@tentak.group',
    icon: Mail,
    accent: '#38bdf8'
  },
  {
    label: 'Site Oficial',
    value: 'tentak.group / tentak.com.br',
    href: 'https://tentak.group',
    icon: Globe,
    accent: '#a78bfa'
  }
]

const FOUNDERS = [
  {
    name: 'Eduardo Soutello',
    role: 'Tecnologia & Desenvolvimento',
    bio: 'Engenheiro da Computação e especialista em Inteligência Artificial, responsável por transformar estratégia em tecnologia. Desenvolve arquiteturas escaláveis, seguras e de alto desempenho, criando sistemas inteligentes que conectam inovação, automação e resultados para os negócios.',
    portfolio: 'https://eduardosoutello.github.io/',
    accent: '#38bdf8',
    icon: Code2
  },
  {
    name: 'Adrielli Pereira',
    role: 'Artes Digitais & Marketing',
    bio: 'Artista visual e estrategista criativa, graduada em Publicidade e Propaganda e pós-graduada em Marketing Estratégico e Inteligência Digital. Une design, branding e estratégia para construir marcas memoráveis, experiências intuitivas e narrativas digitais que geram conexão e resultados.',
    portfolio: 'https://adrielli-pereira.vercel.app/',
    accent: '#c084fc',
    icon: Palette
  }
]

export default function AboutPage() {
  return (
    <div className="tm-page">
      <div className="tm-page-header">
        <div>
          <span className="tm-eyebrow">IDENTIDADE &amp; CONTATOS OFICIAIS</span>
          <h1 className="tm-title">Quem Somos Nós</h1>
          <p className="tm-subtitle">
            Conectando inteligência técnica à expressão criativa.
          </p>
        </div>
      </div>

      {/* Hero Institucional Tentak */}
      <div className="tm-card" style={{ display: 'flex', flexWrap: 'wrap', gap: 24, alignItems: 'center', marginBottom: 20 }}>
        <div
          style={{
            width: 112,
            height: 112,
            borderRadius: 20,
            background: 'rgba(255,255,255,0.04)',
            border: '1px solid rgba(139, 92, 246, 0.3)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 14,
            flexShrink: 0
          }}
        >
          <img
            src="./assets/LogoTentak.png"
            alt="Logo Oficial Tentak"
            style={{ width: '100%', height: '100%', objectFit: 'contain' }}
          />
        </div>

        <div style={{ flex: '1 1 320px' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#c084fc', fontWeight: 600, marginBottom: 6 }}>
            <Sparkles size={14} /> TENTAK — SOLUÇÕES COMPLETAS
          </div>
          <h2 style={{ margin: '0 0 8px' }}>Uma estrutura inteligente focada em soluções completas</h2>
          <p style={{ margin: '0 0 10px', lineHeight: 1.6, opacity: 0.9 }}>
            Inspirados pela inteligência, flexibilidade e alcance multifacetado do polvo, nascemos para quebrar a barreira entre o código e o design. Na <strong>Tentak</strong>, acreditamos que engenharia robusta e estética premium não devem existir isoladamente.
          </p>
          <p style={{ margin: 0, lineHeight: 1.6, opacity: 0.85 }}>
            Combinamos arquitetura de software de alta escala, automação, manufatura aditiva (Lab 3D) e design de vanguarda para criar produtos digitais e físicos que funcionam com precisão e encantam quem usa.
          </p>
        </div>
      </div>

      {/* Contatos Oficiais */}
      <div className="tm-card" style={{ marginBottom: 20 }}>
        <h3 style={{ marginTop: 0, marginBottom: 14 }}>Contatos Oficiais da Tentak</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
          {CONTACTS.map((c) => {
            const Icon = c.icon
            return (
              <a
                key={c.label}
                href={c.href}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  padding: '12px 14px',
                  borderRadius: 12,
                  background: 'rgba(255,255,255,0.03)',
                  border: '1px solid rgba(255,255,255,0.09)',
                  textDecoration: 'none',
                  color: 'inherit'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <Icon size={18} style={{ color: c.accent, flexShrink: 0 }} />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 11, opacity: 0.7 }}>{c.label}</div>
                    <div style={{ fontWeight: 600, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {c.value}
                    </div>
                  </div>
                </div>
                <ExternalLink size={14} style={{ opacity: 0.6, flexShrink: 0 }} />
              </a>
            )
          })}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, marginTop: 14, fontSize: 13, opacity: 0.8 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <MapPin size={15} style={{ color: '#c084fc' }} /> Curitiba, PR — Atendimento Global
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Clock size={15} style={{ color: '#38bdf8' }} /> Segunda a Sexta, 9h às 18h
          </span>
        </div>
      </div>

      {/* Fundadores */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
        {FOUNDERS.map((f) => {
          const Icon = f.icon
          return (
            <div key={f.name} className="tm-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Icon size={20} style={{ color: f.accent }} />
                <div>
                  <strong style={{ fontSize: 16, display: 'block' }}>{f.name}</strong>
                  <span style={{ fontSize: 12, color: f.accent, fontWeight: 600 }}>{f.role}</span>
                </div>
              </div>
              <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, opacity: 0.85, flex: 1 }}>
                {f.bio}
              </p>
              <div>
                <a
                  href={f.portfolio}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="tm-btn tm-btn-secondary"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, textDecoration: 'none' }}
                >
                  Ver Portfólio <ExternalLink size={14} />
                </a>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}