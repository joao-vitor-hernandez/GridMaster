import { InvalidBoardError, UnsolvableBoardError } from '../errors.js';
import type { MiniSudokuBoard, MiniSudokuSolution } from '../types.js';

function popcount32(x: number): number {
  let v = x - ((x >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

/**
 * Pure Domain Solver for Mini Sudoku (default 6x6 with 2x3 boxes, supports up to 16x16).
 *
 * Uses Bitmask constraint tracking + Dynamic MRV (Minimum Remaining Values).
 */
export class MiniSudokuSolver {
  public solve(board: MiniSudokuBoard): MiniSudokuSolution {
    const solutions = this.search(board, 1);
    const first = solutions[0];
    if (!first) {
      throw new UnsolvableBoardError('No valid solution exists for this Mini Sudoku board.');
    }
    return first;
  }

  public countSolutions(board: MiniSudokuBoard, limit = 2): number {
    return this.search(board, limit).length;
  }

  private search(board: MiniSudokuBoard, maxSolutions: number): MiniSudokuSolution[] {
    const { size: n, boxRows, boxCols } = board;
    if (
      !Number.isInteger(n) ||
      !Number.isInteger(boxRows) ||
      !Number.isInteger(boxCols) ||
      n < 1 ||
      n > 16 ||
      boxRows * boxCols !== n ||
      n % boxRows !== 0 ||
      n % boxCols !== 0
    ) {
      throw new InvalidBoardError(
        `Invalid Mini Sudoku dimensions: size=${n}, box=${boxRows}x${boxCols}.`,
      );
    }
    if (board.grid.length !== n) {
      throw new InvalidBoardError(`Mini Sudoku grid must have ${n} rows.`);
    }

    const boxesPerRow = n / boxCols;
    const boxIndex = (r: number, c: number): number =>
      Math.trunc(r / boxRows) * boxesPerRow + Math.trunc(c / boxCols);

    const rowMask = new Int32Array(n);
    const colMask = new Int32Array(n);
    const boxMask = new Int32Array(n);
    const state = new Int32Array(n * n);
    const emptyCells: number[] = [];

    for (let r = 0; r < n; r++) {
      const row = board.grid[r];
      if (!row || row.length !== n) {
        throw new InvalidBoardError(`Mini Sudoku row ${r} must have length ${n}.`);
      }
      for (let c = 0; c < n; c++) {
        const val = row[c];
        const idx = r * n + c;
        if (val === null || val === undefined) {
          emptyCells.push(idx);
          continue;
        }
        if (!Number.isInteger(val) || val < 1 || val > n) {
          throw new InvalidBoardError(
            `Mini Sudoku digit ${val} at (${r}, ${c}) must be in 1..${n}.`,
          );
        }
        const bit = 1 << val;
        const b = boxIndex(r, c);
        if (
          (rowMask[r]! & bit) !== 0 ||
          (colMask[c]! & bit) !== 0 ||
          (boxMask[b]! & bit) !== 0
        ) {
          throw new UnsolvableBoardError(
            `Conflicting given digit ${val} at (${r}, ${c}).`,
          );
        }
        rowMask[r]! |= bit;
        colMask[c]! |= bit;
        boxMask[b]! |= bit;
        state[idx] = val;
      }
    }

    const fullDigitMask = ((1 << n) - 1) << 1; // bits 1..n set
    const found: MiniSudokuSolution[] = [];

    const toSolution = (): MiniSudokuSolution => {
      const grid: number[][] = [];
      for (let r = 0; r < n; r++) {
        const row: number[] = [];
        for (let c = 0; c < n; c++) {
          row.push(state[r * n + c]!);
        }
        grid.push(row);
      }
      return { kind: 'mini-sudoku', grid };
    };

    const backtrack = (filledCount: number): void => {
      if (found.length >= maxSolutions) return;
      if (filledCount === emptyCells.length) {
        found.push(toSolution());
        return;
      }

      // Dynamic MRV: swap most constrained remaining empty cell into position `filledCount`
      let bestPos = -1;
      let bestMask = 0;
      let bestBits = 99;

      for (let i = filledCount; i < emptyCells.length; i++) {
        const idx = emptyCells[i]!;
        const r = Math.trunc(idx / n);
        const c = idx - r * n;
        const b = boxIndex(r, c);
        const avail = fullDigitMask & ~(rowMask[r]! | colMask[c]! | boxMask[b]!);
        if (avail === 0) return; // Dead end!

        const count = popcount32(avail);
        if (count < bestBits) {
          bestBits = count;
          bestMask = avail;
          bestPos = i;
          if (count === 1) break;
        }
      }

      // Swap emptyCells[filledCount] <-> emptyCells[bestPos]
      const chosenIdx = emptyCells[bestPos]!;
      emptyCells[bestPos] = emptyCells[filledCount]!;
      emptyCells[filledCount] = chosenIdx;

      const r = Math.trunc(chosenIdx / n);
      const c = chosenIdx - r * n;
      const b = boxIndex(r, c);

      let mask = bestMask;
      while (mask !== 0) {
        const lowBit = mask & -mask;
        mask ^= lowBit;
        const digit = 31 - Math.clz32(lowBit);

        state[chosenIdx] = digit;
        rowMask[r]! |= lowBit;
        colMask[c]! |= lowBit;
        boxMask[b]! |= lowBit;

        backtrack(filledCount + 1);

        rowMask[r]! &= ~lowBit;
        colMask[c]! &= ~lowBit;
        boxMask[b]! &= ~lowBit;
        state[chosenIdx] = 0;

        if (found.length >= maxSolutions) break;
      }

      // Restore swap
      emptyCells[filledCount] = emptyCells[bestPos]!;
      emptyCells[bestPos] = chosenIdx;
    };

    backtrack(0);
    return found;
  }
}
