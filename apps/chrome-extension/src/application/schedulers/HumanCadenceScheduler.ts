import type { SolutionStep } from '../../domain/types.js';
import type {
  CadenceProfileName,
  ScheduledExecutionPlan,
  ScheduledStep,
} from '../ports/Ports.js';

export interface CadenceProfileConfig {
  readonly reactionMinMs: number;
  readonly reactionMaxMs: number;
  readonly tapIntervalMinMs: number;
  readonly tapIntervalMaxMs: number;
  readonly tapPressMinMs: number;
  readonly tapPressMaxMs: number;
  readonly swipePerCellMinMs: number;
  readonly swipePerCellMaxMs: number;
}

export const CADENCE_PROFILES: Readonly<Record<CadenceProfileName, CadenceProfileConfig>> = {
  'fast-human': {
    reactionMinMs: 1100,
    reactionMaxMs: 1650,
    tapIntervalMinMs: 105,
    tapIntervalMaxMs: 185,
    tapPressMinMs: 28,
    tapPressMaxMs: 55,
    swipePerCellMinMs: 32,
    swipePerCellMaxMs: 48,
  },
  natural: {
    reactionMinMs: 2000,
    reactionMaxMs: 2900,
    tapIntervalMinMs: 210,
    tapIntervalMaxMs: 360,
    tapPressMinMs: 40,
    tapPressMaxMs: 85,
    swipePerCellMinMs: 55,
    swipePerCellMaxMs: 85,
  },
  'instant-dev': {
    reactionMinMs: 0,
    reactionMaxMs: 0,
    tapIntervalMinMs: 0,
    tapIntervalMaxMs: 0,
    tapPressMinMs: 0,
    tapPressMaxMs: 0,
    swipePerCellMinMs: 0,
    swipePerCellMaxMs: 0,
  },
};

/**
 * Computes humanized timing schedules with natural jitter and subtle acceleration
 * to prevent impossible 0:00s bot signatures while staying competitive.
 */
export class HumanCadenceScheduler {
  private readonly randomFn: () => number;

  public constructor(randomFn: () => number = Math.random) {
    this.randomFn = randomFn;
  }

  public schedule(
    steps: ReadonlyArray<SolutionStep>,
    profileName: CadenceProfileName = 'fast-human',
    customOverride?: Partial<CadenceProfileConfig>,
  ): ScheduledExecutionPlan {
    const base = CADENCE_PROFILES[profileName];
    const cfg: CadenceProfileConfig = { ...base, ...customOverride };

    const initialReactionDelayMs = this.randInt(cfg.reactionMinMs, cfg.reactionMaxMs);
    const scheduledSteps: ScheduledStep[] = [];
    let elapsed = 0;

    for (let i = 0; i < steps.length; i++) {
      const step = steps[i]!;
      // Slight warm-up acceleration curve: first 2 moves are ~15% slower, final moves ~10% faster
      const progressRatio = steps.length > 1 ? i / (steps.length - 1) : 1;
      const pacingFactor = cfg.tapIntervalMaxMs === 0 ? 1 : 1.15 - 0.25 * progressRatio;

      const delayBeforeMs =
        i === 0
          ? initialReactionDelayMs
          : Math.max(
              0,
              Math.round(
                this.randInt(cfg.tapIntervalMinMs, cfg.tapIntervalMaxMs) * pacingFactor,
              ),
            );

      let durationMs: number;
      if (step.type === 'SWIPE_ZIP_PATH') {
        const cellCount = Math.max(1, step.path.length - 1);
        const perCell = this.randInt(cfg.swipePerCellMinMs, cfg.swipePerCellMaxMs);
        durationMs = cellCount * perCell;
      } else if (step.type === 'MERGE_SUMBREAK_PAIR') {
        // Short 1-cell drag + brief pause for merge animation
        const perCell = this.randInt(cfg.swipePerCellMinMs, cfg.swipePerCellMaxMs);
        durationMs = perCell * 2;
      } else if (step.type === 'DRAW_PATCH_RECT') {
        const span =
          step.patch.bottom -
          step.patch.top +
          (step.patch.right - step.patch.left) +
          1;
        const perCell = this.randInt(cfg.swipePerCellMinMs, cfg.swipePerCellMaxMs);
        durationMs = Math.max(1, span) * perCell;
      } else {
        durationMs = this.randInt(cfg.tapPressMinMs, cfg.tapPressMaxMs);
      }

      elapsed += delayBeforeMs + durationMs;
      scheduledSteps.push({
        step,
        delayBeforeMs,
        durationMs,
        cumulativeEndMs: elapsed,
      });
    }

    return {
      profileName,
      initialReactionDelayMs,
      steps: scheduledSteps,
      estimatedTotalDurationMs: elapsed,
    };
  }

  private randInt(min: number, max: number): number {
    if (max <= min) return Math.max(0, Math.round(min));
    const r = Math.min(0.999999, Math.max(0, this.randomFn()));
    return Math.floor(min + r * (max - min + 1));
  }
}
