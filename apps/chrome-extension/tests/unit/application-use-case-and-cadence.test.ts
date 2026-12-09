import { describe, expect, it } from 'vitest';
import {
  type BoardExtractorPort,
  HumanCadenceScheduler,
  SolvePuzzleUseCase,
} from '../../src/application/index.js';
import {
  InvalidSolutionDomainError,
  type QueensBoard,
  type QueensSolver,
} from '../../src/domain/index.js';

describe('Application Layer — SolvePuzzleUseCase & HumanCadenceScheduler', () => {
  const sampleQueensBoard: QueensBoard = {
    kind: 'queens',
    size: 5,
    regions: [
      [0, 0, 0, 0, 0],
      [0, 0, 0, 1, 0],
      [2, 0, 0, 1, 1],
      [2, 0, 3, 1, 1],
      [2, 2, 3, 3, 4],
    ],
    fixedQueens: [
      { row: 0, col: 1 },
      { row: 4, col: 4 },
    ],
  };

  it('should omit already pre-placed givens from generated SolutionPlan delta steps', async () => {
    const useCase = new SolvePuzzleUseCase();
    const mockExtractor: BoardExtractorPort = {
      extractActiveBoard: async () => sampleQueensBoard,
    };

    const { plan } = await useCase.extractAndSolve(mockExtractor);

    expect(plan.puzzleType).toBe('queens');
    // 5 total queens minus 2 fixedQueens = 3 actionable PLACE_QUEEN steps
    expect(plan.steps).toHaveLength(3);
    expect(plan.steps).toEqual([
      { type: 'PLACE_QUEEN', target: { row: 1, col: 3 } },
      { type: 'PLACE_QUEEN', target: { row: 2, col: 0 } },
      { type: 'PLACE_QUEEN', target: { row: 3, col: 2 } },
    ]);
    expect(plan.solveDurationMs).toBeGreaterThanOrEqual(0);
  });

  it('should abort and throw InvalidSolutionDomainError if a faulty solver ever violates rules', () => {
    const brokenQueensSolver = {
      solve: () => ({
        kind: 'queens' as const,
        queens: [
          { row: 0, col: 0 },
          { row: 0, col: 1 }, // duplicate row 0!
          { row: 2, col: 2 },
          { row: 3, col: 3 },
          { row: 4, col: 4 },
        ],
      }),
    } as unknown as QueensSolver;

    const useCase = new SolvePuzzleUseCase({ queensSolver: brokenQueensSolver });
    expect(() => useCase.solveBoard(sampleQueensBoard)).toThrow(
      InvalidSolutionDomainError,
    );
  });

  it('should schedule deterministic humanized cadence preventing 0:00s bot signatures', () => {
    // Deterministic pseudo-random sequence (0.5 constant)
    const scheduler = new HumanCadenceScheduler(() => 0.5);
    const useCase = new SolvePuzzleUseCase();
    const plan = useCase.solveBoard(sampleQueensBoard);

    const schedule = scheduler.schedule(plan.steps, 'fast-human');

    expect(schedule.profileName).toBe('fast-human');
    expect(schedule.initialReactionDelayMs).toBeGreaterThanOrEqual(1100);
    expect(schedule.initialReactionDelayMs).toBeLessThanOrEqual(1650);
    expect(schedule.steps).toHaveLength(3);
    expect(schedule.steps[0]!.delayBeforeMs).toBe(schedule.initialReactionDelayMs);
    expect(schedule.estimatedTotalDurationMs).toBeGreaterThan(1300);
    expect(schedule.estimatedTotalDurationMs).toBe(
      schedule.steps[schedule.steps.length - 1]!.cumulativeEndMs,
    );
  });

  it('should scale swipe duration proportionally to path length for Zip steps and allow instant-dev profile', () => {
    const scheduler = new HumanCadenceScheduler(() => 0.5);
    const zipSteps = [
      {
        type: 'SWIPE_ZIP_PATH' as const,
        path: Array.from({ length: 25 }, (_, i) => ({
          row: Math.trunc(i / 5),
          col: i % 5,
        })),
      },
    ];

    const fastSchedule = scheduler.schedule(zipSteps, 'fast-human');
    // 24 transitions * ~40ms = ~960ms swipe + ~1375ms reaction
    expect(fastSchedule.steps[0]!.durationMs).toBeGreaterThanOrEqual(24 * 32);
    expect(fastSchedule.steps[0]!.durationMs).toBeLessThanOrEqual(24 * 48);

    const instantSchedule = scheduler.schedule(zipSteps, 'instant-dev');
    expect(instantSchedule.estimatedTotalDurationMs).toBe(0);
  });
});
