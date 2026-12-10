import type { CadenceProfileName } from '../../application/ports/Ports.js';
import type { PuzzleType } from '../../domain/types.js';
import {
  type ContentScriptRequest,
  DEFAULT_PREFERENCES,
  type DetectedPuzzleSummary,
  type ExecutionMode,
  type ExtensionPreferences,
  type ExtensionStats,
  type InspectPuzzleResponse,
  PREFS_STORAGE_KEY,
  type RunSolverResponse,
  type ServiceWorkerMessage,
  STATS_STORAGE_KEY,
} from '../messaging/protocol.js';

const PUZZLE_LABELS: Readonly<Record<PuzzleType, string>> = {
  queens: 'Queens',
  tango: 'Tango',
  zip: 'Zip',
  'mini-sudoku': 'Mini Sudoku',
  sumbreak: 'Sumbreak',
  patches: 'Patches',
};

const statusDot = document.getElementById('status-dot') as HTMLElement;
const detectedGameEl = document.getElementById('detected-game') as HTMLElement;
const detectedMetaEl = document.getElementById('detected-meta') as HTMLElement;
const solvedCounterEl = document.getElementById('solved-counter') as HTMLElement;
const solveBtn = document.getElementById('solve-btn') as HTMLButtonElement;
const clearBtn = document.getElementById('clear-btn') as HTMLButtonElement;
const telemetryBanner = document.getElementById('telemetry-banner') as HTMLElement;
const modeSelect = document.getElementById('mode-select') as HTMLSelectElement;
const cadenceSelect = document.getElementById('cadence-select') as HTMLSelectElement;
const cadenceGroup = document.getElementById('cadence-group') as HTMLElement;

let activeTabId: number | undefined;
let targetFrameId: number | undefined;
let currentPrefs: ExtensionPreferences = DEFAULT_PREFERENCES;

function updatePrimaryCtaLabel(): void {
  solveBtn.textContent =
    currentPrefs.mode === 'auto-execute'
      ? 'Resolver Automaticamente'
      : 'Mostrar Guia Visual';
  cadenceGroup.hidden = currentPrefs.mode !== 'auto-execute';
}

function showTelemetry(text: string, tone: 'normal' | 'error' = 'normal'): void {
  telemetryBanner.hidden = false;
  telemetryBanner.dataset['tone'] = tone;
  telemetryBanner.textContent = text;
}

async function loadStorageState(): Promise<void> {
  const stored = await chrome.storage.local.get([
    PREFS_STORAGE_KEY,
    STATS_STORAGE_KEY,
  ]);
  const prefs = stored[PREFS_STORAGE_KEY] as ExtensionPreferences | undefined;
  if (prefs) {
    currentPrefs = prefs;
  }
  modeSelect.value = currentPrefs.mode;
  cadenceSelect.value = currentPrefs.cadenceProfile;
  updatePrimaryCtaLabel();

  const stats = stored[STATS_STORAGE_KEY] as ExtensionStats | undefined;
  const count = stats?.totalSolved ?? 0;
  solvedCounterEl.textContent = `${count} ${count === 1 ? 'resolvido' : 'resolvidos'}`;
}

async function savePreferences(next: ExtensionPreferences): Promise<void> {
  currentPrefs = next;
  updatePrimaryCtaLabel();
  await chrome.storage.local.set({ [PREFS_STORAGE_KEY]: next });
}

async function queryActiveTabId(): Promise<number | undefined> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab?.id;
}

/**
 * Injects content-script idempotently into all frames of the active LinkedIn tab
 * (handling SPA transitions and freshly-reloaded extensions without requiring F5)
 * and probes every frame directly to discover the exact frameId hosting the puzzle grid.
 */
async function ensureInjectedAndProbeFrames(
  tabId: number,
): Promise<{ detected: DetectedPuzzleSummary | null; frameId?: number; reachable: boolean }> {
  try {
    await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      files: ['content/content-script.js'],
    });

    const probeResults = await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      func: () => {
        const fn = (
          window as unknown as {
            __gridMasterInspectFrame?: () => DetectedPuzzleSummary | null;
          }
        ).__gridMasterInspectFrame;
        return typeof fn === 'function' ? fn() : null;
      },
    });

    for (const entry of probeResults) {
      if (entry.result) {
        return {
          detected: entry.result,
          frameId: entry.frameId,
          reachable: true,
        };
      }
    }

    return { detected: null, reachable: true };
  } catch {
    // Fallback to standard runtime messaging if scripting was denied on non-matching host
    try {
      const res = (await chrome.tabs.sendMessage(tabId, {
        type: 'INSPECT_ACTIVE_PUZZLE',
      } satisfies ContentScriptRequest)) as InspectPuzzleResponse | undefined;
      if (res?.ok && res.detected) {
        return { detected: res.detected, reachable: true };
      }
      return { detected: null, reachable: Boolean(res) };
    } catch {
      return { detected: null, reachable: false };
    }
  }
}

async function sendToTargetFrame<T>(msg: ContentScriptRequest): Promise<T | null> {
  if (activeTabId === undefined) return null;
  try {
    if (targetFrameId !== undefined) {
      return (await chrome.tabs.sendMessage(activeTabId, msg, {
        frameId: targetFrameId,
      })) as T;
    }
    return (await chrome.tabs.sendMessage(activeTabId, msg)) as T;
  } catch {
    return null;
  }
}

async function inspectCurrentTab(): Promise<void> {
  activeTabId = await queryActiveTabId();
  targetFrameId = undefined;

  if (activeTabId === undefined) {
    statusDot.dataset['state'] = 'idle';
    detectedGameEl.textContent = 'Nenhum puzzle ativo';
    detectedMetaEl.textContent = 'Nenhuma aba ativa localizada.';
    solveBtn.disabled = true;
    return;
  }

  const { detected, frameId, reachable } = await ensureInjectedAndProbeFrames(activeTabId);

  if (detected) {
    targetFrameId = frameId;
    const { puzzleType, rows, cols } = detected;
    statusDot.dataset['state'] = 'ready';
    detectedGameEl.textContent = `${PUZZLE_LABELS[puzzleType]} detectado`;
    detectedMetaEl.textContent = `Grade ${rows}×${cols} pronta para verificação determinística.`;
    solveBtn.disabled = false;
  } else if (reachable) {
    statusDot.dataset['state'] = 'idle';
    detectedGameEl.textContent = 'Aguardando tabuleiro';
    detectedMetaEl.textContent =
      'Clique em "Começar" no jogo (Queens, Tango, Zip, Mini Sudoku, Sumbreak ou Patches) para exibir a grade.';
    solveBtn.disabled = true;
  } else {
    statusDot.dataset['state'] = 'idle';
    detectedGameEl.textContent = 'Abra um jogo no LinkedIn';
    detectedMetaEl.textContent =
      'Navegue até linkedin.com/games (Queens, Tango, Zip, Mini Sudoku, Sumbreak ou Patches) para ativar.';
    solveBtn.disabled = true;
  }
}

solveBtn.addEventListener('click', async () => {
  solveBtn.disabled = true;
  telemetryBanner.hidden = true;

  const response = await sendToTargetFrame<RunSolverResponse>({
    type: 'RUN_SOLVER',
    mode: currentPrefs.mode,
    cadenceProfile: currentPrefs.cadenceProfile,
  });

  solveBtn.disabled = false;

  if (!response) {
    statusDot.dataset['state'] = 'error';
    showTelemetry(
      'Não foi possível conectar ao quadro do jogo. Reabra o popup do GridMaster.',
      'error',
    );
    return;
  }

  if (!response.ok) {
    statusDot.dataset['state'] = 'error';
    showTelemetry(response.error, 'error');
    return;
  }

  statusDot.dataset['state'] = 'ready';
  const gameName = PUZZLE_LABELS[response.puzzleType];
  if (response.mode === 'auto-execute') {
    const secs = (response.estimatedTotalDurationMs / 1000).toFixed(1);
    showTelemetry(
      `${gameName} verificado em ${response.solveDurationMs} ms · executando ${response.stepCount} ação(ões) (~${secs}s).`,
    );
  } else {
    showTelemetry(
      `${gameName} resolvido em ${response.solveDurationMs} ms · gabarito de ${response.stepCount} passo(s) exibido.`,
    );
  }

  const swMsg: ServiceWorkerMessage = {
    type: 'RECORD_SOLVED',
    ...(activeTabId !== undefined ? { tabId: activeTabId } : {}),
    puzzleType: response.puzzleType,
    solveDurationMs: response.solveDurationMs,
  };
  await chrome.runtime.sendMessage(swMsg);
  await loadStorageState();
});

clearBtn.addEventListener('click', async () => {
  await sendToTargetFrame({ type: 'CLEAR_OR_ABORT' });
  const swMsg: ServiceWorkerMessage = {
    type: 'CLEAR_BADGE',
    ...(activeTabId !== undefined ? { tabId: activeTabId } : {}),
  };
  await chrome.runtime.sendMessage(swMsg);
  showTelemetry('Guia visual removido / execução interrompida.');
});

modeSelect.addEventListener('change', async () => {
  const mode = modeSelect.value as ExecutionMode;
  await savePreferences({ ...currentPrefs, mode });
});

cadenceSelect.addEventListener('change', async () => {
  const cadenceProfile = cadenceSelect.value as CadenceProfileName;
  await savePreferences({ ...currentPrefs, cadenceProfile });
});

document.addEventListener('DOMContentLoaded', async () => {
  await loadStorageState();
  await inspectCurrentTab();
});
