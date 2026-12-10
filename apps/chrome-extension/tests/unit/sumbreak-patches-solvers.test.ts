import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SolvePuzzleUseCase } from '../../src/application/index.js';
import {
  InvalidSolutionDomainError,
  type PatchesBoard,
  type PatchesSolution,
  PatchesSolver,
  SolutionVerifier,
  type SumbreakBoard,
  type SumbreakSolution,
  SumbreakSolver,
  UnsolvableBoardError,
} from '../../src/domain/index.js';

const currentDir = dirname(fileURLToPath(import.meta.url));
const fixturesRoot = resolve(currentDir, '../../../../test-fixtures/puzzles');

interface Fixture<B> {
  readonly id: string;
  readonly expectValid: boolean;
  readonly board: B;
  readonly expectedSolution?: PatchesSolution;
  readonly expectedFinalValue?: number;
  readonly expectedMoveCount?: number;
}

function load<B>(category: string): Fixture<B>[] {
  const dir = join(fixturesRoot, category);
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf-8')) as Fixture<B>);
}

describe('Phase 2.5 — Sumbreak & Patches Solvers', () => {
  const verifier = new SolutionVerifier();
  const sumbreak = new SumbreakSolver();
  const patches = new PatchesSolver();

  describe('SumbreakSolver', () => {
    for (const fx of load<SumbreakBoard>('sumbreak')) {
      if (fx.expectValid) {
        it(`should reduce '${fx.id}' to a single tile in < 5ms and pass SolutionVerifier`, () => {
          sumbreak.solve(fx.board); // JIT warm-up
          const t0 = performance.now();
          const sol = sumbreak.solve(fx.board);
          const elapsed = performance.now() - t0;

          expect(sol.finalValue).toBe(fx.expectedFinalValue);
          expect(sol.moves).toHaveLength(fx.expectedMoveCount!);
          expect(() => verifier.verify(fx.board, sol)).not.toThrow();
          expect(elapsed).toBeLessThan(5);
        });
      } else {
        it(`should reject '${fx.id}' with UnsolvableBoardError`, () => {
          expect(() => sumbreak.solve(fx.board)).toThrow(UnsolvableBoardError);
        });
      }
    }

    it('should avoid the trap in the LinkedIn print: merging the right-column 1s downward dead-ends', () => {
      const fx = load<SumbreakBoard>('sumbreak').find(
        (f) => f.id === 'sumbreak-3x3-linkedin-print',
      )!;
      // Start from the trap state: (0,2)[1] dragged DOWN onto (1,2)[1] -> (1,2)=2
      const trapped: SumbreakBoard = {
        ...fx.board,
        grid: [
          [1, 2, null],
          [1, 2, 2],
          [2, 2, 4],
        ],
      };
      // Solver must still decide correctly (either solve or prove unsolvable) — never loop
      let outcome: 'solved' | 'unsolvable';
      try {
        const sol = sumbreak.solve(trapped);
        verifier.verify(trapped, sol);
        outcome = 'solved';
      } catch (e) {
        expect(e).toBeInstanceOf(UnsolvableBoardError);
        outcome = 'unsolvable';
      }
      expect(['solved', 'unsolvable']).toContain(outcome);
    });

    it('should support +N and xN modifier wildcard tiles', () => {
      const board: SumbreakBoard = {
        kind: 'sumbreak',
        rows: 1,
        cols: 3,
        grid: [[3, null, 6]],
        modifiers: [{ row: 0, col: 1, op: 'ADD', amount: 3 }],
      };
      const sol = sumbreak.solve(board);
      expect(sol.finalValue).toBe(12);
      expect(() => verifier.verify(board, sol)).not.toThrow();
    });

    it('should detect a tampered move merging unequal tiles', () => {
      const board = load<SumbreakBoard>('sumbreak')[0]!.board;
      const tampered: SumbreakSolution = {
        kind: 'sumbreak',
        moves: [{ from: { row: 0, col: 0 }, to: { row: 0, col: 1 }, resultingValue: 3 }],
        finalCell: { row: 0, col: 1 },
        finalValue: 3,
      };
      expect(() => verifier.verify(board, tampered)).toThrow(InvalidSolutionDomainError);
    });
  });

  describe('PatchesSolver', () => {
    for (const fx of load<PatchesBoard>('patches')) {
      if (fx.expectValid) {
        it(`should partition '${fx.id}' uniquely in < 5ms and pass SolutionVerifier`, () => {
          patches.solve(fx.board);
          const t0 = performance.now();
          const sol = patches.solve(fx.board);
          const elapsed = performance.now() - t0;

          expect(sol).toEqual(fx.expectedSolution);
          expect(() => verifier.verify(fx.board, sol)).not.toThrow();
          expect(patches.countSolutions(fx.board, 2)).toBe(1);
          expect(elapsed).toBeLessThan(5);
        });
      } else {
        it(`should reject '${fx.id}' with UnsolvableBoardError`, () => {
          expect(() => patches.solve(fx.board)).toThrow(UnsolvableBoardError);
        });
      }
    }

    it('should detect a SQUARE clue drawn as a non-square rectangle', () => {
      const fx = load<PatchesBoard>('patches').find((f) => f.id === 'patches-6x6-linkedin-print')!;
      const bad = fx.expectedSolution!.patches.map((p) =>
        p.clueId === 3 ? { ...p, bottom: 0 } : p,
      );
      expect(() => verifier.verify(fx.board, { kind: 'patches', patches: bad })).toThrow(
        InvalidSolutionDomainError,
      );
    });
  });

  describe('SolvePuzzleUseCase integration', () => {
    const useCase = new SolvePuzzleUseCase();

    it('should emit one MERGE_SUMBREAK_PAIR step per move with stepIndex/totalSteps', () => {
      const board = load<SumbreakBoard>('sumbreak').find(
        (f) => f.id === 'sumbreak-3x3-linkedin-print',
      )!.board;
      const plan = useCase.solveBoard(board);
      expect(plan.steps).toHaveLength(8);
      expect(plan.steps[0]).toMatchObject({ type: 'MERGE_SUMBREAK_PAIR', stepIndex: 1, totalSteps: 8 });
    });

    it('should emit one DRAW_PATCH_RECT step per clue', () => {
      const board = load<PatchesBoard>('patches').find(
        (f) => f.id === 'patches-6x6-linkedin-print',
      )!.board;
      const plan = useCase.solveBoard(board);
      expect(plan.steps).toHaveLength(12);
      expect(plan.steps.every((s) => s.type === 'DRAW_PATCH_RECT')).toBe(true);
    });
  });
});
