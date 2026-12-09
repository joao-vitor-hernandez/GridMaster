import { InvalidBoardError, UnsolvableBoardError } from '../errors.js';
import type { CellCoord, ZipBoard, ZipSolution } from '../types.js';

/**
 * Pure Domain Solver for Zip (Ordered Checkpoint Hamiltonian Grid Path).
 *
 * Uses DFS with:
 * 1. Sequential checkpoint gating (cannot step on checkpoint > nextExpected).
 * 2. Dynamic unvisited degree tracking + Forced-Move / Degree-2 Hamiltonian pruning.
 * 3. Zero-allocation flat-array BFS connectivity pruning (detects split islands immediately).
 */
export class ZipSolver {
  public solve(board: ZipBoard): ZipSolution {
    const solutions = this.search(board, 1);
    const first = solutions[0];
    if (!first) {
      throw new UnsolvableBoardError('No valid Hamiltonian path exists for this Zip board.');
    }
    return first;
  }

  public countSolutions(board: ZipBoard, limit = 2): number {
    return this.search(board, limit).length;
  }

  private search(board: ZipBoard, maxSolutions: number): ZipSolution[] {
    const { rows, cols } = board;
    if (
      !Number.isInteger(rows) ||
      !Number.isInteger(cols) ||
      rows < 1 ||
      cols < 1 ||
      rows * cols > 144
    ) {
      throw new InvalidBoardError(
        `Invalid Zip dimensions ${rows}x${cols} (must be positive integers, total <= 144).`,
      );
    }

    const total = rows * cols;
    if (board.checkpoints.length === 0) {
      throw new InvalidBoardError('Zip board must contain at least checkpoint 1.');
    }

    const sortedCps = [...board.checkpoints].sort((a, b) => a.number - b.number);
    const maxCp = sortedCps.length;
    const cpAtCell = new Int32Array(total);
    let startIdx = -1;
    let endIdx = -1;

    for (let i = 0; i < sortedCps.length; i++) {
      const cp = sortedCps[i]!;
      if (cp.number !== i + 1) {
        throw new InvalidBoardError(
          `Zip checkpoints must be sequential 1..${maxCp}, missing ${i + 1}.`,
        );
      }
      if (cp.row < 0 || cp.row >= rows || cp.col < 0 || cp.col >= cols) {
        throw new InvalidBoardError(
          `Checkpoint ${cp.number} at (${cp.row}, ${cp.col}) is out of bounds.`,
        );
      }
      const idx = cp.row * cols + cp.col;
      if (cpAtCell[idx] !== 0) {
        throw new InvalidBoardError(`Duplicate checkpoint on cell (${cp.row}, ${cp.col}).`);
      }
      cpAtCell[idx] = cp.number;
      if (cp.number === 1) startIdx = idx;
      if (cp.number === maxCp) endIdx = idx;
    }

    const blockedEdges = new Set<string>();
    for (const w of board.walls) {
      if (
        w.r1 < 0 || w.r1 >= rows || w.c1 < 0 || w.c1 >= cols ||
        w.r2 < 0 || w.r2 >= rows || w.c2 < 0 || w.c2 >= cols
      ) {
        throw new InvalidBoardError('Zip wall references out-of-bounds cell.');
      }
      if (Math.abs(w.r1 - w.r2) + Math.abs(w.c1 - w.c2) !== 1) {
        throw new InvalidBoardError('Zip wall cells must be orthogonally adjacent.');
      }
      const a = w.r1 * cols + w.c1;
      const b = w.r2 * cols + w.c2;
      blockedEdges.add(`${a}-${b}`);
      blockedEdges.add(`${b}-${a}`);
    }

    // Build flat adjacency table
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
            const v = nr * cols + nc;
            if (!blockedEdges.has(`${u}-${v}`)) {
              neighbors[u]!.push(v);
            }
          }
        }
      }
    }

    // Pre-check static graph feasibility: every cell != startIdx, endIdx must have degree >= 2
    if (total > 1) {
      for (let u = 0; u < total; u++) {
        const deg = neighbors[u]!.length;
        if (u === startIdx || u === endIdx) {
          if (deg < 1) return [];
        } else if (deg < 2) {
          return [];
        }
      }
    }

    const visited = new Uint8Array(total);
    const unvisitedDeg = new Int32Array(total);
    for (let u = 0; u < total; u++) {
      unvisitedDeg[u] = neighbors[u]!.length;
    }

    const pathIndices = new Int32Array(total);
    const bfsQueue = new Int32Array(total);
    const bfsStamp = new Int32Array(total);
    let currentStamp = 0;

    const markVisited = (u: number): void => {
      visited[u] = 1;
      const adj = neighbors[u]!;
      for (let i = 0; i < adj.length; i++) {
        unvisitedDeg[adj[i]!]!--;
      }
    };

    const unmarkVisited = (u: number): void => {
      visited[u] = 0;
      const adj = neighbors[u]!;
      for (let i = 0; i < adj.length; i++) {
        unvisitedDeg[adj[i]!]!++;
      }
    };

    /**
     * Checks that all remaining unvisited cells form a single connected component
     * reachable from `curr` and containing `endIdx`.
     */
    const isRemainingConnected = (curr: number, remainingCount: number): boolean => {
      if (remainingCount <= 1) return true;

      currentStamp++;
      const stamp = currentStamp;
      let head = 0;
      let tail = 0;

      const startAdj = neighbors[curr]!;
      for (let i = 0; i < startAdj.length; i++) {
        const nb = startAdj[i]!;
        // Must seed from a non-terminal unvisited neighbor when remainingCount > 1,
        // because the path cannot step onto or traverse through `endIdx` early!
        if (visited[nb] === 0 && nb !== endIdx) {
          bfsStamp[nb] = stamp;
          bfsQueue[tail++] = nb;
          break;
        }
      }

      if (tail === 0) return false;

      while (head < tail) {
        const u = bfsQueue[head++]!;
        // If u === endIdx and there are still other unvisited cells beyond endIdx,
        // note that the path CANNOT pass *through* endIdx to reach other cells!
        if (u === endIdx) continue;

        const adj = neighbors[u]!;
        for (let i = 0; i < adj.length; i++) {
          const v = adj[i]!;
          if (visited[v] === 0 && bfsStamp[v] !== stamp) {
            bfsStamp[v] = stamp;
            bfsQueue[tail++] = v;
          }
        }
      }

      return tail === remainingCount;
    };

    const isStepAllowed = (v: number, stepIndex: number, nextCp: number): boolean => {
      const cp = cpAtCell[v]!;
      if (cp !== 0 && cp !== nextCp) return false;
      if (v === endIdx && stepIndex !== total - 1) return false;
      return true;
    };

    const found: ZipSolution[] = [];

    const dfs = (curr: number, stepCount: number, nextCp: number): void => {
      if (found.length >= maxSolutions) return;

      if (stepCount === total) {
        if (curr === endIdx && nextCp === maxCp + 1) {
          const coords: CellCoord[] = [];
          for (let i = 0; i < total; i++) {
            const idx = pathIndices[i]!;
            const r = Math.trunc(idx / cols);
            coords.push({ row: r, col: idx - r * cols });
          }
          found.push({ kind: 'zip', path: coords });
        }
        return;
      }

      const remaining = total - stepCount;

      // End cell must remain reachable (have >= 1 unvisited neighbor, or be adjacent to curr on final step)
      if (remaining > 1 && unvisitedDeg[endIdx]! === 0) {
        return;
      }

      // Inspect unvisited neighbors of `curr` for Dead-End (deg 0) and Forced-Move (deg 1) pruning
      const adj = neighbors[curr]!;
      let forcedNext = -1;

      for (let i = 0; i < adj.length; i++) {
        const v = adj[i]!;
        if (visited[v] !== 0) continue;

        if (v !== endIdx) {
          const deg = unvisitedDeg[v]!;
          if (deg === 0) {
            // Stepping into v traps us before endIdx, and NOT stepping leaves v isolated!
            return;
          }
          if (deg === 1) {
            if (forcedNext !== -1) {
              // Two distinct neighbors both demand immediate entry -> impossible!
              return;
            }
            forcedNext = v;
          }
        }
      }

      if (!isRemainingConnected(curr, remaining)) {
        return;
      }

      if (forcedNext !== -1) {
        if (!isStepAllowed(forcedNext, stepCount, nextCp)) {
          return;
        }
        pathIndices[stepCount] = forcedNext;
        markVisited(forcedNext);
        const advancedCp = cpAtCell[forcedNext] === nextCp ? nextCp + 1 : nextCp;
        dfs(forcedNext, stepCount + 1, advancedCp);
        unmarkVisited(forcedNext);
        return;
      }

      // Order candidates by Warnsdorff heuristic (lowest unvisited degree first)
      const candidates: number[] = [];
      for (let i = 0; i < adj.length; i++) {
        const v = adj[i]!;
        if (visited[v] === 0 && isStepAllowed(v, stepCount, nextCp)) {
          candidates.push(v);
        }
      }
      candidates.sort((a, b) => unvisitedDeg[a]! - unvisitedDeg[b]!);

      for (let i = 0; i < candidates.length; i++) {
        const next = candidates[i]!;
        pathIndices[stepCount] = next;
        markVisited(next);
        const advancedCp = cpAtCell[next] === nextCp ? nextCp + 1 : nextCp;

        dfs(next, stepCount + 1, advancedCp);

        unmarkVisited(next);
        if (found.length >= maxSolutions) return;
      }
    };

    pathIndices[0] = startIdx;
    markVisited(startIdx);
    dfs(startIdx, 1, 2);
    unmarkVisited(startIdx);

    return found;
  }
}
