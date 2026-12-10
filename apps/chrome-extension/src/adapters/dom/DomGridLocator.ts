import type { PuzzleType } from '../../domain/types.js';

export interface GridSlotCenter {
  /** Center X relative to container's left edge */
  readonly relX: number;
  /** Center Y relative to container's top edge */
  readonly relY: number;
  readonly size: number;
}

export interface LocatedDomGrid {
  readonly puzzleType: PuzzleType;
  readonly container: HTMLElement;
  readonly rows: number;
  readonly cols: number;
  /** Row-major [row][col] matrix of cell HTMLElements (may contain placeholder elements for empty Sumbreak slots) */
  readonly cells: ReadonlyArray<ReadonlyArray<HTMLElement>>;
  /** Optional precomputed [row][col] geometric slot centers relative to `container` */
  readonly slotCenters?: ReadonlyArray<ReadonlyArray<GridSlotCenter>>;
}

interface CandidateSelectorSpec {
  readonly puzzleType: PuzzleType;
  readonly containerSelectors: ReadonlyArray<string>;
  readonly cellSelectors: ReadonlyArray<string>;
}

const UNIVERSAL_CELL_SELECTORS: ReadonlyArray<string> = [
  '[data-cell]',
  '[data-cell-idx]',
  '[data-row][data-col]',
  '.queens-cell-with-border',
  '.queens-cell',
  '[class*="queens-cell" i]',
  '.lotka-cell',
  '[class*="lotka-cell" i]',
  '.tango-cell',
  '[class*="tango-cell" i]',
  '.trail-cell',
  '[class*="trail-cell" i]',
  '.zip-cell',
  '[class*="zip-cell" i]',
  '.mini-sudoku-cell',
  '.sudoku-cell',
  '[class*="sudoku-cell" i]',
  '[class*="sumbreak-cell" i]',
  '[class*="sumbreak-tile" i]',
  '[class*="patches-cell" i]',
  '[role="gridcell"]',
];

const PUZZLE_SPECS: ReadonlyArray<CandidateSelectorSpec> = [
  {
    puzzleType: 'queens',
    containerSelectors: [
      '[data-puzzle="queens"]',
      '#queens-grid',
      '.queens-grid',
      '.queens-board',
      '[id*="queens-grid" i]',
      '[id*="queens-board" i]',
      '[class*="queens-grid" i]',
      '[class*="queens-board" i]',
      '[data-testid*="queens" i]',
      '[aria-label*="queens" i]',
    ],
    cellSelectors: [
      '[data-cell]',
      '.queens-cell-with-border',
      '.queens-cell',
      '[class*="queens-cell" i]',
      '[data-cell-idx]',
      '[role="gridcell"]',
    ],
  },
  {
    puzzleType: 'tango',
    containerSelectors: [
      '[data-puzzle="tango"]',
      '#lotka-grid',
      '.lotka-grid',
      '.lotka-board',
      '#tango-grid',
      '.tango-grid',
      '[id*="lotka-grid" i]',
      '[id*="lotka-board" i]',
      '[class*="lotka-grid" i]',
      '[class*="lotka-board" i]',
      '[class*="tango-grid" i]',
      '[data-testid*="lotka" i]',
      '[data-testid*="tango" i]',
      '[aria-label*="tango" i]',
    ],
    cellSelectors: [
      '[data-cell]',
      '.lotka-cell',
      '[class*="lotka-cell" i]',
      '.tango-cell',
      '[class*="tango-cell" i]',
      '[data-cell-idx]',
      '[role="gridcell"]',
    ],
  },
  {
    puzzleType: 'zip',
    containerSelectors: [
      '[data-puzzle="zip"]',
      '#trail-grid',
      '.trail-grid',
      '.trail-board',
      '#zip-grid',
      '.zip-grid',
      '[id*="trail-grid" i]',
      '[id*="trail-board" i]',
      '[class*="trail-grid" i]',
      '[class*="trail-board" i]',
      '[class*="zip-grid" i]',
      '[data-testid*="trail" i]',
      '[data-testid*="zip" i]',
      '[aria-label*="zip" i]',
    ],
    cellSelectors: [
      '[data-cell]',
      '.trail-cell',
      '[class*="trail-cell" i]',
      '.zip-cell',
      '[class*="zip-cell" i]',
      '[data-cell-idx]',
      '[role="gridcell"]',
    ],
  },
  {
    puzzleType: 'mini-sudoku',
    containerSelectors: [
      '[data-puzzle="mini-sudoku"]',
      '#sudoku-grid',
      '#mini-sudoku-grid',
      '.mini-sudoku-grid',
      '.sudoku-grid',
      '.sudoku-board',
      '[id*="sudoku-grid" i]',
      '[class*="sudoku-grid" i]',
      '[class*="sudoku-board" i]',
      '[data-testid*="sudoku" i]',
    ],
    cellSelectors: [
      '[data-cell]',
      '.mini-sudoku-cell',
      '.sudoku-cell',
      '[class*="sudoku-cell" i]',
      '[data-cell-idx]',
      '[role="gridcell"]',
    ],
  },
  {
    puzzleType: 'sumbreak',
    containerSelectors: [
      '[data-puzzle="sumbreak"]',
      '#sumbreak-grid',
      '.sumbreak-grid',
      '.sumbreak-board',
      '[id*="sumbreak" i]',
      '[class*="sumbreak-grid" i]',
      '[class*="sumbreak-board" i]',
      '[data-testid*="sumbreak" i]',
      '[aria-label*="sumbreak" i]',
    ],
    cellSelectors: [
      '[data-cell]',
      '.sumbreak-cell',
      '[class*="sumbreak-cell" i]',
      '[class*="sumbreak-tile" i]',
      '[data-cell-idx]',
      '[role="gridcell"]',
    ],
  },
  {
    puzzleType: 'patches',
    containerSelectors: [
      '[data-puzzle="patches"]',
      '#patches-grid',
      '.patches-grid',
      '.patches-board',
      '[id*="patches-grid" i]',
      '[class*="patches-grid" i]',
      '[class*="patches-board" i]',
      '[data-testid*="patches" i]',
      '[aria-label*="patches" i]',
    ],
    cellSelectors: [
      '[data-cell]',
      '.patches-cell',
      '[class*="patches-cell" i]',
      '[data-cell-idx]',
      '[role="gridcell"]',
    ],
  },
];

/** Minimum cell count for generic (non-selector) discovery tiers; Sumbreak boards can be 3x3. */
const MIN_GENERIC_CELLS = 9;

/**
 * Queries elements across both light DOM and open Shadow DOM roots.
 */
export function querySelectorAllDeep<T extends Element = HTMLElement>(
  root: Document | ShadowRoot | Element,
  selector: string,
): T[] {
  const results: T[] = [];
  const seen = new Set<Element>();

  const visit = (node: Document | ShadowRoot | Element): void => {
    let matched: NodeListOf<T>;
    try {
      matched = node.querySelectorAll<T>(selector);
    } catch {
      return;
    }
    for (const el of Array.from(matched)) {
      if (!seen.has(el)) {
        seen.add(el);
        results.push(el);
      }
    }

    const allElements = node.querySelectorAll('*');
    for (const el of Array.from(allElements)) {
      if (el.shadowRoot) {
        visit(el.shadowRoot);
      }
    }
  };

  visit(root);
  return results;
}

/**
 * Locates the active puzzle DOM container across light DOM, Shadow DOM, and
 * same-origin iframes using a 4-tier strategy:
 *   1. Explicit game container IDs/classes/testids
 *   2. Direct `[data-cell-idx]` / `[role="gridcell"]` clustering via Lowest Common Ancestor
 *   3. Generic `[role="grid"]` / CSS Grid containers
 *   4. Pure geometric N×N equal-sized cell matrix discovery (immune to CSS obfuscation)
 */
export class DomGridLocator {
  public locate(rootDoc: Document = document, topUrlFallback = ''): LocatedDomGrid | null {
    const direct = this.locateInDocument(rootDoc, topUrlFallback);
    if (direct) return direct;

    const iframes = querySelectorAllDeep<HTMLIFrameElement>(rootDoc, 'iframe');
    const parentHref = rootDoc.location?.href ?? topUrlFallback;
    for (const frame of iframes) {
      try {
        const childDoc = frame.contentDocument;
        if (childDoc) {
          const found = this.locateInDocument(childDoc, parentHref);
          if (found) return found;
        }
      } catch {
        // Cross-origin iframe; handled by that frame's own injected content-script
      }
    }

    return null;
  }

  private locateInDocument(doc: Document, parentUrlHint = ''): LocatedDomGrid | null {
    const contextHint = this.detectTypeFromContext(doc, parentUrlHint);

    // Tier 0: Dedicated Sumbreak variable-diameter circle / dual-layer detector when on Sumbreak
    if (contextHint === 'sumbreak') {
      const sb = this.locateSumbreakByNumberedTiles(doc);
      if (sb) return sb;
    }

    // Tier 1: Specific game container selectors (prioritizing URL/context hint)
    const orderedSpecs = contextHint
      ? [
          ...PUZZLE_SPECS.filter((s) => s.puzzleType === contextHint),
          ...PUZZLE_SPECS.filter((s) => s.puzzleType !== contextHint),
        ]
      : PUZZLE_SPECS;

    for (const spec of orderedSpecs) {
      for (const cSel of spec.containerSelectors) {
        const containers = querySelectorAllDeep<HTMLElement>(doc, cSel);
        for (const container of containers) {
          const rawCells = this.queryCells(container, spec.cellSelectors);
          if (rawCells.length >= 4) {
            const organized = this.organizeCellsMatrix(container, rawCells);
            if (organized) {
              return {
                puzzleType: spec.puzzleType,
                container,
                rows: organized.rows,
                cols: organized.cols,
                cells: organized.cells,
              };
            }
          }
        }
      }
    }

    // Tier 2: Direct cell attribute discovery (`[data-cell-idx]`, `[data-row][data-col]`, `[role="gridcell"]`)
    for (const cellSel of UNIVERSAL_CELL_SELECTORS) {
      const allMatchingCells = querySelectorAllDeep<HTMLElement>(doc, cellSel);
      if (allMatchingCells.length >= MIN_GENERIC_CELLS) {
        const grouped = this.groupCellsByBoardContainer(allMatchingCells);
        for (const [container, cells] of grouped) {
          const organized = this.organizeCellsMatrix(container, cells);
          if (!organized) continue;
          const puzzleType = this.classifyPuzzleType(
            doc,
            container,
            organized.rows,
            organized.cols,
            organized.cells,
            contextHint,
          );
          if (puzzleType) {
            return {
              puzzleType,
              container,
              rows: organized.rows,
              cols: organized.cols,
              cells: organized.cells,
            };
          }
        }
      }
    }

    // Tier 3: Generic [role="grid"] / CSS display:grid with direct square children
    const geometric = this.locateByCssGridOrGeometry(doc, contextHint);
    if (geometric) return geometric;

    // Tier 4: Fallback variable-diameter numbered tile clustering (e.g. Sumbreak in generic frame)
    const sbFallback = this.locateSumbreakByNumberedTiles(doc);
    if (sbFallback) return sbFallback;

    return null;
  }

  /**
   * Locates a Sumbreak board by clustering visible numbered/modifier tiles by their
   * geometric (cx, cy) centers — supporting variable circle diameters (1 < 2 < 4 < 8),
   * dual-layer 2048-style floating tiles, and mid-game sparse boards with empty gaps.
   */
  private locateSumbreakByNumberedTiles(doc: Document): LocatedDomGrid | null {
    const win = doc.defaultView;
    const allEls = querySelectorAllDeep<HTMLElement>(doc, '*');

    // 1. Collect candidate tile elements carrying pure integer or +N/xN modifier tokens
    const tokenEls: HTMLElement[] = [];
    for (const el of allEls) {
      if (el.id === 'gridmaster-solution-overlay' || el.closest('#gridmaster-solution-overlay')) {
        continue;
      }
      const tag = el.tagName.toLowerCase();
      if (tag === 'script' || tag === 'style' || tag === 'button' && /desfazer|dica|undo|hint/i.test(el.textContent ?? '')) {
        continue;
      }
      if (!this.isVisiblyRendered(el, win)) continue;

      const token = this.readDirectSumbreakToken(el);
      if (!token) continue;

      tokenEls.push(el);
    }

    if (tokenEls.length < 2) return null;

    // Keep outermost tile element when an inner <span> sits inside a circular tile <div>
    const tileEls = this.deduplicateNestedTileElements(tokenEls, win);
    if (tileEls.length < 2) return null;

    // Case A: Headless / zero-rect DOM (e.g. JSDOM tests) -> use explicit container/data attributes
    const sampleRect = tileEls[0]!.getBoundingClientRect();
    if (sampleRect.width <= 1 || sampleRect.height <= 1) {
      return null; // Handled by Tier 1 / Tier 2 selector strategies
    }

    // Filter to board-tile sized elements (14px .. 180px, roughly circular/square aspect)
    const geometricTiles = tileEls.filter((el) => {
      const r = el.getBoundingClientRect();
      if (r.width < 14 || r.height < 14 || r.width > 180 || r.height > 180) return false;
      const aspect = r.width / r.height;
      return aspect >= 0.7 && aspect <= 1.42;
    });

    if (geometricTiles.length < 2) return null;

    // Group by lowest common board container that holds the majority of geometric tiles
    const container = this.findLowestCommonAncestor(geometricTiles);
    if (!container) return null;

    const boardTiles = geometricTiles.filter((el) => container.contains(el));
    if (boardTiles.length < 2) return null;

    // Cluster tile centers (cx, cy) into distinct rows and columns (immune to circle diameter differences!)
    const medianSize = this.computeMedianSize(boardTiles);
    const tol = Math.max(12, medianSize * 0.42);

    const rawCenters = boardTiles.map((el) => {
      const r = el.getBoundingClientRect();
      return {
        el,
        cx: r.left + r.width / 2,
        cy: r.top + r.height / 2,
        size: Math.max(r.width, r.height),
      };
    });

    const rowAxis = this.buildRegularAxis(rawCenters.map((c) => c.cy), tol);
    const colAxis = this.buildRegularAxis(rawCenters.map((c) => c.cx), tol);

    const rows = rowAxis.length;
    const cols = colAxis.length;
    if (rows < 1 || cols < 1 || rows * cols < 2 || rows * cols > 64) return null;
    if (rows === 1 && cols === 1) return null;

    const containerRect = container.getBoundingClientRect();
    const placeholder = doc.createElement('div');
    placeholder.dataset['empty'] = 'true';

    const cells: HTMLElement[][] = Array.from({ length: rows }, () =>
      Array<HTMLElement>(cols).fill(placeholder),
    );
    const slotCenters: GridSlotCenter[][] = [];

    for (let r = 0; r < rows; r++) {
      const centerRow: GridSlotCenter[] = [];
      for (let c = 0; c < cols; c++) {
        centerRow.push({
          relX: colAxis[c]! - containerRect.left,
          relY: rowAxis[r]! - containerRect.top,
          size: medianSize,
        });
      }
      slotCenters.push(centerRow);
    }

    for (const item of rawCenters) {
      const ri = this.nearestAxisIndex(rowAxis, item.cy, tol * 1.15);
      const ci = this.nearestAxisIndex(colAxis, item.cx, tol * 1.15);
      if (ri !== -1 && ci !== -1) {
        cells[ri]![ci] = item.el;
      }
    }

    return {
      puzzleType: 'sumbreak',
      container,
      rows,
      cols,
      cells,
      slotCenters,
    };
  }

  private readDirectSumbreakToken(el: HTMLElement): string | null {
    const dv =
      el.dataset['value'] ??
      el.dataset['val'] ??
      el.dataset['number'] ??
      el.dataset['tileValue'] ??
      el.dataset['modifier'];
    if (dv && /^(?:\+\d+|[×x*]\d+|[1-9]\d*)$/i.test(dv.trim())) {
      return dv.trim();
    }

    // Only accept elements with <= 2 child elements whose direct/leaf text is a clean token
    if (el.childElementCount <= 2) {
      const txt = (el.textContent ?? '').trim().replace(/\s+/g, '');
      if (/^(?:\+\d+|[×x*]\d+|[1-9]\d*)$/i.test(txt)) {
        return txt;
      }
    }
    return null;
  }

  private deduplicateNestedTileElements(
    elements: HTMLElement[],
    win: Window | null,
  ): HTMLElement[] {
    const set = new Set(elements);
    // Prefer circular/tile wrapper parent over inner text <span> if parent only wraps that single token
    const promoted = elements.map((el) => {
      let cur = el;
      for (let d = 0; d < 2; d++) {
        const p = cur.parentElement;
        if (!p) break;
        const pTxt = (p.textContent ?? '').trim().replace(/\s+/g, '');
        const cTxt = (cur.textContent ?? '').trim().replace(/\s+/g, '');
        if (pTxt === cTxt && p.childElementCount <= 2 && this.isVisiblyRendered(p, win)) {
          const pr = p.getBoundingClientRect();
          if (pr.width >= 14 && pr.width <= 180 && pr.height >= 14 && pr.height <= 180) {
            cur = p;
            continue;
          }
        }
        break;
      }
      return cur;
    });

    const unique = Array.from(new Set(promoted));
    return unique.filter(
      (el) => !unique.some((other) => other !== el && other.contains(el) && set.has(other)),
    );
  }

  private findLowestCommonAncestor(els: HTMLElement[]): HTMLElement | null {
    if (els.length === 0) return null;
    let cur: HTMLElement | null = els[0]!.parentElement;
    while (cur) {
      if (els.every((e) => cur!.contains(e))) {
        return cur;
      }
      cur = cur.parentElement;
    }
    return null;
  }

  private computeMedianSize(els: HTMLElement[]): number {
    const sizes = els
      .map((e) => {
        const r = e.getBoundingClientRect();
        return (r.width + r.height) / 2;
      })
      .sort((a, b) => a - b);
    return sizes[Math.floor(sizes.length / 2)] ?? 56;
  }

  /**
   * Clusters 1D coordinates and interpolates any missing intermediate grid tracks
   * when an entire row or column is temporarily empty mid-game.
   */
  private buildRegularAxis(coords: number[], tol: number): number[] {
    const clusters: number[][] = [];
    const sorted = [...coords].sort((a, b) => a - b);
    for (const v of sorted) {
      const last = clusters[clusters.length - 1];
      if (!last) {
        clusters.push([v]);
      } else {
        const mean = last.reduce((a, b) => a + b, 0) / last.length;
        if (Math.abs(v - mean) <= tol) {
          last.push(v);
        } else {
          clusters.push([v]);
        }
      }
    }

    const centers = clusters.map((c) => c.reduce((a, b) => a + b, 0) / c.length);
    if (centers.length < 2) return centers;

    // Estimate fundamental grid pitch (minimum adjacent center-to-center distance)
    let minStep = Infinity;
    for (let i = 1; i < centers.length; i++) {
      const diff = centers[i]! - centers[i - 1]!;
      if (diff < minStep) minStep = diff;
    }

    if (!Number.isFinite(minStep) || minStep <= tol) return centers;

    const fullAxis: number[] = [centers[0]!];
    for (let i = 1; i < centers.length; i++) {
      const prev = centers[i - 1]!;
      const curr = centers[i]!;
      const ratio = Math.round((curr - prev) / minStep);
      if (ratio >= 2 && ratio <= 4 && Math.abs(curr - prev - ratio * minStep) <= tol * 0.8) {
        for (let s = 1; s < ratio; s++) {
          fullAxis.push(prev + s * ((curr - prev) / ratio));
        }
      }
      fullAxis.push(curr);
    }
    return fullAxis;
  }

  private nearestAxisIndex(axis: number[], coord: number, maxDist: number): number {
    let bestIdx = -1;
    let bestDist = maxDist;
    for (let i = 0; i < axis.length; i++) {
      const d = Math.abs(axis[i]! - coord);
      if (d <= bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  private isVisiblyRendered(el: HTMLElement, win: Window | null): boolean {
    if (el.hidden) return false;
    if (el.style?.display === 'none' || el.style?.visibility === 'hidden' || el.style?.opacity === '0') {
      return false;
    }
    if (win) {
      const st = win.getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden') return false;
      const op = Number.parseFloat(st.opacity);
      if (!Number.isNaN(op) && op <= 0.05) return false;
    }
    return true;
  }

  private groupCellsByBoardContainer(
    cells: HTMLElement[],
  ): Array<[HTMLElement, HTMLElement[]]> {
    // Group cells sharing a parent or grandparent (handles row-wrapped grids & flat CSS grids)
    const byParent = new Map<HTMLElement, HTMLElement[]>();
    for (const cell of cells) {
      const p = cell.parentElement;
      if (!p) continue;
      const list = byParent.get(p) ?? [];
      list.push(cell);
      byParent.set(p, list);
    }

    // If cells are flat inside one grid container (e.g. 36 cells in 1 parent)
    const groups: Array<[HTMLElement, HTMLElement[]]> = [];
    for (const [parent, list] of byParent.entries()) {
      if (list.length >= MIN_GENERIC_CELLS) {
        groups.push([parent, list]);
      }
    }
    if (groups.length > 0) {
      return groups.sort((a, b) => b[1].length - a[1].length);
    }

    // Otherwise cells are wrapped in row divs -> group by grandparent!
    const byGrandParent = new Map<HTMLElement, HTMLElement[]>();
    for (const cell of cells) {
      const gp = cell.parentElement?.parentElement;
      if (!gp) continue;
      const list = byGrandParent.get(gp) ?? [];
      list.push(cell);
      byGrandParent.set(gp, list);
    }
    for (const [gp, list] of byGrandParent.entries()) {
      if (list.length >= MIN_GENERIC_CELLS) {
        groups.push([gp, list]);
      }
    }
    return groups.sort((a, b) => b[1].length - a[1].length);
  }

  private locateByCssGridOrGeometry(
    doc: Document,
    contextHint: PuzzleType | null,
  ): LocatedDomGrid | null {
    const win = doc.defaultView;
    if (!win) return null;

    const candidates = querySelectorAllDeep<HTMLElement>(
      doc,
      '[role="grid"], [data-grid], div, section',
    );

    for (const container of candidates) {
      const rect = container.getBoundingClientRect();
      // Must be a visible board-sized box (at least 160x160px, roughly square aspect ratio)
      if (rect.width < 160 || rect.height < 160) continue;
      const aspect = rect.width / rect.height;
      if (aspect < 0.72 || aspect > 1.38) continue;

      // Check direct children or 2-level row->cell children with uniform square bounding boxes
      const directChildren = Array.from(container.children).filter(
        (el): el is HTMLElement => el instanceof win.HTMLElement || (el as HTMLElement).tagName !== undefined,
      );

      const cellSetsToTry: HTMLElement[][] = [directChildren];
      if (directChildren.length >= 4 && directChildren.length <= 14) {
        const grandChildren = directChildren.flatMap((rowEl) =>
          Array.from(rowEl.children) as HTMLElement[],
        );
        cellSetsToTry.push(grandChildren);
      }

      for (const candidateSet of cellSetsToTry) {
        // Keep only visible square-ish leaf-like cell elements
        const squareCells = candidateSet.filter((el) => {
          if (el.id === 'gridmaster-solution-overlay' || el.tagName.toLowerCase() === 'svg') {
            return false;
          }
          const r = el.getBoundingClientRect();
          if (r.width < 20 || r.height < 20) return false;
          const cellAspect = r.width / r.height;
          return cellAspect >= 0.75 && cellAspect <= 1.33;
        });

        if (squareCells.length < MIN_GENERIC_CELLS || squareCells.length > 144) continue;

        // Verify all cells in squareCells have nearly identical width & height
        const refRect = squareCells[0]!.getBoundingClientRect();
        const uniform = squareCells.every((el) => {
          const r = el.getBoundingClientRect();
          return (
            Math.abs(r.width - refRect.width) <= 6 &&
            Math.abs(r.height - refRect.height) <= 6
          );
        });
        if (!uniform) continue;

        const organized = this.organizeCellsMatrix(container, squareCells);
        if (!organized) continue;

        const puzzleType = this.classifyPuzzleType(
          doc,
          container,
          organized.rows,
          organized.cols,
          organized.cells,
          contextHint,
        );
        if (puzzleType) {
          return {
            puzzleType,
            container,
            rows: organized.rows,
            cols: organized.cols,
            cells: organized.cells,
          };
        }
      }
    }

    return null;
  }

  private detectTypeFromContext(doc: Document, parentUrlHint = ''): PuzzleType | null {
    const sources = [
      doc.location?.href ?? '',
      parentUrlHint,
      doc.referrer ?? '',
      doc.title ?? '',
    ].join(' ');
    return this.detectTypeFromText(sources);
  }

  private detectTypeFromText(text: string): PuzzleType | null {
    const lower = text.toLowerCase();
    // Note: LinkedIn's internal game codenames are 'lotka' (Tango) and 'trail' (Zip)
    if (/\b(queens|rainhas)\b/.test(lower) || lower.includes('/queens')) return 'queens';
    if (/\b(tango|lotka)\b/.test(lower) || lower.includes('/tango') || lower.includes('/lotka')) {
      return 'tango';
    }
    if (/\b(zip|trail)\b/.test(lower) || lower.includes('/zip') || lower.includes('/trail')) {
      return 'zip';
    }
    if (lower.includes('mini-sudoku') || lower.includes('sudoku')) return 'mini-sudoku';
    if (/\bsumbreak\b/.test(lower) || lower.includes('/sumbreak')) return 'sumbreak';
    if (/\bpatches\b/.test(lower) || lower.includes('/patches')) return 'patches';
    return null;
  }

  private classifyPuzzleType(
    doc: Document,
    container: HTMLElement,
    rows: number,
    cols: number,
    cells: HTMLElement[][],
    contextHint: PuzzleType | null,
  ): PuzzleType | null {
    // 1. Check container & ancestor attributes/classes/IDs
    let cur: HTMLElement | null = container;
    for (let depth = 0; depth < 5 && cur; depth++) {
      const sig = [
        cur.id,
        typeof cur.className === 'string' ? cur.className : '',
        cur.dataset['puzzle'] ?? '',
        cur.dataset['testid'] ?? '',
        cur.getAttribute('aria-label') ?? '',
      ].join(' ');
      const byAttr = this.detectTypeFromText(sig);
      if (byAttr) return byAttr;
      cur = cur.parentElement;
    }

    // 2. Trust URL/title context hint if dimensions are valid for that game
    if (contextHint) {
      if (contextHint === 'tango' && (rows !== cols || rows % 2 !== 0)) {
        // Invalid dimensions for Tango; keep inspecting DOM fingerprint
      } else if (
        (contextHint === 'queens' || contextHint === 'mini-sudoku') &&
        rows !== cols
      ) {
        // Must be square
      } else {
        return contextHint;
      }
    }

    // 3. DOM Content Fingerprinting (works even in about:blank iframes without URL hints)
    const flatCells = cells.flat();
    const win = doc.defaultView;
    const bodyText = (doc.body?.textContent ?? '').toLowerCase();

    if (
      bodyText.includes('complete cada forma') ||
      bodyText.includes('complete each shape') ||
      flatCells.some((c) => c.dataset['shape'] !== undefined)
    ) {
      return 'patches';
    }

    const numbersFound: number[] = [];
    for (const cell of flatCells) {
      const t = (cell.textContent ?? '').trim();
      if (/^\d+$/.test(t)) {
        numbersFound.push(Number.parseInt(t, 10));
      }
    }

    // Queens fingerprint: square grid with NO numeric cells and 4+ distinct cell background colors
    if (rows === cols && numbersFound.length === 0) {
      const bgColors = new Set<string>();
      let hasColorClass = false;
      for (const cell of flatCells) {
        if (Array.from(cell.classList).some((c) => /cell-color-\d+|region-\d+/i.test(c))) {
          hasColorClass = true;
          break;
        }
        if (win) {
          const bg = this.readEffectiveBackgroundColor(cell, win);
          if (bg) bgColors.add(bg);
        }
      }
      if (hasColorClass || bgColors.size >= Math.min(4, rows)) {
        return 'queens';
      }
    }

    // Tango fingerprint: even square grid with Sun/Moon aria/SVG or '=' / '×' connectors
    if (rows === cols && rows % 2 === 0 && numbersFound.length === 0) {
      const containerHtml = container.innerHTML.toLowerCase();
      if (
        containerHtml.includes('lotka') ||
        /\b(sun|moon|sol|lua)\b/.test(containerHtml) ||
        container.querySelector('[data-connector], [class*="edge" i], [class*="connector" i]')
      ) {
        return 'tango';
      }
    }

    if (numbersFound.length >= 2) {
      const uniqueNums = new Set(numbersFound);
      // In Zip, checkpoints 1..K are strictly unique (1 appears once, 2 appears once...)
      if (
        uniqueNums.size === numbersFound.length &&
        uniqueNums.has(1) &&
        uniqueNums.has(2)
      ) {
        return 'zip';
      }

      // Sumbreak fingerprint: orthogonally adjacent cells holding identical numbers (illegal in Sudoku!)
      let hasAdjacentEqualNumbers = false;
      for (let r = 0; r < rows && !hasAdjacentEqualNumbers; r++) {
        for (let c = 0; c < cols; c++) {
          const v = (cells[r]![c]!.textContent ?? '').trim();
          if (!/^\d+$/.test(v)) continue;
          const right = c + 1 < cols ? (cells[r]![c + 1]!.textContent ?? '').trim() : '';
          const down = r + 1 < rows ? (cells[r + 1]![c]!.textContent ?? '').trim() : '';
          if (v === right || v === down) {
            hasAdjacentEqualNumbers = true;
            break;
          }
        }
      }
      if (hasAdjacentEqualNumbers) {
        return 'sumbreak';
      }

      if (rows === 6 && cols === 6 && numbersFound.every((n) => n >= 1 && n <= 6)) {
        return 'mini-sudoku';
      }
    }

    return null;
  }

  private readEffectiveBackgroundColor(el: HTMLElement, win: Window): string | null {
    const check = (target: HTMLElement): string | null => {
      const bg = win.getComputedStyle(target).backgroundColor;
      if (
        bg &&
        bg !== 'transparent' &&
        bg !== 'rgba(0, 0, 0, 0)' &&
        bg !== 'rgb(255, 255, 255)' &&
        bg !== 'rgb(0, 0, 0)'
      ) {
        return bg;
      }
      return null;
    };

    const direct = check(el);
    if (direct) return direct;
    const firstChild = el.firstElementChild as HTMLElement | null;
    return firstChild ? check(firstChild) : null;
  }

  private queryCells(
    container: HTMLElement,
    selectors: ReadonlyArray<string>,
  ): HTMLElement[] {
    for (const sel of selectors) {
      const list = Array.from(container.querySelectorAll<HTMLElement>(sel));
      if (list.length >= 4) {
        return list;
      }
    }
    // Fallback: direct interactive/div children if count is a valid grid size >= 16
    const direct = Array.from(container.children).filter(
      (el): el is HTMLElement =>
        el.id !== 'gridmaster-solution-overlay' && el.tagName.toLowerCase() !== 'svg',
    );
    const sqrt = Math.round(Math.sqrt(direct.length));
    if (direct.length >= MIN_GENERIC_CELLS && sqrt * sqrt === direct.length) {
      return direct;
    }
    return [];
  }

  private organizeCellsMatrix(
    container: HTMLElement,
    rawCells: HTMLElement[],
  ): { rows: number; cols: number; cells: HTMLElement[][] } | null {
    // Strategy 1: Explicit data-row and data-col attributes
    if (
      rawCells.every(
        (el) => el.dataset['row'] !== undefined && el.dataset['col'] !== undefined,
      )
    ) {
      let maxR = -1;
      let maxC = -1;
      const byKey = new Map<string, HTMLElement>();
      for (const el of rawCells) {
        const r = Number.parseInt(el.dataset['row']!, 10);
        const c = Number.parseInt(el.dataset['col']!, 10);
        if (Number.isNaN(r) || Number.isNaN(c) || r < 0 || c < 0) return null;
        if (r > maxR) maxR = r;
        if (c > maxC) maxC = c;
        byKey.set(`${r},${c}`, el);
      }
      const rows = maxR + 1;
      const cols = maxC + 1;
      if (rows * cols !== byKey.size) return null;

      const matrix: HTMLElement[][] = [];
      for (let r = 0; r < rows; r++) {
        const rowArr: HTMLElement[] = [];
        for (let c = 0; c < cols; c++) {
          const cell = byKey.get(`${r},${c}`);
          if (!cell) return null;
          rowArr.push(cell);
        }
        matrix.push(rowArr);
      }
      return { rows, cols, cells: matrix };
    }

    // Strategy 2: Live Bounding-Box Row/Col Clustering (handles non-square & arbitrary DOM order)
    const firstRect = rawCells[0]?.getBoundingClientRect();
    if (firstRect && firstRect.width > 1 && firstRect.height > 1) {
      const tolY = Math.max(4, firstRect.height * 0.3);
      const tolX = Math.max(4, firstRect.width * 0.3);
      const rowCenters: number[] = [];
      const colCenters: number[] = [];

      for (const el of rawCells) {
        const r = el.getBoundingClientRect();
        const cy = r.top + r.height / 2;
        const cx = r.left + r.width / 2;
        if (!rowCenters.some((y) => Math.abs(y - cy) <= tolY)) rowCenters.push(cy);
        if (!colCenters.some((x) => Math.abs(x - cx) <= tolX)) colCenters.push(cx);
      }

      rowCenters.sort((a, b) => a - b);
      colCenters.sort((a, b) => a - b);

      const rows = rowCenters.length;
      const cols = colCenters.length;
      if (rows >= 2 && cols >= 2 && rows * cols === rawCells.length) {
        const matrix: Array<Array<HTMLElement | undefined>> = Array.from(
          { length: rows },
          () => Array<HTMLElement | undefined>(cols).fill(undefined),
        );
        let collision = false;
        for (const el of rawCells) {
          const r = el.getBoundingClientRect();
          const cy = r.top + r.height / 2;
          const cx = r.left + r.width / 2;
          const ri = rowCenters.findIndex((y) => Math.abs(y - cy) <= tolY);
          const ci = colCenters.findIndex((x) => Math.abs(x - cx) <= tolX);
          if (ri === -1 || ci === -1 || matrix[ri]![ci] !== undefined) {
            collision = true;
            break;
          }
          matrix[ri]![ci] = el;
        }
        if (!collision) {
          return { rows, cols, cells: matrix as HTMLElement[][] };
        }
      }
    }

    // Strategy 3: Headless / Zero-Rect DOM Index Ordering (data-cell-idx or DOM sequence)
    const inferredDims = this.inferDimensions(container, rawCells);
    if (!inferredDims) return null;
    const { rows, cols } = inferredDims;
    if (rows * cols !== rawCells.length) return null;

    const ordered = [...rawCells];
    if (ordered.every((el) => el.dataset['cellIdx'] !== undefined)) {
      ordered.sort(
        (a, b) =>
          Number.parseInt(a.dataset['cellIdx']!, 10) -
          Number.parseInt(b.dataset['cellIdx']!, 10),
      );
    }

    const matrix: HTMLElement[][] = [];
    for (let r = 0; r < rows; r++) {
      matrix.push(ordered.slice(r * cols, (r + 1) * cols));
    }
    return { rows, cols, cells: matrix };
  }

  private inferDimensions(
    container: HTMLElement,
    cells: HTMLElement[],
  ): { rows: number; cols: number } | null {
    const attrRows = Number.parseInt(container.dataset['rows'] ?? '', 10);
    const attrCols = Number.parseInt(container.dataset['cols'] ?? '', 10);
    if (attrRows > 0 && attrCols > 0 && attrRows * attrCols === cells.length) {
      return { rows: attrRows, cols: attrCols };
    }

    const win = container.ownerDocument.defaultView;
    if (win) {
      const style = win.getComputedStyle(container);
      const cssColsVar = Number.parseInt(style.getPropertyValue('--cols').trim(), 10);
      const cssRowsVar = Number.parseInt(style.getPropertyValue('--rows').trim(), 10);
      if (cssColsVar > 0 && cssRowsVar > 0 && cssColsVar * cssRowsVar === cells.length) {
        return { rows: cssRowsVar, cols: cssColsVar };
      }

      const templateCols = style.gridTemplateColumns;
      if (templateCols && templateCols !== 'none' && !templateCols.includes('repeat(')) {
        const colTracks = templateCols.trim().split(/\s+/).filter(Boolean).length;
        if (colTracks >= 2 && cells.length % colTracks === 0) {
          return { rows: cells.length / colTracks, cols: colTracks };
        }
      }
    }

    const sqrt = Math.round(Math.sqrt(cells.length));
    if (sqrt >= 2 && sqrt * sqrt === cells.length) {
      return { rows: sqrt, cols: sqrt };
    }

    return null;
  }
}
