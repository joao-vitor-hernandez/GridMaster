import type { BoardExtractorPort } from '../../application/ports/Ports.js';
import { InvalidBoardError } from '../../domain/errors.js';
import type {
  CellCoord,
  MiniSudokuBoard,
  PuzzleBoard,
  QueensBoard,
  TangoBoard,
  TangoConnector,
  TangoConnectorType,
  TangoSymbol,
  ZipBoard,
  ZipCheckpoint,
  ZipWall,
} from '../../domain/types.js';
import { DomGridLocator, type LocatedDomGrid } from './DomGridLocator.js';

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
        'Nenhum tabuleiro ativo (Queens, Tango, Zip ou Mini Sudoku) foi encontrado na página.',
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
    const regionIdByToken = new Map<string, number>();
    const regions: number[][] = [];
    const fixedQueens: CellCoord[] = [];
    const blockedCells: CellCoord[] = [];
    const win = located.container.ownerDocument.defaultView;

    for (let r = 0; r < n; r++) {
      const regionRow: number[] = [];
      for (let c = 0; c < n; c++) {
        const cell = located.cells[r]![c]!;
        const token = this.extractQueensRegionToken(cell, win);
        let regId = regionIdByToken.get(token);
        if (regId === undefined) {
          regId = regionIdByToken.size;
          regionIdByToken.set(token, regId);
        }
        regionRow.push(regId);

        const isLocked = this.isCellLocked(cell);
        if (isLocked) {
          if (this.cellHasQueen(cell)) {
            fixedQueens.push({ row: r, col: c });
          } else if (this.cellHasCrossMark(cell)) {
            blockedCells.push({ row: r, col: c });
          }
        }
      }
      regions.push(regionRow);
    }

    const base: QueensBoard = {
      kind: 'queens',
      size: n,
      regions,
      ...(fixedQueens.length > 0 ? { fixedQueens } : {}),
      ...(blockedCells.length > 0 ? { blockedCells } : {}),
    };
    return base;
  }

  private extractQueensRegionToken(cell: HTMLElement, win: Window | null): string {
    if (cell.dataset['region'] !== undefined) {
      return `data:${cell.dataset['region']}`;
    }

    // LinkedIn color classes e.g. cell-color-0 .. cell-color-10
    for (const cls of Array.from(cell.classList)) {
      if (/^cell-color-\d+$/i.test(cls) || /^region-\d+$/i.test(cls)) {
        return `cls:${cls.toLowerCase()}`;
      }
    }

    // Aria-label color descriptor e.g. "Row 1, Column 2, Purple"
    const aria = cell.getAttribute('aria-label');
    if (aria) {
      const colorMatch = /color\s+([a-z0-9_-]+)/i.exec(aria);
      if (colorMatch?.[1]) {
        return `aria:${colorMatch[1].toLowerCase()}`;
      }
    }

    const inlineBg = cell.style.backgroundColor;
    if (inlineBg) {
      return `bg:${inlineBg.replace(/\s+/g, '').toLowerCase()}`;
    }

    if (win) {
      const bg = win.getComputedStyle(cell).backgroundColor;
      if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') {
        return `bg:${bg.replace(/\s+/g, '').toLowerCase()}`;
      }
    }

    throw new InvalidBoardError('Não foi possível identificar a cor/região de uma célula do Queens.');
  }

  public cellHasQueen(cell: HTMLElement): boolean {
    if (cell.dataset['state']?.toUpperCase() === 'QUEEN') return true;
    const aria = (cell.getAttribute('aria-label') ?? '').toLowerCase();
    if (aria.includes('queen') || aria.includes('rainha')) return true;
    if (cell.querySelector('[data-queen], .queens-icon-queen, [aria-label*="queen" i]')) {
      return true;
    }
    return false;
  }

  private cellHasCrossMark(cell: HTMLElement): boolean {
    if (cell.dataset['state']?.toUpperCase() === 'BLOCKED') return true;
    if (cell.dataset['state']?.toUpperCase() === 'CROSS') return true;
    const aria = (cell.getAttribute('aria-label') ?? '').toLowerCase();
    if (aria.includes('cross') || aria.includes('marked x')) return true;
    return Boolean(cell.querySelector('[data-cross], .queens-icon-cross'));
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
    // Detect whether board distinguishes locked givens from user-placed symbols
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

    const aria = (cell.getAttribute('aria-label') ?? '').toLowerCase();
    if (/\b(sun|sol)\b/.test(aria)) return 'SUN';
    if (/\b(moon|lua)\b/.test(aria)) return 'MOON';

    if (
      cell.querySelector(
        '[data-symbol="SUN" i], .lotka-cell-content--sun, .tango-sun, svg[aria-label*="sun" i], svg[data-test-icon*="sun" i]',
      )
    ) {
      return 'SUN';
    }
    if (
      cell.querySelector(
        '[data-symbol="MOON" i], .lotka-cell-content--moon, .tango-moon, svg[aria-label*="moon" i], svg[data-test-icon*="moon" i]',
      )
    ) {
      return 'MOON';
    }

    return null;
  }

  private extractTangoConnectors(located: LocatedDomGrid): TangoConnector[] {
    const n = located.rows;
    const seen = new Map<string, TangoConnector>();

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
      const key = `${nr1},${nc1}-${nr2},${nc2}`;
      seen.set(key, { r1: nr1, c1: nc1, r2: nr2, c2: nc2, type });
    };

    // 1. Container-level explicit connector elements
    const explicitConns = Array.from(
      located.container.querySelectorAll<HTMLElement>('[data-connector]'),
    );
    for (const el of explicitConns) {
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

    // 2. Cell-scoped edge connectors (e.g. LinkedIn Lotka .lotka-cell-edge--right / --bottom)
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const cell = located.cells[r]![c]!;
        const edgeEls = Array.from(
          cell.querySelectorAll<HTMLElement>(
            '[data-edge], .lotka-cell-edge, .tango-edge, .tango-connector',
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

    return Array.from(seen.values());
  }

  private detectEdgeDirection(
    el: HTMLElement,
  ): 'top' | 'right' | 'bottom' | 'left' | null {
    const d = (el.dataset['edge'] ?? '').toLowerCase();
    if (d === 'top' || d === 'right' || d === 'bottom' || d === 'left') return d;
    const cls = el.className.toLowerCase();
    if (cls.includes('right')) return 'right';
    if (cls.includes('bottom') || cls.includes('down')) return 'bottom';
    if (cls.includes('left')) return 'left';
    if (cls.includes('top') || cls.includes('up')) return 'top';
    return null;
  }

  private detectConnectorElementType(el: HTMLElement): TangoConnectorType | null {
    const raw = [
      el.dataset['type'] ?? '',
      el.getAttribute('aria-label') ?? '',
      el.className,
      el.textContent ?? '',
    ].join(' ');
    return this.parseConnectorType(raw);
  }

  private parseConnectorType(raw: string): TangoConnectorType | null {
    const lower = raw.toLowerCase();
    if (
      lower.includes('equal') ||
      lower.includes('same') ||
      lower.includes('igual') ||
      raw.includes('=')
    ) {
      return 'EQUAL';
    }
    if (
      lower.includes('opposite') ||
      lower.includes('cross') ||
      lower.includes('different') ||
      lower.includes('oposto') ||
      /\bx\b/i.test(raw) ||
      raw.includes('×')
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

    // Container-level explicit wall tags if present
    for (const wallEl of Array.from(
      located.container.querySelectorAll<HTMLElement>('[data-wall]'),
    )) {
      const r1 = Number.parseInt(wallEl.dataset['r1'] ?? '', 10);
      const c1 = Number.parseInt(wallEl.dataset['c1'] ?? '', 10);
      const r2 = Number.parseInt(wallEl.dataset['r2'] ?? '', 10);
      const c2 = Number.parseInt(wallEl.dataset['c2'] ?? '', 10);
      if (![r1, c1, r2, c2].some(Number.isNaN)) {
        addWall(r1, c1, r2, c2);
      }
    }

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cell = located.cells[r]![c]!;

        // Checkpoint extraction
        const cpStr =
          cell.dataset['checkpoint'] ??
          cell.querySelector<HTMLElement>('.trail-cell-number, .zip-checkpoint, [data-number]')
            ?.textContent ??
          cell.textContent ??
          '';
        const trimmed = cpStr.trim();
        if (/^\d+$/.test(trimmed)) {
          const num = Number.parseInt(trimmed, 10);
          if (num >= 1) {
            checkpoints.push({ number: num, row: r, col: c });
          }
        }

        // Wall extraction from data-walls="right,bottom" or CSS classes or thick computed borders
        const wallsAttr = (cell.dataset['walls'] ?? '').toLowerCase();
        const cls = cell.className.toLowerCase();

        const hasTop =
          wallsAttr.includes('top') ||
          cls.includes('wall-top') ||
          cls.includes('wall--top') ||
          Boolean(cell.querySelector('.trail-cell-wall--top, .trail-cell-wall--up'));
        const hasRight =
          wallsAttr.includes('right') ||
          cls.includes('wall-right') ||
          cls.includes('wall--right') ||
          Boolean(cell.querySelector('.trail-cell-wall--right'));
        const hasBottom =
          wallsAttr.includes('bottom') ||
          cls.includes('wall-bottom') ||
          cls.includes('wall--bottom') ||
          Boolean(cell.querySelector('.trail-cell-wall--bottom, .trail-cell-wall--down'));
        const hasLeft =
          wallsAttr.includes('left') ||
          cls.includes('wall-left') ||
          cls.includes('wall--left') ||
          Boolean(cell.querySelector('.trail-cell-wall--left'));

        if (hasTop && r > 0) addWall(r - 1, c, r, c);
        if (hasRight && c + 1 < cols) addWall(r, c, r, c + 1);
        if (hasBottom && r + 1 < rows) addWall(r, c, r + 1, c);
        if (hasLeft && c > 0) addWall(r, c - 1, r, c);

        if (win) {
          const st = win.getComputedStyle(cell);
          if (r > 0 && Number.parseFloat(st.borderTopWidth) >= 3.5) addWall(r - 1, c, r, c);
          if (c + 1 < cols && Number.parseFloat(st.borderRightWidth) >= 3.5) addWall(r, c, r, c + 1);
          if (r + 1 < rows && Number.parseFloat(st.borderBottomWidth) >= 3.5) addWall(r, c, r + 1, c);
          if (c > 0 && Number.parseFloat(st.borderLeftWidth) >= 3.5) addWall(r, c - 1, r, c);
        }
      }
    }

    checkpoints.sort((a, b) => a.number - b.number);

    return {
      kind: 'zip',
      rows,
      cols,
      checkpoints,
      walls: Array.from(wallMap.values()),
    };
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

    // Read visible text while excluding pencil/candidate note subtrees
    const visibleText = this.extractNonNoteText(cell).trim();
    if (/^\d+$/.test(visibleText)) {
      const d = Number.parseInt(visibleText, 10);
      if (d >= 1 && d <= maxDigit) {
        return d;
      }
    }

    // Inspect child SVG/icon labels or cell aria-label (stripping Row/Col coordinates first)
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
    const cls = cell.className.toLowerCase();
    if (
      /\b[\w-]*(?:visited|filled|active|connected|in-path)\b/.test(cls)
    ) {
      return true;
    }
    return Boolean(
      cell.querySelector(
        '[data-visited="true"], .trail-cell-path, .trail-path, [class*="path-segment" i]',
      ),
    );
  }

  private extractNonNoteText(root: HTMLElement): string {
    let acc = '';
    for (const node of Array.from(root.childNodes)) {
      if (node.nodeType === 3) {
        // TEXT_NODE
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
    if (/\b(?:notes?|notas?|pencil|rascunho|candidates?|empty|vazi[oa]|blank)\b/i.test(stripped)) {
      return null;
    }
    const matches = stripped.match(/\b([1-9]\d?)\b/g);
    if (matches && matches.length === 1) {
      const d = Number.parseInt(matches[0]!, 10);
      if (d >= 1 && d <= maxDigit) return d;
    }
    return null;
  }

  private isCellLocked(cell: HTMLElement): boolean {
    if (cell.dataset['locked'] === 'true' || cell.dataset['fixed'] === 'true') return true;
    if (cell.getAttribute('aria-readonly') === 'true') return true;
    const cls = cell.className.toLowerCase();
    return (
      cls.includes('locked') ||
      cls.includes('given') ||
      cls.includes('prefilled') ||
      cls.includes('fixed')
    );
  }
}
