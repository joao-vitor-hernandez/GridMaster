import type { PuzzleBoard, SolutionPlan, SolutionStep } from '../../domain/types.js';

export interface ScheduledStep {
  readonly step: SolutionStep;
  /** Milliseconds to wait immediately before starting this step */
  readonly delayBeforeMs: number;
  /** Action execution duration in milliseconds (e.g., swipe duration for Zip, press duration for taps) */
  readonly durationMs: number;
  /** Cumulative elapsed time from plan start when this step completes */
  readonly cumulativeEndMs: number;
}

export interface ScheduledExecutionPlan {
  readonly profileName: CadenceProfileName;
  readonly initialReactionDelayMs: number;
  readonly steps: ReadonlyArray<ScheduledStep>;
  readonly estimatedTotalDurationMs: number;
}

export type CadenceProfileName = 'fast-human' | 'natural' | 'instant-dev';

/**
 * Hexagonal Input/Extraction Port — implemented by DOM Extractor (Chrome) or Vision Extractor (Android).
 */
export interface BoardExtractorPort {
  extractActiveBoard(): Promise<PuzzleBoard>;
}

/**
 * Hexagonal Output Port for Store-Compliant Visual Overlay Mode.
 */
export interface SolutionPresenterPort {
  presentGuide(board: PuzzleBoard, plan: SolutionPlan): Promise<void>;
  clearGuide(): Promise<void>;
}

/**
 * Hexagonal Output Port for Automated Execution Mode (Dev / Local builds).
 */
export interface SolutionExecutorPort {
  execute(
    board: PuzzleBoard,
    plan: SolutionPlan,
    schedule: ScheduledExecutionPlan,
    signal?: AbortSignal,
  ): Promise<void>;
}
