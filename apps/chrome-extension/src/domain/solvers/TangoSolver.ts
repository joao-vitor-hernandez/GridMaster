import { InvalidBoardError, UnsolvableBoardError } from '../errors.js';
import type { TangoBoard, TangoSolution, TangoSymbol } from '../types.js';

const EMPTY = 0;
const SUN = 1;
const MOON = 2;

interface IndexedConnector {
  readonly otherIdx: number;
  readonly equal: boolean;
}

/**
 * Pure Domain Solver for Tango (Binary Sun/Moon Puzzle with '=' and 'x' connectors).
 *
 * Combines iterative constraint propagation (connector cascades, triple-prevention,
 * row/col quota completion, and EQUAL-pair quota exhaustion) with MRV backtracking.
 */
export class TangoSolver {
  public solve(board: TangoBoard): TangoSolution {
    const solutions = this.search(board, 1);
    const first = solutions[0];
    if (!first) {
      throw new UnsolvableBoardError('No valid solution exists for this Tango board.');
    }
    return first;
  }

  public countSolutions(board: TangoBoard, limit = 2): number {
    return this.search(board, limit).length;
  }

  private search(board: TangoBoard, maxSolutions: number): TangoSolution[] {
    const n = board.size;
    if (!Number.isInteger(n) || n < 2 || n % 2 !== 0 || n > 20) {
      throw new InvalidBoardError(
        `Tango board size must be a positive even integer (2..20), got ${n}.`,
      );
    }
    if (board.grid.length !== n) {
      throw new InvalidBoardError(`Tango grid must have ${n} rows.`);
    }

    const half = n / 2;
    const total = n * n;
    const initial = new Uint8Array(total);

    for (let r = 0; r < n; r++) {
      const row = board.grid[r];
      if (!row || row.length !== n) {
        throw new InvalidBoardError(`Tango row ${r} must have length ${n}.`);
      }
      for (let c = 0; c < n; c++) {
        const cell = row[c];
        if (cell === 'SUN') initial[r * n + c] = SUN;
        else if (cell === 'MOON') initial[r * n + c] = MOON;
        else if (cell === null || cell === undefined) initial[r * n + c] = EMPTY;
        else throw new InvalidBoardError(`Invalid Tango cell value at (${r}, ${c}).`);
      }
    }

    const adjConnectors: IndexedConnector[][] = Array.from({ length: total }, () => []);
    for (const conn of board.connectors) {
      const { r1, c1, r2, c2, type } = conn;
      if (
        r1 < 0 || r1 >= n || c1 < 0 || c1 >= n ||
        r2 < 0 || r2 >= n || c2 < 0 || c2 >= n
      ) {
        throw new InvalidBoardError('Tango connector out of bounds.');
      }
      if (Math.abs(r1 - r2) + Math.abs(c1 - c2) !== 1) {
        throw new InvalidBoardError('Tango connector cells must be orthogonally adjacent.');
      }
      if (type !== 'EQUAL' && type !== 'OPPOSITE') {
        throw new InvalidBoardError('Invalid Tango connector type.');
      }
      const idx1 = r1 * n + c1;
      const idx2 = r2 * n + c2;
      const equal = type === 'EQUAL';
      adjConnectors[idx1]!.push({ otherIdx: idx2, equal });
      adjConnectors[idx2]!.push({ otherIdx: idx1, equal });
    }

    const opposite = (v: number): number => (v === SUN ? MOON : SUN);

    const isPlacementConsistent = (state: Uint8Array, idx: number, val: number): boolean => {
      const r = Math.trunc(idx / n);
      const c = idx - r * n;

      // Connector check
      const conns = adjConnectors[idx]!;
      for (let i = 0; i < conns.length; i++) {
        const cn = conns[i]!;
        const ov = state[cn.otherIdx]!;
        if (ov !== EMPTY) {
          if (cn.equal && ov !== val) return false;
          if (!cn.equal && ov === val) return false;
        }
      }

      // Horizontal triple check around (r, c)
      const rowBase = r * n;
      if (c >= 2 && state[rowBase + c - 1] === val && state[rowBase + c - 2] === val) return false;
      if (c >= 1 && c + 1 < n && state[rowBase + c - 1] === val && state[rowBase + c + 1] === val) return false;
      if (c + 2 < n && state[rowBase + c + 1] === val && state[rowBase + c + 2] === val) return false;

      // Vertical triple check around (r, c)
      if (r >= 2 && state[(r - 1) * n + c] === val && state[(r - 2) * n + c] === val) return false;
      if (r >= 1 && r + 1 < n && state[(r - 1) * n + c] === val && state[(r + 1) * n + c] === val) return false;
      if (r + 2 < n && state[(r + 1) * n + c] === val && state[(r + 2) * n + c] === val) return false;

      // Row & Col quota check
      let rowCount = 0;
      for (let cc = 0; cc < n; cc++) {
        if (cc === c || state[rowBase + cc] === val) rowCount++;
      }
      if (rowCount > half) return false;

      let colCount = 0;
      for (let rr = 0; rr < n; rr++) {
        if (rr === r || state[rr * n + c] === val) colCount++;
      }
      if (colCount > half) return false;

      return true;
    };

    // Validate initial givens
    for (let idx = 0; idx < total; idx++) {
      const val = initial[idx]!;
      if (val !== EMPTY) {
        initial[idx] = EMPTY;
        const ok = isPlacementConsistent(initial, idx, val);
        initial[idx] = val;
        if (!ok) {
          throw new UnsolvableBoardError('Initial Tango board givens violate game rules.');
        }
      }
    }

    const assign = (state: Uint8Array, idx: number, val: number): boolean => {
      const cur = state[idx]!;
      if (cur !== EMPTY) {
        return cur === val;
      }
      if (!isPlacementConsistent(state, idx, val)) {
        return false;
      }
      state[idx] = val;
      return true;
    };

    const propagate = (state: Uint8Array): boolean => {
      let changed = true;
      while (changed) {
        changed = false;

        // 1. Direct connector propagation
        for (let idx = 0; idx < total; idx++) {
          const val = state[idx]!;
          if (val === EMPTY) continue;
          const conns = adjConnectors[idx]!;
          for (let i = 0; i < conns.length; i++) {
            const cn = conns[i]!;
            if (state[cn.otherIdx] === EMPTY) {
              const targetVal = cn.equal ? val : opposite(val);
              if (!assign(state, cn.otherIdx, targetVal)) return false;
              changed = true;
            }
          }
        }

        // 2. Row rules: triples, quotas, and EQUAL-pair quota exhaustion
        for (let r = 0; r < n; r++) {
          const base = r * n;
          let suns = 0;
          let moons = 0;

          for (let c = 0; c < n; c++) {
            const v = state[base + c]!;
            if (v === SUN) suns++;
            else if (v === MOON) moons++;

            // XX_ and _XX
            if (c + 2 < n) {
              const a = state[base + c]!;
              const b = state[base + c + 1]!;
              const d = state[base + c + 2]!;
              if (a !== EMPTY && a === b && d === EMPTY) {
                if (!assign(state, base + c + 2, opposite(a))) return false;
                changed = true;
              } else if (b !== EMPTY && b === d && a === EMPTY) {
                if (!assign(state, base + c, opposite(b))) return false;
                changed = true;
              } else if (a !== EMPTY && a === d && b === EMPTY) {
                if (!assign(state, base + c + 1, opposite(a))) return false;
                changed = true;
              }
            }
          }

          if (suns > half || moons > half) return false;

          if (suns === half && moons < half) {
            for (let c = 0; c < n; c++) {
              if (state[base + c] === EMPTY) {
                if (!assign(state, base + c, MOON)) return false;
                changed = true;
              }
            }
          } else if (moons === half && suns < half) {
            for (let c = 0; c < n; c++) {
              if (state[base + c] === EMPTY) {
                if (!assign(state, base + c, SUN)) return false;
                changed = true;
              }
            }
          } else if (suns === half - 1 || moons === half - 1) {
            // If an unassigned horizontal EQUAL pair exists in a row with only 1 slot left for S,
            // both cells of that EQUAL pair MUST be opposite(S)!
            for (let c = 0; c + 1 < n; c++) {
              const idxA = base + c;
              const idxB = base + c + 1;
              if (state[idxA] === EMPTY && state[idxB] === EMPTY) {
                const hasEqual = adjConnectors[idxA]!.some(
                  (cn) => cn.otherIdx === idxB && cn.equal,
                );
                if (hasEqual) {
                  if (suns === half - 1) {
                    if (!assign(state, idxA, MOON) || !assign(state, idxB, MOON)) return false;
                    changed = true;
                  } else if (moons === half - 1) {
                    if (!assign(state, idxA, SUN) || !assign(state, idxB, SUN)) return false;
                    changed = true;
                  }
                }
              }
            }
          }
        }

        // 3. Column rules: triples, quotas, and EQUAL-pair quota exhaustion
        for (let c = 0; c < n; c++) {
          let suns = 0;
          let moons = 0;

          for (let r = 0; r < n; r++) {
            const v = state[r * n + c]!;
            if (v === SUN) suns++;
            else if (v === MOON) moons++;

            if (r + 2 < n) {
              const a = state[r * n + c]!;
              const b = state[(r + 1) * n + c]!;
              const d = state[(r + 2) * n + c]!;
              if (a !== EMPTY && a === b && d === EMPTY) {
                if (!assign(state, (r + 2) * n + c, opposite(a))) return false;
                changed = true;
              } else if (b !== EMPTY && b === d && a === EMPTY) {
                if (!assign(state, r * n + c, opposite(b))) return false;
                changed = true;
              } else if (a !== EMPTY && a === d && b === EMPTY) {
                if (!assign(state, (r + 1) * n + c, opposite(a))) return false;
                changed = true;
              }
            }
          }

          if (suns > half || moons > half) return false;

          if (suns === half && moons < half) {
            for (let r = 0; r < n; r++) {
              if (state[r * n + c] === EMPTY) {
                if (!assign(state, r * n + c, MOON)) return false;
                changed = true;
              }
            }
          } else if (moons === half && suns < half) {
            for (let r = 0; r < n; r++) {
              if (state[r * n + c] === EMPTY) {
                if (!assign(state, r * n + c, SUN)) return false;
                changed = true;
              }
            }
          } else if (suns === half - 1 || moons === half - 1) {
            for (let r = 0; r + 1 < n; r++) {
              const idxA = r * n + c;
              const idxB = (r + 1) * n + c;
              if (state[idxA] === EMPTY && state[idxB] === EMPTY) {
                const hasEqual = adjConnectors[idxA]!.some(
                  (cn) => cn.otherIdx === idxB && cn.equal,
                );
                if (hasEqual) {
                  if (suns === half - 1) {
                    if (!assign(state, idxA, MOON) || !assign(state, idxB, MOON)) return false;
                    changed = true;
                  } else if (moons === half - 1) {
                    if (!assign(state, idxA, SUN) || !assign(state, idxB, SUN)) return false;
                    changed = true;
                  }
                }
              }
            }
          }
        }
      }

      return true;
    };

    const found: TangoSolution[] = [];

    const toSolution = (state: Uint8Array): TangoSolution => {
      const grid: TangoSymbol[][] = [];
      for (let r = 0; r < n; r++) {
        const row: TangoSymbol[] = [];
        for (let c = 0; c < n; c++) {
          row.push(state[r * n + c] === SUN ? 'SUN' : 'MOON');
        }
        grid.push(row);
      }
      return { kind: 'tango', grid };
    };

    const backtrack = (state: Uint8Array): void => {
      if (found.length >= maxSolutions) return;
      if (!propagate(state)) return;

      // Pick best empty cell (prefer cells with attached connectors or dense row/col)
      let bestIdx = -1;
      let bestScore = -1;

      for (let idx = 0; idx < total; idx++) {
        if (state[idx] !== EMPTY) continue;
        const r = Math.trunc(idx / n);
        const c = idx - r * n;
        let filledLineCells = adjConnectors[idx]!.length * 3;
        for (let k = 0; k < n; k++) {
          if (state[r * n + k] !== EMPTY) filledLineCells++;
          if (state[k * n + c] !== EMPTY) filledLineCells++;
        }
        if (filledLineCells > bestScore) {
          bestScore = filledLineCells;
          bestIdx = idx;
        }
      }

      if (bestIdx === -1) {
        found.push(toSolution(state));
        return;
      }

      for (const candidate of [SUN, MOON]) {
        const branch = state.slice();
        if (assign(branch, bestIdx, candidate)) {
          backtrack(branch);
        }
        if (found.length >= maxSolutions) return;
      }
    };

    backtrack(initial);
    return found;
  }
}
