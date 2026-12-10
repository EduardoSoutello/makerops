# Guia Completo: MakerOps na Nuvem (Firebase + Vercel + Equipe + Desktop + AMS)

Este guia ensina passo a passo como configurar o **MakerOps** com banco de dados na nuvem (**Firebase Firestore + Authentication**), publicar a versão Web na **Vercel**, compartilhar o estoque com outra pessoa por e-mail, gerar o executável **Windows (Electron)** sincronizado com a nuvem e vincular os **slots do AMS da Bambu Lab** para dar baixa automática no estoque.

> **Segurança em primeiro lugar:** nunca coloque chaves reais, arquivos `.env.local`, bancos `.sqlite` ou credenciais da impressora Bambu Lab no Git. Use apenas `.env.example` (com valores vazios) no repositório.

---

## Visão Geral da Arquitetura

```mermaid
flowchart LR
  Desktop["MakerOps Desktop (Electron)"] -->|SQLite Local ou Firebase| Cloud["Firebase Firestore + Auth"]
  Web["MakerOps Web (Vercel)"] -->|Firebase Auth + Firestore| Cloud
  Equipe["Parceiro(a) / Equipe (Web ou Desktop)"] -->|Convite por e-mail| Cloud
  Bambu["Impressora Bambu Lab + AMS (LAN MQTT)"] -->|Credenciais 100% locais| Desktop
```

- **Modo Desktop (padrão offline):** funciona sem conta usando SQLite local. Ao fazer login no Firebase, alterna para sincronização em nuvem.
- **Modo Web (Vercel):** acessa o mesmo banco no Firebase de qualquer navegador ou celular.
- **Segurança da Bambu Lab:** IP, Serial e Access Code ficam salvos **apenas localmente** (criptografados com `safeStorage` no Windows) e **nunca** sobem para a nuvem nem para o Git.

---

## Parte 1 — Configurar o Firebase (Plano Gratuito Spark)

1. Acesse o [Firebase Console](https://console.firebase.google.com/) e clique em **Criar projeto** (ex.: `meu-makerops`).
2. **Ativar Authentication (Login):**
   - No menu lateral, abra **Build → Authentication → Get started**.
   - Na aba **Sign-in method**, ative:
     - **E-mail/Senha**
     - **Google** (defina o nome público como `MakerOps` e escolha seu e-mail de suporte).
3. **Criar o Cloud Firestore (Banco de Dados):**
   - No menu lateral, abra **Build → Firestore Database → Create database**.
   - Escolha a região mais próxima (ex.: `southamerica-east1` — São Paulo) e inicie em modo de produção.
   - Na aba **Rules**, cole o conteúdo do arquivo `firestore.rules` deste repositório e clique em **Publicar**.
     - Essas regras garantem que cada usuário só acesse os próprios dados (`users/{uid}/...`) e que convidados por e-mail acessem apenas o workspace explicitamente compartilhado com eles.
4. **Registrar o Web App e obter as 6 variáveis:**
   - Em **Project Overview**, clique no ícone **Web (`</>`)**, dê o nome `MakerOps Web` e registre o app.
   - Copie os 6 valores do objeto `firebaseConfig` para configurar na Vercel e no seu `.env.local`:
     - `VITE_FIREBASE_API_KEY`
     - `VITE_FIREBASE_AUTH_DOMAIN`
     - `VITE_FIREBASE_PROJECT_ID`
     - `VITE_FIREBASE_STORAGE_BUCKET`
     - `VITE_FIREBASE_MESSAGING_SENDER_ID`
     - `VITE_FIREBASE_APP_ID`

---

## Parte 2 — Publicar a Versão Web na Vercel

1. Acesse a [Vercel](https://vercel.com/) e clique em **Add New → Project**.
2. Importe o repositório do MakerOps:
   - **Framework Preset:** `Vite`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
3. Antes (ou logo depois) do primeiro deploy, abra **Settings → Environment Variables** e adicione as 6 variáveis `VITE_FIREBASE_*` obtidas na Parte 1 (para **Production**, **Preview** e **Development**).
4. Clique em **Redeploy** para aplicar as variáveis.
5. Copie o domínio gerado pela Vercel (ex.: `seu-makerops.vercel.app`) e adicione-o no Firebase Console em **Authentication → Settings → Authorized domains**.
   - Aproveite para garantir que `localhost` também está listado em **Authorized domains** (necessário para o login Google no aplicativo Desktop).

---

## Parte 3 — Compartilhar o Estoque com Outra Pessoa (Equipe)

1. Abra a URL da Vercel e faça login com a conta principal (dono do estoque).
2. No menu lateral esquerdo (embaixo), clique em **Equipe & Nuvem**.
3. Na seção **Compartilhar acesso (Equipe)**, informe o e-mail da pessoa e clique em **Adicionar**.
4. Quando ela entrar na mesma URL usando esse e-mail (via Google ou E-mail/Senha), o MakerOps detecta o convite automaticamente e abre o mesmo painel, filamentos, estoque, energia, impressões e vínculos do AMS em tempo real.
   - O dono pode adicionar ou remover e-mails a qualquer momento.

---

## Parte 4 — Gerar o Executável Windows (Electron) Sincronizado com o Firebase

1. Na raiz do projeto local, crie um arquivo `.env.local` (esse arquivo já está listado no `.gitignore` e **nunca** deve ser commitado) copiando o modelo de `.env.example`:
   ```env
   VITE_FIREBASE_API_KEY=sua-api-key
   VITE_FIREBASE_AUTH_DOMAIN=seu-projeto.firebaseapp.com
   VITE_FIREBASE_PROJECT_ID=seu-projeto
   VITE_FIREBASE_STORAGE_BUCKET=seu-projeto.firebasestorage.app
   VITE_FIREBASE_MESSAGING_SENDER_ID=000000000000
   VITE_FIREBASE_APP_ID=1:000000000000:web:000000000000
   ```
2. Instale as dependências e valide os testes antes de empacotar:
   ```bash
   npm install
   npm run test:db
   npm run build
   ```
3. Gere o instalador e o executável portátil:
   ```bash
   npm run dist:all
   ```
   - Os arquivos gerados ficam em `release/` (também ignorada pelo `.gitignore`):
     - `release/MakerOps-Setup-1.0.0.exe`
     - `release/MakerOps-1.0.0-Portable.exe`
4. Ao abrir o app instalado no Windows:
   - O Electron sobe um servidor local restrito em `http://localhost:3948` (somente loopback) para permitir **Entrar com Google** e manter a sessão autenticada.
   - Clique em **Nuvem (SQLite Local)** no canto inferior esquerdo, faça login e o app muda automaticamente para **Firebase Nuvem** (sincronizado com a Web e com a sua equipe).
   - Se já tinha dados no SQLite local, use a opção de migrar/importar para a nuvem (as credenciais da Bambu Lab são ignoradas na migração por segurança).

---

## Parte 5 — Vincular Slots do AMS e Dar Baixa Automática

1. Abra a aba **Bambu Studio & Lab** no MakerOps Desktop.
2. Na seção **Slots do AMS (Vinculação com Estoque de Filamentos)**, selecione qual bobina do seu estoque está carregada em cada slot (`AMS 1 • Slot 1` a `4`):
   - O vínculo funciona mesmo com a impressora desligada/offline e sincroniza automaticamente com o Firebase quando o modo Nuvem está ativo.
   - Quando a impressora Bambu Lab conecta via LAN (MQTT), a tela atualiza cor, material e `%` restante ao vivo.
3. **Como funciona a baixa no estoque ao imprimir:**
   - **Via arquivo `.3mf` / `.gcode` na Calculadora 3D:** ao importar o projeto fatiado, o MakerOps pré-vincula automaticamente cada filamento à bobina configurada no slot correspondente do AMS (com nome e preço real por kg). Ao concluir a impressão (ou clicar em **Dar Baixa**), o peso é descontado das bobinas corretas.
   - **Automático ao finalizar na Bambu Lab:** com a opção *"Dar baixa automática nos gramas do estoque quando a impressão concluir"* ativa, o app procura o trabalho correspondente na fila/em impressão e aplica a baixa no banco ativo (Firebase ou SQLite). Se não houver trabalho cadastrado e a bobina tiver leitura de `%` (RFID), desconta a diferença estimada pelo AMS.
   - **Baixa rápida manual no slot:** para impressões avulsas ou filamentos sem chip RFID, digite os gramas direto no card do slot em **Baixa rápida (g)** e clique em **Baixar**.

---

## Checklist de Segurança Antes de Qualquer Commit

- [ ] Conferir `git status` para garantir que `.env.local`, `release/`, `dist/` e arquivos `.sqlite` / `.db` não estão sendo rastreados.
- [ ] Conferir `git diff` para garantir zero chaves chaves de API, tokens, senhas ou `printer_access_code`.
- [ ] Manter variáveis de produção exclusivamente na **Vercel** e no `.env.local` local (fora do Git).
