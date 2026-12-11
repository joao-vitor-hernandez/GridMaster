# GridMaster — Daily Logic Puzzle Assistant

Assistente de alta performance para resolução determinística e sem erros de puzzles lógicos diários (*Queens*, *Tango*, *Zip*, *Mini Sudoku*, *Sumbreak* e *Patches*), projetado com **Clean Architecture & Hexagonal Architecture** para duas plataformas:

1. **Extensão Google Chrome** (Manifest V3 + TypeScript) — funcional em `apps/chrome-extension/` com **Guia Visual 50% translúcido** e **Auto-Execução** humanizada.
2. **Aplicativo Android Nativo** (Kotlin + Jetpack Compose) — com *Product Flavors* separados para `.apk` pessoal (`personalDev`) e `.aab` comercial em conformidade com a Google Play Store (`playStore`).

---

## Status Atual & App Android em `.apk` (Em Testes)

O aplicativo Android (`apps/android-app/`) concluiu a **Fase 4** e encontra-se **funcional em `.apk` para testes em dispositivo real** (flavor `personalDev`):

* **Onboarding & Permissões (Jetpack Compose):** fluxo guiado com barra de progresso para Sobreposição (`SYSTEM_ALERT_WINDOW`), Captura sob demanda (`MediaProjection`) e Acessibilidade opcional (`AccessibilityService`, exclusiva do flavor `personalDev`).
* **Botão Flutuante (*Floating Pill*) & Visão *On-Device*:** pílula flutuante na *Thumb Zone* com encaixe magnético lateral, leitura 100% local em memória RAM (nenhuma imagem é gravada em disco ou enviada à rede) e suporte aos 6 puzzles (*Queens*, *Tango*, *Zip*, *Mini Sudoku*, *Sumbreak* incluindo modificador `×2`, e *Patches*).
* **Dois Modos de Assistência:**
  * **Guia Visual 50%:** desenha o gabarito transparente (*pass-through*, sem bloquear toques) diretamente sobre o tabuleiro na tela — inclusive passo a passo no *Sumbreak*.
  * **Auto-Resolver (`personalDev.apk`):** executa toques e arrastos com cadência humanizada configurável (*Rápido* / *Natural*).

> **Nota de build / instalação local:** para gerar o `.apk` de teste localmente sem chaves de produção, execute `./gradlew assemblePersonalDevRelease` em `apps/android-app/` (saída ignorada pelo Git em `app/build/outputs/apk/personalDev/release/`).

---

## Documentação Principal

* [Arquitetura de Software (`ARCHITECTURE.md`)](./ARCHITECTURE.md) — Camadas de Domínio, Portas & Adaptadores, algoritmos por jogo, estrutura do monorepo e pirâmide de testes.
* [Roadmap do Projeto (`ROADMAP.md`)](./ROADMAP.md) — Planejamento faseado da fundação até a preparação para Play Store e Chrome Web Store.
* [Política de Privacidade — LGPD (`PRIVACY_POLICY.md`)](./PRIVACY_POLICY.md) — Conformidade com a Lei nº 13.709/2018 e requisitos Google.
* [Guia de Publicação Google Play (`PLAYSTORE.md`)](./PLAYSTORE.md) & [Chrome Web Store (`CHROMEWEBSTORE.md`)](./CHROMEWEBSTORE.md).
* **Registros de Decisão de Arquitetura (ADRs):**
  * [ADR-001: Monorepo com Clean/Hexagonal Architecture e Fixtures Compartilhadas](./docsAntigravity/adrs/ADR-001-monorepo-clean-hexagonal-architecture.md)
  * [ADR-002: Dual-Flavor Execution (.apk Dev vs. Play Store Overlay Compliance)](./docsAntigravity/adrs/ADR-002-dual-flavor-execution-and-store-compliance.md)

---

## Direitos Autorais e Licença

**Copyright © Todos os direitos reservados (All Rights Reserved).**

Este repositório **não possui licença de código aberto (*No License*)**. O código-fonte, algoritmos, documentação e ativos deste projeto são proprietários e confidenciais. Nenhuma parte deste software pode ser copiada, modificada, distribuída, sublicenciada ou utilizada comercialmente sem autorização prévia, expressa e por escrito do autor.
