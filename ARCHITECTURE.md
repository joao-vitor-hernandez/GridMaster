# Arquitetura de Software — GridMaster (Daily Logic Puzzle Assistant)

> **Status:** Definida (Baseline v1.0)  
> **Padrão Arquitetural:** Clean Architecture + Hexagonal Architecture (Ports & Adapters) + DDD Tático  
> **Plataformas Alvo:** Extensão Chrome (Manifest V3 / TypeScript) e App Android Nativo (Kotlin / Jetpack Compose)  
> **Direitos Autorais:** Todos os direitos reservados (Proprietário — *No License*)

---

## 1. Visão Geral e Premissas Inegociáveis

O sistema tem como objetivo **extrair, resolver matematicamente sem erros e assistir/executar** a resolução de puzzles lógicos diários (*Queens*, *Tango*, *Zip*, *Mini Sudoku* e, em fase posterior, *Crossclimb* e *Pinpoint*) no menor tempo seguro possível.

### Princípios de Engenharia
1. **Regra da Dependência Estrita:** O núcleo de resolução (`Domain`) não conhece DOM, HTML, Android SDK, OpenCV, `AccessibilityService` ou rede. As dependências apontam exclusivamente para dentro.
2. **Garantia de Erro Zero (`Double-Check Invariant`):** Nenhum clique ou gabarito visual é emitido sem antes passar pelo `SolutionVerifier` no domínio. Se a leitura do tabuleiro estiver ambígua ou incompleta, o sistema aborta antes de tocar no jogo.
3. **Conformidade com Lojas Oficiais (*Dual-Mode Execution*):** Separação arquitetural limpa entre **Modo Guia Visual (Overlay)** — 100% compatível com Google Play Store e Chrome Web Store — e **Modo Auto-Execução** — restrito a builds locais/pessoais de desenvolvimento (`personalDev.apk` / modo desenvolvedor local) com cadência humanizada configurável.
4. **Paridade Multiplataforma via Fixtures Compartilhadas:** Como a Extensão Chrome utiliza **TypeScript** e o App Android utiliza **Kotlin**, ambos os motores de domínio consomem a mesma suíte canônica de tabuleiros JSON em `test-fixtures/puzzles/` para garantir resultados idênticos.

---

## 2. Estratégia Algorítmica por Jogo (Camada de Domínio)

| Jogo | Classificação Matemática | Algoritmo Principal | Tempo Alvo (Solver) | Determinismo |
| :--- | :--- | :--- | :---: | :---: |
| **Queens** | *Constraint Satisfaction Problem (CSP)* | Backtracking com *Bitmasks* + Heurística MRV (*Minimum Remaining Values* por região de cor) | `< 2 ms` | 100% |
| **Tango** | *Binary Puzzle CSP* com restrições relacionais (`=`, `×`) | Propagação de Restrições iterativa + Backtracking com poda imediata de triplas e paridade de linha/coluna | `< 2 ms` | 100% |
| **Zip** | *Hamiltonian Path* ordenado em grafo de grade com barreiras | Busca em Profundidade (*DFS*) guiada por checkpoints (`1..K`) + Poda por conectividade (* Flood-Fill / Grau morto*) | `< 5 ms` | 100% |
| **Mini Sudoku** | *Exact Cover* em grade `6x6` (blocos `2x3`) | Propagação *Naked/Hidden Singles* + Backtracking com *Bitmasks* | `< 1 ms` | 100% |
| **Sumbreak** | Redução de grafo ortogonal por fusão de pares iguais | Busca *DFS* com Tabela de Transposição (Memoização) + Poda de Ilhas Desconectadas + Poda de Paridade/Vizinhança do Valor Mínimo | `< 3 ms` | 100% |
| **Patches** | *Exact Cover* retangular geométrico (variante *Shikaku*) | Pré-geração de retângulos candidatos + *Exact Cover* bidirecional com MRV por pista e por célula (`SQUARE`, `VERTICAL_RECT`, `HORIZONTAL_RECT`, `ANY_RECT`) | `< 2 ms` | 100% |
| **Crossclimb** | Semântica + *Word Ladder Graph* (Distância de Hamming = 1) | Inferência estruturada via LLM (`SemanticSolverPort`) + Validação/Busca em Grafo Léxico de 1 letra de diferença | `< 1.5 s` | Alta precisão validada por grafo |
| **Pinpoint** | Associação Semântica Indutiva | Inferência estruturada com ranking de confiança via LLM (`SemanticSolverPort`) | `< 1.0 s` | Probabilístico com score |

---

## 3. As 4 Camadas da Arquitetura Limpa & Hexagonal

```mermaid
flowchart TB
    subgraph INFRA["4. Infrastructure & Drivers"]
        CE_INFRA["Chrome MV3 (Service Worker, Side Panel, Content Script)"]
        AND_INFRA["Android OS (Jetpack Compose, MediaProjection, WindowManager, Accessibility*)"]
        LLM_API["Gemini API Client (Timeout + Retry)"]
    end

    subgraph ADAPTERS["3. Interface Adapters"]
        DOM_EXT["DomBoardExtractorAdapter"]
        VIS_EXT["VisionBoardExtractorAdapter (Bitmap/OpenCV)"]
        OVL_PRES["OverlaySolutionPresenter (Canvas / Android Overlay)"]
        AUTO_EXEC["AutoExecutorAdapter (DOM Events / GestureDescription*)"]
    end

    subgraph APP["2. Application Layer (Use Cases & Ports)"]
        UC_SOLVE["SolvePuzzleUseCase"]
        UC_CADENCE["HumanCadenceScheduler"]
        PORTS["Ports: BoardExtractorPort | SolutionPresenterPort | SolutionExecutorPort"]
    end

    subgraph DOMAIN["1. Domain Layer (Pure Logic — Zero Dependencies)"]
        ENTITIES["Entities: Grid, CellCoord, Region, Wall, Checkpoint, SolutionPlan"]
        SOLVERS["Solvers: QueensSolver | TangoSolver | ZipSolver | MiniSudokuSolver"]
        VERIFIER["Invariant: SolutionVerifier (Validação 100% antes de agir)"]
    end

    INFRA --> ADAPTERS
    ADAPTERS --> APP
    APP --> DOMAIN
```

*\*Nota: O driver `AccessibilityService` e o `GestureDescription` existem exclusivamente no sourceSet `src/personalDev/` do Android, sendo fisicamente inexistentes no pacote `.aab` compilado para a Google Play Store.*

### Detalhamento das Camadas

1. **`domain/` (Regras Puras de Negócio)**
   * **Entidades & Value Objects:** `BoardDimension`, `CellCoordinate`, `QueensBoard`, `TangoBoard` (com conectores `EQUAL` / `OPPOSITE`), `ZipBoard` (com paredes ortogonais e sequência `1..N`), `SolutionStep` (`TAP`, `DOUBLE_TAP`, `PATH_SWIPE`), `SolutionPlan`.
   * **Solvers Determinísticos:** Implementações puras sem bibliotecas externas pesadas, fáceis de auditar e ultra-rápidas em mobile e navegador.
   * **`SolutionVerifier`:** Recebe `(Board, SolutionPlan)` e verifica **todas** as regras do jogo do zero. Se qualquer invariante falhar, lança `InvalidSolutionDomainError` e bloqueia a execução.

2. **`application/` (Casos de Uso & Portas)**
   * **Casos de Uso:**
     * `AnalyzeAndSolveBoardUseCase`: Orquestra `BoardExtractorPort` -> `PuzzleSolver` -> `SolutionVerifier` -> entrega o `SolutionPlan`.
     * `RenderSolutionGuideUseCase`: Envia o `SolutionPlan` para `SolutionPresenterPort` desenhar o gabarito visual sobre a tela.
     * `ExecuteAutomatedSolutionUseCase`: Aplica o `HumanCadenceScheduler` (intervalo configurável, curva de aceleração natural e *jitter* aleatório para evitar padrões robóticos `0:00s`) e aciona `SolutionExecutorPort`.
   * **Portas (Contratos/Interfaces):** `BoardExtractorPort`, `SolutionPresenterPort`, `SolutionExecutorPort`, `UserPreferencesRepositoryPort`, `SemanticAiGatewayPort`.

3. **`adapters/` (Adaptadores de Interface)**
   * **Extratores de Tabuleiro:**
     * *Web (`DomBoardExtractorAdapter`):* Extrai a matriz lógica inspecionando atributos semânticos, geometria (`getBoundingClientRect`) e estilos computados do DOM, evitando seletores frágeis atrelados a hashes CSS mutáveis.
     * *Android (`VisionBoardExtractorAdapter`):* Recebe um frame `Bitmap` da tela, localiza o contorno quadrado do tabuleiro, fatia as células `N×N` e classifica cores (agrupamento de cor no espaço HSV/Lab para *Queens*), ícones (*Template/Feature Matching* leve para Sol, Lua, `=`, `×` no *Tango*) e paredes/OCR numérico leve para o *Zip*.
   * **Apresentadores e Executores:**
     * *Overlay Visual:* No Chrome, injeta uma camada SVG/Canvas com `pointer-events: none` alinhada às células. No Android, desenha um `Canvas` transparente via `TYPE_APPLICATION_OVERLAY` (`FLAG_NOT_TOUCHABLE` sobre o tabuleiro + pílula flutuante arrastável de controle).
     * *Auto-Executor (Modo Dev/Local):* No Chrome, dispara sequência de eventos `pointerdown`/`pointerup` respeitando o `HumanCadenceScheduler`. No Android (`personalDev`), converte `SolutionPlan` em `GestureDescription` (toques pontuais ou traço contínuo `Path` para o *Zip*).

4. **`infrastructure/` (Frameworks, Build & Sistema Operacional)**
   * Configurações de Manifest V3, permissões mínimas (`activeTab`, `storage` — sem `<all_urls>` desnecessário para facilitar aprovação na Chrome Web Store).
   * Serviços Android (`ForegroundService` de `mediaProjection`), Jetpack Compose UI, persistência local (`DataStore` no Android / `chrome.storage.local` na extensão).

---

## 4. Estrutura de Diretórios do Monorepo

```text
automaticGamesLinkedin/
├── .gitignore
├── README.md
├── ARCHITECTURE.md
├── ROADMAP.md
├── docsAntigravity/
│   └── adrs/
│       ├── ADR-001-monorepo-clean-hexagonal-architecture.md
│       └── ADR-002-dual-flavor-execution-and-store-compliance.md
├── test-fixtures/
│   └── puzzles/                  # Casos canônicos JSON compartilhados (TS + Kotlin)
│       ├── queens/
│       ├── tango/
│       ├── zip/
│       └── mini-sudoku/
├── apps/
│   ├── chrome-extension/         # Extensão Chrome (Manifest V3 + TypeScript + Vite)
│   │   ├── manifest.json
│   │   ├── src/
│   │   │   ├── domain/           # Camada 1: Entidades, Solvers puros e Verifier
│   │   │   ├── application/      # Camada 2: Use Cases, Ports e HumanCadenceScheduler
│   │   │   ├── adapters/         # Camada 3: DOM Extractors, SVG Overlay, Auto-Clicker
│   │   │   └── infrastructure/   # Camada 4: Content Script, Service Worker, Popup/SidePanel UI
│   │   └── tests/                # Vitest (70% Unit, 20% DOM Integration) + Playwright (10% E2E)
│   │
│   └── android-app/              # App Nativo Android (Kotlin + Jetpack Compose)
│       ├── app/
│       │   ├── build.gradle.kts  # Product Flavors: 'playStore' (.aab) vs 'personalDev' (.apk)
│       │   └── src/
│       │       ├── main/         # Código comum: Domain, Application, Vision, Floating Overlay, UI
│       │       │   └── kotlin/com/gridmaster/app/
│       │       │       ├── domain/
│       │       │       ├── application/
│       │       │       ├── adapters/
│       │       │       └── infrastructure/
│       │       ├── playStore/    # Manifesto limpo (SEM AccessibilityService) -> Aprovação Google Play
│       │       ├── personalDev/  # Manifesto + AccessibilityGestureExecutorAdapter -> Auto-Click .apk
│       │       └── test/         # JUnit 5 (consome ../../test-fixtures/puzzles/)
└── tools/                        # Scripts auxiliares de build, geração de ícones e validação
```

---

## 5. Diretrizes de Design & Ergonomia Visual (UX Anti-Slop)

Aplicação direta das **7 Leis de UX** e direção de arte limpa tanto no Popup/Side Panel do Chrome quanto no App/Overlay Android:

* **Lei de Fitts:** No Android, o botão flutuante (*Floating Pill*) possui alvo mínimo de `48x48dp`, encaixe magnético nas bordas laterais e posicionamento padrão na *Thumb Zone* (terço inferior direito), sem obstruir o tabuleiro central.
* **Efeito Von Restorff:** Apenas **um** CTA primário de alto contraste visível por vez (`Resolver Agora`). Botões secundários (`Limpar Guia`, `Configurações`) usam estilo discreto (*outline/ghost*).
* **Lei de Hick (Divulgação Progressiva):** A interface principal mostra apenas o jogo detectado automaticamente, o status de leitura (`Tabuleiro 7×7 validado`) e o botão de ação. Ajustes de cadência (delay em ms, estilo do gabarito) ficam recolhidos em painel secundário.
* **Feedback Instantâneo & Prevenção de Erro:** Antes de executar, um indicador semafórico mostra se a captura do tabuleiro passou na validação geométrica. No modo Overlay, as marcações usam alto contraste com contorno duplo para leitura perfeita tanto em tema claro quanto escuro.

---

## 6. Estratégia de Testes e Qualidade (Pirâmide 70 / 20 / 10)

1. **70% Testes Unitários (`domain` & `application`):**
   * Execução em milissegundos (Vitest no TS / JUnit no Kotlin).
   * Testam todos os Solvers contra dezenas de tabuleiros reais em `test-fixtures/puzzles/`, validando unicidade de solução, performance (`< 10ms`) e rejeição de tabuleiros inválidos pelo `SolutionVerifier`.
2. **20% Testes de Integração (`adapters`):**
   * *Chrome:* Snapshots reais sanitizados de HTML/DOM dos jogos para validar `DomBoardExtractorAdapter`.
   * *Android:* Imagens PNG reais de capturas de tela em diferentes resoluções/densidades (1080p, 1440p, Dark Mode e Light Mode) para validar `VisionBoardExtractorAdapter` com 100% de acurácia na extração da matriz.
3. **10% Testes E2E:**
   * *Chrome:* Playwright carregando a extensão compilada contra páginas locais de simulação fiel de cada puzzle, verificando renderização do Overlay e execução completa sem *flaky sleeps*.
   * *Android:* Testes instrumentados / ADB validando ciclo de permissão do Overlay e renderização do gabarito.
