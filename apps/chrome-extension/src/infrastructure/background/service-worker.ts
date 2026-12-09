import {
  DEFAULT_PREFERENCES,
  type ExtensionStats,
  PREFS_STORAGE_KEY,
  type ServiceWorkerMessage,
  STATS_STORAGE_KEY,
} from '../messaging/protocol.js';

/**
 * Manifest V3 Ephemeral Service Worker.
 * Stores ZERO state in global variables — all state lives in chrome.storage.local.
 */

chrome.runtime.onInstalled.addListener(async () => {
  try {
    const existing = await chrome.storage.local.get([
      PREFS_STORAGE_KEY,
      STATS_STORAGE_KEY,
    ]);
    if (!existing[PREFS_STORAGE_KEY]) {
      await chrome.storage.local.set({ [PREFS_STORAGE_KEY]: DEFAULT_PREFERENCES });
    }
    if (!existing[STATS_STORAGE_KEY]) {
      const initialStats: ExtensionStats = { totalSolved: 0 };
      await chrome.storage.local.set({ [STATS_STORAGE_KEY]: initialStats });
    }
  } catch (err) {
    console.error('[GridMaster SW] Failed initializing storage:', err);
  }
});

chrome.runtime.onMessage.addListener(
  (
    rawMessage: unknown,
    sender: chrome.runtime.MessageSender,
    sendResponse: (res: { ok: boolean }) => void,
  ): boolean => {
    const msg = rawMessage as ServiceWorkerMessage | undefined;
    if (!msg || typeof msg.type !== 'string') {
      return false;
    }

    if (msg.type === 'RECORD_SOLVED') {
      (async () => {
        try {
          const data = await chrome.storage.local.get(STATS_STORAGE_KEY);
          const prev = (data[STATS_STORAGE_KEY] as ExtensionStats | undefined) ?? {
            totalSolved: 0,
          };
          const updated: ExtensionStats = {
            totalSolved: prev.totalSolved + 1,
            lastSolvedPuzzle: msg.puzzleType,
            lastSolveMs: msg.solveDurationMs,
          };
          await chrome.storage.local.set({ [STATS_STORAGE_KEY]: updated });

          const tabId = msg.tabId ?? sender.tab?.id;
          if (tabId !== undefined) {
            await chrome.action.setBadgeBackgroundColor({
              tabId,
              color: '#059669',
            });
            await chrome.action.setBadgeText({ tabId, text: 'OK' });
          }
          sendResponse({ ok: true });
        } catch {
          sendResponse({ ok: false });
        }
      })();
      return true;
    }

    if (msg.type === 'CLEAR_BADGE') {
      (async () => {
        try {
          const tabId = msg.tabId ?? sender.tab?.id;
          if (tabId !== undefined) {
            await chrome.action.setBadgeText({ tabId, text: '' });
          }
          sendResponse({ ok: true });
        } catch {
          sendResponse({ ok: false });
        }
      })();
      return true;
    }

    return false;
  },
);
