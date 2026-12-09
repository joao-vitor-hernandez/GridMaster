import {
  DomAutoExecutorAdapter,
  DomBoardExtractorAdapter,
  DomGridLocator,
  SvgOverlayPresenterAdapter,
} from '../../adapters/index.js';
import {
  HumanCadenceScheduler,
  SolvePuzzleUseCase,
} from '../../application/index.js';
import type {
  ContentScriptRequest,
  DetectedPuzzleSummary,
  InspectPuzzleResponse,
  RunSolverResponse,
} from '../messaging/protocol.js';

declare global {
  interface Window {
    __gridMasterInitialized?: boolean;
    __gridMasterInspectFrame?: () => DetectedPuzzleSummary | null;
  }
}

const locator = new DomGridLocator();
const extractor = new DomBoardExtractorAdapter(document, locator);
const overlayPresenter = new SvgOverlayPresenterAdapter(document, locator, extractor);
const autoExecutor = new DomAutoExecutorAdapter(document, locator, extractor);
const solveUseCase = new SolvePuzzleUseCase();
const cadenceScheduler = new HumanCadenceScheduler();

// Expose synchronous frame-probe hook for chrome.scripting.executeScript({ allFrames: true })
window.__gridMasterInspectFrame = (): DetectedPuzzleSummary | null => {
  const located = locator.locate(document);
  if (!located) return null;
  return {
    puzzleType: located.puzzleType,
    rows: located.rows,
    cols: located.cols,
  };
};

if (!window.__gridMasterInitialized) {
  window.__gridMasterInitialized = true;

  let activeAbortController: AbortController | null = null;

  const cancelActiveRun = (): void => {
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }
  };

  chrome.runtime.onMessage.addListener(
    (
      rawMessage: unknown,
      _sender: chrome.runtime.MessageSender,
      sendResponse: (
        response: InspectPuzzleResponse | RunSolverResponse | { ok: true },
      ) => void,
    ): boolean => {
      const message = rawMessage as ContentScriptRequest | undefined;
      if (!message || typeof message.type !== 'string') {
        return false;
      }

      if (message.type === 'CLEAR_OR_ABORT') {
        (async () => {
          cancelActiveRun();
          await overlayPresenter.clearGuide();
          sendResponse({ ok: true });
        })();
        return true;
      }

      const located = locator.locate(document);

      if (message.type === 'INSPECT_ACTIVE_PUZZLE') {
        if (!located && window !== window.top) {
          return false;
        }
        (async () => {
          if (located) {
            sendResponse({
              ok: true,
              detected: {
                puzzleType: located.puzzleType,
                rows: located.rows,
                cols: located.cols,
              },
            });
            return;
          }
          await new Promise((r) => setTimeout(r, 80));
          sendResponse({ ok: true, detected: null });
        })();
        return true;
      }

      if (message.type === 'RUN_SOLVER') {
        (async () => {
          if (!located) {
            sendResponse({
              ok: false,
              error:
                'Nenhum tabuleiro detectado neste quadro. Clique em "Começar" no jogo e tente novamente.',
            });
            return;
          }

          try {
            cancelActiveRun();
            const board = extractor.extractFromLocatedGrid(located);
            const plan = solveUseCase.solveBoard(board);

            await overlayPresenter.presentGuide(board, plan);

            let estimatedTotalDurationMs = 0;

            if (message.mode === 'auto-execute') {
              const schedule = cadenceScheduler.schedule(
                plan.steps,
                message.cadenceProfile,
              );
              estimatedTotalDurationMs = schedule.estimatedTotalDurationMs;

              const controller = new AbortController();
              activeAbortController = controller;

              void (async () => {
                try {
                  await autoExecutor.execute(
                    board,
                    plan,
                    schedule,
                    controller.signal,
                  );
                  await overlayPresenter.clearGuide();
                } catch {
                  // Aborted by user or navigation
                } finally {
                  if (activeAbortController === controller) {
                    activeAbortController = null;
                  }
                }
              })();
            }

            sendResponse({
              ok: true,
              puzzleType: plan.puzzleType,
              rows: located.rows,
              cols: located.cols,
              stepCount: plan.steps.length,
              solveDurationMs: plan.solveDurationMs,
              estimatedTotalDurationMs,
              mode: message.mode,
            });
          } catch (err) {
            const msg =
              err instanceof Error
                ? err.message
                : 'Falha inesperada ao analisar o tabuleiro.';
            sendResponse({ ok: false, error: msg });
          }
        })();
        return true;
      }

      return false;
    },
  );
}
