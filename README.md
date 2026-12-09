# GridMaster — Daily Logic Puzzle Assistant

Assistente de alta performance para resolução determinística e sem erros de puzzles lógicos diários (*Queens*, *Tango*, *Zip*, *Mini Sudoku*), projetado com **Clean Architecture & Hexagonal Architecture** para duas plataformas:

1. **Extensão Google Chrome** (Manifest V3 + TypeScript)
2. **Aplicativo Android Nativo** (Kotlin + Jetpack Compose — com *Product Flavors* separados para `.apk` pessoal de automação e `.aab` comercial em conformidade com a Google Play Store)

---

## Documentação Principal

* [Arquitetura de Software (`ARCHITECTURE.md`)](./ARCHITECTURE.md) — Camadas de Domínio, Portas & Adaptadores, algoritmos por jogo, estrutura do monorepo e pirâmide de testes.
* [Roadmap do Projeto (`ROADMAP.md`)](./ROADMAP.md) — Planejamento faseado do MVP até a publicação na Play Store e Chrome Web Store.
* **Registros de Decisão de Arquitetura (ADRs):**
  * [ADR-001: Monorepo com Clean/Hexagonal Architecture e Fixtures Compartilhadas](./docsAntigravity/adrs/ADR-001-monorepo-clean-hexagonal-architecture.md)
  * [ADR-002: Dual-Flavor Execution (.apk Dev vs. Play Store Overlay Compliance)](./docsAntigravity/adrs/ADR-002-dual-flavor-execution-and-store-compliance.md)

---

## Direitos Autorais e Licença

**Copyright © Todos os direitos reservados (All Rights Reserved).**

Este repositório **não possui licença de código aberto (*No License*)**. O código-fonte, algoritmos, documentação e ativos deste projeto são proprietários e confidenciais. Nenhuma parte deste software pode ser copiada, modificada, distribuída, sublicenciada ou utilizada comercialmente sem autorização prévia, expressa e por escrito do autor.
