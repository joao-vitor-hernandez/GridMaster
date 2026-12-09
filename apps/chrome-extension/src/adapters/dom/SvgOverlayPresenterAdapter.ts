import type { SolutionPresenterPort } from '../../application/ports/Ports.js';
import type {
  CellCoord,
  PuzzleBoard,
  SolutionPlan,
  SolutionStep,
} from '../../domain/types.js';
import { DomBoardExtractorAdapter } from './DomBoardExtractorAdapter.js';
import { DomGridLocator, type LocatedDomGrid } from './DomGridLocator.js';

const OVERLAY_ID = 'gridmaster-solution-overlay';
const SVG_NS = 'http://www.w3.org/2000/svg';
/** ~50% translucent guide so the user can always see the underlying cell & input */
export const GUIDE_STEP_OPACITY = '0.5';

interface ReactiveCellBinding {
  readonly element: SVGGElement;
  readonly isCompleted: () => boolean;
}

/**
 * Hexagonal Adapter: Renders a ~50% translucent, pointer-transparent SVG Visual Guide
 * directly aligned over the active puzzle grid and reactively hides individual cell
 * guides the moment the user fills that cell with the expected solution value.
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

  public async presentGuide(_board: PuzzleBoard, plan: SolutionPlan): Promise<void> {
    const located = this.locator.locate(this.rootDoc);
    if (!located) return;

    await this.clearGuide();

    const renderFrame = (): void => {
      this.mountOverlaySvg(located, plan);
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
        this.mountOverlaySvg(located, plan);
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

  private mountOverlaySvg(located: LocatedDomGrid, plan: SolutionPlan): void {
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

    // Sync initial completion state immediately and attach live DOM watchers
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
      this.mutationObserver = new MutationObs((mutations) => {
        // Ignore mutations originating inside our own SVG overlay to avoid self-triggering
        const hasGameDomChange = mutations.some((m) => !svg.contains(m.target));
        if (hasGameDomChange) {
          syncVisibility();
        }
      });
      this.mutationObserver.observe(container, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
      });
    }

    const onUserInteraction = (): void => {
      // Run both synchronously and on the next macrotask after framework state flushes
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
    const cell = located.cells[coord.row]?.[coord.col];
    if (cell) {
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
    }
  }
}
