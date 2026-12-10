import { InvalidBoardError, UnsolvableBoardError } from '../errors.js';
import type {
  PatchClue,
  PatchesBoard,
  PatchesSolution,
  PatchShapeType,
  PlacedPatch,
} from '../types.js';

interface CandidateRect {
  readonly clueIndex: number;
  readonly patch: PlacedPatch;
  readonly cells: Int32Array;
}

/**
 * Pure Domain Solver for Patches (Geometric Shikaku Exact Cover).
 *
 * Precomputes all valid single-clue candidate rectangles matching each clue's
 * shape ('SQUARE', 'VERTICAL_RECT', 'HORIZONTAL_RECT', 'ANY_RECT') and optional
 * area, then runs a Two-Sided Dynamic MRV Exact Cover search (branching on whichever
 * unsolved clue OR uncovered grid cell has the fewest compatible candidates).
 */
export class PatchesSolver {
  public solve(board: PatchesBoard): PatchesSolution {
    const solutions = this.search(board, 1);
    const first = solutions[0];
    if (!first) {
      throw new UnsolvableBoardError('No valid rectangular partition exists for this Patches board.');
    }
    return first;
  }

  public countSolutions(board: PatchesBoard, limit = 2): number {
    return this.search(board, limit).length;
  }

  private search(board: PatchesBoard, maxSolutions: number): PatchesSolution[] {
    const { rows, cols, clues } = board;
    if (
      !Number.isInteger(rows) ||
      !Number.isInteger(cols) ||
      rows < 1 ||
      cols < 1 ||
      rows * cols > 144
    ) {
      throw new InvalidBoardError(
        `Invalid Patches dimensions ${rows}x${cols} (must be positive integers, total <= 144).`,
      );
    }
    if (clues.length === 0) {
      throw new InvalidBoardError('Patches board must contain at least one shape clue.');
    }

    const totalCells = rows * cols;
    const clueCount = clues.length;
    const clueGrid = new Int32Array(totalCells);
    const seenIds = new Set<number>();

    for (const clue of clues) {
      if (clue.row < 0 || clue.row >= rows || clue.col < 0 || clue.col >= cols) {
        throw new InvalidBoardError(
          `Patch clue ${clue.id} at (${clue.row}, ${clue.col}) is out of bounds.`,
        );
      }
      if (seenIds.has(clue.id)) {
        throw new InvalidBoardError(`Duplicate Patch clue ID ${clue.id}.`);
      }
      seenIds.add(clue.id);

      if (
        clue.targetArea !== null &&
        (!Number.isInteger(clue.targetArea) ||
          clue.targetArea < 1 ||
          clue.targetArea > totalCells)
      ) {
        throw new InvalidBoardError(
          `Invalid targetArea ${clue.targetArea} on Patch clue ${clue.id}.`,
        );
      }

      const idx = clue.row * cols + clue.col;
      if (clueGrid[idx] !== 0) {
        throw new InvalidBoardError(
          `Multiple Patch clues placed on cell (${clue.row}, ${clue.col}).`,
        );
      }
      clueGrid[idx] = 1;
    }

    // Build 2D prefix sum of clues so "rectangle contains exact 1 clue" is O(1)
    const stride = cols + 1;
    const prefix = new Int32Array((rows + 1) * stride);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        prefix[(r + 1) * stride + (c + 1)] =
          clueGrid[r * cols + c]! +
          prefix[r * stride + (c + 1)]! +
          prefix[(r + 1) * stride + c]! -
          prefix[r * stride + c]!;
      }
    }

    const cluesInRect = (top: number, left: number, bottom: number, right: number): number =>
      prefix[(bottom + 1) * stride + (right + 1)]! -
      prefix[top * stride + (right + 1)]! -
      prefix[(bottom + 1) * stride + left]! +
      prefix[top * stride + left]!;

    // Precompute candidate rectangles per clue AND index which candidates cover each cell
    const candidatesByClue: CandidateRect[][] = Array.from(
      { length: clueCount },
      () => [],
    );
    const candidatesCoveringCell: CandidateRect[][] = Array.from(
      { length: totalCells },
      () => [],
    );

    for (let ci = 0; ci < clueCount; ci++) {
      const clue = clues[ci]!;
      for (let top = 0; top <= clue.row; top++) {
        for (let bottom = clue.row; bottom < rows; bottom++) {
          const h = bottom - top + 1;
          for (let left = 0; left <= clue.col; left++) {
            for (let right = clue.col; right < cols; right++) {
              const w = right - left + 1;
              const area = h * w;
              if (clue.targetArea !== null && area !== clue.targetArea) continue;
              if (!this.matchesShape(clue.shape, w, h)) continue;
              if (cluesInRect(top, left, bottom, right) !== 1) continue;

              const cells = new Int32Array(area);
              let k = 0;
              for (let r = top; r <= bottom; r++) {
                for (let c = left; c <= right; c++) {
                  cells[k++] = r * cols + c;
                }
              }

              const cand: CandidateRect = {
                clueIndex: ci,
                patch: {
                  clueId: clue.id,
                  top,
                  left,
                  bottom,
                  right,
                },
                cells,
              };
              candidatesByClue[ci]!.push(cand);
              for (let j = 0; j < cells.length; j++) {
                candidatesCoveringCell[cells[j]!]!.push(cand);
              }
            }
          }
        }
      }

      if (candidatesByClue[ci]!.length === 0) {
        return [];
      }
    }

    const cellCovered = new Uint8Array(totalCells);
    const clueSolved = new Uint8Array(clueCount);
    const chosenByClue: Array<PlacedPatch | null> = Array<PlacedPatch | null>(clueCount).fill(null);
    let uncoveredCount = totalCells;
    let solvedCluesCount = 0;

    const isCompatible = (cand: CandidateRect): boolean => {
      if (clueSolved[cand.clueIndex] !== 0) return false;
      const arr = cand.cells;
      for (let i = 0; i < arr.length; i++) {
        if (cellCovered[arr[i]!] !== 0) return false;
      }
      return true;
    };

    const placeCandidate = (cand: CandidateRect): void => {
      clueSolved[cand.clueIndex] = 1;
      chosenByClue[cand.clueIndex] = cand.patch;
      solvedCluesCount++;
      const arr = cand.cells;
      for (let i = 0; i < arr.length; i++) {
        cellCovered[arr[i]!] = 1;
      }
      uncoveredCount -= arr.length;
    };

    const unplaceCandidate = (cand: CandidateRect): void => {
      clueSolved[cand.clueIndex] = 0;
      chosenByClue[cand.clueIndex] = null;
      solvedCluesCount--;
      const arr = cand.cells;
      for (let i = 0; i < arr.length; i++) {
        cellCovered[arr[i]!] = 0;
      }
      uncoveredCount += arr.length;
    };

    const found: PatchesSolution[] = [];

    const backtrack = (): void => {
      if (found.length >= maxSolutions) return;

      if (solvedCluesCount === clueCount) {
        if (uncoveredCount === 0) {
          const patches = (chosenByClue as PlacedPatch[])
            .slice()
            .sort((a, b) => a.clueId - b.clueId);
          found.push({ kind: 'patches', patches });
        }
        return;
      }

      if (uncoveredCount === 0) {
        return; // Unsolved clues remain but no cells left!
      }

      // 1. Clue-side MRV: find unsolved clue with fewest compatible rectangles
      let bestClueIdx = -1;
      let bestClueCount = Infinity;

      for (let ci = 0; ci < clueCount; ci++) {
        if (clueSolved[ci] !== 0) continue;
        const list = candidatesByClue[ci]!;
        let count = 0;
        for (let i = 0; i < list.length; i++) {
          if (isCompatible(list[i]!)) count++;
        }
        if (count === 0) return; // Dead end!
        if (count < bestClueCount) {
          bestClueCount = count;
          bestClueIdx = ci;
          if (count === 1) break;
        }
      }

      let branchList: CandidateRect[];

      if (bestClueCount === 1) {
        branchList = candidatesByClue[bestClueIdx]!.filter(isCompatible);
      } else {
        // 2. Cell-side MRV: find uncovered grid cell with fewest compatible rectangles
        let bestCellIdx = -1;
        let bestCellCount = bestClueCount;

        for (let cellIdx = 0; cellIdx < totalCells; cellIdx++) {
          if (cellCovered[cellIdx] !== 0) continue;
          const list = candidatesCoveringCell[cellIdx]!;
          let count = 0;
          for (let i = 0; i < list.length; i++) {
            if (isCompatible(list[i]!)) {
              count++;
              if (count >= bestCellCount) break;
            }
          }
          if (count === 0) return; // Uncoverable cell -> immediate dead end!
          if (count < bestCellCount) {
            bestCellCount = count;
            bestCellIdx = cellIdx;
            if (count === 1) break;
          }
        }

        branchList =
          bestCellIdx !== -1
            ? candidatesCoveringCell[bestCellIdx]!.filter(isCompatible)
            : candidatesByClue[bestClueIdx]!.filter(isCompatible);
      }

      for (let i = 0; i < branchList.length; i++) {
        const cand = branchList[i]!;
        placeCandidate(cand);
        backtrack();
        unplaceCandidate(cand);
        if (found.length >= maxSolutions) break;
      }
    };

    backtrack();
    return found;
  }

  private matchesShape(shape: PatchShapeType, width: number, height: number): boolean {
    switch (shape) {
      case 'SQUARE':
        return width === height;
      case 'VERTICAL_RECT':
        return height > width;
      case 'HORIZONTAL_RECT':
        return width > height;
      case 'ANY_RECT':
        return width >= 1 && height >= 1;
    }
  }
}

export function describePatchClue(clue: PatchClue): string {
  return `${clue.shape}(${clue.targetArea ?? '?'})@(${clue.row},${clue.col})`;
}
