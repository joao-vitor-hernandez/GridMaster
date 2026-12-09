import type { SolutionPresenterPort } from '../../application/ports/Ports.js';
import type {
  CellCoord,
  PuzzleBoard,
  SolutionPlan,
  SolutionStep,
} from '../../domain/types.js';
import { DomGridLocator, type LocatedDomGrid } from './DomGridLocator.js';

const OVERLAY_ID = 'gridmaster-solution-overlay';
const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Hexagonal Adapter: Renders a high-contrast, pointer-transparent SVG Visual Guide
 * directly aligned over the active puzzle grid (100% Chrome Web Store compliant).
 */
export class SvgOverlayPresenterAdapter implements SolutionPresenterPort {
  private readonly rootDoc: Document;
  private readonly locator: DomGridLocator;
  private resizeObserver: ResizeObserver | null = null;

  public constructor(rootDoc: Document = document, locator = new DomGridLocator()) {
    this.rootDoc = rootDoc;
    this.locator = locator;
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

  private removeOverlayInDoc(doc: Document): void {
    doc.getElementById(OVERLAY_ID)?.remove();
  }

  private mountOverlaySvg(located: LocatedDomGrid, plan: SolutionPlan): void {
    const doc = located.container.ownerDocument;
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

    for (const step of plan.steps) {
      this.renderStep(doc, svg, located, containerRect, width, height, step);
    }

    located.container.appendChild(svg);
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
        const radius = Math.max(12, size * 0.3);
        const g = doc.createElementNS(SVG_NS, 'g');
        g.setAttribute('data-guide-step', 'queen');
        g.setAttribute('data-row', String(step.target.row));
        g.setAttribute('data-col', String(step.target.col));

        const halo = doc.createElementNS(SVG_NS, 'circle');
        halo.setAttribute('cx', String(x));
        halo.setAttribute('cy', String(y));
        halo.setAttribute('r', String(radius));
        halo.setAttribute('fill', 'rgba(16, 185, 129, 0.92)');
        halo.setAttribute('stroke', '#ffffff');
        halo.setAttribute('stroke-width', '2.5');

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
        const radius = Math.max(11, size * 0.28);
        const isSun = step.symbol === 'SUN';

        const g = doc.createElementNS(SVG_NS, 'g');
        g.setAttribute('data-guide-step', 'tango');
        g.setAttribute('data-symbol', step.symbol);
        g.setAttribute('data-row', String(step.target.row));
        g.setAttribute('data-col', String(step.target.col));

        const badge = doc.createElementNS(SVG_NS, 'circle');
        badge.setAttribute('cx', String(x));
        badge.setAttribute('cy', String(y));
        badge.setAttribute('r', String(radius));
        badge.setAttribute(
          'fill',
          isSun ? 'rgba(245, 158, 11, 0.94)' : 'rgba(79, 70, 229, 0.94)',
        );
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
        return;
      }

      case 'SWIPE_ZIP_PATH': {
        const pts = step.path.map((coord) =>
          this.resolveCellCenter(located, containerRect, width, height, coord),
        );
        const pointsAttr = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

        const g = doc.createElementNS(SVG_NS, 'g');
        g.setAttribute('data-guide-step', 'zip-path');

        // High-contrast outer white casing + inner emerald vector trajectory
        const outerLine = doc.createElementNS(SVG_NS, 'polyline');
        outerLine.setAttribute('points', pointsAttr);
        outerLine.setAttribute('fill', 'none');
        outerLine.setAttribute('stroke', 'rgba(255, 255, 255, 0.92)');
        outerLine.setAttribute('stroke-width', '9');
        outerLine.setAttribute('stroke-linecap', 'round');
        outerLine.setAttribute('stroke-linejoin', 'round');

        const innerLine = doc.createElementNS(SVG_NS, 'polyline');
        innerLine.setAttribute('points', pointsAttr);
        innerLine.setAttribute('fill', 'none');
        innerLine.setAttribute('stroke', '#10b981');
        innerLine.setAttribute('stroke-width', '5');
        innerLine.setAttribute('stroke-linecap', 'round');
        innerLine.setAttribute('stroke-linejoin', 'round');

        g.append(outerLine, innerLine);

        // Numbered step bread-crumbs so user can follow direction unambiguously
        for (let i = 0; i < pts.length; i++) {
          const p = pts[i]!;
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

          g.append(dot, num);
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

        const rectSize = Math.max(18, size * 0.52);
        const bg = doc.createElementNS(SVG_NS, 'rect');
        bg.setAttribute('x', String(x - rectSize / 2));
        bg.setAttribute('y', String(y - rectSize / 2));
        bg.setAttribute('width', String(rectSize));
        bg.setAttribute('height', String(rectSize));
        bg.setAttribute('rx', '6');
        bg.setAttribute('fill', 'rgba(14, 165, 233, 0.92)');
        bg.setAttribute('stroke', '#ffffff');
        bg.setAttribute('stroke-width', '2');

        const txt = doc.createElementNS(SVG_NS, 'text');
        txt.setAttribute('x', String(x));
        txt.setAttribute('y', String(y + 1));
        txt.setAttribute('text-anchor', 'middle');
        txt.setAttribute('dominant-baseline', 'central');
        txt.setAttribute('fill', '#ffffff');
        txt.setAttribute('font-size', String(Math.round(rectSize * 0.62)));
        txt.setAttribute('font-weight', '700');
        txt.textContent = String(step.digit);

        g.append(bg, txt);
        svg.appendChild(g);
        return;
      }
    }
  }
}
