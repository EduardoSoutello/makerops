# MakerOps — Gestão Completa para Impressão 3D

![Platform](https://img.shields.io/badge/Platform-Windows%20x64-0078D6?style=for-the-badge&logo=windows)
![Electron](https://img.shields.io/badge/Electron-42-47848F?style=for-the-badge&logo=electron&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?style=for-the-badge&logo=react&logoColor=black)
![SQLite](https://img.shields.io/badge/SQLite-Local%20%2B%20Firebase-003B57?style=for-the-badge&logo=sqlite&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-22c55e?style=for-the-badge)

**MakerOps** é um aplicativo desktop (Windows) desenvolvido para makers e estúdios de impressão 3D controlarem todo o ciclo de produção em um só lugar: **orçamentos, precificação inteligente, estoque de filamentos em gramas, insumos gerais, cálculo real de kW/h, integração ao vivo com impressoras Bambu Lab (MQTT + FTPS + AMS), acesso mobile por QR Code na rede local e o Laboratório 3D Tentak**.

---

## Download (Windows)

Baixe o instalador oficial diretamente pela página de Releases do GitHub:

| Versão | Arquivo | Descrição | Link Direto |
| :--- | :--- | :--- | :--- |
| **v1.0.0** | `MakerOps-Setup-1.0.0.exe` | Instalador completo para Windows (x64) com atalho na Área de Trabalho e preservação de dados em atualizações | [**Baixar MakerOps Setup (.exe)**](https://github.com/EduardoSoutello/makerops/releases/download/v1.0.0/MakerOps-Setup-1.0.0.exe) |

> **Ver todas as versões:** [GitHub Releases](https://github.com/EduardoSoutello/makerops/releases)
>
> **Nota do Windows SmartScreen:** por ser um aplicativo open-source sem certificado pago de assinatura de código, o Windows pode exibir o aviso *"O Windows protegeu o computador"*. Clique em **Mais informações** → **Executar assim mesmo**.

---

## Principais Funcionalidades

### Gestão de Produção & Estoque
- **Painel Geral (Dashboard):** resumo consolidado da tarifa real de kW/h, estoque total de filamentos (g/kg), insumos gerais, alertas de reposição, faturamento, lucro líquido e backup rápido em 1 clique.
- **Energia (kW/h):** calcula o custo real do kW/h a partir da sua conta de luz (`(Fatura + Taxas) ÷ kWh`) ou valor manual, mantém histórico e alimenta automaticamente a Calculadora 3D.
- **Filamentos (Controle em Gramas):** cadastro completo de bobinas (material, marca, cor visual, R$/kg, peso inicial, saldo restante e alerta mínimo), baixa rápida, reposição e extrato detalhado de movimentações.
- **Estoque Geral com Custo Médio Ponderado:** controle de argolas, ímãs, parafusos, embalagens e outros insumos com reposição por lotes e recálculo automático do custo médio ponderado.
- **Impressões 3D & Orçamentos:** acompanhe pedidos em qualquer etapa (`Orçamento`, `Na Fila`, `Imprimindo`, `Concluído`, `Cancelado`), dê **baixa automática** ou **estorne** filamentos e insumos, e clique em **Editar Orçamento** para reabrir o registro completo direto na **Calculadora 3D** (com recálculo em tempo real e datas no fuso horário local).
- **Histórico de Saídas:** linha do tempo unificada de todas as movimentações de filamentos e insumos (manuais, por orçamento ou automáticas da impressora).

### Integração Bambu Studio & Bambu Lab
- **Monitoramento ao vivo via LAN (MQTT TLS):** acompanha progresso, temperaturas, camada atual, tempo restante e bandejas do AMS em tempo real.
- **Leitura automática de `.3mf` via FTPS:** ao concluir uma impressão (`RUNNING → FINISH`), o MakerOps baixa o arquivo `.gcode.3mf` direto da impressora com timeout por inatividade (suportando arquivos grandes), extrai os gramas exatos por slot do AMS e dá **baixa automática** nas bobinas vinculadas com trava anti-duplicidade.
- **Pasta Monitorada & Abertura em 1 Clique:** detecta novos arquivos `.3mf` / `.gcode` e envia direto para a Calculadora 3D, além de abrir projetos no Bambu Studio.

### Laboratório 3D Tentak Integrado
- **Calculadora de Custos 3D:** leitura de `.3mf` / `.stl` / `.gcode`, visualizador 3D interativo (Three.js), múltiplos filamentos vinculados ao estoque, insumos do Estoque Geral, pintura/acabamento, margem de lucro, orçamento pronto para WhatsApp e edição direta de orçamentos salvos.
- **Imagem → SVG:** vetorizador integrado para logotipos e silhuetas.
- **Extrusor SVG → 3MF:** gera modelos 3D prontos para fatiar a partir de SVGs.
- **Criador de Chaveiros 3D:** montagem rápida de chaveiros personalizados com base, argola e envio direto para a Calculadora 3D.

### Acesso Mobile & Sincronização
- **Acesso Mobile na Rede Local (QR Code):** servidor HTTP/RPC embutido com autenticação por token para consultar e operar o MakerOps pelo celular na mesma rede Wi-Fi.
- **Modo Nuvem Opcional (Firebase + Equipe):** sincronize estoque, filamentos, orçamentos, vínculos do AMS e a configuração da Bambu Lab (com `Access Code` cifrado em AES-256-GCM) entre computador, web e celular.

---

## Arquitetura

```mermaid
flowchart LR
  UI["React 18 + Vite (Renderer)"] -->|IPC seguro| MAIN["Electron Main Process"]
  MAIN --> DB["SQLite Local (AppData/Roaming/MakerOps)"]
  MAIN --> BAMBU["BambuService (MQTT TLS + FTPS)"]
  MAIN --> LAN["Servidor LAN HTTP/RPC + QR Code"]
  UI -. Opcional .-> CLOUD["Firebase Auth + Firestore (AES-256-GCM)"]
```

---

## Segurança e Privacidade

- **Local-first:** por padrão, o banco SQLite fica salvo em `%APPDATA%\MakerOps\makerops.sqlite` (preservado automaticamente ao atualizar o instalador; no portátil fica em `data/makerops.sqlite` ao lado do executável).
- **Credenciais cifradas:** o `Access Code` da Bambu Lab é protegido localmente pelo cofre do sistema (`safeStorage`) e, quando o modo nuvem Firebase está ativo, é sincronizado exclusivamente em formato cifrado (**AES-256-GCM + PBKDF2-SHA256** por `workspaceUid`).
- **Isolamento Electron:** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` e validação de links externos.
- **Rede local segura:** autenticação por token com comparação em tempo constante (`timingSafeEqual`), rate-limit contra tentativas inválidas e bloqueio de execução remota de binários pela LAN.

---

## Desenvolvimento e Build

### Pré-requisitos
- **Node.js 20+** e **npm**
- **Windows 10/11 (x64)** para empacotamento NSIS/Portátil

### Rodando localmente

```bash
git clone https://github.com/EduardoSoutello/makerops.git
cd makerops
npm install
npm run test:db     # Executa os testes automatizados (SQLite, LAN, BambuService e segurança)
npm run desktop     # Compila o frontend e abre o app desktop Electron
```

### Gerando os executáveis Windows

```bash
npm run dist        # Gera o instalador Windows (NSIS) em release/
npm run dist:all    # Gera o instalador NSIS e o executável portátil em release/
```

### Ativando o Modo Nuvem (Firebase — Opcional)

1. Crie um projeto no [Firebase Console](https://console.firebase.google.com/) e ative **Authentication** e **Cloud Firestore**.
2. Aplique as regras de segurança de [firestore.rules](./firestore.rules) (cada conta acessa apenas `users/{uid}/**`).
3. Copie `.env.example` para `.env.local` e preencha suas variáveis `VITE_FIREBASE_*` (nunca commite `.env.local`).

---

## Atualizações Automáticas e CI/CD

O MakerOps conta com pipeline automatizado no **GitHub Actions** e verificador de atualizações integrado ao aplicativo desktop:

- **CI (`.github/workflows/ci.yml`):** a cada push ou pull request na `main`, executa a auditoria de canais IPC, a suíte de testes automatizados (`npm run test:db`) e o build de produção.
- **CD (`.github/workflows/release.yml`):** ao publicar uma nova tag semântica (ex.: `v1.0.1`, `v1.1.0`) ou acionar manualmente em **Actions → CD — Build e Release Windows**, o GitHub Actions compila o instalador Windows e o portátil, gera `SHA256SUMS.txt` e publica a **GitHub Release** automaticamente.
- **Pop-up no aplicativo:** ao abrir o MakerOps (ou clicar em **Verificar atualizações** na barra lateral), o app detecta novas releases, exibe um pop-up com o botão **Saiba mais** (mostrando as novidades da versão) e, ao clicar em **Atualizar agora**, baixa o instalador com barra de progresso, valida a integridade **SHA-256** e inicia a instalação preservando todos os seus dados.

### Como lançar uma nova versão

```bash
npm version patch   # ou minor / major (atualiza package.json e cria a tag vX.Y.Z)
git push origin main --follow-tags
```

---

## Licença

Distribuído sob a licença **MIT**. Consulte o arquivo [LICENSE](./LICENSE) para mais detalhes.
