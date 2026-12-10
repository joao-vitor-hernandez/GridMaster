import { InvalidBoardError, UnsolvableBoardError } from '../errors.js';
import type {
  SumbreakBoard,
  SumbreakMergeMove,
  SumbreakSolution,
} from '../types.js';

const MOD_NONE = 0;
const MOD_ADD = 1;
const MOD_MUL = 2;

/**
 * Pure Domain Solver for Sumbreak (Orthogonal Equal-Tile Merge Reduction).
 *
 * Uses DFS with:
 * 1. Connected-Component Invariant Pruning (permanent blank gaps cannot be jumped,
 *    so occupied tiles must always remain a single 4-connected component).
 * 2. Minimum-Value Parity & Same-Value Neighbor Pruning (when no modifiers remain,
 *    the smallest value on the board must appear an even number of times and every
 *    tile holding that minimum value must currently touch another tile of that value).
 * 3. Canonical State Transposition Table (memoizes dead-end states).
 * 4. Smallest-Value-First Move Ordering.
 */
export class SumbreakSolver {
  public solve(board: SumbreakBoard): SumbreakSolution {
    const { rows, cols } = board;
    if (
      !Number.isInteger(rows) ||
      !Number.isInteger(cols) ||
      rows < 1 ||
      cols < 1 ||
      rows * cols > 64
    ) {
      throw new InvalidBoardError(
        `Invalid Sumbreak dimensions ${rows}x${cols} (must be positive integers, total <= 64).`,
      );
    }
    if (board.grid.length !== rows) {
      throw new InvalidBoardError(`Sumbreak grid must have ${rows} rows.`);
    }

    const total = rows * cols;
    const values = new Int32Array(total); // 0 = empty or modifier-only
    const modOp = new Uint8Array(total);
    const modAmt = new Int32Array(total);

    let numberCount = 0;
    let modCount = 0;

    for (let r = 0; r < rows; r++) {
      const row = board.grid[r];
      if (!row || row.length !== cols) {
        throw new InvalidBoardError(`Sumbreak row ${r} must have length ${cols}.`);
      }
      for (let c = 0; c < cols; c++) {
        const v = row[c];
        if (v === null || v === undefined) continue;
        if (!Number.isInteger(v) || v <= 0) {
          throw new InvalidBoardError(
            `Sumbreak tile value at (${r}, ${c}) must be a positive integer, got ${v}.`,
          );
        }
        values[r * cols + c] = v;
        numberCount++;
      }
    }

    for (const mod of board.modifiers ?? []) {
      const { row: r, col: c, op, amount } = mod;
      if (r < 0 || r >= rows || c < 0 || c >= cols) {
        throw new InvalidBoardError(`Sumbreak modifier (${r}, ${c}) is out of bounds.`);
      }
      if (!Number.isInteger(amount) || amount <= 0) {
        throw new InvalidBoardError('Sumbreak modifier amount must be a positive integer.');
      }
      const idx = r * cols + c;
      if (values[idx] !== 0 || modOp[idx] !== MOD_NONE) {
        throw new InvalidBoardError(`Duplicate tile/modifier on cell (${r}, ${c}).`);
      }
      modOp[idx] = op === 'ADD' ? MOD_ADD : MOD_MUL;
      modAmt[idx] = amount;
      modCount++;
    }

    if (numberCount === 0) {
      throw new InvalidBoardError('Sumbreak board must contain at least one numbered tile.');
    }

    // Precompute 4-neighbor adjacency table
    const neighbors: number[][] = Array.from({ length: total }, () => []);
    const dirs = [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ] as const;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const u = r * cols + c;
        for (const [dr, dc] of dirs) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) {
            neighbors[u]!.push(nr * cols + nc);
          }
        }
      }
    }

    const bfsQueue = new Int32Array(total);
    const bfsSeen = new Int32Array(total);
    let bfsStamp = 0;

    const isOccupiedConnected = (
      vals: Int32Array,
      mods: Uint8Array,
      occupiedTotal: number,
    ): boolean => {
      if (occupiedTotal <= 1) return true;

      let start = -1;
      for (let i = 0; i < total; i++) {
        if (vals[i]! > 0 || mods[i]! !== MOD_NONE) {
          start = i;
          break;
        }
      }
      if (start === -1) return false;

      bfsStamp++;
      const stamp = bfsStamp;
      let head = 0;
      let tail = 0;
      bfsSeen[start] = stamp;
      bfsQueue[tail++] = start;

      while (head < tail) {
        const u = bfsQueue[head++]!;
        const adj = neighbors[u]!;
        for (let i = 0; i < adj.length; i++) {
          const v = adj[i]!;
          if (bfsSeen[v] !== stamp && (vals[v]! > 0 || mods[v]! !== MOD_NONE)) {
            bfsSeen[v] = stamp;
            bfsQueue[tail++] = v;
          }
        }
      }

      return tail === occupiedTotal;
    };

    const passesMinValueInvariant = (
      vals: Int32Array,
      remNums: number,
      remMods: number,
    ): boolean => {
      if (remMods > 0 || remNums <= 1) return true;

      let minVal = Infinity;
      let minCount = 0;
      for (let i = 0; i < total; i++) {
        const v = vals[i]!;
        if (v === 0) continue;
        if (v < minVal) {
          minVal = v;
          minCount = 1;
        } else if (v === minVal) {
          minCount++;
        }
      }

      // Minimum value cannot be synthesized from smaller positive numbers -> must pair evenly!
      if ((minCount & 1) !== 0) return false;

      // Every tile holding minVal must already touch at least one orthogonal neighbor with minVal
      for (let u = 0; u < total; u++) {
        if (vals[u] !== minVal) continue;
        const adj = neighbors[u]!;
        let hasEqualNeighbor = false;
        for (let i = 0; i < adj.length; i++) {
          if (vals[adj[i]!] === minVal) {
            hasEqualNeighbor = true;
            break;
          }
        }
        if (!hasEqualNeighbor) return false;
      }

      return true;
    };

    const deadStates = new Set<string>();
    const moveStack: SumbreakMergeMove[] = [];

    const encodeState = (vals: Int32Array, mods: Uint8Array, remMods: number): string => {
      if (remMods === 0) return vals.join(',');
      return `${vals.join(',')}|${mods.join('')}`;
    };

    interface CandidateMove {
      readonly from: number;
      readonly to: number;
      readonly newVal: number;
      readonly consumesMod: boolean;
      readonly priority: number;
    }

    const dfs = (remNums: number, remMods: number): SumbreakSolution | null => {
      const occupiedTotal = remNums + remMods;
      if (occupiedTotal === 1 && remNums === 1) {
        let finalIdx = 0;
        for (let i = 0; i < total; i++) {
          if (values[i]! > 0) {
            finalIdx = i;
            break;
          }
        }
        const fr = Math.trunc(finalIdx / cols);
        const fc = finalIdx - fr * cols;
        return {
          kind: 'sumbreak',
          moves: [...moveStack],
          finalCell: { row: fr, col: fc },
          finalValue: values[finalIdx]!,
        };
      }

      if (!isOccupiedConnected(values, modOp, occupiedTotal)) {
        return null;
      }
      if (!passesMinValueInvariant(values, remNums, remMods)) {
        return null;
      }

      const key = encodeState(values, modOp, remMods);
      if (deadStates.has(key)) {
        return null;
      }

      // Enumerate all legal directed merges (from -> to)
      const candidates: CandidateMove[] = [];
      for (let u = 0; u < total; u++) {
        const vu = values[u]!;
        if (vu === 0) continue; // Empty or unmerged modifier cannot be dragged as `from`

        const adj = neighbors[u]!;
        for (let i = 0; i < adj.length; i++) {
          const v = adj[i]!;
          const vv = values[v]!;
          if (vv > 0) {
            if (vu === vv) {
              candidates.push({
                from: u,
                to: v,
                newVal: vu + vv,
                consumesMod: false,
                priority: vu,
              });
            }
          } else if (modOp[v] !== MOD_NONE) {
            const nextVal =
              modOp[v] === MOD_ADD ? vu + modAmt[v]! : vu * modAmt[v]!;
            candidates.push({
              from: u,
              to: v,
              newVal: nextVal,
              consumesMod: true,
              priority: vu,
            });
          }
        }
      }

      // Smallest-value-first heuristic keeps forced base merges at the top of the tree
      candidates.sort((a, b) => a.priority - b.priority);

      for (let i = 0; i < candidates.length; i++) {
        const mv = candidates[i]!;
        const prevFromVal = values[mv.from]!;
        const prevToVal = values[mv.to]!;
        const prevToMod = modOp[mv.to]!;

        values[mv.from] = 0;
        values[mv.to] = mv.newVal;
        if (mv.consumesMod) {
          modOp[mv.to] = MOD_NONE;
        }

        const r1 = Math.trunc(mv.from / cols);
        const c1 = mv.from - r1 * cols;
        const r2 = Math.trunc(mv.to / cols);
        const c2 = mv.to - r2 * cols;

        moveStack.push({
          from: { row: r1, col: c1 },
          to: { row: r2, col: c2 },
          resultingValue: mv.newVal,
        });

        const nextRemNums = mv.consumesMod ? remNums : remNums - 1;
        const nextRemMods = mv.consumesMod ? remMods - 1 : remMods;

        const solved = dfs(nextRemNums, nextRemMods);
        if (solved) {
          return solved;
        }

        moveStack.pop();
        values[mv.from] = prevFromVal;
        values[mv.to] = prevToVal;
        modOp[mv.to] = prevToMod;
      }

      if (deadStates.size < 100_000) {
        deadStates.add(key);
      }
      return null;
    };

    const result = dfs(numberCount, modCount);
    if (!result) {
      throw new UnsolvableBoardError('No valid merge sequence exists for this Sumbreak board.');
    }
    return result;
  }
}
