import type {
  ScheduledExecutionPlan,
  SolutionExecutorPort,
} from '../../application/ports/Ports.js';
import type {
  CellCoord,
  PlacedPatch,
  PuzzleBoard,
  SolutionPlan,
  TangoSymbol,
} from '../../domain/types.js';
import { DomBoardExtractorAdapter } from './DomBoardExtractorAdapter.js';
import { DomGridLocator, type LocatedDomGrid } from './DomGridLocator.js';

/**
 * Hexagonal Adapter: Executes a verified SolutionPlan on the DOM using
 * humanized cadence delays, sub-cell coordinate jitter, and closed-loop state feedback.
 */
export class DomAutoExecutorAdapter implements SolutionExecutorPort {
  private readonly rootDoc: Document;
  private readonly locator: DomGridLocator;
  private readonly extractor: DomBoardExtractorAdapter;
  private readonly sleepFn: (ms: number, signal?: AbortSignal) => Promise<void>;

  public constructor(
    rootDoc: Document = document,
    locator = new DomGridLocator(),
    extractor = new DomBoardExtractorAdapter(rootDoc, locator),
    sleepFn: (ms: number, signal?: AbortSignal) => Promise<void> = defaultAbortableSleep,
  ) {
    this.rootDoc = rootDoc;
    this.locator = locator;
    this.extractor = extractor;
    this.sleepFn = sleepFn;
  }

  public async execute(
    _board: PuzzleBoard,
    _plan: SolutionPlan,
    schedule: ScheduledExecutionPlan,
    signal?: AbortSignal,
  ): Promise<void> {
    const located = this.locator.locate(this.rootDoc);
    if (!located) {
      throw new Error('Tabuleiro não encontrado para auto-execução.');
    }

    for (const item of schedule.steps) {
      signal?.throwIfAborted();

      if (item.delayBeforeMs > 0) {
        await this.sleepFn(item.delayBeforeMs, signal);
      }

      signal?.throwIfAborted();
      const { step } = item;

      switch (step.type) {
        case 'PLACE_QUEEN':
          await this.executeQueenPlacement(located, step.target, item.durationMs, signal);
          break;
        case 'PLACE_TANGO_SYMBOL':
          await this.executeTangoPlacement(
            located,
            step.target,
            step.symbol,
            item.durationMs,
            signal,
          );
          break;
        case 'SWIPE_ZIP_PATH':
          await this.executeZipDrag(located, step.path, item.durationMs, signal);
          break;
        case 'PLACE_SUDOKU_DIGIT':
          await this.executeSudokuDigit(
            located,
            step.target,
            step.digit,
            item.durationMs,
            signal,
          );
          break;
        case 'MERGE_SUMBREAK_PAIR':
          await this.executeSumbreakMerge(
            located,
            step.from,
            step.to,
            item.durationMs,
            signal,
          );
          break;
        case 'DRAW_PATCH_RECT':
          await this.executePatchDrag(located, step.patch, item.durationMs, signal);
          break;
      }
    }
  }

  private async executeQueenPlacement(
    located: LocatedDomGrid,
    target: CellCoord,
    pressMs: number,
    signal?: AbortSignal,
  ): Promise<void> {
    const cell = located.cells[target.row]?.[target.col];
    if (!cell) return;
    if (this.extractor.cellHasQueen(cell)) return;

    // 1st click (places Queen directly in 1-click mode, or 'X' in default 2-click mode)
    await this.simulateHumanTap(cell, pressMs, signal);

    if (!this.extractor.cellHasQueen(cell)) {
      if (pressMs > 0) {
        await this.sleepFn(Math.max(25, Math.round(pressMs * 0.8)), signal);
      }
      // 2nd click promotes 'X' -> Queen
      await this.simulateHumanTap(cell, pressMs, signal);
    }
  }

  private async executeTangoPlacement(
    located: LocatedDomGrid,
    target: CellCoord,
    desired: TangoSymbol,
    pressMs: number,
    signal?: AbortSignal,
  ): Promise<void> {
    const cell = located.cells[target.row]?.[target.col];
    if (!cell) return;

    // LinkedIn Tango cycles: Empty -> SUN (1st click) -> MOON (2nd click)
    const maxClicks = desired === 'SUN' ? 1 : 2;
    for (let attempt = 0; attempt < maxClicks; attempt++) {
      if (this.extractor.detectTangoSymbol(cell) === desired) return;
      await this.simulateHumanTap(cell, pressMs, signal);
      if (this.extractor.detectTangoSymbol(cell) === desired) return;
      if (pressMs > 0 && attempt + 1 < maxClicks) {
        await this.sleepFn(Math.max(25, Math.round(pressMs * 0.8)), signal);
      }
    }
  }

  private async executeZipDrag(
    located: LocatedDomGrid,
    path: ReadonlyArray<CellCoord>,
    totalSwipeMs: number,
    signal?: AbortSignal,
  ): Promise<void> {
    if (path.length === 0) return;

    const firstCell = located.cells[path[0]!.row]?.[path[0]!.col];
    if (!firstCell) return;

    const startPt = this.jitteredCenter(firstCell);
    this.dispatchPointer(firstCell, 'pointerdown', startPt.x, startPt.y, 1);
    this.dispatchMouse(firstCell, 'mousedown', startPt.x, startPt.y, 1);

    const perHopMs =
      path.length > 1 ? Math.max(0, Math.round(totalSwipeMs / (path.length - 1))) : 0;

    for (let i = 1; i < path.length; i++) {
      signal?.throwIfAborted();
      if (perHopMs > 0) {
        await this.sleepFn(perHopMs, signal);
      }
      const cell = located.cells[path[i]!.row]?.[path[i]!.col];
      if (!cell) continue;
      const pt = this.jitteredCenter(cell);
      this.dispatchPointer(cell, 'pointerenter', pt.x, pt.y, 1);
      this.dispatchPointer(cell, 'pointermove', pt.x, pt.y, 1);
      this.dispatchMouse(cell, 'mouseenter', pt.x, pt.y, 1);
      this.dispatchMouse(cell, 'mousemove', pt.x, pt.y, 1);
    }

    const lastCoord = path[path.length - 1]!;
    const lastCell = located.cells[lastCoord.row]?.[lastCoord.col] ?? firstCell;
    const endPt = this.jitteredCenter(lastCell);
    this.dispatchPointer(lastCell, 'pointerup', endPt.x, endPt.y, 0);
    this.dispatchMouse(lastCell, 'mouseup', endPt.x, endPt.y, 0);
  }

  private async executeSudokuDigit(
    located: LocatedDomGrid,
    target: CellCoord,
    digit: number,
    pressMs: number,
    signal?: AbortSignal,
  ): Promise<void> {
    const cell = located.cells[target.row]?.[target.col];
    if (!cell) return;

    await this.simulateHumanTap(cell, pressMs, signal);
    cell.focus?.();

    const doc = cell.ownerDocument;
    const keyStr = String(digit);
    const codeStr = `Digit${digit}`;

    cell.dispatchEvent(
      new KeyboardEvent('keydown', { key: keyStr, code: codeStr, bubbles: true }),
    );
    cell.dispatchEvent(
      new KeyboardEvent('keyup', { key: keyStr, code: codeStr, bubbles: true }),
    );

    // Also tap on-screen numpad button if present in game UI
    const padBtn = Array.from(
      doc.querySelectorAll<HTMLElement>(
        '[data-number], .sudoku-numpad button, .mini-sudoku-keypad button, button',
      ),
    ).find(
      (btn) =>
        btn.dataset['number'] === keyStr || btn.textContent?.trim() === keyStr,
    );

    if (padBtn) {
      await this.simulateHumanTap(padBtn, pressMs, signal);
    }
  }

  private async executeSumbreakMerge(
    located: LocatedDomGrid,
    from: CellCoord,
    to: CellCoord,
    durationMs: number,
    signal?: AbortSignal,
  ): Promise<void> {
    const doc = located.container.ownerDocument;
    const containerRect = located.container.getBoundingClientRect();
    const fromSlot = located.slotCenters?.[from.row]?.[from.col];
    const toSlot = located.slotCenters?.[to.row]?.[to.col];

    if (fromSlot && toSlot && containerRect.width > 10) {
      const fx = Math.round(containerRect.left + fromSlot.relX);
      const fy = Math.round(containerRect.top + fromSlot.relY);
      const tx = Math.round(containerRect.left + toSlot.relX);
      const ty = Math.round(containerRect.top + toSlot.relY);

      const startEl =
        (doc.elementFromPoint?.(fx, fy) as HTMLElement | null) ??
        located.cells[from.row]?.[from.col] ??
        located.container;
      const endEl =
        (doc.elementFromPoint?.(tx, ty) as HTMLElement | null) ??
        located.cells[to.row]?.[to.col] ??
        located.container;

      this.dispatchPointer(startEl, 'pointerdown', fx, fy, 1);
      this.dispatchMouse(startEl, 'mousedown', fx, fy, 1);

      const steps = 4;
      const stepWait = Math.max(0, Math.round(durationMs / steps));
      for (let i = 1; i <= steps; i++) {
        signal?.throwIfAborted();
        if (stepWait > 0) await this.sleepFn(stepWait, signal);
        const ix = Math.round(fx + ((tx - fx) * i) / steps);
        const iy = Math.round(fy + ((ty - fy) * i) / steps);
        const target = i === steps ? endEl : startEl;
        this.dispatchPointer(target, 'pointermove', ix, iy, 1);
        this.dispatchMouse(target, 'mousemove', ix, iy, 1);
      }

      this.dispatchPointer(endEl, 'pointerup', tx, ty, 0);
      this.dispatchMouse(endEl, 'mouseup', tx, ty, 0);
      return;
    }

    const fromCell = located.cells[from.row]?.[from.col];
    const toCell = located.cells[to.row]?.[to.col];
    if (!fromCell || !toCell) return;

    // 1. Primary gesture: smooth drag from `fromCell` onto `toCell`
    await this.executeZipDrag(located, [from, to], durationMs, signal);

    // 2. Closed-loop fallback: if `fromCell` still holds a tile, use tap-from -> tap-to
    if (this.extractor.detectSumbreakCell(fromCell) !== null) {
      const tapMs = Math.max(0, Math.round(durationMs * 0.35));
      await this.simulateHumanTap(fromCell, tapMs, signal);
      if (tapMs > 0) {
        await this.sleepFn(tapMs, signal);
      }
      await this.simulateHumanTap(toCell, tapMs, signal);
    }
  }

  private async executePatchDrag(
    located: LocatedDomGrid,
    patch: PlacedPatch,
    durationMs: number,
    signal?: AbortSignal,
  ): Promise<void> {
    // Corner-to-corner drag path from (top, left) across to (bottom, right)
    const dragCoords: CellCoord[] = [];
    for (let c = patch.left; c <= patch.right; c++) {
      dragCoords.push({ row: patch.top, col: c });
    }
    for (let r = patch.top + 1; r <= patch.bottom; r++) {
      dragCoords.push({ row: r, col: patch.right });
    }

    if (dragCoords.length === 1) {
      const single = located.cells[patch.top]?.[patch.left];
      if (single) {
        await this.simulateHumanTap(single, durationMs, signal);
      }
      return;
    }

    await this.executeZipDrag(located, dragCoords, durationMs, signal);
  }

  private async simulateHumanTap(
    el: HTMLElement,
    pressMs: number,
    signal?: AbortSignal,
  ): Promise<void> {
    const { x, y } = this.jitteredCenter(el);
    this.dispatchPointer(el, 'pointerdown', x, y, 1);
    this.dispatchMouse(el, 'mousedown', x, y, 1);

    if (pressMs > 0) {
      await this.sleepFn(pressMs, signal);
    }

    this.dispatchPointer(el, 'pointerup', x, y, 0);
    this.dispatchMouse(el, 'mouseup', x, y, 0);
    this.dispatchMouse(el, 'click', x, y, 0);
  }

  private jitteredCenter(el: HTMLElement): { x: number; y: number } {
    const r = el.getBoundingClientRect();
    if (r.width <= 1 || r.height <= 1) {
      return { x: 24, y: 24 };
    }
    const maxJitterX = Math.min(4, r.width * 0.12);
    const maxJitterY = Math.min(4, r.height * 0.12);
    const jx = (Math.random() * 2 - 1) * maxJitterX;
    const jy = (Math.random() * 2 - 1) * maxJitterY;
    return {
      x: Math.round(r.left + r.width / 2 + jx),
      y: Math.round(r.top + r.height / 2 + jy),
    };
  }

  private dispatchPointer(
    el: HTMLElement,
    type: string,
    clientX: number,
    clientY: number,
    buttons: number,
  ): void {
    if (typeof PointerEvent !== 'undefined') {
      el.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          composed: true,
          pointerId: 1,
          pointerType: 'mouse',
          isPrimary: true,
          clientX,
          clientY,
          button: 0,
          buttons,
        }),
      );
    }
  }

  private dispatchMouse(
    el: HTMLElement,
    type: string,
    clientX: number,
    clientY: number,
    buttons: number,
  ): void {
    el.dispatchEvent(
      new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        composed: true,
        clientX,
        clientY,
        button: 0,
        buttons,
      }),
    );
  }
}

function defaultAbortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
