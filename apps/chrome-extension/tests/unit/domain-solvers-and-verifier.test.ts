import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  InvalidBoardError,
  InvalidSolutionDomainError,
  type MiniSudokuBoard,
  type MiniSudokuSolution,
  MiniSudokuSolver,
  type PuzzleBoard,
  type PuzzleSolution,
  type QueensBoard,
  type QueensSolution,
  QueensSolver,
  SolutionVerifier,
  type TangoBoard,
  type TangoSolution,
  TangoSolver,
  UnsolvableBoardError,
  type ZipBoard,
  type ZipSolution,
  ZipSolver,
} from '../../src/domain/index.js';

interface CanonicalFixture<B extends PuzzleBoard = PuzzleBoard, S extends PuzzleSolution = PuzzleSolution> {
  readonly id: string;
  readonly description: string;
  readonly expectValid: boolean;
  readonly board: B;
  readonly expectedSolution?: S;
}

const currentDir = dirname(fileURLToPath(import.meta.url));
const fixturesRoot = resolve(currentDir, '../../../../test-fixtures/puzzles');

function loadCategoryFixtures<B extends PuzzleBoard, S extends PuzzleSolution>(
  category: string,
): CanonicalFixture<B, S>[] {
  const dir = join(fixturesRoot, category);
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort();
  return files.map((file) => {
    const raw = readFileSync(join(dir, file), 'utf-8');
    return JSON.parse(raw) as CanonicalFixture<B, S>;
  });
}

describe('Domain Solvers & SolutionVerifier — Canonical Fixtures', () => {
  const verifier = new SolutionVerifier();
  const queensSolver = new QueensSolver();
  const tangoSolver = new TangoSolver();
  const zipSolver = new ZipSolver();
  const miniSudokuSolver = new MiniSudokuSolver();

  // Warm-up JIT before strict < 5ms assertions
  it('should warm up solver JIT cleanly', () => {
    const q = loadCategoryFixtures<QueensBoard, QueensSolution>('queens').find((f) => f.expectValid)!;
    const t = loadCategoryFixtures<TangoBoard, TangoSolution>('tango').find((f) => f.expectValid)!;
    const z = loadCategoryFixtures<ZipBoard, ZipSolution>('zip').find((f) => f.expectValid)!;
    const m = loadCategoryFixtures<MiniSudokuBoard, MiniSudokuSolution>('mini-sudoku').find((f) => f.expectValid)!;
    expect(queensSolver.solve(q.board)).toBeDefined();
    expect(tangoSolver.solve(t.board)).toBeDefined();
    expect(zipSolver.solve(z.board)).toBeDefined();
    expect(miniSudokuSolver.solve(m.board)).toBeDefined();
  });

  describe('QueensSolver', () => {
    const fixtures = loadCategoryFixtures<QueensBoard, QueensSolution>('queens');

    for (const fx of fixtures) {
      if (fx.expectValid) {
        it(`should solve '${fx.id}' uniquely in < 5ms and pass SolutionVerifier`, () => {
          const t0 = performance.now();
          const solution = queensSolver.solve(fx.board);
          const elapsedMs = performance.now() - t0;

          expect(solution).toEqual(fx.expectedSolution);
          expect(() => verifier.verify(fx.board, solution)).not.toThrow();
          expect(queensSolver.countSolutions(fx.board, 2)).toBe(1);
          expect(elapsedMs).toBeLessThan(5);
        });
      } else {
        it(`should reject unsolvable fixture '${fx.id}' with UnsolvableBoardError`, () => {
          expect(() => queensSolver.solve(fx.board)).toThrow(UnsolvableBoardError);
        });
      }
    }

    it('should preserve pre-placed fixedQueens and avoid blockedCells', () => {
      const fx = fixtures.find((f) => f.id === 'queens-5x5-standard')!;
      const boardWithGivens: QueensBoard = {
        ...fx.board,
        fixedQueens: [{ row: 0, col: 1 }],
        blockedCells: [{ row: 0, col: 0 }, { row: 1, col: 0 }],
      };
      const sol = queensSolver.solve(boardWithGivens);
      expect(sol).toEqual(fx.expectedSolution);
      expect(() => verifier.verify(boardWithGivens, sol)).not.toThrow();
    });

    it('should throw InvalidBoardError when board dimensions or regions are malformed', () => {
      const malformed: QueensBoard = {
        kind: 'queens',
        size: 3,
        regions: [
          [0, 0, 0],
          [1, 1, 1],
          [1, 1, 1], // missing region 2!
        ],
      };
      expect(() => queensSolver.solve(malformed)).toThrow(InvalidBoardError);
    });
  });

  describe('TangoSolver', () => {
    const fixtures = loadCategoryFixtures<TangoBoard, TangoSolution>('tango');

    for (const fx of fixtures) {
      if (fx.expectValid) {
        it(`should solve '${fx.id}' uniquely in < 5ms and pass SolutionVerifier`, () => {
          const t0 = performance.now();
          const solution = tangoSolver.solve(fx.board);
          const elapsedMs = performance.now() - t0;

          expect(solution).toEqual(fx.expectedSolution);
          expect(() => verifier.verify(fx.board, solution)).not.toThrow();
          expect(tangoSolver.countSolutions(fx.board, 2)).toBe(1);
          expect(elapsedMs).toBeLessThan(5);
        });
      } else {
        it(`should reject contradictory fixture '${fx.id}' with UnsolvableBoardError`, () => {
          expect(() => tangoSolver.solve(fx.board)).toThrow(UnsolvableBoardError);
        });
      }
    }

    it('should throw InvalidBoardError when Tango size is odd', () => {
      const oddBoard: TangoBoard = {
        kind: 'tango',
        size: 5,
        grid: Array.from({ length: 5 }, () => Array(5).fill(null)),
        connectors: [],
      };
      expect(() => tangoSolver.solve(oddBoard)).toThrow(InvalidBoardError);
    });
  });

  describe('ZipSolver', () => {
    const fixtures = loadCategoryFixtures<ZipBoard, ZipSolution>('zip');

    for (const fx of fixtures) {
      if (fx.expectValid) {
        it(`should solve '${fx.id}' uniquely in < 5ms and pass SolutionVerifier`, () => {
          const t0 = performance.now();
          const solution = zipSolver.solve(fx.board);
          const elapsedMs = performance.now() - t0;

          expect(solution).toEqual(fx.expectedSolution);
          expect(() => verifier.verify(fx.board, solution)).not.toThrow();
          expect(zipSolver.countSolutions(fx.board, 2)).toBe(1);
          expect(elapsedMs).toBeLessThan(5);
        });
      } else {
        it(`should reject disconnected fixture '${fx.id}' with UnsolvableBoardError`, () => {
          expect(() => zipSolver.solve(fx.board)).toThrow(UnsolvableBoardError);
        });
      }
    }

    it('should throw InvalidBoardError when checkpoint sequence has a gap', () => {
      const badCp: ZipBoard = {
        kind: 'zip',
        rows: 2,
        cols: 2,
        checkpoints: [
          { number: 1, row: 0, col: 0 },
          { number: 3, row: 1, col: 1 },
        ],
        walls: [],
      };
      expect(() => zipSolver.solve(badCp)).toThrow(InvalidBoardError);
    });
  });

  describe('MiniSudokuSolver', () => {
    const fixtures = loadCategoryFixtures<MiniSudokuBoard, MiniSudokuSolution>('mini-sudoku');

    for (const fx of fixtures) {
      if (fx.expectValid) {
        it(`should solve '${fx.id}' uniquely in < 5ms and pass SolutionVerifier`, () => {
          const t0 = performance.now();
          const solution = miniSudokuSolver.solve(fx.board);
          const elapsedMs = performance.now() - t0;

          expect(solution).toEqual(fx.expectedSolution);
          expect(() => verifier.verify(fx.board, solution)).not.toThrow();
          expect(miniSudokuSolver.countSolutions(fx.board, 2)).toBe(1);
          expect(elapsedMs).toBeLessThan(5);
        });
      } else {
        it(`should reject conflicting givens in '${fx.id}' with UnsolvableBoardError`, () => {
          expect(() => miniSudokuSolver.solve(fx.board)).toThrow(
            UnsolvableBoardError,
          );
        });
      }
    }
  });

  describe('SolutionVerifier — Tamper & Zero-Error Invariant Detection', () => {
    it('should detect diagonally touching queens', () => {
      const fx = loadCategoryFixtures<QueensBoard, QueensSolution>('queens')[0]!;
      // Queens at (0,0) and (1,1) touch diagonally even if rows/cols differ
      const tampered: QueensSolution = {
        kind: 'queens',
        queens: [
          { row: 0, col: 0 },
          { row: 1, col: 1 },
          { row: 2, col: 4 },
          { row: 3, col: 2 },
          { row: 4, col: 3 },
        ],
      };
      expect(() => verifier.verify(fx.board, tampered)).toThrow(
        InvalidSolutionDomainError,
      );
    });

    it('should detect violated Tango connector or symbol imbalance', () => {
      const fx = loadCategoryFixtures<TangoBoard, TangoSolution>('tango').find(
        (f) => f.id === 'tango-6x6-connectors',
      )!;
      const validGrid = fx.expectedSolution!.grid.map((r) => [...r]);
      // Swap two cells in row 0 to violate connector/givens
      validGrid[0]![4] = 'SUN';
      validGrid[0]![3] = 'MOON';
      expect(() =>
        verifier.verify(fx.board, { kind: 'tango', grid: validGrid }),
      ).toThrow(InvalidSolutionDomainError);
    });

    it('should detect Zip wall crossing', () => {
      const board: ZipBoard = {
        kind: 'zip',
        rows: 2,
        cols: 2,
        checkpoints: [
          { number: 1, row: 0, col: 0 },
          { number: 2, row: 1, col: 0 },
        ],
        walls: [{ r1: 0, c1: 0, r2: 0, c2: 1 }],
      };
      const wallCrossingSolution: ZipSolution = {
        kind: 'zip',
        path: [
          { row: 0, col: 0 },
          { row: 0, col: 1 }, // crosses wall!
          { row: 1, col: 1 },
          { row: 1, col: 0 },
        ],
      };
      expect(() => verifier.verify(board, wallCrossingSolution)).toThrow(
        InvalidSolutionDomainError,
      );
    });

    it('should detect overwritten given digit in Mini Sudoku', () => {
      const fx = loadCategoryFixtures<MiniSudokuBoard, MiniSudokuSolution>('mini-sudoku').find(
        (f) => f.id === 'mini-sudoku-6x6-standard',
      )!;
      // Rotate digits +1 mod 6: still a valid Latin/Sudoku grid, BUT violates original givens!
      const solGrid = fx.expectedSolution!.grid.map((row) =>
        row.map((d) => (d % 6) + 1),
      );
      expect(() =>
        verifier.verify(fx.board, { kind: 'mini-sudoku', grid: solGrid }),
      ).toThrow(InvalidSolutionDomainError);
    });
  });
});
