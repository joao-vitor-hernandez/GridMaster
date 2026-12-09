import type { CadenceProfileName } from '../../application/ports/Ports.js';
import type { PuzzleType } from '../../domain/types.js';

export type ExecutionMode = 'guide-overlay' | 'auto-execute';

export interface ExtensionPreferences {
  readonly mode: ExecutionMode;
  readonly cadenceProfile: CadenceProfileName;
}

export const DEFAULT_PREFERENCES: ExtensionPreferences = {
  mode: 'guide-overlay',
  cadenceProfile: 'fast-human',
};

export const PREFS_STORAGE_KEY = 'gridmaster_prefs';
export const STATS_STORAGE_KEY = 'gridmaster_stats';

export interface ExtensionStats {
  readonly totalSolved: number;
  readonly lastSolvedPuzzle?: PuzzleType;
  readonly lastSolveMs?: number;
}

export interface DetectedPuzzleSummary {
  readonly puzzleType: PuzzleType;
  readonly rows: number;
  readonly cols: number;
}

export type ContentScriptRequest =
  | { readonly type: 'INSPECT_ACTIVE_PUZZLE' }
  | {
      readonly type: 'RUN_SOLVER';
      readonly mode: ExecutionMode;
      readonly cadenceProfile: CadenceProfileName;
    }
  | { readonly type: 'CLEAR_OR_ABORT' };

export type InspectPuzzleResponse =
  | { readonly ok: true; readonly detected: DetectedPuzzleSummary | null }
  | { readonly ok: false; readonly error: string };

export type RunSolverResponse =
  | {
      readonly ok: true;
      readonly puzzleType: PuzzleType;
      readonly rows: number;
      readonly cols: number;
      readonly stepCount: number;
      readonly solveDurationMs: number;
      readonly estimatedTotalDurationMs: number;
      readonly mode: ExecutionMode;
    }
  | { readonly ok: false; readonly error: string };

export type ServiceWorkerMessage =
  | {
      readonly type: 'RECORD_SOLVED';
      readonly tabId?: number;
      readonly puzzleType: PuzzleType;
      readonly solveDurationMs: number;
    }
  | { readonly type: 'CLEAR_BADGE'; readonly tabId?: number };
