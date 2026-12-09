# ADR-001: Monorepo com Clean Architecture / Hexagonal e Fixtures Compartilhadas

* **Data:** 2026-12-08
* **Status:** Aceito

---

## 1. Contexto

O projeto precisa entregar duas soluções nativas em seus respectivos ecossistemas:
1. **Extensão para Google Chrome** (Manifest V3, execução no navegador desktop).
2. **Aplicativo Android Nativo** (instalável via `.apk` para testes locais com automação de toque e publicável via `.aab` na Google Play Store).

Os algoritmos de resolução dos puzzles (*Queens*, *Tango*, *Zip*, *Mini Sudoku*) exigem **precisão matemática absoluta (zero erros)** e tempo de execução na casa de poucos milissegundos, enquanto os mecanismos de captura (leitura de DOM no navegador vs. captura de tela `MediaProjection` + Visão Computacional no Android) e de atuação (eventos de DOM/SVG Overlay vs. `WindowManager` Overlay/`AccessibilityService`) são radicalmente diferentes em cada plataforma.

---

## 2. Opções Avaliadas

### Opção A: Scripts monolíticos acoplados à interface em cada plataforma
* Escrever a lógica de captura, resolução e cliques misturada dentro do `content-script.js` no Chrome e dentro do `Service`/`Activity` no Android.
* **Prós:** Prototipagem inicial aparentemente rápida.
* **Contras:** Impossível testar os algoritmos isoladamente sem abrir navegador/emulador; altíssimo risco de bugs de regressão quando o layout do site/app mudar; violação total de Clean Architecture.

### Opção B: Motor único em servidor remoto (Backend API) chamado pelo Android e Chrome
* **Prós:** Código do solver escrito em apenas uma linguagem no servidor.
* **Contras:** Adiciona latência de rede desnecessária (`100ms–400ms` contra `< 5ms` local), custo de hospedagem para jogos puramente lógicos, dependência de conexão e complexidade de privacidade/LGPD ao trafegar capturas de tela do usuário para fora do dispositivo.

### Opção C: Monorepo com Arquitetura Hexagonal (Ports & Adapters)100% Local + Fixtures JSON Compartilhadas
* Manter `apps/chrome-extension` (TypeScript) e `apps/android-app` (Kotlin) no mesmo repositório, estruturando ambos rigorosamente nas 4 camadas da Clean Architecture (`domain`, `application`, `adapters`, `infrastructure`) e compartilhando uma suíte única de testes canônicos em `test-fixtures/puzzles/*.json`.
* *(Nota: Apenas puzzles semânticos futuros como Crossclimb/Pinpoint usam porta externa de LLM).*
* **Prós:** Execução instantânea (`< 5ms`) 100% *on-device* (privacidade total — nenhuma imagem da tela sai do celular/PC, facilitando aprovação na Play Store e Chrome Web Store); isolamento total entre regras do jogo e mudanças visuais da interface externa; paridade matemática garantida pelas fixtures JSON.
* **Contras:** Requer manter os motores puros espelhados em TypeScript e Kotlin (custo baixo, pois cada solver puro possui ~100–180 linhas sem dependências externas).

---

## 3. Decisão Tomada

Adotamos a **Opção C**: **Monorepo com Clean Architecture + Hexagonal Architecture (Ports & Adapters)**, execução 100% *on-device* para todos os puzzles lógicos e pasta raiz `test-fixtures/puzzles/` compartilhada entre Vitest (TypeScript) e JUnit (Kotlin).

---

## 4. Consequências

* **Positivas:**
  * Se o layout HTML ou visual do aplicativo alvo mudar no futuro, alteramos **apenas** `DomBoardExtractorAdapter` ou `VisionBoardExtractorAdapter`, sem tocar em uma única linha dos Solvers ou Casos de Uso.
  * Políticas de privacidade das lojas tornam-se muito mais simples e seguras ("Processamento 100% local no dispositivo; nenhum dado pessoal ou captura de tela é coletado ou enviado a servidores externos").
  * O `SolutionVerifier` no domínio blinda o usuário contra qualquer clique errado caso a leitura óptica falhe parcialmente.
* **Negativas / Trade-offs:**
  * Todo novo algoritmo lógico adicionado deve passar na mesma bateria de arquivos JSON em `test-fixtures/puzzles/` tanto no build TypeScript quanto no build Kotlin.
