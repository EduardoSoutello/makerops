# MakerOps

Aplicativo desktop local (Windows / Electron) com banco de dados **SQLite** persistente para controle de estoque, precificação, gestão de impressões 3D, integração **Bambu Studio / Bambu Lab**, acesso na rede local via **QR Code** e ferramentas do **Laboratório 3D Tentak**.

## Funcionalidades Principais

- **Painel Geral (Dashboard):** visão consolidada de tarifa kW/h, estoque de filamentos em gramas/kg, insumos gerais, alertas de estoque baixo, faturamento/lucro e backup rápido do arquivo `.sqlite`.
- **Cálculo e Armazenamento de kW/h:** calcula automaticamente o valor real do kW/h a partir da conta de luz (`(Fatura + Taxas) ÷ kWh`) ou modo manual, salva no SQLite com histórico e alimenta automaticamente a Calculadora 3D.
- **Filamentos (Controle em Gramas):** cadastro completo de bobinas (material, marca, cor visual, R$/kg, peso inicial, saldo restante em gramas e alerta mínimo), baixa rápida, reposição e extrato de movimentações.
- **Estoque Geral com Custo Médio Ponderado:** cadastro com cálculo automático entre valor unitário e valor integral, reposição por lotes com histórico e recálculo automático do custo médio ponderado.
- **Impressões 3D & Orçamentos:** gestão de status (`Orçamento`, `Na Fila`, `Imprimindo`, `Concluído`, `Cancelado`) com **baixa automática** e **estorno** de filamentos e insumos do estoque.
- **Integração Bambu Studio & Bambu Lab:**
  - Abertura em 1 clique de modelos `.3mf` no Bambu Studio.
  - Pasta monitorada para importar automaticamente novos arquivos `.3mf` / `.gcode` na Calculadora 3D.
  - Conexão LAN via MQTT TLS com impressora Bambu Lab e mapeamento de slots AMS com baixa automática ao concluir a impressão.
- **Acesso Mobile na Rede Local (QR Code):** servidor HTTP/RPC local autenticado por token para consultar e operar o MakerOps pelo celular na mesma rede Wi-Fi.
- **Laboratório 3D Tentak integrado:**
  - **Calculadora de Custos 3D** (upload `.3mf` / `.stl` / `.gcode`, visualizador 3D Three.js, kW/h do banco, filamentos, insumos do estoque e pintura).
  - **Conversor Imagem → SVG** (`LabVectorizer`).
  - **Extrusor SVG → 3MF** (`LabSvg3MF`).
  - **Criador de Chaveiros 3D** (`LabKeychain`).

## Segurança & Privacidade

- **100% local:** o banco SQLite fica armazenado localmente na pasta `data/makerops.sqlite` (ou `%APPDATA%/MakerOps/makerops.sqlite` como fallback), sem envio de dados para servidores externos.
- **Credenciais protegidas:** o Código de Acesso LAN da Bambu Lab é criptografado em repouso via `safeStorage` do Electron (quando disponível no sistema) e nunca é exposto em texto puro na API da rede local.
- **Isolamento Electron:** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, CSP configurada e validação de links externos.
- **Acesso LAN restrito:** autenticação por token com comparação em tempo constante (`timingSafeEqual`), rate-limit contra tentativas inválidas, regra de firewall restrita a redes privadas e bloqueio de execução remota de binários pela LAN.

## Stack

- **Desktop & Empacotamento:** Electron + `electron-builder` (Instalador NSIS e Executável Portátil Windows)
- **Frontend:** React 18, Vite 5, Three.js, `imagetracerjs`, `jszip`, Lucide React
- **Banco de Dados Local:** SQLite via `sql.js`

## Comandos

```bash
npm install
npm run test:db     # Executa os testes automatizados (SQLite, LAN e segurança)
npm run desktop     # Compila o frontend e abre o app desktop Electron
npm run dist        # Gera o instalador Windows (NSIS) em release/
npm run dist:all    # Gera o instalador NSIS e o executável portátil em release/
```


## Modo Nuvem (Firebase + Vercel — Opcional)

O MakerOps funciona **100% offline com SQLite local por padrão** no Desktop. Se quiser sincronizar seus dados entre computador e celular de qualquer lugar (fora do Wi-Fi local), você pode ativar o modo **Firebase (Auth + Firestore)** e publicar a interface web na **Vercel**:

1. Crie um projeto no [Firebase Console](https://console.firebase.google.com/).
2. Ative **Authentication** (E-mail/Senha e/ou Google) e **Cloud Firestore**.
3. Publique as regras de segurança contidas em [firestore.rules](./firestore.rules) (cada usuário acessa somente `users/{uid}/**`).
4. Copie `.env.example` para `.env.local` (local) ou configure as mesmas variáveis `VITE_FIREBASE_*` em **Project Settings → Environment Variables** na Vercel.
5. Em **Authentication → Settings → Authorized domains**, adicione o domínio publicado na Vercel.

> **Segurança:** nunca commite `.env` ou `.env.local`. As configurações da impressora Bambu Lab (`printer_access_code`, executável e pasta monitorada) **nunca são enviadas ao Firebase** — permanecem 100% locais no computador via `safeStorage`.

## Licença

Distribuído sob a licença **MIT**. Veja o arquivo [LICENSE](./LICENSE) para mais detalhes.
