# Roadmap do Projeto — GridMaster (Daily Logic Puzzle Assistant)

Este documento é a **fonte única de verdade** para o progresso do projeto. Cada etapa possui entregáveis claros e um critério de pronto (*Definition of Done - DoD*) para mantermos o foco e zero dívida técnica.

---

## Visão Geral das Fases

```mermaid
flowchart LR
    P0["Fase 0<br/>Arquitetura & Git"] --> P1["Fase 1<br/>Solvers & Fixtures"]
    P1 --> P2["Fase 2<br/>Extensão Chrome MV3"]
    P2 --> P25["Fase 2.5<br/>Sumbreak & Patches"]
    P25 --> P3["Fase 3<br/>Android Core & Visão"]
    P3 --> P4["Fase 4<br/>Android Overlay & .APK"]
    P4 --> P5["Fase 5<br/>Jogos com IA (Opcional)"]
    P5 --> P6["Fase 6<br/>Play Store & Web Store"]
```

---

## Fase 0 — Fundação, Arquitetura e Governança (Concluída)
*Objetivo: Definir padrões limpos, blindar regras das lojas antes de codar e preparar o repositório para versionamento privado/proprietário no GitHub.*

- [x] Inicializar repositório Git (`main`) sem licença aberta (*No License / All Rights Reserved*).
- [x] Configurar `.gitignore` completo para Monorepo (Android/Gradle, Keystores, Node/Vite, Playwright, segredos).
- [x] Definir Arquitetura Limpa & Hexagonal em `ARCHITECTURE.md`.
- [x] Registrar ADRs iniciais (`ADR-001` Monorepo/Hexagonal e `ADR-002` Dual-Flavor Play Store vs `.apk` Dev).
- [x] Estruturar `ROADMAP.md` e `README.md`.
- **Critério de Pronto (DoD):** Repositório limpo, documentado e pronto para o primeiro commit no GitHub.

---

## Fase 1 — Núcleo Matemático (`Domain Layer`) & Fixtures Canônicas (Concluída)
*Objetivo: Construir os "cérebros" 100% determinísticos (< 5 ms) e o verificador anti-erro antes de qualquer interface gráfica.*

- [x] Criar pasta `test-fixtures/puzzles/` com tabuleiros reais em JSON (casos fáceis, médios, difíceis e tabuleiros inválidos) para:
  - [x] **Queens** (regiões coloridas, restrição de linha/coluna e vizinhança diagonal/ortogonal).
  - [x] **Tango** (sóis/luas, limite de adjacência dupla, paridade e conectores `=` / `×`).
  - [x] **Zip** (grade com paredes entre células e sequência ordenada de checkpoints `1..K`).
  - [x] **Mini Sudoku** (grade `6x6` com sub-blocos `2x3`).
- [x] Implementar entidades imutáveis de Domínio e `SolutionVerifier` (dupla checagem obrigatória de erro zero).
- [x] Implementar `QueensSolver`, `TangoSolver`, `ZipSolver` e `MiniSudokuSolver` em TypeScript (`apps/chrome-extension/src/domain/`).
- [x] Implementar `HumanCadenceScheduler` na camada `application/` (cálculo de intervalos humanizados com *jitter*).
- [x] Escrever suíte de Testes Unitários (Vitest) cobrindo 100% dos Solvers e Verificadores.
- **Critério de Pronto (DoD):** Todos os solvers resolvendo 100% das fixtures em `< 5 ms` com zero falsos positivos.

---

## Fase 2 — Extensão Chrome (Manifest V3) (Concluída)
*Objetivo: Entregar a extensão funcional, rápida, segura e com UI refinada para uso diário e futura publicação na Chrome Web Store.*

- [x] Configurar projeto `apps/chrome-extension/` (TypeScript + Vite + Manifest V3 com permissões mínimas `storage` e escopo estrito `/games/*`).
- [x] Implementar `DomBoardExtractorAdapter` resiliente (extração geométrica/estrutural de *Queens*, *Tango*, *Zip* e *Mini Sudoku*, incluindo suporte a *iframes* da página).
- [x] Implementar `SvgOverlayPresenterAdapter` (modo **Guia Visual**: desenha coroas, sóis/luas e linha vetorial do *Zip* sobre o tabuleiro sem bloquear cliques).
- [x] Implementar `DomAutoExecutorAdapter` (modo **Auto-Solve** com cadência humanizada configurável, feedback em malha fechada e botão de abortar).
- [x] Construir Popup UI aplicando as **7 Leis de UX**, `modern-web-guidance` (`dark-mode` + `accordion`) e direção de arte *Anti-Slop* (detecção automática do jogo aberto, 1 CTA primário claro, tema claro/escuro).
- [x] Criar ícones PNG reais nas dimensões exatas (`16x16`, `48x48`, `128x128`), documentação `CHROMEWEBSTORE.md` e testes de integração DOM + auditoria do pacote `dist/`.
- **Critério de Pronto (DoD):** Extensão instalável via `chrome://extensions` (*Load unpacked* apontando para `apps/chrome-extension/dist`), resolvendo os jogos sem erros.

---

## Fase 2.5 — Expansão de Novos Puzzles Lógicos (*Sumbreak* & *Patches*) (Concluída)
*Objetivo: Incorporar os dois novos puzzles matemáticos recém-lançados no LinkedIn à arquitetura limpa, fixtures canônicas e Extensão Chrome antes do porte Android.*

- [x] Criar fixtures canônicas JSON em `test-fixtures/puzzles/sumbreak/` e `test-fixtures/puzzles/patches/` (incluindo os tabuleiros reais capturados em produção e casos sem solução).
- [x] Implementar entidades de Domínio, `SumbreakSolver` (DFS com memoização + poda de ilhas desconectadas + poda de paridade/vizinhança do valor mínimo) e `PatchesSolver` (*Exact Cover* bidirecional com MRV por pista e por célula + suporte às 4 formas com ou sem número).
- [x] Estender `SolutionVerifier` (simulação passo a passo do *Sumbreak* até sobrar 1 peça e validação geométrica completa de cobertura exata sem sobreposição no *Patches*) e `SolvePuzzleUseCase`.
- [x] Estender `DomGridLocator` e `DomBoardExtractorAdapter` para detectar e extrair *Sumbreak* (peças circulares numeradas e espaços vazios) e *Patches* (classificação geométrica/SVG de *Quadrado*, *Retângulo Vertical*, *Retângulo Horizontal* e *Qualquer Formato* tracejado).
- [x] Implementar Guia Visual SVG 50% translúcido e reativo:
  - **Sumbreak:** Seta passo a passo inteligente (`Passo k/N: origem ➔ destino`) que avança automaticamente a cada fusão realizada (e recalcula se o usuário fizer outro movimento).
  - **Patches:** Contornos retangulares translúcidos por região que desaparecem individualmente quando cada bloco é preenchido.
- [x] Implementar `DomAutoExecutorAdapter` para arrastos sequenciais do *Sumbreak* e arrastos canto-a-canto (`top-left ➔ bottom-right`) do *Patches*.
- **Critério de Pronto (DoD):** Todos os 6 jogos lógicos (*Queens, Tango, Zip, Mini Sudoku, Sumbreak e Patches*) resolvidos em `< 5 ms` com testes unitários + integração DOM 100% verdes.

---

## Fase 3 — App Android Nativo: Projeto, Domínio Kotlin e Visão Computacional (Concluída)
*Objetivo: Criar a base nativa Android e garantir que o celular consiga "enxergar" qualquer tabuleiro dos 6 jogos na tela com 100% de exatidão.*

- [x] Criar projeto `apps/android-app/` em **Kotlin + Jetpack Compose** configurando os *Product Flavors*:
  - `personalDev` (gera `.apk` com suporte a Auto-Click + Overlay).
  - `playStore` (gera `.aab` exclusivo com Overlay Visual, zero `AccessibilityService`).
- [x] Portar a camada `domain/` (todos os 6 `Solvers` + `SolutionVerifier`) para Kotlin puro e validar contra a mesma pasta `../../test-fixtures/puzzles/` via JUnit.
- [x] Implementar serviço de captura sob demanda com `MediaProjection` (`ForegroundService` leve).
- [x] Implementar `VisionBoardExtractorAdapter` (processamento de `Bitmap` local *on-device*) cobrindo **Queens**, **Tango**, **Zip**, **Mini Sudoku**, **Sumbreak** e **Patches**.
- [x] Criar testes de integração com screenshots reais de diferentes telas Android.
- **Critério de Pronto (DoD):** Dado um print real do jogo no Android, o extrator reconstrói a matriz lógica exata e o `SolutionVerifier` aprova a solução 100% das vezes.

---

## Fase 4 — App Android Nativo: Botão Flutuante, Overlay e `.APK` de Teste (Concluída)
*Objetivo: Gerar o `.apk` instalável para uso real no celular, tanto no modo Gabarito Visual quanto no modo Auto-Click.*

- [x] Construir telas de Onboarding e Permissões em Jetpack Compose (fluxo guiado passo a passo com barra de progresso — *Efeito Zeigarnik*).
- [x] Construir o **Botão Flutuante (*Floating Pill*)** via `WindowManager` (`>= 48x48dp`, encaixe magnético nas bordas, posicionado na *Thumb Zone*).
- [x] Implementar `FloatingOverlayPresenterAdapter` (desenha o gabarito transparente alinhado perfeitamente às coordenadas da tela capturada).
- [x] Implementar `AccessibilityGestureExecutorAdapter` **apenas** em `src/personalDev/` (toques sequenciais humanizados + gesto contínuo `Path` para resolver o *Zip* em um único arrasto fluido).
- [x] Compilar e assinar o pacote de teste `app-personalDev-release.apk` para instalação e validação prática no smartphone.
- **Critério de Pronto (DoD):** `.apk` instalado no celular resolvendo os puzzles ao vivo sem erros e com resposta rápida.

---

## Fase 5 — Expansão Semântica com IA (*Crossclimb* & *Pinpoint*) *(Cancelada — Jogos removidos pelo LinkedIn)*
*Nota: O LinkedIn descontinuou Crossclimb e Pinpoint da grade diária; fase ignorada por decisão de escopo para seguir direto à Fase 6.*

- [-] Definir `SemanticAiGatewayPort` com timeout estrito (5s), retry exponencial e schema JSON validado.
- [-] Implementar solver híbrido para **Crossclimb** (respostas candidatas via Gemini API + algoritmo de caminho em grafo de palavras mudando exatamente 1 letra por degrau).
- [-] Implementar assistente de pistas progressivas para **Pinpoint**.

---

## Fase 6 — Hardening, LGPD e Publicação (Google Play Store & Chrome Web Store) (Concluída)
*Objetivo: Preparar os pacotes comerciais para aprovação de primeira nas revisões das lojas.*

- [x] Auditoria estática do `AndroidManifest.xml` do flavor `playStore` (confirmar ausência total de `BIND_ACCESSIBILITY_SERVICE`, `INTERNET` e `allowBackup="false"`).
- [x] Auditoria do `manifest.json` da Extensão Chrome (justificativa enxuta de permissões para o painel da Chrome Web Store).
- [x] Redigir Política de Privacidade em conformidade com a **LGPD** e requisitos Google em `PRIVACY_POLICY.md` (destacando processamento visual 100% efêmero e *on-device*, sem coleta ou armazenamento externo de imagens da tela).
- [x] Preparar identidade visual final (ícone adaptativo Android, `512×512`, *feature graphic* `1024×500`, promo tile `440×280` e screenshot `1280×800` em `docsAntigravity/store-assets/` sem uso indevido de marcas registradas de terceiros).
- [x] Gerar pacote final `gridmaster-chrome-v0.3.0.zip` para a Chrome Web Store e bundle `app-playStore-release.aab` para o Google Play Console.
- **Critério de Pronto (DoD):** Pacotes de produção homologados e prontos para submissão às lojas oficiais.
