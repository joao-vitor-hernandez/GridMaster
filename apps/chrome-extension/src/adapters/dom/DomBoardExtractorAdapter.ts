import type { BoardExtractorPort } from '../../application/ports/Ports.js';
import { InvalidBoardError } from '../../domain/errors.js';
import type {
  CellCoord,
  MiniSudokuBoard,
  PatchClue,
  PatchesBoard,
  PatchShapeType,
  PlacedPatch,
  PuzzleBoard,
  QueensBoard,
  SumbreakBoard,
  SumbreakModifier,
  SumbreakModifierOp,
  TangoBoard,
  TangoConnector,
  TangoConnectorType,
  TangoSymbol,
  ZipBoard,
  ZipCheckpoint,
  ZipWall,
} from '../../domain/types.js';
import {
  DomGridLocator,
  type LocatedDomGrid,
  querySelectorAllDeep,
} from './DomGridLocator.js';

export type DetectedSumbreakCell =
  | { readonly kind: 'NUMBER'; readonly value: number }
  | { readonly kind: 'MODIFIER'; readonly op: SumbreakModifierOp; readonly amount: number }
  | null;

/**
 * Hexagonal Adapter: Extracts canonical Domain Boards from the live browser DOM.
 */
export class DomBoardExtractorAdapter implements BoardExtractorPort {
  private readonly locator: DomGridLocator;
  private readonly rootDoc: Document;

  public constructor(rootDoc: Document = document, locator = new DomGridLocator()) {
    this.rootDoc = rootDoc;
    this.locator = locator;
  }

  public locateGrid(): LocatedDomGrid | null {
    return this.locator.locate(this.rootDoc);
  }

  public async extractActiveBoard(): Promise<PuzzleBoard> {
    const grid = this.locateGrid();
    if (!grid) {
      throw new InvalidBoardError(
        'Nenhum tabuleiro ativo (Queens, Tango, Zip, Mini Sudoku, Sumbreak ou Patches) foi encontrado na página.',
      );
    }
    return this.extractFromLocatedGrid(grid);
  }

  public extractFromLocatedGrid(located: LocatedDomGrid): PuzzleBoard {
    switch (located.puzzleType) {
      case 'queens':
        return this.extractQueens(located);
      case 'tango':
        return this.extractTango(located);
      case 'zip':
        return this.extractZip(located);
      case 'mini-sudoku':
        return this.extractMiniSudoku(located);
      case 'sumbreak':
        return this.extractSumbreak(located);
      case 'patches':
        return this.extractPatches(located);
    }
  }

  // ==========================================================================
  // 1. QUEENS EXTRACTION
  // ==========================================================================

  private extractQueens(located: LocatedDomGrid): QueensBoard {
    if (located.rows !== located.cols) {
      throw new InvalidBoardError(
        `Tabuleiro Queens deve ser quadrado, encontrado ${located.rows}x${located.cols}.`,
      );
    }

    const n = located.rows;
    const win = located.container.ownerDocument.defaultView;

    // Evaluate multiple region-token strategies across all N*N cells and pick the one
    // that cleanly partitions the board into exact N regions!
    const strategies: Array<(cell: HTMLElement) => string | null> = [
      (cell) => this.readQueensDataOrClassToken(cell),
      (cell) => this.readQueensAriaColorToken(cell),
      (cell) => this.readQueensComputedBgToken(cell, win),
    ];

    let chosenMatrix: string[][] | null = null;
    for (const strat of strategies) {
      const tokens: string[][] = [];
      const unique = new Set<string>();
      let allPresent = true;

      for (let r = 0; r < n && allPresent; r++) {
        const rowTokens: string[] = [];
        for (let c = 0; c < n; c++) {
          const tok = strat(located.cells[r]![c]!);
          if (!tok) {
            allPresent = false;
            break;
          }
          rowTokens.push(tok);
          unique.add(tok);
        }
        tokens.push(rowTokens);
      }

      if (allPresent && unique.size === n) {
        chosenMatrix = tokens;
        break;
      }
      if (allPresent && !chosenMatrix) {
        chosenMatrix = tokens;
      }
    }

    // Combined per-cell fallback if no single strategy was uniform
    const regionIdByToken = new Map<string, number>();
    const regions: number[][] = [];
    const fixedQueens: CellCoord[] = [];
    const blockedCells: CellCoord[] = [];

    for (let r = 0; r < n; r++) {
      const regionRow: number[] = [];
      for (let c = 0; c < n; c++) {
        const cell = located.cells[r]![c]!;
        const token =
          chosenMatrix?.[r]?.[c] ??
          this.readQueensDataOrClassToken(cell) ??
          this.readQueensAriaColorToken(cell) ??
          this.readQueensComputedBgToken(cell, win);

        if (!token) {
          throw new InvalidBoardError(
            'Não foi possível identificar a cor/região de uma célula do Queens.',
          );
        }

        let regId = regionIdByToken.get(token);
        if (regId === undefined) {
          regId = regionIdByToken.size;
          regionIdByToken.set(token, regId);
        }
        regionRow.push(regId);

        if (this.isCellLocked(cell)) {
          if (this.cellHasQueen(cell)) {
            fixedQueens.push({ row: r, col: c });
          } else if (this.cellHasCrossMark(cell)) {
            blockedCells.push({ row: r, col: c });
          }
        }
      }
      regions.push(regionRow);
    }

    return {
      kind: 'queens',
      size: n,
      regions,
      ...(fixedQueens.length > 0 ? { fixedQueens } : {}),
      ...(blockedCells.length > 0 ? { blockedCells } : {}),
    };
  }

  private readQueensDataOrClassToken(cell: HTMLElement): string | null {
    if (cell.dataset['region'] !== undefined) {
      return `data:${cell.dataset['region']}`;
    }
    if (cell.dataset['color'] !== undefined) {
      return `color:${cell.dataset['color']}`;
    }

    const elements = [cell, ...Array.from(cell.querySelectorAll<HTMLElement>('*'))];
    for (const el of elements) {
      for (const cls of Array.from(el.classList)) {
        if (/^(?:cell-color|region|color-region|queens-color)-[\w-]+$/i.test(cls)) {
          return `cls:${cls.toLowerCase()}`;
        }
      }
    }
    return null;
  }

  private readQueensAriaColorToken(cell: HTMLElement): string | null {
    const aria = cell.getAttribute('aria-label');
    if (!aria) return null;
    // Matches EN ("Empty cell of color Lavender, row 1...") and PT ("Célula vazia da cor Lavanda, linha 1...")
    const match = /(?:of\s+color|da\s+cor|\bcolor|\bcor)\s*[:#-]?\s*([^,.;()]+)/i.exec(aria);
    if (match?.[1]) {
      return `aria:${match[1].trim().toLowerCase()}`;
    }
    return null;
  }

  private readQueensComputedBgToken(cell: HTMLElement, win: Window | null): string | null {
    const candidates = [cell, ...Array.from(cell.querySelectorAll<HTMLElement>('div, span'))];
    for (const el of candidates) {
      const inlineBg = el.style.backgroundColor;
      if (inlineBg && inlineBg !== 'transparent' && inlineBg !== 'rgba(0, 0, 0, 0)') {
        return `bg:${inlineBg.replace(/\s+/g, '').toLowerCase()}`;
      }
      if (win) {
        const bg = win.getComputedStyle(el).backgroundColor;
        if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') {
          return `bg:${bg.replace(/\s+/g, '').toLowerCase()}`;
        }
      }
    }

    // Check SVG rect fill inside cell if board uses SVG backgrounds
    const svgRect = cell.querySelector('svg rect[fill], svg path[fill]');
    const fill = svgRect?.getAttribute('fill');
    if (fill && fill !== 'none' && fill !== 'transparent') {
      return `fill:${fill.trim().toLowerCase()}`;
    }

    return null;
  }

  public cellHasQueen(cell: HTMLElement): boolean {
    if (cell.dataset['state']?.toUpperCase() === 'QUEEN') return true;
    const aria = (cell.getAttribute('aria-label') ?? '').toLowerCase();
    if (aria.includes('queen') || aria.includes('rainha') || aria.includes('coroa')) {
      return true;
    }
    if (
      cell.querySelector(
        '[data-queen], .queens-icon-queen, [class*="queen-icon" i], [aria-label*="queen" i], [aria-label*="rainha" i], [data-test-icon*="queen" i]',
      )
    ) {
      return true;
    }
    return false;
  }

  private cellHasCrossMark(cell: HTMLElement): boolean {
    const st = cell.dataset['state']?.toUpperCase();
    if (st === 'BLOCKED' || st === 'CROSS') return true;
    const aria = (cell.getAttribute('aria-label') ?? '').toLowerCase();
    if (aria.includes('cross') || aria.includes('marked x') || /\bmarcada com x\b/.test(aria)) {
      return true;
    }
    return Boolean(
      cell.querySelector('[data-cross], .queens-icon-cross, [data-test-icon*="cross" i]'),
    );
  }

  // ==========================================================================
  // 2. TANGO EXTRACTION
  // ==========================================================================

  private extractTango(located: LocatedDomGrid): TangoBoard {
    if (located.rows !== located.cols || located.rows % 2 !== 0) {
      throw new InvalidBoardError(
        `Tabuleiro Tango deve ser quadrado par, encontrado ${located.rows}x${located.cols}.`,
      );
    }

    const n = located.rows;
    const anyExplicitLock = located.cells.some((row) =>
      row.some((cell) => this.isCellLocked(cell)),
    );

    const grid: (TangoSymbol | null)[][] = [];
    for (let r = 0; r < n; r++) {
      const rowArr: (TangoSymbol | null)[] = [];
      for (let c = 0; c < n; c++) {
        const cell = located.cells[r]![c]!;
        if (anyExplicitLock && !this.isCellLocked(cell)) {
          rowArr.push(null);
        } else {
          rowArr.push(this.detectTangoSymbol(cell));
        }
      }
      grid.push(rowArr);
    }

    const connectors = this.extractTangoConnectors(located);
    return {
      kind: 'tango',
      size: n,
      grid,
      connectors,
    };
  }

  public detectTangoSymbol(cell: HTMLElement): TangoSymbol | null {
    const ds = cell.dataset['symbol']?.toUpperCase();
    if (ds === 'SUN') return 'SUN';
    if (ds === 'MOON') return 'MOON';

    const aria = [
      cell.getAttribute('aria-label') ?? '',
      ...Array.from(cell.querySelectorAll('[aria-label], title')).map(
        (el) => el.getAttribute('aria-label') ?? el.textContent ?? '',
      ),
    ]
      .join(' ')
      .toLowerCase();

    if (/\b(sun|sol)\b/.test(aria)) return 'SUN';
    if (/\b(moon|lua)\b/.test(aria)) return 'MOON';

    if (
      cell.querySelector(
        '[data-symbol="SUN" i], .lotka-cell-content--sun, [class*="--sun" i], [class*="tango-sun" i], [class*="lotka-sun" i], svg[data-test-icon*="sun" i], img[alt*="sun" i], img[alt*="sol" i]',
      )
    ) {
      return 'SUN';
    }
    if (
      cell.querySelector(
        '[data-symbol="MOON" i], .lotka-cell-content--moon, [class*="--moon" i], [class*="tango-moon" i], [class*="lotka-moon" i], svg[data-test-icon*="moon" i], img[alt*="moon" i], img[alt*="lua" i]',
      )
    ) {
      return 'MOON';
    }

    // Unlabeled SVG shape fallback: Sun uses a <circle> primary shape, Moon uses a crescent <path> without <circle>
    const svg = cell.querySelector('svg');
    if (svg) {
      const hasCircle = Boolean(svg.querySelector('circle'));
      const hasPath = Boolean(svg.querySelector('path'));
      if (hasCircle && !hasPath) return 'SUN';
    }

    return null;
  }

  private extractTangoConnectors(located: LocatedDomGrid): TangoConnector[] {
    const n = located.rows;
    const seen = new Map<string, TangoConnector>();
    const cellSet = new Set<Element>(located.cells.flat());

    const addConnector = (
      r1: number,
      c1: number,
      r2: number,
      c2: number,
      type: TangoConnectorType,
    ): void => {
      if (r1 < 0 || r1 >= n || c1 < 0 || c1 >= n) return;
      if (r2 < 0 || r2 >= n || c2 < 0 || c2 >= n) return;
      if (Math.abs(r1 - r2) + Math.abs(c1 - c2) !== 1) return;

      const forward = r1 < r2 || (r1 === r2 && c1 < c2);
      const nr1 = forward ? r1 : r2;
      const nc1 = forward ? c1 : c2;
      const nr2 = forward ? r2 : r1;
      const nc2 = forward ? c2 : c1;
      seen.set(`${nr1},${nc1}-${nr2},${nc2}`, {
        r1: nr1,
        c1: nc1,
        r2: nr2,
        c2: nc2,
        type,
      });
    };

    // 1. Explicit [data-connector] elements with r1/c1/r2/c2
    for (const el of Array.from(
      located.container.querySelectorAll<HTMLElement>('[data-connector]'),
    )) {
      const type = this.parseConnectorType(el.dataset['connector'] ?? el.textContent ?? '');
      if (!type) continue;
      const r1 = Number.parseInt(el.dataset['r1'] ?? '', 10);
      const c1 = Number.parseInt(el.dataset['c1'] ?? '', 10);
      const r2 = Number.parseInt(el.dataset['r2'] ?? '', 10);
      const c2 = Number.parseInt(el.dataset['c2'] ?? '', 10);
      if (![r1, c1, r2, c2].some(Number.isNaN)) {
        addConnector(r1, c1, r2, c2, type);
      }
    }

    // 2. Cell-scoped directional edge connectors (.lotka-cell-edge--right / --bottom)
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const cell = located.cells[r]![c]!;
        const edgeEls = Array.from(
          cell.querySelectorAll<HTMLElement>(
            '[data-edge], .lotka-cell-edge, [class*="cell-edge" i], [class*="tango-edge" i], [class*="connector" i]',
          ),
        );

        for (const edge of edgeEls) {
          const dir = this.detectEdgeDirection(edge);
          const type = this.detectConnectorElementType(edge);
          if (!dir || !type) continue;

          if (dir === 'right') addConnector(r, c, r, c + 1, type);
          else if (dir === 'bottom') addConnector(r, c, r + 1, c, type);
          else if (dir === 'left') addConnector(r, c, r, c - 1, type);
          else if (dir === 'top') addConnector(r, c, r - 1, c, type);
        }
      }
    }

    // 3. Geometric midpoint matching for sibling/overlay connector badges positioned between cells
    const firstRect = located.cells[0]?.[0]?.getBoundingClientRect();
    if (firstRect && firstRect.width > 1 && firstRect.height > 1) {
      const searchRoot = located.container.parentElement ?? located.container;
      const maxDist = Math.max(firstRect.width, firstRect.height) * 0.42;

      // Precompute all adjacent cell pair midpoints
      const midpoints: Array<{
        r1: number;
        c1: number;
        r2: number;
        c2: number;
        mx: number;
        my: number;
      }> = [];

      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          const ra = located.cells[r]![c]!.getBoundingClientRect();
          const ax = ra.left + ra.width / 2;
          const ay = ra.top + ra.height / 2;
          if (c + 1 < n) {
            const rb = located.cells[r]![c + 1]!.getBoundingClientRect();
            midpoints.push({
              r1: r,
              c1: c,
              r2: r,
              c2: c + 1,
              mx: (ax + rb.left + rb.width / 2) / 2,
              my: (ay + rb.top + rb.height / 2) / 2,
            });
          }
          if (r + 1 < n) {
            const rb = located.cells[r + 1]![c]!.getBoundingClientRect();
            midpoints.push({
              r1: r,
              c1: c,
              r2: r + 1,
              c2: c,
              mx: (ax + rb.left + rb.width / 2) / 2,
              my: (ay + rb.top + rb.height / 2) / 2,
            });
          }
        }
      }

      const candidates = Array.from(searchRoot.querySelectorAll<HTMLElement>('*'));
      for (const el of candidates) {
        if (cellSet.has(el) || el.id === 'gridmaster-solution-overlay') continue;
        // Skip wrapper nodes that contain puzzle cells
        if (Array.from(cellSet).some((cell) => el.contains(cell))) continue;

        const type = this.detectConnectorElementType(el);
        if (!type) continue;

        const rect = el.getBoundingClientRect();
        if (rect.width < 2 || rect.height < 2 || rect.width > firstRect.width * 0.9) continue;
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;

        let best: (typeof midpoints)[number] | null = null;
        let bestDist = maxDist;
        for (const mp of midpoints) {
          const d = Math.hypot(cx - mp.mx, cy - mp.my);
          if (d < bestDist) {
            bestDist = d;
            best = mp;
          }
        }
        if (best) {
          addConnector(best.r1, best.c1, best.r2, best.c2, type);
        }
      }
    }

    return Array.from(seen.values());
  }

  private detectEdgeDirection(
    el: HTMLElement,
  ): 'top' | 'right' | 'bottom' | 'left' | null {
    const d = (el.dataset['edge'] ?? '').toLowerCase();
    if (d === 'top' || d === 'right' || d === 'bottom' || d === 'left') return d;
    const cls = (typeof el.className === 'string' ? el.className : '').toLowerCase();
    if (cls.includes('right')) return 'right';
    if (cls.includes('bottom') || cls.includes('down')) return 'bottom';
    if (cls.includes('left')) return 'left';
    if (cls.includes('top') || cls.includes('up')) return 'top';
    return null;
  }

  private detectConnectorElementType(el: HTMLElement): TangoConnectorType | null {
    const raw = [
      el.dataset['type'] ?? '',
      el.dataset['connector'] ?? '',
      el.dataset['testid'] ?? '',
      el.getAttribute('aria-label') ?? '',
      el.getAttribute('title') ?? '',
      typeof el.className === 'string' ? el.className : '',
      el.childElementCount === 0 ? (el.textContent ?? '').trim() : '',
    ].join(' ');
    return this.parseConnectorType(raw);
  }

  private parseConnectorType(raw: string): TangoConnectorType | null {
    const lower = raw.toLowerCase();
    if (
      /\b(equal|equals|same|igual|iguais)\b/.test(lower) ||
      lower.includes('--equal') ||
      raw.includes('=')
    ) {
      return 'EQUAL';
    }
    if (
      /\b(opposite|cross|different|diferente|diferentes|oposto|opostos)\b/.test(lower) ||
      lower.includes('--cross') ||
      lower.includes('--opposite') ||
      /\bx\b/i.test(raw.trim()) ||
      raw.includes('×') ||
      raw.includes('✕')
    ) {
      return 'OPPOSITE';
    }
    return null;
  }

  // ==========================================================================
  // 3. ZIP EXTRACTION
  // ==========================================================================

  private extractZip(located: LocatedDomGrid): ZipBoard {
    const { rows, cols } = located;
    const checkpoints: ZipCheckpoint[] = [];
    const wallMap = new Map<string, ZipWall>();
    const win = located.container.ownerDocument.defaultView;

    const addWall = (r1: number, c1: number, r2: number, c2: number): void => {
      if (r1 < 0 || r1 >= rows || c1 < 0 || c1 >= cols) return;
      if (r2 < 0 || r2 >= rows || c2 < 0 || c2 >= cols) return;
      if (Math.abs(r1 - r2) + Math.abs(c1 - c2) !== 1) return;

      const forward = r1 < r2 || (r1 === r2 && c1 < c2);
      const nr1 = forward ? r1 : r2;
      const nc1 = forward ? c1 : c2;
      const nr2 = forward ? r2 : r1;
      const nc2 = forward ? c2 : c1;
      wallMap.set(`${nr1},${nc1}-${nr2},${nc2}`, {
        r1: nr1,
        c1: nc1,
        r2: nr2,
        c2: nc2,
      });
    };

    for (const wallEl of Array.from(
      located.container.querySelectorAll<HTMLElement>('[data-wall]'),
    )) {
      if (!this.isWallElementVisible(wallEl, win)) continue;
      const r1 = Number.parseInt(wallEl.dataset['r1'] ?? '', 10);
      const c1 = Number.parseInt(wallEl.dataset['c1'] ?? '', 10);
      const r2 = Number.parseInt(wallEl.dataset['r2'] ?? '', 10);
      const c2 = Number.parseInt(wallEl.dataset['c2'] ?? '', 10);
      if (![r1, c1, r2, c2].some(Number.isNaN)) {
        addWall(r1, c1, r2, c2);
      }
    }

    // Per-side 75th-percentile inner border baseline so uniform single-side CSS Grid borders
    // (e.g. border-top: 0; border-right: 3px; border-bottom: 3px) NEVER create false walls!
    let topThreshold = 3.5;
    let rightThreshold = 3.5;
    let bottomThreshold = 3.5;
    let leftThreshold = 3.5;

    if (win) {
      const topSamples: number[] = [];
      const rightSamples: number[] = [];
      const bottomSamples: number[] = [];
      const leftSamples: number[] = [];

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const st = win.getComputedStyle(located.cells[r]![c]!);
          if (r > 0) topSamples.push(Number.parseFloat(st.borderTopWidth) || 0);
          if (c + 1 < cols) rightSamples.push(Number.parseFloat(st.borderRightWidth) || 0);
          if (r + 1 < rows) bottomSamples.push(Number.parseFloat(st.borderBottomWidth) || 0);
          if (c > 0) leftSamples.push(Number.parseFloat(st.borderLeftWidth) || 0);
        }
      }

      const p75 = (arr: number[]): number => {
        if (arr.length === 0) return 1;
        const sorted = [...arr].sort((a, b) => a - b);
        return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.75))] ?? 1;
      };

      topThreshold = Math.max(2.5, p75(topSamples) + 1.5);
      rightThreshold = Math.max(2.5, p75(rightSamples) + 1.5);
      bottomThreshold = Math.max(2.5, p75(bottomSamples) + 1.5);
      leftThreshold = Math.max(2.5, p75(leftSamples) + 1.5);
    }

    const seenCpNumbers = new Set<number>();

    const hasVisibleMatchingChild = (cell: HTMLElement, selector: string): boolean => {
      const matches = Array.from(cell.querySelectorAll<HTMLElement>(selector));
      return matches.some((el) => this.isWallElementVisible(el, win));
    };

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cell = located.cells[r]![c]!;

        const cpNum = this.extractZipCheckpointNumber(cell, rows * cols);
        if (cpNum !== null && !seenCpNumbers.has(cpNum)) {
          seenCpNumbers.add(cpNum);
          checkpoints.push({ number: cpNum, row: r, col: c });
        }

        const wallsAttr = (cell.dataset['walls'] ?? '').toLowerCase();
        const cls = (typeof cell.className === 'string' ? cell.className : '').toLowerCase();
        const aria = (cell.getAttribute('aria-label') ?? '').toLowerCase();

        const hasTop =
          wallsAttr.includes('top') ||
          cls.includes('wall-top') ||
          cls.includes('wall--top') ||
          cls.includes('wall-up') ||
          cls.includes('wall--up') ||
          /\b(?:wall|parede)[^,.]*(?:top|up|cima|superior)\b/.test(aria) ||
          hasVisibleMatchingChild(
            cell,
            '.trail-cell-wall--top, .trail-cell-wall--up, [class*="wall-top" i], [class*="wall--top" i], [class*="wall-up" i], [class*="wall--up" i]',
          );
        const hasRight =
          wallsAttr.includes('right') ||
          cls.includes('wall-right') ||
          cls.includes('wall--right') ||
          /\b(?:wall|parede)[^,.]*(?:right|direita)\b/.test(aria) ||
          hasVisibleMatchingChild(
            cell,
            '.trail-cell-wall--right, [class*="wall-right" i], [class*="wall--right" i]',
          );
        const hasBottom =
          wallsAttr.includes('bottom') ||
          cls.includes('wall-bottom') ||
          cls.includes('wall--bottom') ||
          cls.includes('wall-down') ||
          cls.includes('wall--down') ||
          /\b(?:wall|parede)[^,.]*(?:bottom|down|baixo|inferior)\b/.test(aria) ||
          hasVisibleMatchingChild(
            cell,
            '.trail-cell-wall--bottom, .trail-cell-wall--down, [class*="wall-bottom" i], [class*="wall--bottom" i], [class*="wall-down" i], [class*="wall--down" i]',
          );
        const hasLeft =
          wallsAttr.includes('left') ||
          cls.includes('wall-left') ||
          cls.includes('wall--left') ||
          /\b(?:wall|parede)[^,.]*(?:left|esquerda)\b/.test(aria) ||
          hasVisibleMatchingChild(
            cell,
            '.trail-cell-wall--left, [class*="wall-left" i], [class*="wall--left" i]',
          );

        if (hasTop && r > 0) addWall(r - 1, c, r, c);
        if (hasRight && c + 1 < cols) addWall(r, c, r, c + 1);
        if (hasBottom && r + 1 < rows) addWall(r, c, r + 1, c);
        if (hasLeft && c > 0) addWall(r, c - 1, r, c);

        if (win) {
          const st = win.getComputedStyle(cell);
          if (r > 0 && Number.parseFloat(st.borderTopWidth) >= topThreshold) {
            addWall(r - 1, c, r, c);
          }
          if (c + 1 < cols && Number.parseFloat(st.borderRightWidth) >= rightThreshold) {
            addWall(r, c, r, c + 1);
          }
          if (r + 1 < rows && Number.parseFloat(st.borderBottomWidth) >= bottomThreshold) {
            addWall(r, c, r + 1, c);
          }
          if (c > 0 && Number.parseFloat(st.borderLeftWidth) >= leftThreshold) {
            addWall(r, c - 1, r, c);
          }
        }
      }
    }

    // Geometric thin-bar wall detection for obfuscated CSS-module wall divs/lines
    this.extractGeometricZipWalls(located, win, addWall);

    checkpoints.sort((a, b) => a.number - b.number);

    return {
      kind: 'zip',
      rows,
      cols,
      checkpoints,
      walls: Array.from(wallMap.values()),
    };
  }

  private isWallElementVisible(el: HTMLElement, win: Window | null): boolean {
    if (el.hidden) return false;
    const inlineDisplay = el.style.display;
    const inlineVis = el.style.visibility;
    const inlineOp = el.style.opacity;
    if (inlineDisplay === 'none' || inlineVis === 'hidden' || inlineOp === '0') {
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

  private extractGeometricZipWalls(
    located: LocatedDomGrid,
    win: Window | null,
    addWall: (r1: number, c1: number, r2: number, c2: number) => void,
  ): void {
    const firstRect = located.cells[0]?.[0]?.getBoundingClientRect();
    if (!firstRect || firstRect.width <= 10 || firstRect.height <= 10) return;

    const { rows, cols } = located;
    const cellW = firstRect.width;
    const cellH = firstRect.height;
    const cellSet = new Set<Element>(located.cells.flat());

    const rowCenterY: number[] = [];
    const colCenterX: number[] = [];
    for (let r = 0; r < rows; r++) {
      const rr = located.cells[r]![0]!.getBoundingClientRect();
      rowCenterY.push(rr.top + rr.height / 2);
    }
    for (let c = 0; c < cols; c++) {
      const cr = located.cells[0]![c]!.getBoundingClientRect();
      colCenterX.push(cr.left + cr.width / 2);
    }

    const rowBoundaryY: number[] = [];
    for (let r = 0; r + 1 < rows; r++) {
      const topCell = located.cells[r]![0]!.getBoundingClientRect();
      const botCell = located.cells[r + 1]![0]!.getBoundingClientRect();
      rowBoundaryY.push((topCell.bottom + botCell.top) / 2);
    }

    const colBoundaryX: number[] = [];
    for (let c = 0; c + 1 < cols; c++) {
      const leftCell = located.cells[0]![c]!.getBoundingClientRect();
      const rightCell = located.cells[0]![c + 1]!.getBoundingClientRect();
      colBoundaryX.push((leftCell.right + rightCell.left) / 2);
    }

    const tolX = Math.max(8, cellW * 0.2);
    const tolY = Math.max(8, cellH * 0.2);

    const allEls = Array.from(located.container.querySelectorAll<HTMLElement>('*'));
    for (const el of allEls) {
      if (cellSet.has(el) || el.id === 'gridmaster-solution-overlay') continue;
      if (el.closest('#gridmaster-solution-overlay')) continue;
      if (!this.isWallElementVisible(el, win)) continue;
      if (Array.from(cellSet).some((c) => el.contains(c))) continue;

      const cls = (typeof el.className === 'string' ? el.className : '').toLowerCase();
      // Ignore active user-drawn trail snake / number badges
      if (
        cls.includes('number') ||
        cls.includes('checkpoint') ||
        cls.includes('snake') ||
        cls.includes('trail-path')
      ) {
        continue;
      }

      const wr = el.getBoundingClientRect();
      if (wr.width <= 0 || wr.height <= 0) continue;

      // Vertical wall bar (thin width 2.5..15px, height >= 55% of a cell)
      if (wr.width >= 2.5 && wr.width <= 15 && wr.height >= cellH * 0.55) {
        const wx = wr.left + wr.width / 2;
        const bc = colBoundaryX.findIndex((bx) => Math.abs(wx - bx) <= tolX);
        if (bc !== -1) {
          for (let r = 0; r < rows; r++) {
            const cy = rowCenterY[r]!;
            if (cy >= wr.top - 2 && cy <= wr.bottom + 2) {
              addWall(r, bc, r, bc + 1);
            }
          }
        }
      }

      // Horizontal wall bar (thin height 2.5..15px, width >= 55% of a cell)
      if (wr.height >= 2.5 && wr.height <= 15 && wr.width >= cellW * 0.55) {
        const wy = wr.top + wr.height / 2;
        const br = rowBoundaryY.findIndex((by) => Math.abs(wy - by) <= tolY);
        if (br !== -1) {
          for (let c = 0; c < cols; c++) {
            const cx = colCenterX[c]!;
            if (cx >= wr.left - 2 && cx <= wr.right + 2) {
              addWall(br, c, br + 1, c);
            }
          }
        }
      }
    }
  }

  private extractZipCheckpointNumber(cell: HTMLElement, maxPossible: number): number | null {
    const rawAttr = cell.dataset['checkpoint'] ?? cell.dataset['number'];
    if (rawAttr && /^\d+$/.test(rawAttr.trim())) {
      const n = Number.parseInt(rawAttr.trim(), 10);
      return n >= 1 && n <= maxPossible ? n : null;
    }

    const numChild = cell.querySelector<HTMLElement>(
      '.trail-cell-number, .zip-checkpoint, [data-number], [class*="checkpoint" i], [class*="number" i]',
    );
    if (numChild?.textContent && /^\d+$/.test(numChild.textContent.trim())) {
      const n = Number.parseInt(numChild.textContent.trim(), 10);
      return n >= 1 && n <= maxPossible ? n : null;
    }

    const txt = (cell.textContent ?? '').trim();
    if (/^\d+$/.test(txt)) {
      const n = Number.parseInt(txt, 10);
      return n >= 1 && n <= maxPossible ? n : null;
    }

    const aria = cell.getAttribute('aria-label');
    if (aria) {
      return this.parseDigitFromAriaLabel(aria, maxPossible);
    }

    return null;
  }

  // ==========================================================================
  // 4. MINI SUDOKU EXTRACTION
  // ==========================================================================

  private extractMiniSudoku(located: LocatedDomGrid): MiniSudokuBoard {
    if (located.rows !== located.cols) {
      throw new InvalidBoardError('Tabuleiro Mini Sudoku deve ser quadrado.');
    }

    const n = located.rows;
    const boxRows = n === 6 ? 2 : Math.floor(Math.sqrt(n));
    const boxCols = n / boxRows;

    const anyExplicitLock = located.cells.some((row) =>
      row.some((cell) => this.isCellLocked(cell)),
    );

    const grid: (number | null)[][] = [];
    for (let r = 0; r < n; r++) {
      const rowArr: (number | null)[] = [];
      for (let c = 0; c < n; c++) {
        const cell = located.cells[r]![c]!;
        if (anyExplicitLock && !this.isCellLocked(cell)) {
          rowArr.push(null);
          continue;
        }
        rowArr.push(this.detectSudokuDigit(cell, n));
      }
      grid.push(rowArr);
    }

    return {
      kind: 'mini-sudoku',
      size: n,
      boxRows,
      boxCols,
      grid,
    };
  }

  /**
   * Detects the committed digit (1..maxDigit) currently displayed in a Sudoku cell,
   * ignoring pencil/candidate notes and row/column coordinate labels in aria-label.
   */
  public detectSudokuDigit(cell: HTMLElement, maxDigit = 9): number | null {
    const rawData = cell.dataset['digit'] ?? cell.dataset['value'];
    if (rawData !== undefined) {
      const trimmedData = rawData.trim();
      if (/^\d+$/.test(trimmedData)) {
        const d = Number.parseInt(trimmedData, 10);
        return d >= 1 && d <= maxDigit ? d : null;
      }
    }

    const inputEl = cell.querySelector<HTMLInputElement>('input');
    if (inputEl) {
      const val = inputEl.value.trim();
      if (/^\d+$/.test(val)) {
        const d = Number.parseInt(val, 10);
        return d >= 1 && d <= maxDigit ? d : null;
      }
    }

    const visibleText = this.extractNonNoteText(cell).trim();
    if (/^\d+$/.test(visibleText)) {
      const d = Number.parseInt(visibleText, 10);
      if (d >= 1 && d <= maxDigit) {
        return d;
      }
    }

    const ariaSources: string[] = [];
    for (const child of Array.from(
      cell.querySelectorAll<HTMLElement>('[aria-label], [data-test-icon]'),
    )) {
      if (this.isNoteElement(child)) continue;
      const a = child.getAttribute('aria-label') ?? child.dataset['testIcon'] ?? '';
      if (a) ariaSources.push(a);
    }
    const selfAria = cell.getAttribute('aria-label');
    if (selfAria) ariaSources.push(selfAria);

    for (const rawAria of ariaSources) {
      const parsed = this.parseDigitFromAriaLabel(rawAria, maxDigit);
      if (parsed !== null) return parsed;
    }

    return null;
  }

  public isZipCellVisited(cell: HTMLElement): boolean {
    if (cell.dataset['visited'] === 'true' || cell.dataset['active'] === 'true') {
      return true;
    }
    const cls = (typeof cell.className === 'string' ? cell.className : '').toLowerCase();
    if (/\b[\w-]*(?:visited|filled|active|connected|in-path)\b/.test(cls)) {
      return true;
    }
    return Boolean(
      cell.querySelector(
        '[data-visited="true"], .trail-cell-path, .trail-path, [class*="path-segment" i]',
      ),
    );
  }

  // ==========================================================================
  // 5. SUMBREAK EXTRACTION
  // ==========================================================================

  public extractSumbreak(located: LocatedDomGrid): SumbreakBoard {
    const { rows, cols } = located;
    const doc = located.container.ownerDocument;
    const win = doc.defaultView;
    const grid: Array<Array<number | null>> = Array.from({ length: rows }, () =>
      Array<number | null>(cols).fill(null),
    );
    const modifiers: SumbreakModifier[] = [];

    let foundCount = 0;

    // Pass 1: Read directly from connected cell elements (covers single-layer & headless DOMs)
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cell = located.cells[r]![c]!;
        if (!cell.isConnected && located.slotCenters) continue;
        const parsed = this.detectSumbreakCell(cell, win);
        if (!parsed) continue;
        foundCount++;
        if (parsed.kind === 'NUMBER') {
          grid[r]![c] = parsed.value;
        } else {
          modifiers.push({ row: r, col: c, op: parsed.op, amount: parsed.amount });
        }
      }
    }

    // Pass 2: 2D Spatial Overlay Scan (covers 2048-style dual-layer floating tiles & live detached merges!)
    const containerRect = located.container.getBoundingClientRect();
    if (containerRect.width > 10 && containerRect.height > 10) {
      // Build viewport (cx, cy) slot targets from slotCenters or cell bounding rects
      const slotTargets: Array<Array<{ x: number; y: number; size: number }>> = [];
      let hasValidGeometry = true;

      for (let r = 0; r < rows && hasValidGeometry; r++) {
        const rowTargets: Array<{ x: number; y: number; size: number }> = [];
        for (let c = 0; c < cols; c++) {
          const sc = located.slotCenters?.[r]?.[c];
          if (sc) {
            rowTargets.push({
              x: containerRect.left + sc.relX,
              y: containerRect.top + sc.relY,
              size: sc.size,
            });
          } else {
            const cr = located.cells[r]![c]!.getBoundingClientRect();
            if (cr.width <= 1 || cr.height <= 1) {
              hasValidGeometry = false;
              break;
            }
            rowTargets.push({
              x: cr.left + cr.width / 2,
              y: cr.top + cr.height / 2,
              size: Math.max(cr.width, cr.height),
            });
          }
        }
        slotTargets.push(rowTargets);
      }

      if (hasValidGeometry && (foundCount === 0 || Boolean(located.slotCenters))) {
        // Reset and populate authoritatively from live spatial positions!
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            grid[r]![c] = null;
          }
        }
        modifiers.length = 0;

        const searchRoot =
          located.container.parentElement?.parentElement ??
          located.container.parentElement ??
          located.container;
        const pad = 28;
        const allEls = querySelectorAllDeep<HTMLElement>(searchRoot, '*');
        const matchedDist = Array.from({ length: rows }, () =>
          Array<number>(cols).fill(Infinity),
        );

        for (const el of allEls) {
          if (
            el.id === 'gridmaster-solution-overlay' ||
            el.closest('#gridmaster-solution-overlay')
          ) {
            continue;
          }
          if (!this.isWallElementVisible(el, win)) continue;
          if (el.childElementCount > 2) continue;

          const er = el.getBoundingClientRect();
          if (er.width < 6 || er.height < 6 || er.width > 190 || er.height > 190) {
            continue;
          }
          const ex = er.left + er.width / 2;
          const ey = er.top + er.height / 2;
          if (
            ex < containerRect.left - pad ||
            ex > containerRect.right + pad ||
            ey < containerRect.top - pad ||
            ey > containerRect.bottom + pad
          ) {
            continue;
          }

          const token = this.detectLeafSumbreakToken(el);
          if (!token) continue;

          // Snap to nearest (r, c) slot center
          let bestR = -1;
          let bestC = -1;
          let bestD = Infinity;
          for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
              const st = slotTargets[r]![c]!;
              const maxSnap = Math.max(24, st.size * 0.65);
              const d = Math.hypot(ex - st.x, ey - st.y);
              if (d <= maxSnap && d < bestD) {
                bestD = d;
                bestR = r;
                bestC = c;
              }
            }
          }

          if (bestR !== -1 && bestC !== -1 && bestD < matchedDist[bestR]![bestC]!) {
            matchedDist[bestR]![bestC] = bestD;
            if (token.kind === 'NUMBER') {
              grid[bestR]![bestC] = token.value;
            } else {
              grid[bestR]![bestC] = null;
              const existingModIdx = modifiers.findIndex(
                (m) => m.row === bestR && m.col === bestC,
              );
              if (existingModIdx !== -1) modifiers.splice(existingModIdx, 1);
              modifiers.push({
                row: bestR,
                col: bestC,
                op: token.op,
                amount: token.amount,
              });
            }
          }
        }
      }
    }

    const hasAnyNumber = grid.some((row) => row.some((v) => v !== null));
    if (!hasAnyNumber) {
      const root = located.container.parentElement ?? located.container;
      const tags = Array.from(
        new Set(Array.from(root.querySelectorAll('*')).map((e) => e.tagName.toLowerCase())),
      )
        .slice(0, 10)
        .join(',');
      const sampleCell = (located.cells[0]?.[0]?.outerHTML ?? '').slice(0, 140);
      throw new InvalidBoardError(
        `Nenhuma peça numerada lida no Sumbreak (${rows}x${cols}, tags=[${tags}], sample=${sampleCell}).`,
      );
    }

    return {
      kind: 'sumbreak',
      rows,
      cols,
      grid,
      ...(modifiers.length > 0 ? { modifiers } : {}),
    };
  }

  public detectSumbreakCell(
    cell: HTMLElement,
    win: Window | null = cell.ownerDocument.defaultView,
  ): DetectedSumbreakCell {
    if (cell.dataset['empty'] === 'true' || !this.isWallElementVisible(cell, win)) {
      return null;
    }

    // 1. Check explicit dataset attributes on cell & descendants (including Shadow DOM)
    const subtree = [cell, ...querySelectorAllDeep<HTMLElement>(cell, '*')];
    for (const el of subtree) {
      if (!this.isWallElementVisible(el, win)) continue;
      const direct = this.detectLeafSumbreakToken(el);
      if (direct) return direct;
    }

    // 2. Concatenated visible text fallback (excluding screen-reader-only nodes)
    const visibleText = this.extractVisibleText(cell, win).trim();
    if (visibleText) {
      const parsed = this.parseSumbreakToken(visibleText);
      if (parsed) return parsed;
    }

    // 3. Check aria-label / title across cell & descendants
    for (const el of subtree) {
      const aria = el.getAttribute('aria-label') ?? el.getAttribute('title');
      if (!aria) continue;
      const parsedAria = this.parseSumbreakAria(aria);
      if (parsedAria) return parsedAria;
    }

    return null;
  }

  private detectLeafSumbreakToken(el: HTMLElement): DetectedSumbreakCell {
    const rawAttr =
      el.dataset['modifier'] ??
      el.dataset['value'] ??
      el.dataset['val'] ??
      el.dataset['number'] ??
      el.dataset['num'] ??
      el.dataset['tile'] ??
      el.dataset['tileValue'];
    if (rawAttr !== undefined) {
      const parsed = this.parseSumbreakToken(rawAttr);
      if (parsed) return parsed;
    }

    if (el.childElementCount === 0 && !el.shadowRoot) {
      const txt = (el.textContent ?? '').trim();
      if (txt) {
        return this.parseSumbreakToken(txt);
      }
    }
    return null;
  }

  private parseSumbreakAria(aria: string): DetectedSumbreakCell {
    const stripped = aria.replace(
      /\b(?:row|linha|col|column|coluna|cell|célula|celula|pos|position|posição|index|idx)\s*[:#-]?\s*\d+(?:\s*[,x/]\s*\d+)?/gi,
      ' ',
    );
    if (/\b(?:empty|vazi[oa]|blank)\b/i.test(stripped)) return null;

    const modMatch = /([+×x*]\s*\d+)/i.exec(stripped);
    if (modMatch?.[1]) {
      const parsedMod = this.parseSumbreakToken(modMatch[1]);
      if (parsedMod) return parsedMod;
    }
    const numMatch = stripped.match(/\b([1-9]\d*)\b/g);
    if (numMatch && numMatch.length >= 1) {
      return { kind: 'NUMBER', value: Number.parseInt(numMatch[0]!, 10) };
    }
    return null;
  }

  private extractVisibleText(el: HTMLElement, win: Window | null): string {
    if (!this.isWallElementVisible(el, win)) return '';
    const cls = (typeof el.className === 'string' ? el.className : '').toLowerCase();
    if (cls.includes('sr-only') || cls.includes('visually-hidden')) return '';

    let acc = '';
    if (el.shadowRoot) {
      for (const node of Array.from(el.shadowRoot.childNodes)) {
        if (node.nodeType === 3) acc += node.textContent ?? '';
        else if (node.nodeType === 1) acc += this.extractVisibleText(node as HTMLElement, win);
      }
    }
    for (const node of Array.from(el.childNodes)) {
      if (node.nodeType === 3) {
        acc += node.textContent ?? '';
      } else if (node.nodeType === 1) {
        acc += this.extractVisibleText(node as HTMLElement, win);
      }
    }
    return acc;
  }

  private parseSumbreakToken(raw: string): DetectedSumbreakCell {
    const cleaned = raw.replace(/\s+/g, '');
    if (!cleaned) return null;

    if (/^\+\d+$/.test(cleaned)) {
      const amt = Number.parseInt(cleaned.slice(1), 10);
      return amt > 0 ? { kind: 'MODIFIER', op: 'ADD', amount: amt } : null;
    }
    if (/^[×x*]\d+$/i.test(cleaned)) {
      const amt = Number.parseInt(cleaned.slice(1), 10);
      return amt > 0 ? { kind: 'MODIFIER', op: 'MUL', amount: amt } : null;
    }
    if (/^\d+$/.test(cleaned)) {
      const val = Number.parseInt(cleaned, 10);
      return val > 0 ? { kind: 'NUMBER', value: val } : null;
    }
    return null;
  }

  // ==========================================================================
  // 6. PATCHES EXTRACTION
  // ==========================================================================

  public extractPatches(located: LocatedDomGrid): PatchesBoard {
    const { rows, cols } = located;
    const win = located.container.ownerDocument.defaultView;
    const clues: PatchClue[] = [];
    let nextId = 0;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cell = located.cells[r]![c]!;
        const clue = this.detectPatchClueAt(cell, r, c, nextId, win);
        if (clue) {
          clues.push(clue);
          nextId++;
        }
      }
    }

    if (clues.length === 0) {
      throw new InvalidBoardError(
        'Nenhuma pista geométrica (Patches) foi encontrada nas células do tabuleiro.',
      );
    }

    return {
      kind: 'patches',
      rows,
      cols,
      clues,
    };
  }

  public isPatchRectCompleted(located: LocatedDomGrid, patch: PlacedPatch): boolean {
    for (let r = patch.top; r <= patch.bottom; r++) {
      for (let c = patch.left; c <= patch.right; c++) {
        const cell = located.cells[r]?.[c];
        if (!cell) return false;
        const filled =
          cell.dataset['filled'] === 'true' ||
          cell.dataset['patchId'] !== undefined ||
          /\b[\w-]*(?:filled|covered|completed|claimed|locked-patch)\b/i.test(
            typeof cell.className === 'string' ? cell.className : '',
          );
        if (!filled) return false;
      }
    }
    return true;
  }

  private detectPatchClueAt(
    cell: HTMLElement,
    row: number,
    col: number,
    id: number,
    win: Window | null,
  ): PatchClue | null {
    // 1. Parse optional target area integer
    const rawAreaAttr = cell.dataset['area'] ?? cell.dataset['size'] ?? cell.dataset['number'];
    let targetArea: number | null = null;

    if (rawAreaAttr !== undefined && /^\d+$/.test(rawAreaAttr.trim())) {
      const n = Number.parseInt(rawAreaAttr.trim(), 10);
      if (n > 0) targetArea = n;
    } else {
      const txt = this.extractVisibleText(cell, win).trim();
      if (/^\d+$/.test(txt)) {
        const n = Number.parseInt(txt, 10);
        if (n > 0) targetArea = n;
      } else {
        const aria = cell.getAttribute('aria-label');
        if (aria) {
          targetArea = this.parseDigitFromAriaLabel(aria, 144);
        }
      }
    }

    // 2. Detect shape constraint (explicit dataset/aria/class OR inner SVG/badge geometry)
    const explicitShape = this.detectExplicitPatchShape(cell);
    const geometricInfo = this.detectGeometricPatchBadge(cell, win);

    const shape = explicitShape ?? geometricInfo?.shape ?? (targetArea !== null ? 'ANY_RECT' : null);
    if (!shape) {
      return null; // Empty non-clue cell!
    }

    const colorHint = cell.dataset['color'] ?? geometricInfo?.colorHint;
    return {
      id,
      row,
      col,
      shape,
      targetArea,
      ...(colorHint ? { colorHint } : {}),
    };
  }

  private detectExplicitPatchShape(cell: HTMLElement): PatchShapeType | null {
    const ds = (cell.dataset['shape'] ?? '').toUpperCase();
    if (
      ds === 'SQUARE' ||
      ds === 'VERTICAL_RECT' ||
      ds === 'HORIZONTAL_RECT' ||
      ds === 'ANY_RECT'
    ) {
      return ds;
    }

    const tokens = [
      cell.dataset['shape'] ?? '',
      cell.dataset['clueType'] ?? '',
      cell.getAttribute('aria-label') ?? '',
      cell.getAttribute('title') ?? '',
      typeof cell.className === 'string' ? cell.className : '',
      ...Array.from(cell.querySelectorAll<HTMLElement>('*')).map((el) =>
        [
          el.dataset['shape'] ?? '',
          el.dataset['testid'] ?? '',
          el.getAttribute('aria-label') ?? '',
          el.getAttribute('title') ?? '',
          typeof el.className === 'string' ? el.className : '',
        ].join(' '),
      ),
    ]
      .join(' ')
      .toLowerCase();

    if (/\b(?:any[-_\s]?rect|any[-_\s]?shape|qualquer|freeform|cross|plus)\b/.test(tokens)) {
      return 'ANY_RECT';
    }
    if (/\b(?:vertical|tall|portrait|ret[aâ]ngulo\s+vertical)\b/.test(tokens)) {
      return 'VERTICAL_RECT';
    }
    if (/\b(?:horizontal|wide|landscape|ret[aâ]ngulo\s+horizontal)\b/.test(tokens)) {
      return 'HORIZONTAL_RECT';
    }
    if (/\b(?:square|quadrado)\b/.test(tokens)) {
      return 'SQUARE';
    }
    return null;
  }

  private detectGeometricPatchBadge(
    cell: HTMLElement,
    win: Window | null,
  ): { shape: PatchShapeType; colorHint?: string } | null {
    // Inspect inner <svg> or inner colored shape badge div/span
    const svg = cell.querySelector('svg');
    if (svg && this.isWallElementVisible(svg as unknown as HTMLElement, win)) {
      const svgHtml = svg.outerHTML.toLowerCase();
      const rects = Array.from(svg.querySelectorAll('rect'));
      const colorEl = svg.querySelector('[fill]:not([fill="none"]):not([fill="transparent"])');
      const colorHint = colorEl?.getAttribute('fill') ?? undefined;

      // Dashed stroke or two orthogonal crossing rects -> 'ANY_RECT' ("Qualquer formato" icon!)
      const hasDashed =
        svgHtml.includes('stroke-dasharray') && !/stroke-dasharray="\s*(?:0|none)\s*"/.test(svgHtml);
      if (hasDashed || rects.length >= 2) {
        if (rects.length >= 2) {
          const dims = rects.map((r) => ({
            w: Number.parseFloat(r.getAttribute('width') ?? '0'),
            h: Number.parseFloat(r.getAttribute('height') ?? '0'),
          }));
          const hasWide = dims.some((d) => d.w > d.h * 1.1);
          const hasTall = dims.some((d) => d.h > d.w * 1.1);
          if (hasWide && hasTall) {
            return { shape: 'ANY_RECT', ...(colorHint ? { colorHint } : {}) };
          }
        }
        if (hasDashed) {
          return { shape: 'ANY_RECT', ...(colorHint ? { colorHint } : {}) };
        }
      }

      if (rects.length === 1) {
        const w = Number.parseFloat(rects[0]!.getAttribute('width') ?? '0');
        const h = Number.parseFloat(rects[0]!.getAttribute('height') ?? '0');
        if (w > 0 && h > 0) {
          return {
            shape: this.classifyAspectRatio(w, h),
            ...(colorHint ? { colorHint } : {}),
          };
        }
      }

      const sr = svg.getBoundingClientRect();
      if (sr.width > 4 && sr.height > 4) {
        return {
          shape: this.classifyAspectRatio(sr.width, sr.height),
          ...(colorHint ? { colorHint } : {}),
        };
      }
    }

    // Inspect inner HTML badge element (div/span styled as colored shape block)
    const cellRect = cell.getBoundingClientRect();
    const children = Array.from(cell.querySelectorAll<HTMLElement>('div, span'));
    for (const child of children) {
      if (!this.isWallElementVisible(child, win)) continue;
      const st = win ? win.getComputedStyle(child) : null;
      const bg = child.style.backgroundColor || st?.backgroundColor || '';
      const hasColor =
        Boolean(bg) &&
        bg !== 'transparent' &&
        bg !== 'rgba(0, 0, 0, 0)' &&
        bg !== 'rgb(255, 255, 255)';
      if (!hasColor) continue;

      const borderStyle = child.style.borderStyle || st?.borderStyle || '';
      if (borderStyle.includes('dashed')) {
        return { shape: 'ANY_RECT', colorHint: bg };
      }

      const w =
        Number.parseFloat(child.style.width) ||
        child.getBoundingClientRect().width ||
        Number.parseFloat(st?.width ?? '0');
      const h =
        Number.parseFloat(child.style.height) ||
        child.getBoundingClientRect().height ||
        Number.parseFloat(st?.height ?? '0');

      if (w > 4 && h > 4) {
        // Ignore full-bleed cell background fills unless smaller than the outer cell
        if (cellRect.width > 10 && w >= cellRect.width * 0.96 && h >= cellRect.height * 0.96) {
          continue;
        }
        return {
          shape: this.classifyAspectRatio(w, h),
          colorHint: bg,
        };
      }
    }

    return null;
  }

  private classifyAspectRatio(width: number, height: number): PatchShapeType {
    const ratio = width / height;
    if (ratio >= 1.16) return 'HORIZONTAL_RECT';
    if (ratio <= 0.86) return 'VERTICAL_RECT';
    return 'SQUARE';
  }

  private extractNonNoteText(root: HTMLElement): string {
    let acc = '';
    for (const node of Array.from(root.childNodes)) {
      if (node.nodeType === 3) {
        acc += node.textContent ?? '';
      } else if (node.nodeType === 1) {
        const el = node as HTMLElement;
        if (this.isNoteElement(el)) continue;
        acc += this.extractNonNoteText(el);
      }
    }
    return acc;
  }

  private isNoteElement(el: HTMLElement): boolean {
    if (el.dataset['notes'] !== undefined) return true;
    const cls = (typeof el.className === 'string' ? el.className : '').toLowerCase();
    return (
      cls.includes('note') ||
      cls.includes('pencil') ||
      cls.includes('candidate') ||
      cls.includes('draft')
    );
  }

  private parseDigitFromAriaLabel(rawAria: string, maxDigit: number): number | null {
    const stripped = rawAria.replace(
      /\b(?:row|linha|col|column|coluna|box|bloco|cell|célula|celula|subgrid|região|region)\s*[:#-]?\s*\d+/gi,
      ' ',
    );
    if (
      /\b(?:notes?|notas?|pencil|rascunho|candidates?|empty|vazi[oa]|blank)\b/i.test(
        stripped,
      )
    ) {
      return null;
    }
    const matches = stripped.match(/\b([1-9]\d*)\b/g);
    if (matches && matches.length === 1) {
      const d = Number.parseInt(matches[0]!, 10);
      if (d >= 1 && d <= maxDigit) return d;
    }
    return null;
  }

  private isCellLocked(cell: HTMLElement): boolean {
    if (cell.dataset['locked'] === 'true' || cell.dataset['fixed'] === 'true') return true;
    if (cell.getAttribute('aria-readonly') === 'true') return true;
    if (cell.getAttribute('aria-disabled') === 'true') return true;
    if ((cell as HTMLButtonElement).disabled === true) return true;
    const cls = (typeof cell.className === 'string' ? cell.className : '').toLowerCase();
    return (
      cls.includes('locked') ||
      cls.includes('given') ||
      cls.includes('prefilled') ||
      cls.includes('fixed') ||
      cls.includes('immutable')
    );
  }
}
