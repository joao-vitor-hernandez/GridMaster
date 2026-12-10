import {
  MiniSudokuSolver,
  PatchesSolver,
  QueensSolver,
  SolutionVerifier,
  SumbreakSolver,
  TangoSolver,
  ZipSolver,
} from '../../domain/index.js';
import type {
  MiniSudokuBoard,
  MiniSudokuSolution,
  PatchesBoard,
  PatchesSolution,
  PuzzleBoard,
  PuzzleSolution,
  QueensBoard,
  QueensSolution,
  SolutionPlan,
  SolutionStep,
  SumbreakSolution,
  TangoBoard,
  TangoSolution,
  ZipSolution,
} from '../../domain/types.js';
import type { BoardExtractorPort } from '../ports/Ports.js';

/**
 * Primary Application Use Case: Orchestrates deterministic solving across all 6
 * logic puzzle engines, mandatory mathematical double-verification, and minimal
 * delta action generation.
 */
export class SolvePuzzleUseCase {
  private readonly queensSolver: QueensSolver;
  private readonly tangoSolver: TangoSolver;
  private readonly zipSolver: ZipSolver;
  private readonly miniSudokuSolver: MiniSudokuSolver;
  private readonly sumbreakSolver: SumbreakSolver;
  private readonly patchesSolver: PatchesSolver;
  private readonly verifier: SolutionVerifier;

  public constructor(deps?: {
    queensSolver?: QueensSolver;
    tangoSolver?: TangoSolver;
    zipSolver?: ZipSolver;
    miniSudokuSolver?: MiniSudokuSolver;
    sumbreakSolver?: SumbreakSolver;
    patchesSolver?: PatchesSolver;
    verifier?: SolutionVerifier;
  }) {
    this.queensSolver = deps?.queensSolver ?? new QueensSolver();
    this.tangoSolver = deps?.tangoSolver ?? new TangoSolver();
    this.zipSolver = deps?.zipSolver ?? new ZipSolver();
    this.miniSudokuSolver = deps?.miniSudokuSolver ?? new MiniSudokuSolver();
    this.sumbreakSolver = deps?.sumbreakSolver ?? new SumbreakSolver();
    this.patchesSolver = deps?.patchesSolver ?? new PatchesSolver();
    this.verifier = deps?.verifier ?? new SolutionVerifier();
  }

  public solveBoard(board: PuzzleBoard): SolutionPlan {
    const t0 = performance.now();
    let solution: PuzzleSolution;

    switch (board.kind) {
      case 'queens':
        solution = this.queensSolver.solve(board);
        break;
      case 'tango':
        solution = this.tangoSolver.solve(board);
        break;
      case 'zip':
        solution = this.zipSolver.solve(board);
        break;
      case 'mini-sudoku':
        solution = this.miniSudokuSolver.solve(board);
        break;
      case 'sumbreak':
        solution = this.sumbreakSolver.solve(board);
        break;
      case 'patches':
        solution = this.patchesSolver.solve(board);
        break;
    }

    // Mandatory Zero-Error Invariant Check BEFORE producing any actionable step
    this.verifier.verify(board, solution);

    const steps = this.buildDeltaSteps(board, solution);
    const solveDurationMs = Number((performance.now() - t0).toFixed(3));

    return {
      puzzleType: board.kind,
      solution,
      steps,
      solveDurationMs,
    };
  }

  public async extractAndSolve(
    extractor: BoardExtractorPort,
  ): Promise<{ readonly board: PuzzleBoard; readonly plan: SolutionPlan }> {
    const board = await extractor.extractActiveBoard();
    const plan = this.solveBoard(board);
    return { board, plan };
  }

  private buildDeltaSteps(
    board: PuzzleBoard,
    solution: PuzzleSolution,
  ): ReadonlyArray<SolutionStep> {
    switch (board.kind) {
      case 'queens':
        return this.buildQueensSteps(board, solution as QueensSolution);
      case 'tango':
        return this.buildTangoSteps(board, solution as TangoSolution);
      case 'zip':
        return [{ type: 'SWIPE_ZIP_PATH', path: (solution as ZipSolution).path }];
      case 'mini-sudoku':
        return this.buildMiniSudokuSteps(board, solution as MiniSudokuSolution);
      case 'sumbreak':
        return this.buildSumbreakSteps(solution as SumbreakSolution);
      case 'patches':
        return this.buildPatchesSteps(board, solution as PatchesSolution);
    }
  }

  private buildQueensSteps(
    board: QueensBoard,
    solution: QueensSolution,
  ): SolutionStep[] {
    const fixed = new Set(
      (board.fixedQueens ?? []).map((q) => `${q.row},${q.col}`),
    );
    const steps: SolutionStep[] = [];
    for (const q of solution.queens) {
      if (!fixed.has(`${q.row},${q.col}`)) {
        steps.push({ type: 'PLACE_QUEEN', target: q });
      }
    }
    return steps;
  }

  private buildTangoSteps(
    board: TangoBoard,
    solution: TangoSolution,
  ): SolutionStep[] {
    const steps: SolutionStep[] = [];
    for (let r = 0; r < board.size; r++) {
      for (let c = 0; c < board.size; c++) {
        const given = board.grid[r]?.[c];
        if (given === null || given === undefined) {
          steps.push({
            type: 'PLACE_TANGO_SYMBOL',
            target: { row: r, col: c },
            symbol: solution.grid[r]![c]!,
          });
        }
      }
    }
    return steps;
  }

  private buildMiniSudokuSteps(
    board: MiniSudokuBoard,
    solution: MiniSudokuSolution,
  ): SolutionStep[] {
    const steps: SolutionStep[] = [];
    for (let r = 0; r < board.size; r++) {
      for (let c = 0; c < board.size; c++) {
        const given = board.grid[r]?.[c];
        if (given === null || given === undefined) {
          steps.push({
            type: 'PLACE_SUDOKU_DIGIT',
            target: { row: r, col: c },
            digit: solution.grid[r]![c]!,
          });
        }
      }
    }
    return steps;
  }

  private buildSumbreakSteps(solution: SumbreakSolution): SolutionStep[] {
    const total = solution.moves.length;
    return solution.moves.map((mv, idx) => ({
      type: 'MERGE_SUMBREAK_PAIR',
      from: mv.from,
      to: mv.to,
      resultingValue: mv.resultingValue,
      stepIndex: idx + 1,
      totalSteps: total,
    }));
  }

  private buildPatchesSteps(
    board: PatchesBoard,
    solution: PatchesSolution,
  ): SolutionStep[] {
    const clueById = new Map(board.clues.map((c) => [c.id, c]));
    return solution.patches.map((patch) => ({
      type: 'DRAW_PATCH_RECT',
      patch,
      clue: clueById.get(patch.clueId)!,
    }));
  }
}
