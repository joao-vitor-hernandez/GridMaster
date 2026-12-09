import { InvalidBoardError, UnsolvableBoardError } from '../errors.js';
import type { CellCoord, QueensBoard, QueensSolution } from '../types.js';

/**
 * Pure Domain Solver for Queens.
 *
 * Uses Dynamic MRV (Minimum Remaining Values by colored region) + Bitmasks
 * for rows/columns + O(1) reference-counted 8-neighbor blocking table.
 */
export class QueensSolver {
  public solve(board: QueensBoard): QueensSolution {
    const solutions = this.search(board, 1);
    const first = solutions[0];
    if (!first) {
      throw new UnsolvableBoardError('No valid solution exists for this Queens board.');
    }
    return first;
  }

  public countSolutions(board: QueensBoard, limit = 2): number {
    return this.search(board, limit).length;
  }

  private search(board: QueensBoard, maxSolutions: number): QueensSolution[] {
    const n = board.size;
    if (!Number.isInteger(n) || n < 1 || n > 26) {
      throw new InvalidBoardError(`Queens board size must be an integer in 1..26, got ${n}.`);
    }
    if (board.regions.length !== n) {
      throw new InvalidBoardError(`Queens regions matrix must have ${n} rows.`);
    }

    const regionCells: number[][] = Array.from({ length: n }, () => []);
    for (let r = 0; r < n; r++) {
      const row = board.regions[r];
      if (!row || row.length !== n) {
        throw new InvalidBoardError(`Queens regions row ${r} must have length ${n}.`);
      }
      for (let c = 0; c < n; c++) {
        const reg = row[c]!;
        if (!Number.isInteger(reg) || reg < 0 || reg >= n) {
          throw new InvalidBoardError(`Invalid region ID ${reg} at (${r}, ${c}).`);
        }
        regionCells[reg]!.push(r * n + c);
      }
    }

    for (let reg = 0; reg < n; reg++) {
      if (regionCells[reg]!.length === 0) {
        throw new InvalidBoardError(`Region ${reg} has zero cells on the board.`);
      }
    }

    const blockedCount = new Int32Array(n * n);
    for (const blk of board.blockedCells ?? []) {
      if (blk.row < 0 || blk.row >= n || blk.col < 0 || blk.col >= n) {
        throw new InvalidBoardError(`Blocked cell (${blk.row}, ${blk.col}) out of bounds.`);
      }
      blockedCount[blk.row * n + blk.col]! += 1;
    }

    let usedRowsMask = 0;
    let usedColsMask = 0;
    let solvedRegionsMask = 0;
    const placedColByRow = new Int32Array(n).fill(-1);

    const toggleKingNeighborhood = (r: number, c: number, delta: number): void => {
      const rMin = r > 0 ? r - 1 : 0;
      const rMax = r + 1 < n ? r + 1 : n - 1;
      const cMin = c > 0 ? c - 1 : 0;
      const cMax = c + 1 < n ? c + 1 : n - 1;
      for (let nr = rMin; nr <= rMax; nr++) {
        const base = nr * n;
        for (let nc = cMin; nc <= cMax; nc++) {
          blockedCount[base + nc]! += delta;
        }
      }
    };

    const canPlace = (r: number, c: number): boolean => {
      if ((usedRowsMask & (1 << r)) !== 0) return false;
      if ((usedColsMask & (1 << c)) !== 0) return false;
      if (blockedCount[r * n + c]! > 0) return false;
      return true;
    };

    // Apply pre-placed fixed queens
    for (const fixed of board.fixedQueens ?? []) {
      const { row: r, col: c } = fixed;
      if (r < 0 || r >= n || c < 0 || c >= n) {
        throw new InvalidBoardError(`Fixed queen (${r}, ${c}) is out of bounds.`);
      }
      const reg = board.regions[r]![c]!;
      if ((solvedRegionsMask & (1 << reg)) !== 0) {
        throw new InvalidBoardError(`Multiple fixed queens in region ${reg}.`);
      }
      if (!canPlace(r, c)) {
        throw new InvalidBoardError(`Fixed queen at (${r}, ${c}) violates Queens constraints.`);
      }
      usedRowsMask |= 1 << r;
      usedColsMask |= 1 << c;
      solvedRegionsMask |= 1 << reg;
      placedColByRow[r] = c;
      toggleKingNeighborhood(r, c, 1);
    }

    const allMask = n === 32 ? -1 : (1 << n) - 1;
    const found: QueensSolution[] = [];

    const backtrack = (): void => {
      if (found.length >= maxSolutions) return;

      if (solvedRegionsMask === allMask) {
        const queens: CellCoord[] = [];
        for (let r = 0; r < n; r++) {
          queens.push({ row: r, col: placedColByRow[r]! });
        }
        found.push({ kind: 'queens', queens });
        return;
      }

      // Dynamic MRV: select unsolved region with fewest valid placements
      let bestReg = -1;
      let bestCount = Infinity;

      for (let reg = 0; reg < n; reg++) {
        if ((solvedRegionsMask & (1 << reg)) !== 0) continue;
        const cells = regionCells[reg]!;
        let validCount = 0;
        for (let i = 0; i < cells.length; i++) {
          const idx = cells[i]!;
          const r = Math.trunc(idx / n);
          const c = idx - r * n;
          if (canPlace(r, c)) {
            validCount++;
          }
        }
        if (validCount === 0) {
          return; // Dead end — prune immediately
        }
        if (validCount < bestCount) {
          bestCount = validCount;
          bestReg = reg;
          if (validCount === 1) break; // Forced move!
        }
      }

      const candidates = regionCells[bestReg]!;
      solvedRegionsMask |= 1 << bestReg;

      for (let i = 0; i < candidates.length; i++) {
        const idx = candidates[i]!;
        const r = Math.trunc(idx / n);
        const c = idx - r * n;
        if (!canPlace(r, c)) continue;

        usedRowsMask |= 1 << r;
        usedColsMask |= 1 << c;
        placedColByRow[r] = c;
        toggleKingNeighborhood(r, c, 1);

        backtrack();

        toggleKingNeighborhood(r, c, -1);
        placedColByRow[r] = -1;
        usedRowsMask &= ~(1 << r);
        usedColsMask &= ~(1 << c);

        if (found.length >= maxSolutions) break;
      }

      solvedRegionsMask &= ~(1 << bestReg);
    };

    backtrack();
    return found;
  }
}
