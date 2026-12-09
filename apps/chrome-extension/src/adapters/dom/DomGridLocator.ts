import type { PuzzleType } from '../../domain/types.js';

export interface LocatedDomGrid {
  readonly puzzleType: PuzzleType;
  readonly container: HTMLElement;
  readonly rows: number;
  readonly cols: number;
  /** Row-major [row][col] matrix of cell HTMLElements */
  readonly cells: ReadonlyArray<ReadonlyArray<HTMLElement>>;
}

interface CandidateSelectorSpec {
  readonly puzzleType: PuzzleType;
  readonly containerSelectors: ReadonlyArray<string>;
  readonly cellSelectors: ReadonlyArray<string>;
}

const PUZZLE_SPECS: ReadonlyArray<CandidateSelectorSpec> = [
  {
    puzzleType: 'queens',
    containerSelectors: [
      '[data-puzzle="queens"]',
      '.queens-grid',
      '.queens-board',
      '[data-testid*="queens-grid" i]',
      '[aria-label*="queens" i]',
    ],
    cellSelectors: [
      '[data-cell]',
      '.queens-cell-with-border',
      '.queens-cell',
      '[data-cell-idx]',
      '[role="gridcell"]',
    ],
  },
  {
    puzzleType: 'tango',
    containerSelectors: [
      '[data-puzzle="tango"]',
      '.lotka-grid',
      '.lotka-board',
      '.tango-grid',
      '[data-testid*="lotka-grid" i]',
      '[data-testid*="tango-grid" i]',
    ],
    cellSelectors: [
      '[data-cell]',
      '.lotka-cell',
      '.tango-cell',
      '[data-cell-idx]',
      '[role="gridcell"]',
    ],
  },
  {
    puzzleType: 'zip',
    containerSelectors: [
      '[data-puzzle="zip"]',
      '.trail-grid',
      '.trail-board',
      '.zip-grid',
      '[data-testid*="trail-grid" i]',
      '[data-testid*="zip-grid" i]',
    ],
    cellSelectors: [
      '[data-cell]',
      '.trail-cell',
      '.zip-cell',
      '[data-cell-idx]',
      '[role="gridcell"]',
    ],
  },
  {
    puzzleType: 'mini-sudoku',
    containerSelectors: [
      '[data-puzzle="mini-sudoku"]',
      '.mini-sudoku-grid',
      '.sudoku-grid',
      '.sudoku-board',
      '[data-testid*="sudoku-grid" i]',
    ],
    cellSelectors: [
      '[data-cell]',
      '.mini-sudoku-cell',
      '.sudoku-cell',
      '[data-cell-idx]',
      '[role="gridcell"]',
    ],
  },
];

/**
 * Locates the active puzzle DOM container and organizes its cell elements into
 * a validated [row][col] matrix without relying on fragile hashed CSS classes.
 */
export class DomGridLocator {
  public locate(rootDoc: Document = document): LocatedDomGrid | null {
    // 1. Check current document directly
    const direct = this.locateInDocument(rootDoc);
    if (direct) return direct;

    // 2. Check accessible same-origin child iframes (common on LinkedIn game wrapper pages)
    const iframes = Array.from(rootDoc.querySelectorAll('iframe'));
    for (const frame of iframes) {
      try {
        const childDoc = frame.contentDocument;
        if (childDoc) {
          const found = this.locateInDocument(childDoc);
          if (found) return found;
        }
      } catch {
        // Cross-origin iframe; handled by that frame's own content-script instance
      }
    }

    return null;
  }

  private locateInDocument(doc: Document): LocatedDomGrid | null {
    const urlHint = this.detectTypeFromUrl(doc.location?.href ?? '');

    // Prioritize URL-hinted game spec first if present
    const orderedSpecs = urlHint
      ? [
          ...PUZZLE_SPECS.filter((s) => s.puzzleType === urlHint),
          ...PUZZLE_SPECS.filter((s) => s.puzzleType !== urlHint),
        ]
      : PUZZLE_SPECS;

    for (const spec of orderedSpecs) {
      for (const cSel of spec.containerSelectors) {
        const container = doc.querySelector<HTMLElement>(cSel);
        if (!container) continue;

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

    // Fallback when URL clearly identifies the game and a generic [role="grid"] exists
    if (urlHint) {
      const genericContainer = doc.querySelector<HTMLElement>('[role="grid"], [data-grid]');
      if (genericContainer) {
        const rawCells = this.queryCells(genericContainer, [
          '[data-cell]',
          '[data-cell-idx]',
          '[role="gridcell"]',
        ]);
        if (rawCells.length >= 4) {
          const organized = this.organizeCellsMatrix(genericContainer, rawCells);
          if (organized) {
            return {
              puzzleType: urlHint,
              container: genericContainer,
              rows: organized.rows,
              cols: organized.cols,
              cells: organized.cells,
            };
          }
        }
      }
    }

    return null;
  }

  private detectTypeFromUrl(href: string): PuzzleType | null {
    const lower = href.toLowerCase();
    if (lower.includes('/queens')) return 'queens';
    if (lower.includes('/tango')) return 'tango';
    if (lower.includes('/zip')) return 'zip';
    if (lower.includes('/mini-sudoku') || lower.includes('/sudoku')) return 'mini-sudoku';
    return null;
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
    return [];
  }

  private organizeCellsMatrix(
    container: HTMLElement,
    rawCells: HTMLElement[],
  ): { rows: number; cols: number; cells: HTMLElement[][] } | null {
    // Strategy 1: Explicit data-row and data-col attributes
    if (rawCells.every((el) => el.dataset['row'] !== undefined && el.dataset['col'] !== undefined)) {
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

    // Strategy 2: Determine dimensions from container data/CSS or square root
    const inferredDims = this.inferDimensions(container, rawCells);
    if (!inferredDims) return null;
    const { rows, cols } = inferredDims;
    if (rows * cols !== rawCells.length) return null;

    // Sort by data-cell-idx if present on every cell
    let ordered = [...rawCells];
    if (ordered.every((el) => el.dataset['cellIdx'] !== undefined)) {
      ordered.sort(
        (a, b) =>
          Number.parseInt(a.dataset['cellIdx']!, 10) -
          Number.parseInt(b.dataset['cellIdx']!, 10),
      );
    } else {
      // Check if live layout rects are available (non-zero width/height)
      const firstRect = ordered[0]?.getBoundingClientRect();
      if (firstRect && firstRect.width > 1 && firstRect.height > 1) {
        const tolerance = Math.max(4, firstRect.height * 0.25);
        ordered.sort((a, b) => {
          const ra = a.getBoundingClientRect();
          const rb = b.getBoundingClientRect();
          if (Math.abs(ra.top - rb.top) > tolerance) {
            return ra.top - rb.top;
          }
          return ra.left - rb.left;
        });
      }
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

    // Check inline/computed CSS variables (--rows / --cols) or grid-template-columns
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
