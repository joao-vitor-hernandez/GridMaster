import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { describe, expect, it, vi } from 'vitest';
import {
  DomAutoExecutorAdapter,
  DomBoardExtractorAdapter,
  DomGridLocator,
  SvgOverlayPresenterAdapter,
} from '../../src/adapters/index.js';
import {
  HumanCadenceScheduler,
  SolvePuzzleUseCase,
} from '../../src/application/index.js';
import type {
  MiniSudokuBoard,
  PatchesBoard,
  QueensBoard,
  SumbreakBoard,
  SumbreakSolution,
  TangoBoard,
  ZipBoard,
} from '../../src/domain/types.js';

const currentDir = dirname(fileURLToPath(import.meta.url));
const fixturesDir = resolve(currentDir, '../../../../test-fixtures/puzzles');

function loadFixtureBoard<T>(relPath: string): { board: T; expectedSolution: unknown } {
  return JSON.parse(readFileSync(resolve(fixturesDir, relPath), 'utf-8')) as {
    board: T;
    expectedSolution: unknown;
  };
}

describe('DOM Adapters Integration — Extraction, SVG Overlay & Closed-Loop Auto-Execution', () => {
  const solveUseCase = new SolvePuzzleUseCase();
  const instantScheduler = new HumanCadenceScheduler(() => 0.5);

  it('should extract LinkedIn Queens DOM (.queens-grid + .cell-color-*), render SVG crowns, and handle 2-click X->Queen promotion', async () => {
    const { board, expectedSolution } = loadFixtureBoard<QueensBoard>(
      'queens/queens-5x5-standard.json',
    );
    const dom = new JSDOM('<!DOCTYPE html><html><body><div class="queens-grid"></div></body></html>', {
      url: 'https://www.linkedin.com/games/queens/',
    });
    const doc = dom.window.document;
    // Polyfill globals used by DOM events in Node environment
    globalThis.MouseEvent = dom.window.MouseEvent;
    globalThis.KeyboardEvent = dom.window.KeyboardEvent;

    const gridEl = doc.querySelector<HTMLElement>('.queens-grid')!;
    let idx = 0;
    for (let r = 0; r < board.size; r++) {
      for (let c = 0; c < board.size; c++) {
        const cell = doc.createElement('div');
        cell.className = `queens-cell-with-border cell-color-${board.regions[r]![c]!}`;
        cell.dataset['cellIdx'] = String(idx++);

        // Realistic LinkedIn 2-click Queens cycle: Empty -> Cross (1st click) -> Queen (2nd click)
        let clicks = 0;
        cell.addEventListener('click', () => {
          clicks = (clicks + 1) % 3;
          if (clicks === 1) {
            cell.dataset['state'] = 'CROSS';
            cell.setAttribute('aria-label', `Row ${r + 1}, Col ${c + 1}, Marked X`);
          } else if (clicks === 2) {
            cell.dataset['state'] = 'QUEEN';
            cell.setAttribute('aria-label', `Row ${r + 1}, Col ${c + 1}, Queen`);
          } else {
            delete cell.dataset['state'];
            cell.removeAttribute('aria-label');
          }
        });
        gridEl.appendChild(cell);
      }
    }

    const locator = new DomGridLocator();
    const extractor = new DomBoardExtractorAdapter(doc, locator);
    const overlay = new SvgOverlayPresenterAdapter(doc, locator);
    const executor = new DomAutoExecutorAdapter(doc, locator, extractor);

    const extracted = await extractor.extractActiveBoard();
    expect(extracted.kind).toBe('queens');
    const plan = solveUseCase.solveBoard(extracted);
    expect(plan.solution).toEqual(expectedSolution);

    // 1. Verify SVG Overlay Guide
    await overlay.presentGuide(extracted, plan);
    const svgEl = doc.getElementById('gridmaster-solution-overlay');
    expect(svgEl).not.toBeNull();
    expect(svgEl?.querySelectorAll('[data-guide-step="queen"]')).toHaveLength(5);

    // 2. Verify Closed-Loop Auto-Execution promotes all 5 target cells through X -> QUEEN
    const schedule = instantScheduler.schedule(plan.steps, 'instant-dev');
    await executor.execute(extracted, plan, schedule);

    const located = locator.locate(doc)!;
    const placedQueens: Array<{ row: number; col: number }> = [];
    for (let r = 0; r < board.size; r++) {
      for (let c = 0; c < board.size; c++) {
        if (extractor.cellHasQueen(located.cells[r]![c]!)) {
          placedQueens.push({ row: r, col: c });
        }
      }
    }
    expect({ kind: 'queens', queens: placedQueens }).toEqual(expectedSolution);

    await overlay.clearGuide();
    expect(doc.getElementById('gridmaster-solution-overlay')).toBeNull();
  });

  it('should extract LinkedIn Tango DOM (.lotka-grid + edge connectors =/x) inside a child game iframe and cycle Empty->SUN->MOON', async () => {
    const { board, expectedSolution } = loadFixtureBoard<TangoBoard>(
      'tango/tango-6x6-connectors.json',
    );
    const dom = new JSDOM(
      '<!DOCTYPE html><html><body><iframe id="game-frame"></iframe></body></html>',
      { url: 'https://www.linkedin.com/games/tango/' },
    );
    globalThis.MouseEvent = dom.window.MouseEvent;

    const topDoc = dom.window.document;
    const iframe = topDoc.getElementById('game-frame') as HTMLIFrameElement;
    const frameDoc = iframe.contentDocument!;
    frameDoc.body.innerHTML = '<div class="lotka-grid"></div>';
    const gridEl = frameDoc.querySelector<HTMLElement>('.lotka-grid')!;

    for (let r = 0; r < board.size; r++) {
      for (let c = 0; c < board.size; c++) {
        const cell = frameDoc.createElement('div');
        cell.className = 'lotka-cell';
        cell.dataset['row'] = String(r);
        cell.dataset['col'] = String(c);

        const given = board.grid[r]![c];
        if (given) {
          cell.classList.add('lotka-cell--locked');
          cell.dataset['symbol'] = given;
        } else {
          let state = 0; // 0 = empty, 1 = SUN, 2 = MOON
          cell.addEventListener('click', () => {
            state = (state + 1) % 3;
            if (state === 1) cell.dataset['symbol'] = 'SUN';
            else if (state === 2) cell.dataset['symbol'] = 'MOON';
            else delete cell.dataset['symbol'];
          });
        }

        // Attach right/bottom edge connectors matching this cell
        for (const conn of board.connectors) {
          if (conn.r1 === r && conn.c1 === c) {
            const edge = frameDoc.createElement('span');
            const dir = conn.r2 > r ? 'bottom' : 'right';
            edge.className = `lotka-cell-edge lotka-cell-edge--${dir}`;
            edge.textContent = conn.type === 'EQUAL' ? '=' : '×';
            cell.appendChild(edge);
          }
        }

        gridEl.appendChild(cell);
      }
    }

    const locator = new DomGridLocator();
    // Pass topDoc to prove DomGridLocator traverses into same-origin child game iframe!
    const extractor = new DomBoardExtractorAdapter(topDoc, locator);
    const executor = new DomAutoExecutorAdapter(topDoc, locator, extractor);

    const extracted = await extractor.extractActiveBoard();
    expect(extracted.kind).toBe('tango');
    const plan = solveUseCase.solveBoard(extracted);
    expect(plan.solution).toEqual(expectedSolution);

    const schedule = instantScheduler.schedule(plan.steps, 'instant-dev');
    await executor.execute(extracted, plan, schedule);

    const located = locator.locate(topDoc)!;
    const finalGrid = located.cells.map((row) =>
      row.map((cell) => extractor.detectTangoSymbol(cell)),
    );
    expect({ kind: 'tango', grid: finalGrid }).toEqual(expectedSolution);
  });

  it('should extract LinkedIn Zip DOM (.trail-grid + checkpoints + walls), draw SVG polyline, and simulate continuous drag', async () => {
    const { board, expectedSolution } = loadFixtureBoard<ZipBoard>(
      'zip/zip-5x5-walled.json',
    );
    const dom = new JSDOM('<!DOCTYPE html><html><body><div class="trail-grid"></div></body></html>', {
      url: 'https://www.linkedin.com/games/zip/',
    });
    globalThis.MouseEvent = dom.window.MouseEvent;

    const doc = dom.window.document;
    const gridEl = doc.querySelector<HTMLElement>('.trail-grid')!;
    const draggedCoords: Array<{ row: number; col: number }> = [];

    for (let r = 0; r < board.rows; r++) {
      for (let c = 0; c < board.cols; c++) {
        const cell = doc.createElement('div');
        cell.className = 'trail-cell';
        cell.dataset['row'] = String(r);
        cell.dataset['col'] = String(c);

        const cp = board.checkpoints.find((p) => p.row === r && p.col === c);
        if (cp) {
          const numSpan = doc.createElement('span');
          numSpan.className = 'trail-cell-number';
          numSpan.textContent = String(cp.number);
          cell.appendChild(numSpan);
        }

        const wallDirs: string[] = [];
        for (const w of board.walls) {
          if (w.r1 === r && w.c1 === c) {
            if (w.r2 === r && w.c2 === c + 1) wallDirs.push('right');
            if (w.r2 === r + 1 && w.c2 === c) wallDirs.push('bottom');
          }
        }
        if (wallDirs.length > 0) {
          cell.dataset['walls'] = wallDirs.join(',');
        }

        cell.addEventListener('mousedown', () => draggedCoords.push({ row: r, col: c }));
        cell.addEventListener('mousemove', () => draggedCoords.push({ row: r, col: c }));

        gridEl.appendChild(cell);
      }
    }

    const locator = new DomGridLocator();
    const extractor = new DomBoardExtractorAdapter(doc, locator);
    const overlay = new SvgOverlayPresenterAdapter(doc, locator);
    const executor = new DomAutoExecutorAdapter(doc, locator, extractor);

    const extracted = await extractor.extractActiveBoard();
    const plan = solveUseCase.solveBoard(extracted);
    expect(plan.solution).toEqual(expectedSolution);

    await overlay.presentGuide(extracted, plan);
    expect(doc.querySelectorAll('[data-guide-step="zip-path"] polyline')).toHaveLength(2);

    const schedule = instantScheduler.schedule(plan.steps, 'instant-dev');
    await executor.execute(extracted, plan, schedule);
    expect({ kind: 'zip', path: draggedCoords }).toEqual(expectedSolution);
  });

  it('should extract Mini Sudoku 6x6 DOM and enter missing digits via keyboard/numpad events', async () => {
    const { board, expectedSolution } = loadFixtureBoard<MiniSudokuBoard>(
      'mini-sudoku/mini-sudoku-6x6-standard.json',
    );
    const dom = new JSDOM(
      '<!DOCTYPE html><html><body><div class="mini-sudoku-grid"></div></body></html>',
      { url: 'https://www.linkedin.com/games/mini-sudoku/' },
    );
    globalThis.MouseEvent = dom.window.MouseEvent;
    globalThis.KeyboardEvent = dom.window.KeyboardEvent;

    const doc = dom.window.document;
    const gridEl = doc.querySelector<HTMLElement>('.mini-sudoku-grid')!;

    for (let r = 0; r < board.size; r++) {
      for (let c = 0; c < board.size; c++) {
        const cell = doc.createElement('div');
        cell.className = 'mini-sudoku-cell';
        cell.dataset['row'] = String(r);
        cell.dataset['col'] = String(c);

        const given = board.grid[r]![c];
        if (given !== null && given !== undefined) {
          cell.dataset['locked'] = 'true';
          cell.textContent = String(given);
        } else {
          cell.addEventListener('keydown', (ev) => {
            if (/^[1-6]$/.test(ev.key)) {
              cell.textContent = ev.key;
            }
          });
        }
        gridEl.appendChild(cell);
      }
    }

    const locator = new DomGridLocator();
    const extractor = new DomBoardExtractorAdapter(doc, locator);
    const overlay = new SvgOverlayPresenterAdapter(doc, locator, extractor);
    const executor = new DomAutoExecutorAdapter(doc, locator, extractor);

    const extracted = await extractor.extractActiveBoard();
    const plan = solveUseCase.solveBoard(extracted);
    expect(plan.solution).toEqual(expectedSolution);

    const schedule = instantScheduler.schedule(plan.steps, 'instant-dev');
    await executor.execute(extracted, plan, schedule);

    const located = locator.locate(doc)!;
    const finalDigits = located.cells.map((row) =>
      row.map((cell) => Number.parseInt(cell.textContent ?? '0', 10)),
    );
    expect({ kind: 'mini-sudoku', grid: finalDigits }).toEqual(expectedSolution);
    await overlay.clearGuide();
  });

  it('should render Mini Sudoku guide at 50% opacity and hide ONLY the specific cell guide when filled with the correct digit', async () => {
    const { board } = loadFixtureBoard<MiniSudokuBoard>(
      'mini-sudoku/mini-sudoku-6x6-standard.json',
    );
    const dom = new JSDOM(
      '<!DOCTYPE html><html><body><div class="mini-sudoku-grid"></div></body></html>',
      { url: 'https://www.linkedin.com/games/mini-sudoku/' },
    );
    const doc = dom.window.document;
    const gridEl = doc.querySelector<HTMLElement>('.mini-sudoku-grid')!;

    for (let r = 0; r < board.size; r++) {
      for (let c = 0; c < board.size; c++) {
        const cell = doc.createElement('div');
        cell.className = 'mini-sudoku-cell';
        cell.dataset['row'] = String(r);
        cell.dataset['col'] = String(c);
        cell.setAttribute('aria-label', `Linha ${r + 1}, Coluna ${c + 1}, vazio`);

        const given = board.grid[r]![c];
        if (given !== null && given !== undefined) {
          cell.dataset['locked'] = 'true';
          cell.textContent = String(given);
        }
        gridEl.appendChild(cell);
      }
    }

    const locator = new DomGridLocator();
    const extractor = new DomBoardExtractorAdapter(doc, locator);
    const overlay = new SvgOverlayPresenterAdapter(doc, locator, extractor);

    const extracted = await extractor.extractActiveBoard();
    const plan = solveUseCase.solveBoard(extracted);
    await overlay.presentGuide(extracted, plan);

    // Cell (0, 1) is initially empty and its correct digit in mini-sudoku-6x6-standard is 2
    const targetGuide = doc.querySelector<SVGGElement>(
      '[data-guide-step="mini-sudoku"][data-row="0"][data-col="1"]',
    )!;
    const neighborGuide = doc.querySelector<SVGGElement>(
      '[data-guide-step="mini-sudoku"][data-row="0"][data-col="3"]',
    )!;

    expect(targetGuide).not.toBeNull();
    expect(targetGuide.getAttribute('opacity')).toBe('0.5');
    expect(targetGuide.style.display).toBe('');
    expect(neighborGuide.style.display).toBe('');

    const located = locator.locate(doc)!;
    const cell01 = located.cells[0]![1]!;
    const cell03 = located.cells[0]![3]!;

    // 1. User enters a WRONG digit (5 instead of 2) -> guide MUST stay visible
    cell01.textContent = '5';
    await vi.waitFor(() => {
      expect(targetGuide.dataset['completed']).toBe('false');
      expect(targetGuide.style.display).toBe('');
    });

    // 2. User enters the CORRECT digit (2) -> ONLY (0,1)'s guide disappears!
    cell01.textContent = '2';
    await vi.waitFor(() => {
      expect(targetGuide.dataset['completed']).toBe('true');
      expect(targetGuide.style.display).toBe('none');
    });
    expect(neighborGuide.style.display).toBe('');

    // 3. User deletes/clears (0,1) -> (0,1)'s guide reappears!
    cell01.textContent = '';
    await vi.waitFor(() => {
      expect(targetGuide.dataset['completed']).toBe('false');
      expect(targetGuide.style.display).toBe('');
    });

    // 4. Also works if the game updates localized aria-label instead of textContent (e.g. "Linha 1, Coluna 4, 4")
    cell03.setAttribute('aria-label', 'Linha 1, Coluna 4, 4');
    await vi.waitFor(() => {
      expect(neighborGuide.dataset['completed']).toBe('true');
      expect(neighborGuide.style.display).toBe('none');
    });

    await overlay.clearGuide();
  });

  it('should detect obfuscated CSS-module Queens board (#queens-grid / [data-cell-idx]) with Portuguese aria-label colors', async () => {
    const { board, expectedSolution } = loadFixtureBoard<QueensBoard>(
      'queens/queens-5x5-standard.json',
    );
    const colorNamesPt = ['Lavanda', 'Coral', 'Esmeralda', 'Âmbar', 'Celeste'];
    const dom = new JSDOM(
      '<!DOCTYPE html><html><body><div id="queens-grid" class="_obfuscated_99a"></div></body></html>',
      { url: 'https://www.linkedin.com/games/view/queens/desktop/' },
    );
    const doc = dom.window.document;
    const gridEl = doc.getElementById('queens-grid')!;

    let idx = 0;
    for (let r = 0; r < board.size; r++) {
      for (let c = 0; c < board.size; c++) {
        const cell = doc.createElement('button');
        cell.className = '_cell_ab12';
        cell.dataset['cellIdx'] = String(idx++);
        const colorName = colorNamesPt[board.regions[r]![c]!]!;
        cell.setAttribute(
          'aria-label',
          `Célula vazia da cor ${colorName}, linha ${r + 1}, coluna ${c + 1}`,
        );
        gridEl.appendChild(cell);
      }
    }

    const extractor = new DomBoardExtractorAdapter(doc);
    const extracted = await extractor.extractActiveBoard();
    expect(extracted.kind).toBe('queens');
    const plan = solveUseCase.solveBoard(extracted);
    expect(plan.solution).toEqual(expectedSolution);
  });

  it('should detect obfuscated Zip (/trail/) and Tango (/lotka/) boards without legacy .trail-grid/.lotka-grid classes and parse 3px CSS wall borders', async () => {
    const { board, expectedSolution } = loadFixtureBoard<ZipBoard>(
      'zip/zip-5x5-walled.json',
    );
    // Notice URL uses LinkedIn's internal codename '/trail/' and container has NO .trail-grid class!
    const dom = new JSDOM(
      '<!DOCTYPE html><html><body><div class="_css_module_board_x7"></div></body></html>',
      { url: 'https://www.linkedin.com/games/view/trail/desktop/' },
    );
    const doc = dom.window.document;
    const gridEl = doc.querySelector<HTMLElement>('._css_module_board_x7')!;

    let idx = 0;
    for (let r = 0; r < board.rows; r++) {
      for (let c = 0; c < board.cols; c++) {
        const cell = doc.createElement('div');
        cell.dataset['cellIdx'] = String(idx++);
        cell.style.borderWidth = '1px';

        const cp = board.checkpoints.find((p) => p.row === r && p.col === c);
        if (cp) {
          cell.setAttribute('aria-label', `${cp.number}, linha ${r + 1}, coluna ${c + 1}`);
        } else {
          cell.setAttribute('aria-label', `vazio, linha ${r + 1}, coluna ${c + 1}`);
        }

        // Encode walls purely via 3px inline CSS border widths!
        for (const w of board.walls) {
          if (w.r1 === r && w.c1 === c) {
            if (w.r2 === r && w.c2 === c + 1) cell.style.borderRightWidth = '3px';
            if (w.r2 === r + 1 && w.c2 === c) cell.style.borderBottomWidth = '3px';
          }
        }
        gridEl.appendChild(cell);
      }
    }

    const extractor = new DomBoardExtractorAdapter(doc);
    const extracted = await extractor.extractActiveBoard();
    expect(extracted.kind).toBe('zip');
    const plan = solveUseCase.solveBoard(extracted);
    expect(plan.solution).toEqual(expectedSolution);
  });

  it('should NOT create false-positive Zip walls from uniform single-side CSS Grid borders (border-right/bottom: 3px) or display:none wall divs', async () => {
    const { board, expectedSolution } = loadFixtureBoard<ZipBoard>(
      'zip/zip-3x3-open-terminal.json',
    );
    const dom = new JSDOM(
      '<!DOCTYPE html><html><body><div id="trail-grid"></div></body></html>',
      { url: 'https://www.linkedin.com/games/zip/' },
    );
    const doc = dom.window.document;
    const gridEl = doc.getElementById('trail-grid')!;

    let idx = 0;
    for (let r = 0; r < board.rows; r++) {
      for (let c = 0; c < board.cols; c++) {
        const cell = doc.createElement('div');
        cell.className = 'trail-cell';
        cell.dataset['cellIdx'] = String(idx++);
        // Classic single-sided CSS gridlines that previously tricked top/left-only border sampling!
        cell.style.borderTopWidth = '0px';
        cell.style.borderLeftWidth = '0px';
        cell.style.borderRightWidth = '3px';
        cell.style.borderBottomWidth = '3px';

        // Pre-rendered hidden wall placeholders on all 4 sides
        for (const dir of ['top', 'right', 'bottom', 'left']) {
          const hiddenWall = doc.createElement('div');
          hiddenWall.className = `trail-cell-wall--${dir}`;
          hiddenWall.style.display = 'none';
          cell.appendChild(hiddenWall);
        }

        const cp = board.checkpoints.find((p) => p.row === r && p.col === c);
        if (cp) {
          const num = doc.createElement('span');
          num.className = 'trail-cell-number';
          num.textContent = String(cp.number);
          cell.appendChild(num);
        }

        gridEl.appendChild(cell);
      }
    }

    const extractor = new DomBoardExtractorAdapter(doc);
    const extracted = (await extractor.extractActiveBoard()) as ZipBoard;
    expect(extracted.walls).toHaveLength(0);

    const plan = solveUseCase.solveBoard(extracted);
    expect(plan.solution).toEqual(expectedSolution);
  });

  it('should extract Sumbreak 3x3 DOM, show ONLY 1 active step arrow at 50% opacity, and advance automatically to step 2/8 after merge 1', async () => {
    const { board } = loadFixtureBoard<SumbreakBoard>(
      'sumbreak/sumbreak-3x3-linkedin-print.json',
    );
    const dom = new JSDOM(
      '<!DOCTYPE html><html><body><div id="sumbreak-grid"></div></body></html>',
      { url: 'https://www.linkedin.com/games/sumbreak/' },
    );
    const doc = dom.window.document;
    const gridEl = doc.getElementById('sumbreak-grid')!;

    let idx = 0;
    for (let r = 0; r < board.rows; r++) {
      for (let c = 0; c < board.cols; c++) {
        const cell = doc.createElement('div');
        cell.className = 'sumbreak-cell';
        cell.dataset['cellIdx'] = String(idx++);
        const v = board.grid[r]![c];
        if (v !== null && v !== undefined) {
          const badge = doc.createElement('span');
          badge.textContent = String(v);
          cell.appendChild(badge);
        }
        gridEl.appendChild(cell);
      }
    }

    const locator = new DomGridLocator();
    const extractor = new DomBoardExtractorAdapter(doc, locator);
    const overlay = new SvgOverlayPresenterAdapter(doc, locator, extractor);

    const extracted = await extractor.extractActiveBoard();
    expect(extracted.kind).toBe('sumbreak');
    const plan = solveUseCase.solveBoard(extracted);
    const sol = plan.solution as SumbreakSolution;
    expect(sol.finalValue).toBe(16);
    expect(sol.moves).toHaveLength(8);

    await overlay.presentGuide(extracted, plan);

    const step1 = doc.querySelector<SVGGElement>(
      '[data-guide-step="sumbreak"][data-step-index="1"]',
    )!;
    const step2 = doc.querySelector<SVGGElement>(
      '[data-guide-step="sumbreak"][data-step-index="2"]',
    )!;

    expect(step1.getAttribute('opacity')).toBe('0.5');
    expect(step1.style.display).toBe('');
    expect(step1.dataset['active']).toBe('true');
    expect(step2.style.display).toBe('none');

    // Simulate user performing move 1 in the DOM: `from` becomes empty, `to` becomes `resultingValue`
    const located = locator.locate(doc)!;
    const mv1 = sol.moves[0]!;
    located.cells[mv1.from.row]![mv1.from.col]!.textContent = '';
    located.cells[mv1.to.row]![mv1.to.col]!.textContent = String(mv1.resultingValue);

    await vi.waitFor(() => {
      expect(step1.dataset['completed']).toBe('true');
      expect(step1.style.display).toBe('none');
      expect(step2.dataset['active']).toBe('true');
      expect(step2.style.display).toBe('');
    });

    await overlay.clearGuide();
  });

  it('should extract Patches 6x6 DOM purely from SVG shape geometry (dashed cross, vertical, square, horizontal) and auto-hide completed patch guide', async () => {
    const { board, expectedSolution } = loadFixtureBoard<PatchesBoard>(
      'patches/patches-6x6-linkedin-print.json',
    );
    const dom = new JSDOM(
      '<!DOCTYPE html><html><body><div id="patches-grid"></div><p>Complete cada forma para preencher a grade</p></body></html>',
      { url: 'https://www.linkedin.com/games/patches/' },
    );
    const doc = dom.window.document;
    const gridEl = doc.getElementById('patches-grid')!;

    for (let r = 0; r < board.rows; r++) {
      for (let c = 0; c < board.cols; c++) {
        const cell = doc.createElement('div');
        cell.dataset['row'] = String(r);
        cell.dataset['col'] = String(c);

        const clue = board.clues.find((cl) => cl.row === r && cl.col === c);
        if (clue) {
          // Build SVG matching Print 2's exact visual geometry WITHOUT data-shape attributes!
          let svgMarkup = '';
          if (clue.shape === 'ANY_RECT') {
            svgMarkup =
              '<svg><rect width="36" height="22" fill="#8b5cf6" stroke-dasharray="3 2"/><rect width="22" height="36" fill="#8b5cf6" stroke-dasharray="3 2"/></svg>';
          } else if (clue.shape === 'VERTICAL_RECT') {
            svgMarkup = '<svg><rect width="20" height="36" fill="#dc2626"/></svg>';
          } else if (clue.shape === 'SQUARE') {
            svgMarkup = '<svg><rect width="28" height="28" fill="#ea580c"/></svg>';
          } else {
            svgMarkup = '<svg><rect width="36" height="22" fill="#ca8a04"/></svg>';
          }
          cell.innerHTML =
            clue.targetArea !== null
              ? `${svgMarkup}<span>${clue.targetArea}</span>`
              : svgMarkup;
        }
        gridEl.appendChild(cell);
      }
    }

    const locator = new DomGridLocator();
    const extractor = new DomBoardExtractorAdapter(doc, locator);
    const overlay = new SvgOverlayPresenterAdapter(doc, locator, extractor);

    const extracted = await extractor.extractActiveBoard();
    expect(extracted.kind).toBe('patches');
    const plan = solveUseCase.solveBoard(extracted);
    expect(plan.solution).toEqual(expectedSolution);

    await overlay.presentGuide(extracted, plan);

    // Clue 0 covers (0,0)..(0,2)
    const patch0Guide = doc.querySelector<SVGGElement>(
      '[data-guide-step="patches"][data-clue-id="0"]',
    )!;
    const patch1Guide = doc.querySelector<SVGGElement>(
      '[data-guide-step="patches"][data-clue-id="1"]',
    )!;
    expect(patch0Guide.getAttribute('opacity')).toBe('0.5');
    expect(patch0Guide.style.display).toBe('');

    // Mark cells (0,0), (0,1), (0,2) as filled -> ONLY patch 0 guide disappears!
    const located = locator.locate(doc)!;
    located.cells[0]![0]!.dataset['filled'] = 'true';
    located.cells[0]![1]!.dataset['filled'] = 'true';
    located.cells[0]![2]!.dataset['filled'] = 'true';

    await vi.waitFor(() => {
      expect(patch0Guide.dataset['completed']).toBe('true');
      expect(patch0Guide.style.display).toBe('none');
    });
    expect(patch1Guide.style.display).toBe('');

    await overlay.clearGuide();
  });

  it('should extract 2048-style dual-layer Sumbreak boards with empty background slots, variable-diameter floating circles (1 < 2 < 4), and detached merged nodes', async () => {
    const { board } = loadFixtureBoard<SumbreakBoard>(
      'sumbreak/sumbreak-3x3-linkedin-print.json',
    );
    const dom = new JSDOM(
      `<!DOCTYPE html><html><body>
        <div class="board-wrapper">
          <div class="bg-slots-grid"></div>
          <div class="floating-circles-layer"></div>
        </div>
      </body></html>`,
      { url: 'https://www.linkedin.com/games/sumbreak/' },
    );
    const doc = dom.window.document;
    const wrapper = doc.querySelector<HTMLElement>('.board-wrapper')!;
    const bgGrid = doc.querySelector<HTMLElement>('.bg-slots-grid')!;
    const floatLayer = doc.querySelector<HTMLElement>('.floating-circles-layer')!;

    const mockRect = (el: HTMLElement, left: number, top: number, w: number, h: number): void => {
      el.getBoundingClientRect = () =>
        ({
          left,
          top,
          width: w,
          height: h,
          right: left + w,
          bottom: top + h,
          x: left,
          y: top,
          toJSON: () => ({}),
        }) as DOMRect;
    };

    mockRect(wrapper, 0, 0, 300, 300);
    mockRect(bgGrid, 0, 0, 300, 300);
    mockRect(floatLayer, 0, 0, 300, 300);

    // Layer 1: 9 completely EMPTY uniform 100x100 background drop-zone slots
    let idx = 0;
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const emptySlot = doc.createElement('div');
        emptySlot.dataset['cellIdx'] = String(idx++);
        mockRect(emptySlot, c * 100, r * 100, 100, 100);
        bgGrid.appendChild(emptySlot);
      }
    }

    // Layer 2: 9 sibling floating circles with DIFFERENT diameters (46px for 1, 62px for 2, 78px for 4)
    const circleAt = new Map<string, HTMLElement>();
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const val = board.grid[r]![c]!;
        const diameter = val === 1 ? 46 : val === 2 ? 62 : 78;
        const cx = c * 100 + 50;
        const cy = r * 100 + 50;

        const circle = doc.createElement('div');
        circle.className = '_floating_circle';
        const label = doc.createElement('span');
        label.textContent = String(val);
        circle.appendChild(label);

        mockRect(circle, cx - diameter / 2, cy - diameter / 2, diameter, diameter);
        mockRect(label, cx - 10, cy - 10, 20, 20);
        floatLayer.appendChild(circle);
        circleAt.set(`${r},${c}`, circle);
      }
    }

    const locator = new DomGridLocator();
    const extractor = new DomBoardExtractorAdapter(doc, locator);
    const overlay = new SvgOverlayPresenterAdapter(doc, locator, extractor);

    const extracted = (await extractor.extractActiveBoard()) as SumbreakBoard;
    expect(extracted.grid).toEqual(board.grid);

    const plan = solveUseCase.solveBoard(extracted);
    const sol = plan.solution as SumbreakSolution;
    expect(sol.finalValue).toBe(16);

    await overlay.presentGuide(extracted, plan);

    const step1 = doc.querySelector<SVGGElement>(
      '[data-guide-step="sumbreak"][data-step-index="1"]',
    )!;
    const step2 = doc.querySelector<SVGGElement>(
      '[data-guide-step="sumbreak"][data-step-index="2"]',
    )!;
    expect(step1.dataset['active']).toBe('true');
    expect(step2.style.display).toBe('none');

    // Simulate real LinkedIn merge: `from` floating circle is REMOVED from DOM, `to` circle updates value
    const mv1 = sol.moves[0]!;
    circleAt.get(`${mv1.from.row},${mv1.from.col}`)!.remove();
    circleAt.get(`${mv1.to.row},${mv1.to.col}`)!.querySelector('span')!.textContent = String(
      mv1.resultingValue,
    );

    await vi.waitFor(() => {
      expect(step1.dataset['completed']).toBe('true');
      expect(step1.style.display).toBe('none');
      expect(step2.dataset['active']).toBe('true');
      expect(step2.style.display).toBe('');
    });

    await overlay.clearGuide();
  });
});
