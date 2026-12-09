# ADR-002: Separação de Build Flavors para Auto-Execução (.apk Dev) vs. Guia Visual Overlay (Play Store / Web Store)

* **Data:** 2026-12-08
* **Status:** Aceito

---

## 1. Contexto

O projeto possui dois objetivos de distribuição distintos:
1. **Uso e Teste Pessoal (`.apk` instalável diretamente e Extensão em modo Dev):** Onde se deseja automação completa ponta a ponta (ler o tabuleiro, resolver e executar os toques/arrastos automaticamente com velocidade alta e zero erros).
2. **Publicação Comercial Oficial (Google Play Store via `.aab` e Chrome Web Store):** Onde o software passa por auditoria automatizada e revisão humana rigorosa de políticas.

Restrições críticas das lojas oficiais:
* **Google Play Store — Política da API `AccessibilityService`:** O Google Play proíbe estritamente o uso de `AccessibilityService` (`dispatchGesture`) para automação de cliques em jogos ou apps de terceiros quando o aplicativo não é uma ferramenta dedicada exclusivamente a pessoas com deficiência. A simples presença da permissão `BIND_ACCESSIBILITY_SERVICE` no `AndroidManifest.xml` sem justificativa médica/acessibilidade aprovada resulta em **rejeição imediata ou suspensão da conta de desenvolvedor**.
* **Propriedade Intelectual / Marca Registrada:** O uso da marca "LinkedIn" no título principal, pacote (`applicationId`) ou ícone gera bloqueio por *Trademark Infringement*.
* **Detecção Anti-Bot na Plataforma Alvo:** Cliques sintéticos instantâneos (`0:00s`) no navegador ou em sequência robótica sem variância temporal podem acionar mecanismos anti-automação na conta do usuário.

---

## 2. Opções Avaliadas

### Opção A: Um único binário Android com `AccessibilityService` opcional desativado por padrão
* **Rejeitada:** O scanner estático do Google Play analisa o `AndroidManifest.xml` compilado no `.aab`. Mesmo que a funcionalidade esteja oculta por flag, declarar `BIND_ACCESSIBILITY_SERVICE` exige preenchimento do formulário restrito de Acessibilidade no Play Console e leva à reprovação.

### Opção B: Desistir da automação de toques e fazer apenas captura manual por upload de print
* **Rejeitada:** Piora drasticamente a experiência de uso rápido (exige tirar print, sair do jogo, abrir outro app, importar imagem e voltar) e não atende ao requisito de automação fluida no `.apk` de teste.

### Opção C: Gradle Product Flavors (`personalDev` vs `playStore`) + Portas Hexagonais + Cadência Humanizada
* Isolar a atuação em duas portas distintas na camada de Aplicação:
  1. `SolutionPresenterPort`: Renderiza um **Gabarito Transparente (Overlay)** diretamente alinhado sobre as células do jogo (usando `SYSTEM_ALERT_WINDOW` + `MediaProjection` no Android, que são APIs permitidas para assistentes de tela/produtividade quando iniciadas explicitamente pelo usuário, e SVG Overlay na Extensão Chrome).
  2. `SolutionExecutorPort`: Executa os toques automaticamente, sempre mediado pelo `HumanCadenceScheduler` (delay humano realista + *jitter*).
* No Android, configurar dois **Product Flavors** no Gradle:
  * `personalDev` (gera `app-personalDev-debug/release.apk`): Inclui o `sourceSet` com `AccessibilityGestureExecutorAdapter` e a declaração do serviço no `AndroidManifest.xml` específico desse flavor. Permite **Auto-Click + Overlay**.
  * `playStore` (gera `app-playStore-release.aab`): Compila **apenas** o modo **Overlay Visual Inteligente** (`NoOpSolutionExecutor`), garantindo um `AndroidManifest.xml` 100% livre de `AccessibilityService`.
* Adotar identidade visual e pacote neutros (nome do produto: **GridMaster**, `com.gridmaster.app`), sem marcas de terceiros.

---

## 3. Decisão Tomada

Adotamos a **Opção C**: Separação física via **Gradle Product Flavors (`personalDev` vs `playStore`)** no Android, modos **Guide Overlay** e **Humanized Auto-Solve** na Extensão Chrome, e branding independente livre de marcas registradas de terceiros.

---

## 4. Consequências

* **Positivas:**
  * O `.apk` pessoal entrega 100% da experiência de resolução automática sem mãos (*hands-free*), inclusive com gestos contínuos de *swipe* para o jogo *Zip*.
  * O `.aab` de produção fica em total conformidade técnica com as políticas da Google Play Store, oferecendo uma experiência extremamente rápida (o usuário vê o gabarito desenhado exatamente em cima das casas e completa em 2–4 segundos).
  * O `HumanCadenceScheduler` protege a conta do usuário contra tempos impossíveis (`0:00s` / `0:01s`).
* **Negativas / Trade-offs:**
  * O pipeline de build Android passa a gerar dois artefatos distintos (`assemblePersonalDevRelease` para `.apk` de uso direto e `bundlePlayStoreRelease` para `.aab` da loja).
