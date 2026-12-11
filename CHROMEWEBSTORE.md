# Chrome Web Store Listing — GridMaster — Daily Logic Puzzle Assistant

> Last Updated: 2026-12-09

## Store Listing

**Extension Name** [REQUIRED]
GridMaster — Daily Logic Puzzle Assistant

**Short Description** [REQUIRED]
Instant visual solution guide for daily grid logic puzzles (Queens, Tango, Zip, Mini Sudoku, Sumbreak, and Patches) computed locally.

**Detailed Description** [REQUIRED]
GridMaster provides an instant, mathematically verified visual guide directly over daily grid logic puzzles so you can check solutions, learn deduction patterns, or complete boards without errors.

Key features:
Supports six daily logic puzzle formats: Queens (colored region non-adjacent queens), Tango (Sun and Moon balance with equal and opposite connectors), Zip (full-grid ordered checkpoint paths with walls), Mini Sudoku (6x6 logic grids), Sumbreak (step-by-step equal-number merge reduction), and Patches (rectangular and square geometric grid partitioning).
Displays a non-intrusive visual guide aligned over the puzzle cells without blocking your mouse or changing page layout.
Verifies every solution against all game rules before showing any hint to guarantee zero mistakes.
Adapts automatically to your system light and dark theme preferences.

How to use it:
1. Open a supported daily logic puzzle game in your browser and start the board.
2. Click the GridMaster icon in your Chrome toolbar.
3. Click "Mostrar Guia Visual" to display the solution guide over the board, or "Limpar Guia" to dismiss it at any time.

Privacy and local processing:
All board analysis and puzzle solving happen 100% locally inside your browser in under 5 milliseconds. GridMaster does not collect, store, or transmit any personal information, browsing history, or account data to external servers.

**Category** [REQUIRED]
Fun

**Single Purpose** [REQUIRED]
Computes and overlays a local visual solution guide on supported daily grid logic puzzles.

**Primary Language** [REQUIRED]
Portuguese (Brazil) / English

## Graphics & Assets

| Asset | Dimensions | Status | Filename |
|-------|-----------|--------|----------|
| Store Icon [REQUIRED] | 128×128 PNG | ✅ Ready | `apps/chrome-extension/public/icons/icon-128.png` |
| Toolbar Icon (48) | 48×48 PNG | ✅ Ready | `apps/chrome-extension/public/icons/icon-48.png` |
| Toolbar Icon (16) | 16×16 PNG | ✅ Ready | `apps/chrome-extension/public/icons/icon-16.png` |
| Screenshot 1 [REQUIRED] | 1280×800 | ✅ Ready | `docsAntigravity/store-assets/chrome-store-screenshot-1280x800.png` |
| Small Promo Tile [RECOMMENDED] | 440×280 | ✅ Ready | `docsAntigravity/store-assets/chrome-store-promo-440x280.png` |

## Permissions Justification

| Permission | Type | Justification |
|------------|------|---------------|
| `storage` | permissions | Saves the user's chosen display mode, cadence preference, and local solved puzzle counter on their device. |
| `scripting` | permissions | Injects and probes the puzzle grid detector across single-page navigation and embedded game frames when the user opens the GridMaster popup. |
| `https://www.linkedin.com/*`, `https://*.linkedin.com/*` | host_permissions | Allows GridMaster to detect active daily logic puzzle boards across SPA navigation and game iframes on LinkedIn and render the visual SVG guide over the board. |

## Privacy & Data Use

### Data Collection

**Does the extension collect user data?** No

### Data Use Certification
- [x] Data is NOT sold to third parties
- [x] Data is NOT used for purposes unrelated to the extension's core functionality
- [x] Data is NOT used for creditworthiness or lending purposes

## Privacy Policy

**Privacy Policy URL** [REQUIRED]
`PRIVACY_POLICY.md` (LGPD & Chrome Web Store compliant — publish via GitHub Pages at `https://joao-vitor-hernandez.github.io/GridMaster/PRIVACY_POLICY.html` or raw repository URL).

## Distribution

**Visibility**: Public
**Regions**: All regions

## Developer Info

**Publisher Name** [REQUIRED]
João Vitor Hernandez

**Contact Email** [REQUIRED]
jvhernandez.dev@gmail.com

**Homepage URL** [RECOMMENDED]
https://github.com/joao-vitor-hernandez/GridMaster

## Version History

| Version | Date | Changes | Status |
|---------|------|---------|--------|
| 0.3.0 | 2026-12-09 | Added Sumbreak (step-by-step reactive merge arrow guide) and Patches (geometric SVG clue classification & 50% translucent region guides). | Draft |
| 0.2.0 | 2026-12-09 | Initial Manifest V3 release with Queens, Tango, Zip, and Mini Sudoku solvers, SVG Visual Guide, and adaptive light/dark popup UI. | Draft |

## Review Notes

### Known Issues / Limitations
- Trademark safety: Title uses "GridMaster — Daily Logic Puzzle Assistant" without claiming official affiliation with any third-party brand.
- Zero broad host permissions (`<all_urls>` is NOT used; content script is strictly scoped to `/games/*`).
