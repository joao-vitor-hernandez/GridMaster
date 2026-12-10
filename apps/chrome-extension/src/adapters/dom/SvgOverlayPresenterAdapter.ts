import type { SolutionPresenterPort } from '../../application/ports/Ports.js';
import { SumbreakSolver } from '../../domain/solvers/SumbreakSolver.js';
import type {
  CellCoord,
  PlacedPatch,
  PuzzleBoard,
  SolutionPlan,
  SolutionStep,
  SumbreakBoard,
  SumbreakMergeMove,
} from '../../domain/types.js';
import { DomBoardExtractorAdapter } from './DomBoardExtractorAdapter.js';
import { DomGridLocator, type LocatedDomGrid } from './DomGridLocator.js';

const OVERLAY_ID = 'gridmaster-solution-overlay';
const SVG_NS = 'http://www.w3.org/2000/svg';
/** ~50% translucent guide so the user can always see the underlying cell & input */
export const GUIDE_STEP_OPACITY = '0.5';

const PATCH_PALETTE: ReadonlyArray<string> = [
  '#7c3aed',
  '#dc2626',
  '#0284c7',
  '#ea580c',
  '#059669',
  '#ca8a04',
  '#0d9488',
  '#db2777',
  '#4f46e5',
  '#475569',
  '#b45309',
  '#9333ea',
];

interface ReactiveCellBinding {
  readonly element: SVGGElement;
  readonly isCompleted: () => boolean;
}

/**
 * Hexagonal Adapter: Renders a ~50% translucent, pointer-transparent SVG Visual Guide
 * directly aligned over the active puzzle grid and reactively updates/hides individual
 * guides as the user progresses through any of the 6 supported games.
 */
export class SvgOverlayPresenterAdapter implements SolutionPresenterPort {
  private readonly rootDoc: Document;
  private readonly locator: DomGridLocator;
  private readonly extractor: DomBoardExtractorAdapter;
  private resizeObserver: ResizeObserver | null = null;
  private mutationObserver: MutationObserver | null = null;
  private removeEventListenersFn: (() => void) | null = null;

  public constructor(
    rootDoc: Document = document,
    locator = new DomGridLocator(),
    extractor = new DomBoardExtractorAdapter(rootDoc, locator),
  ) {
    this.rootDoc = rootDoc;
    this.locator = locator;
    this.extractor = extractor;
  }

  public async presentGuide(board: PuzzleBoard, plan: SolutionPlan): Promise<void> {
    const located = this.locator.locate(this.rootDoc);
    if (!located) return;

    await this.clearGuide();

    const renderFrame = (): void => {
      this.mountOverlaySvg(located, board, plan);
    };

    const win = located.container.ownerDocument.defaultView;
    if (win && typeof win.requestAnimationFrame === 'function') {
      await new Promise<void>((resolve) => {
        win.requestAnimationFrame(() => {
          renderFrame();
          resolve();
        });
      });
    } else {
      renderFrame();
    }

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this.mountOverlaySvg(located, board, plan);
      });
      this.resizeObserver.observe(located.container);
    }
  }

  public async clearGuide(): Promise<void> {
    this.teardownLiveTrackers();

    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }

    this.removeOverlayInDoc(this.rootDoc);
    for (const frame of Array.from(this.rootDoc.querySelectorAll('iframe'))) {
      try {
        if (frame.contentDocument) {
          this.removeOverlayInDoc(frame.contentDocument);
        }
      } catch {
        // Cross-origin frame
      }
    }
  }

  private teardownLiveTrackers(): void {
    if (this.mutationObserver) {
      this.mutationObserver.disconnect();
      this.mutationObserver = null;
    }
    if (this.removeEventListenersFn) {
      this.removeEventListenersFn();
      this.removeEventListenersFn = null;
    }
  }

  private removeOverlayInDoc(doc: Document): void {
    doc.getElementById(OVERLAY_ID)?.remove();
  }

  private mountOverlaySvg(
    located: LocatedDomGrid,
    board: PuzzleBoard,
    plan: SolutionPlan,
  ): void {
    const doc = located.container.ownerDocument;
    this.teardownLiveTrackers();
    this.removeOverlayInDoc(doc);

    const win = doc.defaultView;
    if (win) {
      const pos = win.getComputedStyle(located.container).position;
      if (pos === 'static') {
        located.container.style.position = 'relative';
      }
    }

    const containerRect = located.container.getBoundingClientRect();
    const width = Math.max(containerRect.width, located.cols * 48);
    const height = Math.max(containerRect.height, located.rows * 48);

    const svg = doc.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('id', OVERLAY_ID);
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('aria-hidden', 'true');
    Object.assign(svg.style, {
      position: 'absolute',
      inset: '0',
      width: '100%',
      height: '100%',
      pointerEvents: 'none',
      zIndex: '2147483640',
      overflow: 'visible',
    });

    if (board.kind === 'sumbreak' && plan.solution.kind === 'sumbreak') {
      located.container.appendChild(svg);
      const syncSumbreak = this.mountSumbreakReactiveStepper(
        doc,
        svg,
        located,
        containerRect,
        width,
        height,
        board,
        plan.solution.moves,
      );
      this.attachLiveTrackers(located.container, doc, svg, syncSumbreak);
      return;
    }

    const bindings: ReactiveCellBinding[] = [];

    for (const step of plan.steps) {
      this.renderStep(
        doc,
        svg,
        located,
        containerRect,
        width,
        height,
        step,
        bindings,
      );
    }

    located.container.appendChild(svg);

    const syncVisibility = (): void => {
      for (const binding of bindings) {
        const done = binding.isCompleted();
        const prev = binding.element.dataset['completed'] === 'true';
        if (done !== prev) {
          binding.element.dataset['completed'] = done ? 'true' : 'false';
          binding.element.style.display = done ? 'none' : '';
        } else if (binding.element.dataset['completed'] === undefined) {
          binding.element.dataset['completed'] = done ? 'true' : 'false';
          if (done) {
            binding.element.style.display = 'none';
          }
        }
      }
    };

    syncVisibility();
    this.attachLiveTrackers(located.container, doc, svg, syncVisibility);
  }

  /**
   * Renders a clean, single-arrow-at-a-time step-by-step guide for Sumbreak.
   * Advances automatically after each merge, or re-solves live if the user
   * performs a different valid move manually.
   */
  private mountSumbreakReactiveStepper(
    doc: Document,
    svg: SVGSVGElement,
    located: LocatedDomGrid,
    containerRect: DOMRect,
    width: number,
    height: number,
    initialBoard: SumbreakBoard,
    initialMoves: ReadonlyArray<SumbreakMergeMove>,
  ): () => void {
    let expectedSnapshots = this.buildSumbreakSnapshots(initialBoard, initialMoves);
    let stepGroups = this.renderSumbreakArrowGroups(
      doc,
      svg,
      located,
      containerRect,
      width,
      height,
      initialMoves,
    );

    const solver = new SumbreakSolver();

    const sync = (): void => {
      const liveBoard = this.extractor.extractSumbreak(located);
      const occupiedCount = this.countSumbreakOccupied(liveBoard);
      if (occupiedCount <= 1) {
        for (const g of stepGroups) {
          g.dataset['completed'] = 'true';
          g.dataset['active'] = 'false';
          g.style.display = 'none';
        }
        svg.querySelector('[data-guide-step="sumbreak-deadend"]')?.remove();
        return;
      }

      const liveSig = this.encodeSumbreakBoard(liveBoard);
      const matchedIdx = expectedSnapshots.indexOf(liveSig);

      if (matchedIdx !== -1 && matchedIdx < stepGroups.length) {
        svg.querySelector('[data-guide-step="sumbreak-deadend"]')?.remove();
        for (let i = 0; i < stepGroups.length; i++) {
          const g = stepGroups[i]!;
          if (i < matchedIdx) {
            g.dataset['completed'] = 'true';
            g.dataset['active'] = 'false';
            g.style.display = 'none';
          } else if (i === matchedIdx) {
            g.dataset['completed'] = 'false';
            g.dataset['active'] = 'true';
            g.style.display = '';
          } else {
            g.dataset['completed'] = 'false';
            g.dataset['active'] = 'false';
            g.style.display = 'none';
          }
        }
        return;
      }

      // User made an alternative move -> dynamically re-solve from current board!
      try {
        const reSolved = solver.solve(liveBoard);
        svg.innerHTML = '';
        expectedSnapshots = this.buildSumbreakSnapshots(liveBoard, reSolved.moves);
        stepGroups = this.renderSumbreakArrowGroups(
          doc,
          svg,
          located,
          containerRect,
          width,
          height,
          reSolved.moves,
        );
        for (let i = 0; i < stepGroups.length; i++) {
          const g = stepGroups[i]!;
          g.dataset['completed'] = 'false';
          g.dataset['active'] = i === 0 ? 'true' : 'false';
          g.style.display = i === 0 ? '' : 'none';
        }
      } catch {
        // Current manual branch is a dead-end -> hide arrows and prompt Undo
        for (const g of stepGroups) {
          g.style.display = 'none';
        }
        if (!svg.querySelector('[data-guide-step="sumbreak-deadend"]')) {
          const warn = doc.createElementNS(SVG_NS, 'g');
          warn.setAttribute('data-guide-step', 'sumbreak-deadend');
          warn.setAttribute('opacity', '0.82');

          const pill = doc.createElementNS(SVG_NS, 'rect');
          pill.setAttribute('x', String(Math.max(8, width / 2 - 115)));
          pill.setAttribute('y', '8');
          pill.setAttribute('width', '230');
          pill.setAttribute('height', '28');
          pill.setAttribute('rx', '8');
          pill.setAttribute('fill', '#dc2626');

          const txt = doc.createElementNS(SVG_NS, 'text');
          txt.setAttribute('x', String(width / 2));
          txt.setAttribute('y', '22');
          txt.setAttribute('text-anchor', 'middle');
          txt.setAttribute('dominant-baseline', 'central');
          txt.setAttribute('fill', '#ffffff');
          txt.setAttribute('font-size', '11.5');
          txt.setAttribute('font-weight', '700');
          txt.textContent = 'Sem saída — clique em Desfazer';

          warn.append(pill, txt);
          svg.appendChild(warn);
        }
      }
    };

    sync();
    return sync;
  }

  private renderSumbreakArrowGroups(
    doc: Document,
    svg: SVGSVGElement,
    located: LocatedDomGrid,
    containerRect: DOMRect,
    width: number,
    height: number,
    moves: ReadonlyArray<SumbreakMergeMove>,
  ): SVGGElement[] {
    const groups: SVGGElement[] = [];
    const total = moves.length;

    for (let i = 0; i < total; i++) {
      const mv = moves[i]!;
      const pFrom = this.resolveCellCenter(located, containerRect, width, height, mv.from);
      const pTo = this.resolveCellCenter(located, containerRect, width, height, mv.to);

      const dx = pTo.x - pFrom.x;
      const dy = pTo.y - pFrom.y;
      const len = Math.max(1, Math.hypot(dx, dy));
      const ux = dx / len;
      const uy = dy / len;

      const startX = pFrom.x + ux * 6;
      const startY = pFrom.y + uy * 6;
      const tipX = pTo.x - ux * 8;
      const tipY = pTo.y - uy * 8;
      const headLen = 12;
      const headHalfW = 7;
      const baseX = tipX - ux * headLen;
      const baseY = tipY - uy * headLen;
      const leftX = baseX - uy * headHalfW;
      const leftY = baseY + ux * headHalfW;
      const rightX = baseX + uy * headHalfW;
      const rightY = baseY - ux * headHalfW;

      const g = doc.createElementNS(SVG_NS, 'g');
      g.setAttribute('data-guide-step', 'sumbreak');
      g.setAttribute('data-step-index', String(i + 1));
      g.setAttribute('data-from', `${mv.from.row},${mv.from.col}`);
      g.setAttribute('data-to', `${mv.to.row},${mv.to.col}`);
      g.setAttribute('opacity', GUIDE_STEP_OPACITY);
      if (i > 0) {
        g.style.display = 'none';
      }

      const casing = doc.createElementNS(SVG_NS, 'line');
      casing.setAttribute('x1', String(startX));
      casing.setAttribute('y1', String(startY));
      casing.setAttribute('x2', String(baseX));
      casing.setAttribute('y2', String(baseY));
      casing.setAttribute('stroke', '#ffffff');
      casing.setAttribute('stroke-width', '9');
      casing.setAttribute('stroke-linecap', 'round');

      const shaft = doc.createElementNS(SVG_NS, 'line');
      shaft.setAttribute('x1', String(startX));
      shaft.setAttribute('y1', String(startY));
      shaft.setAttribute('x2', String(baseX));
      shaft.setAttribute('y2', String(baseY));
      shaft.setAttribute('stroke', '#059669');
      shaft.setAttribute('stroke-width', '5');
      shaft.setAttribute('stroke-linecap', 'round');

      const arrowHead = doc.createElementNS(SVG_NS, 'polygon');
      arrowHead.setAttribute(
        'points',
        `${tipX},${tipY} ${leftX},${leftY} ${rightX},${rightY}`,
      );
      arrowHead.setAttribute('fill', '#059669');
      arrowHead.setAttribute('stroke', '#ffffff');
      arrowHead.setAttribute('stroke-width', '1.8');
      arrowHead.setAttribute('stroke-linejoin', 'round');

      // Step counter pill centered on the arrow midpoint
      const midX = (pFrom.x + pTo.x) / 2;
      const midY = (pFrom.y + pTo.y) / 2;
      const pill = doc.createElementNS(SVG_NS, 'rect');
      pill.setAttribute('x', String(midX - 20));
      pill.setAttribute('y', String(midY - 10));
      pill.setAttribute('width', '40');
      pill.setAttribute('height', '20');
      pill.setAttribute('rx', '6');
      pill.setAttribute('fill', '#064e3b');
      pill.setAttribute('stroke', '#ffffff');
      pill.setAttribute('stroke-width', '1.5');

      const badgeText = doc.createElementNS(SVG_NS, 'text');
      badgeText.setAttribute('x', String(midX));
      badgeText.setAttribute('y', String(midY + 0.5));
      badgeText.setAttribute('text-anchor', 'middle');
      badgeText.setAttribute('dominant-baseline', 'central');
      badgeText.setAttribute('fill', '#ffffff');
      badgeText.setAttribute('font-size', '10');
      badgeText.setAttribute('font-weight', '700');
      badgeText.textContent = `${i + 1}/${total}`;

      g.append(casing, shaft, arrowHead, pill, badgeText);
      svg.appendChild(g);
      groups.push(g);
    }

    return groups;
  }

  private buildSumbreakSnapshots(
    board: SumbreakBoard,
    moves: ReadonlyArray<SumbreakMergeMove>,
  ): string[] {
    const grid = board.grid.map((r) => r.map((v) => v ?? null));
    const mods = new Map(
      (board.modifiers ?? []).map((m) => [`${m.row},${m.col}`, `${m.op}${m.amount}`]),
    );

    const encode = (): string => {
      const cells = grid.flat().map((v) => (v === null ? '.' : String(v))).join(',');
      const modStr = Array.from(mods.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => `${k}:${v}`)
        .join(';');
      return `${cells}|${modStr}`;
    };

    const snaps = [encode()];
    for (const mv of moves) {
      grid[mv.from.row]![mv.from.col] = null;
      grid[mv.to.row]![mv.to.col] = mv.resultingValue;
      mods.delete(`${mv.to.row},${mv.to.col}`);
      snaps.push(encode());
    }
    return snaps;
  }

  private encodeSumbreakBoard(board: SumbreakBoard): string {
    const cells = board.grid
      .flat()
      .map((v) => (v === null || v === undefined ? '.' : String(v)))
      .join(',');
    const modStr = [...(board.modifiers ?? [])]
      .sort((a, b) => a.row - b.row || a.col - b.col)
      .map((m) => `${m.row},${m.col}:${m.op}${m.amount}`)
      .join(';');
    return `${cells}|${modStr}`;
  }

  private countSumbreakOccupied(board: SumbreakBoard): number {
    let count = board.modifiers?.length ?? 0;
    for (const row of board.grid) {
      for (const v of row) {
        if (v !== null && v !== undefined) count++;
      }
    }
    return count;
  }

  private attachLiveTrackers(
    container: HTMLElement,
    doc: Document,
    svg: SVGSVGElement,
    syncVisibility: () => void,
  ): void {
    const MutationObs =
      doc.defaultView?.MutationObserver ??
      (typeof MutationObserver !== 'undefined' ? MutationObserver : undefined);

    if (MutationObs) {
      const observeRoot = container.parentElement ?? container;
      this.mutationObserver = new MutationObs((mutations) => {
        const hasGameDomChange = mutations.some((m) => !svg.contains(m.target));
        if (hasGameDomChange) {
          syncVisibility();
        }
      });
      this.mutationObserver.observe(observeRoot, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
      });
    }

    const onUserInteraction = (): void => {
      syncVisibility();
      setTimeout(syncVisibility, 0);
    };

    const events = ['input', 'keyup', 'click', 'pointerup'] as const;
    for (const ev of events) {
      doc.addEventListener(ev, onUserInteraction, true);
    }

    this.removeEventListenersFn = () => {
      for (const ev of events) {
        doc.removeEventListener(ev, onUserInteraction, true);
      }
    };
  }

  private resolveCellCenter(
    located: LocatedDomGrid,
    containerRect: DOMRect,
    fallbackW: number,
    fallbackH: number,
    coord: CellCoord,
  ): { x: number; y: number; size: number } {
    const slot = located.slotCenters?.[coord.row]?.[coord.col];
    if (slot) {
      return {
        x: slot.relX,
        y: slot.relY,
        size: slot.size,
      };
    }

    const cell = located.cells[coord.row]?.[coord.col];
    if (cell && cell.isConnected) {
      const r = cell.getBoundingClientRect();
      if (r.width > 1 && r.height > 1) {
        return {
          x: r.left - containerRect.left + r.width / 2,
          y: r.top - containerRect.top + r.height / 2,
          size: Math.min(r.width, r.height),
        };
      }
    }
    const cellW = fallbackW / located.cols;
    const cellH = fallbackH / located.rows;
    return {
      x: (coord.col + 0.5) * cellW,
      y: (coord.row + 0.5) * cellH,
      size: Math.min(cellW, cellH),
    };
  }

  private resolvePatchBounds(
    located: LocatedDomGrid,
    containerRect: DOMRect,
    fallbackW: number,
    fallbackH: number,
    patch: PlacedPatch,
  ): { x: number; y: number; w: number; h: number } {
    const tlCell = located.cells[patch.top]?.[patch.left];
    const brCell = located.cells[patch.bottom]?.[patch.right];
    if (tlCell && brCell) {
      const r1 = tlCell.getBoundingClientRect();
      const r2 = brCell.getBoundingClientRect();
      if (r1.width > 1 && r1.height > 1 && r2.width > 1 && r2.height > 1) {
        const left = r1.left - containerRect.left;
        const top = r1.top - containerRect.top;
        const right = r2.right - containerRect.left;
        const bottom = r2.bottom - containerRect.top;
        return { x: left, y: top, w: right - left, h: bottom - top };
      }
    }
    const cellW = fallbackW / located.cols;
    const cellH = fallbackH / located.rows;
    return {
      x: patch.left * cellW,
      y: patch.top * cellH,
      w: (patch.right - patch.left + 1) * cellW,
      h: (patch.bottom - patch.top + 1) * cellH,
    };
  }

  private renderStep(
    doc: Document,
    svg: SVGSVGElement,
    located: LocatedDomGrid,
    containerRect: DOMRect,
    width: number,
    height: number,
    step: SolutionStep,
    bindings: ReactiveCellBinding[],
  ): void {
    switch (step.type) {
      case 'PLACE_QUEEN': {
        const { x, y, size } = this.resolveCellCenter(
          located,
          containerRect,
          width,
          height,
          step.target,
        );
        const radius = Math.max(11, size * 0.28);
        const g = doc.createElementNS(SVG_NS, 'g');
        g.setAttribute('data-guide-step', 'queen');
        g.setAttribute('data-row', String(step.target.row));
        g.setAttribute('data-col', String(step.target.col));
        g.setAttribute('opacity', GUIDE_STEP_OPACITY);

        const halo = doc.createElementNS(SVG_NS, 'circle');
        halo.setAttribute('cx', String(x));
        halo.setAttribute('cy', String(y));
        halo.setAttribute('r', String(radius));
        halo.setAttribute('fill', '#10b981');
        halo.setAttribute('stroke', '#ffffff');
        halo.setAttribute('stroke-width', '2');

        const label = doc.createElementNS(SVG_NS, 'text');
        label.setAttribute('x', String(x));
        label.setAttribute('y', String(y + 1));
        label.setAttribute('text-anchor', 'middle');
        label.setAttribute('dominant-baseline', 'central');
        label.setAttribute('fill', '#ffffff');
        label.setAttribute('font-size', String(Math.round(radius * 1.1)));
        label.setAttribute('font-weight', '700');
        label.textContent = '♛';

        g.append(halo, label);
        svg.appendChild(g);

        const cell = located.cells[step.target.row]?.[step.target.col];
        if (cell) {
          bindings.push({
            element: g,
            isCompleted: () => this.extractor.cellHasQueen(cell),
          });
        }
        return;
      }

      case 'PLACE_TANGO_SYMBOL': {
        const { x, y, size } = this.resolveCellCenter(
          located,
          containerRect,
          width,
          height,
          step.target,
        );
        const radius = Math.max(10, size * 0.26);
        const isSun = step.symbol === 'SUN';

        const g = doc.createElementNS(SVG_NS, 'g');
        g.setAttribute('data-guide-step', 'tango');
        g.setAttribute('data-symbol', step.symbol);
        g.setAttribute('data-row', String(step.target.row));
        g.setAttribute('data-col', String(step.target.col));
        g.setAttribute('opacity', GUIDE_STEP_OPACITY);

        const badge = doc.createElementNS(SVG_NS, 'circle');
        badge.setAttribute('cx', String(x));
        badge.setAttribute('cy', String(y));
        badge.setAttribute('r', String(radius));
        badge.setAttribute('fill', isSun ? '#f59e0b' : '#4f46e5');
        badge.setAttribute('stroke', '#ffffff');
        badge.setAttribute('stroke-width', '2');

        const label = doc.createElementNS(SVG_NS, 'text');
        label.setAttribute('x', String(x));
        label.setAttribute('y', String(y + 1));
        label.setAttribute('text-anchor', 'middle');
        label.setAttribute('dominant-baseline', 'central');
        label.setAttribute('fill', '#ffffff');
        label.setAttribute('font-size', String(Math.round(radius * 1.05)));
        label.setAttribute('font-weight', '700');
        label.textContent = isSun ? '☀' : '☾';

        g.append(badge, label);
        svg.appendChild(g);

        const cell = located.cells[step.target.row]?.[step.target.col];
        if (cell) {
          bindings.push({
            element: g,
            isCompleted: () => this.extractor.detectTangoSymbol(cell) === step.symbol,
          });
        }
        return;
      }

      case 'SWIPE_ZIP_PATH': {
        const pts = step.path.map((coord) =>
          this.resolveCellCenter(located, containerRect, width, height, coord),
        );
        const pointsAttr = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

        const g = doc.createElementNS(SVG_NS, 'g');
        g.setAttribute('data-guide-step', 'zip-path');
        g.setAttribute('opacity', GUIDE_STEP_OPACITY);

        const outerLine = doc.createElementNS(SVG_NS, 'polyline');
        outerLine.setAttribute('points', pointsAttr);
        outerLine.setAttribute('fill', 'none');
        outerLine.setAttribute('stroke', '#ffffff');
        outerLine.setAttribute('stroke-width', '8');
        outerLine.setAttribute('stroke-linecap', 'round');
        outerLine.setAttribute('stroke-linejoin', 'round');

        const innerLine = doc.createElementNS(SVG_NS, 'polyline');
        innerLine.setAttribute('points', pointsAttr);
        innerLine.setAttribute('fill', 'none');
        innerLine.setAttribute('stroke', '#10b981');
        innerLine.setAttribute('stroke-width', '4.5');
        innerLine.setAttribute('stroke-linecap', 'round');
        innerLine.setAttribute('stroke-linejoin', 'round');

        g.append(outerLine, innerLine);

        for (let i = 0; i < pts.length; i++) {
          const p = pts[i]!;
          const coord = step.path[i]!;
          const dotGroup = doc.createElementNS(SVG_NS, 'g');
          dotGroup.setAttribute('data-guide-step', 'zip-node');
          dotGroup.setAttribute('data-row', String(coord.row));
          dotGroup.setAttribute('data-col', String(coord.col));

          const dot = doc.createElementNS(SVG_NS, 'circle');
          dot.setAttribute('cx', String(p.x));
          dot.setAttribute('cy', String(p.y));
          dot.setAttribute('r', '7.5');
          dot.setAttribute('fill', '#065f46');
          dot.setAttribute('stroke', '#ffffff');
          dot.setAttribute('stroke-width', '1.5');

          const num = doc.createElementNS(SVG_NS, 'text');
          num.setAttribute('x', String(p.x));
          num.setAttribute('y', String(p.y + 0.5));
          num.setAttribute('text-anchor', 'middle');
          num.setAttribute('dominant-baseline', 'central');
          num.setAttribute('fill', '#ffffff');
          num.setAttribute('font-size', '8.5');
          num.setAttribute('font-weight', '700');
          num.textContent = String(i + 1);

          dotGroup.append(dot, num);
          g.appendChild(dotGroup);

          const cell = located.cells[coord.row]?.[coord.col];
          if (cell) {
            bindings.push({
              element: dotGroup,
              isCompleted: () => this.extractor.isZipCellVisited(cell),
            });
          }
        }

        svg.appendChild(g);
        return;
      }

      case 'PLACE_SUDOKU_DIGIT': {
        const { x, y, size } = this.resolveCellCenter(
          located,
          containerRect,
          width,
          height,
          step.target,
        );
        const g = doc.createElementNS(SVG_NS, 'g');
        g.setAttribute('data-guide-step', 'mini-sudoku');
        g.setAttribute('data-digit', String(step.digit));
        g.setAttribute('data-row', String(step.target.row));
        g.setAttribute('data-col', String(step.target.col));
        g.setAttribute('opacity', GUIDE_STEP_OPACITY);

        const rectSize = Math.max(16, size * 0.46);
        const bg = doc.createElementNS(SVG_NS, 'rect');
        bg.setAttribute('x', String(x - rectSize / 2));
        bg.setAttribute('y', String(y - rectSize / 2));
        bg.setAttribute('width', String(rectSize));
        bg.setAttribute('height', String(rectSize));
        bg.setAttribute('rx', '6');
        bg.setAttribute('fill', '#0284c7');
        bg.setAttribute('stroke', '#ffffff');
        bg.setAttribute('stroke-width', '1.75');

        const txt = doc.createElementNS(SVG_NS, 'text');
        txt.setAttribute('x', String(x));
        txt.setAttribute('y', String(y + 1));
        txt.setAttribute('text-anchor', 'middle');
        txt.setAttribute('dominant-baseline', 'central');
        txt.setAttribute('fill', '#ffffff');
        txt.setAttribute('font-size', String(Math.round(rectSize * 0.64)));
        txt.setAttribute('font-weight', '700');
        txt.textContent = String(step.digit);

        g.append(bg, txt);
        svg.appendChild(g);

        const cell = located.cells[step.target.row]?.[step.target.col];
        if (cell) {
          bindings.push({
            element: g,
            isCompleted: () =>
              this.extractor.detectSudokuDigit(cell, located.cols) === step.digit,
          });
        }
        return;
      }

      case 'DRAW_PATCH_RECT': {
        const bounds = this.resolvePatchBounds(
          located,
          containerRect,
          width,
          height,
          step.patch,
        );
        const inset = 4;
        const rx = Math.max(2, bounds.x + inset);
        const ry = Math.max(2, bounds.y + inset);
        const rw = Math.max(8, bounds.w - inset * 2);
        const rh = Math.max(8, bounds.h - inset * 2);
        const color =
          step.clue.colorHint ??
          PATCH_PALETTE[step.patch.clueId % PATCH_PALETTE.length]!;

        const g = doc.createElementNS(SVG_NS, 'g');
        g.setAttribute('data-guide-step', 'patches');
        g.setAttribute('data-clue-id', String(step.patch.clueId));
        g.setAttribute('opacity', GUIDE_STEP_OPACITY);

        const box = doc.createElementNS(SVG_NS, 'rect');
        box.setAttribute('x', String(rx));
        box.setAttribute('y', String(ry));
        box.setAttribute('width', String(rw));
        box.setAttribute('height', String(rh));
        box.setAttribute('rx', '8');
        box.setAttribute('fill', color);
        box.setAttribute('fill-opacity', '0.18');
        box.setAttribute('stroke', color);
        box.setAttribute('stroke-width', '3.5');

        const patchRows = step.patch.bottom - step.patch.top + 1;
        const patchCols = step.patch.right - step.patch.left + 1;
        const dimTag = doc.createElementNS(SVG_NS, 'rect');
        dimTag.setAttribute('x', String(rx + 4));
        dimTag.setAttribute('y', String(ry + 4));
        dimTag.setAttribute('width', '28');
        dimTag.setAttribute('height', '15');
        dimTag.setAttribute('rx', '4');
        dimTag.setAttribute('fill', color);

        const dimText = doc.createElementNS(SVG_NS, 'text');
        dimText.setAttribute('x', String(rx + 18));
        dimText.setAttribute('y', String(ry + 11.5));
        dimText.setAttribute('text-anchor', 'middle');
        dimText.setAttribute('dominant-baseline', 'central');
        dimText.setAttribute('fill', '#ffffff');
        dimText.setAttribute('font-size', '9');
        dimText.setAttribute('font-weight', '700');
        dimText.textContent = `${patchRows}×${patchCols}`;

        g.append(box, dimTag, dimText);
        svg.appendChild(g);

        bindings.push({
          element: g,
          isCompleted: () => this.extractor.isPatchRectCompleted(located, step.patch),
        });
        return;
      }

      case 'MERGE_SUMBREAK_PAIR':
        // Handled cleanly via mountSumbreakReactiveStepper above
        return;
    }
  }
}
