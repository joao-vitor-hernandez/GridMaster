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
  InspectPuzzleResponse,
  RunSolverResponse,
} from '../messaging/protocol.js';

const locator = new DomGridLocator();
const extractor = new DomBoardExtractorAdapter(document, locator);
const overlayPresenter = new SvgOverlayPresenterAdapter(document, locator, extractor);
const autoExecutor = new DomAutoExecutorAdapter(document, locator, extractor);
const solveUseCase = new SolvePuzzleUseCase();
const cadenceScheduler = new HumanCadenceScheduler();

let activeAbortController: AbortController | null = null;

function cancelActiveRun(): void {
  if (activeAbortController) {
    activeAbortController.abort();
    activeAbortController = null;
  }
}

chrome.runtime.onMessage.addListener(
  (
    rawMessage: unknown,
    _sender: chrome.runtime.MessageSender,
    sendResponse: (response: InspectPuzzleResponse | RunSolverResponse | { ok: true }) => void,
  ): boolean => {
    const message = rawMessage as ContentScriptRequest | undefined;
    if (!message || typeof message.type !== 'string') {
      return false;
    }

    if (message.type === 'CLEAR_OR_ABORT') {
      (async () => {
        cancelActiveRun();
        await overlayPresenter.clearGuide();
        if (window === window.top) {
          sendResponse({ ok: true });
        }
      })();
      return window === window.top;
    }

    const located = locator.locate(document);

    // Multi-frame coordination: non-top frames without a puzzle stay silent so the game iframe wins
    if (!located && window !== window.top) {
      return false;
    }

    if (message.type === 'INSPECT_ACTIVE_PUZZLE') {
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
        // Top frame gives child game iframes 65ms head start to respond first
        await new Promise((r) => setTimeout(r, 65));
        sendResponse({ ok: true, detected: null });
      })();
      return true;
    }

    if (message.type === 'RUN_SOLVER') {
      (async () => {
        if (!located) {
          await new Promise((r) => setTimeout(r, 65));
          sendResponse({
            ok: false,
            error: 'Nenhum tabuleiro detectado nesta aba. Abra Queens, Tango, Zip ou Mini Sudoku.',
          });
          return;
        }

        try {
          cancelActiveRun();
          const board = extractor.extractFromLocatedGrid(located);
          const plan = solveUseCase.solveBoard(board);

          // Always render visual verification guide so user sees exact solved trajectory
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

            // Fire execution asynchronously after responding so popup stays snappy, or await if fast
            void (async () => {
              try {
                await autoExecutor.execute(board, plan, schedule, controller.signal);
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
