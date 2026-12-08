# MakerOps

Aplicativo desktop executável local (Windows) com banco de dados **SQLite** persistente para controle de estoque, precificação, gestão de impressões 3D e ferramentas do **Laboratório 3D Tentak**.

## Funcionalidades Principais

- **Painel Geral (Dashboard):** visão consolidada de tarifa kW/h, estoque de filamentos em gramas/kg, insumos gerais, alertas de estoque baixo, faturamento/lucro e backup rápido do arquivo `.sqlite`.
- **Cálculo e Armazenamento de kW/h:** calcula automaticamente o valor real do kW/h a partir da conta de luz (`(Fatura + Taxas) ÷ kWh`) ou modo manual, salva no SQLite com histórico e alimenta automaticamente a Calculadora 3D.
- **Filamentos (Controle em Gramas):** cadastro completo de bobinas (material, marca, cor visual, R$/kg, peso inicial, saldo restante em gramas e alerta mínimo), baixa rápida, reposição e extrato de movimentações.
- **Estoque Geral:** controle de tintas, argolas de chaveiro, ímãs, bicos, embalagens, resinas e demais insumos da oficina.
- **Impressões 3D & Orçamentos:** gestão de status (`Orçamento`, `Na Fila`, `Imprimindo`, `Concluído`, `Cancelado`) com **baixa automática** e **estorno** dos gramas nos filamentos vinculados.
- **Laboratório 3D Tentak integrado:**
  - **Calculadora de Custos 3D** (com upload `.3mf` / `.stl` / `.gcode`, visualizador 3D Three.js, kW/h automático do banco, seleção de filamentos cadastrados e salvamento direto no banco).
  - **Conversor Imagem → SVG** (`LabVectorizer`).
  - **Extrusor SVG → 3MF** (`LabSvg3MF`).
  - **Criador de Chaveiros 3D** (`LabKeychain`).

## Stack

- **Desktop & Executável:** Electron + `electron-builder` (Windows Portable `.exe`)
- **Frontend:** React 18, Vite 5, Three.js, `imagetracerjs`, `jszip`, Lucide React
- **Banco de Dados Local:** SQLite via `sql.js` persistido em `%APPDATA%\MakerOps\makerops.sqlite`

## Comandos

```bash
npm install
npm run test:db     # Executa os testes automatizados de persistência SQLite
npm run desktop     # Compila o frontend e abre o app desktop Electron
npm run dist        # Gera o executável portátil Windows em release/
```
