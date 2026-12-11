# Política de Privacidade / Privacy Policy — GridMaster

**Última atualização / Last updated:** 2026-12-10  
**Controlador / Data Controller:** João Vitor Hernandez (`jvhernandez.dev@gmail.com`)  
**Repositório / Homepage:** https://github.com/joao-vitor-hernandez/GridMaster

---

## 1. Versão em Português (Brasil) — Conformidade com a LGPD (Lei nº 13.709/2018)

O **GridMaster** (Extensão Google Chrome e Aplicativo Android) foi arquitetado sob os princípios da **finalidade, adequação, necessidade, transparência, segurança e prevenção** previstos no **Art. 6º da Lei Geral de Proteção de Dados Pessoais (LGPD — Lei nº 13.709/2018)**.

### 1.1. Dados Pessoais Coletados
**O GridMaster NÃO coleta, armazena, vende ou compartilha quaisquer dados pessoais.**
- **Processamento Visual 100% Efêmero e *On-Device*:** No aplicativo Android, a captura de tela via `MediaProjection` ocorre exclusivamente mediante acionamento explícito do usuário no botão flutuante. O quadro capturado é mantido apenas em **memória RAM volátil**, analisado localmente pelo extrator matemático e descartado imediatamente após a resolução do puzzle. **Nenhuma captura de tela é gravada em disco, enviada pela internet ou transmitida a servidores externos.**
- **Extensão Chrome:** A leitura do tabuleiro ocorre exclusivamente na aba ativa quando acionada pelo usuário, sem envio de histórico de navegação, cookies, credenciais ou conteúdo de página para servidores externos.
- **Ausência de Telemetria:** Não utilizamos SDKs de anúncios, rastreadores (*analytics*), *crashlytics* ou qualquer identificador de publicidade.

### 1.2. Armazenamento Local de Preferências
O aplicativo e a extensão armazenam apenas preferências locais estritamente necessárias ao funcionamento da interface (`SharedPreferences` no Android e `chrome.storage.local` no navegador), tais como modo de exibição e cadência escolhida pelo usuário. Esses dados permanecem exclusivamente no dispositivo do titular (base legal: execução regular de funcionalidade solicitada pelo usuário — **Art. 7º, V / IX da LGPD**).

### 1.3. Permissões Utilizadas e Finalidade Estrita
* **Android (versão Google Play):**
  * `FOREGROUND_SERVICE_MEDIA_PROJECTION` / `FOREGROUND_SERVICE`: permite ler o tabuleiro na tela somente quando o usuário toca no botão flutuante, com notificação contínua visível.
  * `SYSTEM_ALERT_WINDOW`: permite desenhar o botão flutuante e o gabarito visual translúcido (50%) por cima do jogo sem bloquear os toques do usuário.
  * `POST_NOTIFICATIONS`: exibe a notificação obrigatória de serviço ativo no Android 13+.
  * **Ausência de Rede e Acessibilidade:** A versão oficial da Google Play Store não solicita permissão `INTERNET` nem `BIND_ACCESSIBILITY_SERVICE`.
* **Extensão Chrome:**
  * `storage`: salva preferências locais no navegador.
  * `scripting` e acesso restrito ao domínio de jogos configurado: detecta a grade do puzzle apenas na página do jogo para renderizar o guia visual SVG.

### 1.4. Direitos do Titular (Art. 18 da LGPD)
Nos termos do **Art. 18 da LGPD**, como o GridMaster não mantém base de dados em nuvem nem coleta dados pessoais identificáveis, o titular possui controle total e imediato:
- **Acesso, revogação e eliminação (Art. 18, II, VI e IX):** você pode revogar as permissões nas configurações do sistema ou apagar 100% das preferências locais limpando os dados do aplicativo/extensão ou desinstalando-o a qualquer momento.
- **Canal de Atendimento / Encarregado (DPO):** dúvidas ou solicitações podem ser enviadas para **`jvhernandez.dev@gmail.com`**, com resposta dentro do prazo de até 15 dias previsto nas diretrizes da **ANPD**.

### 1.5. Segurança e Prevenção (Art. 46 da LGPD)
O processamento ocorre integralmente *on-device* sem comunicação externa (`allowBackup="false"` no Android), mitigando qualquer risco de vazamento ou interceptação em trânsito.

### 1.6. Independência de Marca
O **GridMaster** é um projeto independente de assistência matemática a puzzles lógicos diários e não possui afiliação, patrocínio ou endosso oficial da LinkedIn Corporation ou de terceiros.

---

## 2. English Version — Google Play & Chrome Web Store Compliance

**GridMaster** (Chrome Extension and Android App) processes all puzzle boards **100% locally on your device**:

* **No Data Collection:** GridMaster does not collect, store, sell, or transmit personal data, browsing history, account credentials, or screen images to any external server.
* **Ephemeral Screen Processing (`MediaProjection`):** On Android, screen frames are read into volatile RAM strictly when the user taps the floating button, processed locally on-device, and immediately discarded. Frames are never saved to disk or uploaded.
* **Local Preferences Only:** Settings (such as visual guide preferences) are stored locally via `SharedPreferences` / `chrome.storage.local` and deleted immediately upon uninstalling or clearing app data.
* **No Ads, No Analytics, No Internet Permission (Android Play Store Build):** The Play Store edition has no `INTERNET` permission and no `BIND_ACCESSIBILITY_SERVICE`.
* **Contact:** `jvhernandez.dev@gmail.com`.
