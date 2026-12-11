# Google Play Store Listing — GridMaster: Daily Logic Puzzle Guide

> Last Updated: 2026-12-10  
> Package ID: `com.gridmaster.app` (`playStore` flavor)  
> Bundle Output: `apps/android-app/app/build/outputs/bundle/playStoreRelease/app-playStore-release.aab`

---

## 1. Store Listing Copy (PT-BR / EN)

* **App Name (<= 30 chars):** `GridMaster: Logic Puzzle Guide`
* **Short Description (<= 80 chars):**
  * **PT-BR:** `Guia visual instantâneo para puzzles lógicos diários (100% offline no celular).`
  * **EN:** `Instant 100% offline visual guide for daily grid logic puzzles.`
* **Full Description (Trademark-Safe):**
  GridMaster é um assistente matemático offline que analisa tabuleiros de puzzles lógicos diários diretamente na tela e exibe um **gabarito visual translúcido (50%)** para você aprender padrões, conferir jogadas ou resolver desafios sem erros.

  **Puzzles Lógicos Suportados:**
  - **Queens:** posicionamento de rainhas por região colorida sem adjacência.
  - **Tango:** equilíbrio de Sóis e Luas com conectores de igualdade e oposição.
  - **Zip:** caminho contínuo completo pelos checkpoints numerados.
  - **Mini Sudoku:** grades lógicas 6×6.
  - **Sumbreak:** guia passo a passo de fusão numérica até restar uma única peça.
  - **Patches:** particionamento geométrico por forma e área.

  **Privacidade Total (LGPD):**
  - Processamento 100% local na memória RAM do aparelho.
  - Nenhuma imagem é gravada em disco, coletada ou enviada pela internet.
  - O aplicativo não utiliza permissão de Internet nem Serviço de Acessibilidade.

---

## 2. Store Graphics (`docsAntigravity/store-assets/`)

| Asset | Dimensions | Status | File |
|---|---|---|---|
| App Icon | 512×512 PNG | ✅ Ready | `docsAntigravity/store-assets/play-store-icon-512.png` |
| Feature Graphic | 1024×500 PNG | ✅ Ready | `docsAntigravity/store-assets/play-store-feature-graphic-1024x500.png` |
| Adaptive Launcher Icon | anydpi-v26 XML | ✅ Ready | `apps/android-app/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml` |

---

## 3. Data Safety & Permissions Audit (`playStore` Flavor)

* **Data Collected:** None (`No`)
* **Data Shared:** None (`No`)
* **Privacy Policy:** `PRIVACY_POLICY.md`
* **Security Audit (`AndroidManifest.xml`):**
  * `BIND_ACCESSIBILITY_SERVICE`: **Physically absent** (isolated to `src/personalDev/`).
  * `INTERNET`: **Absent** (zero network exfiltration surface).
  * `android:allowBackup="false"`: **Enabled** (prevents cloud backup of local preferences).
  * `FOREGROUND_SERVICE_MEDIA_PROJECTION`: Used strictly when the user starts the floating assistant to read the active puzzle board in volatile RAM.
  * `SYSTEM_ALERT_WINDOW`: Used to display the floating pill and 50% translucent touch-pass-through solution overlay.
  * `POST_NOTIFICATIONS`: Displays the mandatory ongoing foreground service notification on Android 13+.
