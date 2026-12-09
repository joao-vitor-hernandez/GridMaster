import { InvalidSolutionDomainError } from './errors.js';
import type {
  MiniSudokuBoard,
  MiniSudokuSolution,
  PuzzleBoard,
  PuzzleSolution,
  QueensBoard,
  QueensSolution,
  TangoBoard,
  TangoSolution,
  ZipBoard,
  ZipSolution,
} from './types.js';

/**
 * Independent Mathematical Double-Check Verifier ("Zero Error Invariant").
 *
 * Re-validates every game rule from scratch against the original board givens.
 * Never shares mutable state with any solver. If any rule is violated, throws
 * InvalidSolutionDomainError before any overlay or click can be emitted.
 */
export class SolutionVerifier {
  public verify(board: PuzzleBoard, solution: PuzzleSolution): void {
    if (board.kind !== solution.kind) {
      throw new InvalidSolutionDomainError(
        `Kind mismatch: board is '${board.kind}', solution is '${solution.kind}'.`,
      );
    }

    switch (board.kind) {
      case 'queens':
        this.verifyQueens(board, solution as QueensSolution);
        return;
      case 'tango':
        this.verifyTango(board, solution as TangoSolution);
        return;
      case 'zip':
        this.verifyZip(board, solution as ZipSolution);
        return;
      case 'mini-sudoku':
        this.verifyMiniSudoku(board, solution as MiniSudokuSolution);
        return;
    }
  }

  public verifyQueens(board: QueensBoard, solution: QueensSolution): void {
    const n = board.size;
    if (n <= 0 || board.regions.length !== n) {
      throw new InvalidSolutionDomainError('Invalid Queens board dimensions.');
    }
    if (solution.queens.length !== n) {
      throw new InvalidSolutionDomainError(
        `Expected ${n} queens, got ${solution.queens.length}.`,
      );
    }

    const usedRows = new Set<number>();
    const usedCols = new Set<number>();
    const usedRegions = new Set<number>();
    const blockedSet = new Set(
      (board.blockedCells ?? []).map((c) => `${c.row},${c.col}`),
    );

    for (const q of solution.queens) {
      if (q.row < 0 || q.row >= n || q.col < 0 || q.col >= n) {
        throw new InvalidSolutionDomainError(
          `Queen coordinate (${q.row}, ${q.col}) is out of bounds.`,
        );
      }
      if (blockedSet.has(`${q.row},${q.col}`)) {
        throw new InvalidSolutionDomainError(
          `Queen placed on blocked cell (${q.row}, ${q.col}).`,
        );
      }
      if (usedRows.has(q.row)) {
        throw new InvalidSolutionDomainError(`Duplicate queen in row ${q.row}.`);
      }
      if (usedCols.has(q.col)) {
        throw new InvalidSolutionDomainError(`Duplicate queen in col ${q.col}.`);
      }

      const regionRow = board.regions[q.row];
      const regionId = regionRow?.[q.col];
      if (regionId === undefined || regionId < 0 || regionId >= n) {
        throw new InvalidSolutionDomainError(
          `Invalid region ID at (${q.row}, ${q.col}).`,
        );
      }
      if (usedRegions.has(regionId)) {
        throw new InvalidSolutionDomainError(
          `Duplicate queen in region ${regionId}.`,
        );
      }

      usedRows.add(q.row);
      usedCols.add(q.col);
      usedRegions.add(regionId);
    }

    // Verify king-adjacency (no two queens within 8-neighborhood)
    for (let i = 0; i < solution.queens.length; i++) {
      const a = solution.queens[i]!;
      for (let j = i + 1; j < solution.queens.length; j++) {
        const b = solution.queens[j]!;
        if (Math.abs(a.row - b.row) <= 1 && Math.abs(a.col - b.col) <= 1) {
          throw new InvalidSolutionDomainError(
            `Queens at (${a.row},${a.col}) and (${b.row},${b.col}) touch adjacently.`,
          );
        }
      }
    }

    // Verify all fixed givens were preserved
    const queenSet = new Set(solution.queens.map((q) => `${q.row},${q.col}`));
    for (const fixed of board.fixedQueens ?? []) {
      if (!queenSet.has(`${fixed.row},${fixed.col}`)) {
        throw new InvalidSolutionDomainError(
          `Fixed queen at (${fixed.row}, ${fixed.col}) was not preserved.`,
        );
      }
    }
  }

  public verifyTango(board: TangoBoard, solution: TangoSolution): void {
    const n = board.size;
    if (n <= 0 || n % 2 !== 0) {
      throw new InvalidSolutionDomainError('Tango board size must be positive and even.');
    }
    if (solution.grid.length !== n) {
      throw new InvalidSolutionDomainError('Tango solution row count mismatch.');
    }

    const half = n / 2;

    // Verify cell values & preservation of givens
    for (let r = 0; r < n; r++) {
      const solRow = solution.grid[r];
      const givenRow = board.grid[r];
      if (!solRow || solRow.length !== n || !givenRow || givenRow.length !== n) {
        throw new InvalidSolutionDomainError(`Row ${r} has invalid length.`);
      }

      let suns = 0;
      let moons = 0;
      for (let c = 0; c < n; c++) {
        const val = solRow[c];
        if (val !== 'SUN' && val !== 'MOON') {
          throw new InvalidSolutionDomainError(`Invalid symbol at (${r}, ${c}).`);
        }
        const given = givenRow[c];
        if (given !== null && given !== undefined && given !== val) {
          throw new InvalidSolutionDomainError(
            `Given symbol at (${r}, ${c}) was overwritten.`,
          );
        }

        if (val === 'SUN') suns++;
        else moons++;

        // Horizontal max-2 consecutive check
        if (
          c >= 2 &&
          solRow[c - 1] === val &&
          solRow[c - 2] === val
        ) {
          throw new InvalidSolutionDomainError(
            `Three consecutive ${val} horizontally ending at (${r}, ${c}).`,
          );
        }
      }

      if (suns !== half || moons !== half) {
        throw new InvalidSolutionDomainError(
          `Row ${r} must have ${half} SUN and ${half} MOON, got ${suns}/${moons}.`,
        );
      }
    }

    // Column balance & vertical max-2 consecutive check
    for (let c = 0; c < n; c++) {
      let suns = 0;
      let moons = 0;
      for (let r = 0; r < n; r++) {
        const val = solution.grid[r]![c]!;
        if (val === 'SUN') suns++;
        else moons++;

        if (
          r >= 2 &&
          solution.grid[r - 1]![c] === val &&
          solution.grid[r - 2]![c] === val
        ) {
          throw new InvalidSolutionDomainError(
            `Three consecutive ${val} vertically ending at (${r}, ${c}).`,
          );
        }
      }

      if (suns !== half || moons !== half) {
        throw new InvalidSolutionDomainError(
          `Col ${c} must have ${half} SUN and ${half} MOON, got ${suns}/${moons}.`,
        );
      }
    }

    // Verify all relational connectors ('EQUAL' / 'OPPOSITE')
    for (const conn of board.connectors) {
      const a = solution.grid[conn.r1]?.[conn.c1];
      const b = solution.grid[conn.r2]?.[conn.c2];
      if (!a || !b) {
        throw new InvalidSolutionDomainError('Connector references out-of-bounds cell.');
      }
      const dist = Math.abs(conn.r1 - conn.r2) + Math.abs(conn.c1 - conn.c2);
      if (dist !== 1) {
        throw new InvalidSolutionDomainError('Connector cells are not orthogonally adjacent.');
      }
      if (conn.type === 'EQUAL' && a !== b) {
        throw new InvalidSolutionDomainError(
          `EQUAL connector violated between (${conn.r1},${conn.c1}) and (${conn.r2},${conn.c2}).`,
        );
      }
      if (conn.type === 'OPPOSITE' && a === b) {
        throw new InvalidSolutionDomainError(
          `OPPOSITE connector violated between (${conn.r1},${conn.c1}) and (${conn.r2},${conn.c2}).`,
        );
      }
    }
  }

  public verifyZip(board: ZipBoard, solution: ZipSolution): void {
    const totalCells = board.rows * board.cols;
    if (board.rows <= 0 || board.cols <= 0) {
      throw new InvalidSolutionDomainError('Invalid Zip board dimensions.');
    }
    if (solution.path.length !== totalCells) {
      throw new InvalidSolutionDomainError(
        `Zip path must visit ${totalCells} cells, got ${solution.path.length}.`,
      );
    }

    const wallSet = new Set<string>();
    for (const w of board.walls) {
      wallSet.add(`${w.r1},${w.c1}-${w.r2},${w.c2}`);
      wallSet.add(`${w.r2},${w.c2}-${w.r1},${w.c1}`);
    }

    const checkpointAtCell = new Map<string, number>();
    let maxCheckpoint = 0;
    for (const cp of board.checkpoints) {
      checkpointAtCell.set(`${cp.row},${cp.col}`, cp.number);
      if (cp.number > maxCheckpoint) {
        maxCheckpoint = cp.number;
      }
    }

    const visited = new Set<string>();
    let expectedNextCheckpoint = 1;

    for (let i = 0; i < solution.path.length; i++) {
      const curr = solution.path[i]!;
      if (
        curr.row < 0 ||
        curr.row >= board.rows ||
        curr.col < 0 ||
        curr.col >= board.cols
      ) {
        throw new InvalidSolutionDomainError(
          `Zip path cell (${curr.row}, ${curr.col}) is out of bounds.`,
        );
      }

      const key = `${curr.row},${curr.col}`;
      if (visited.has(key)) {
        throw new InvalidSolutionDomainError(
          `Zip path revisits cell (${curr.row}, ${curr.col}).`,
        );
      }
      visited.add(key);

      if (i > 0) {
        const prev = solution.path[i - 1]!;
        const manhattan =
          Math.abs(curr.row - prev.row) + Math.abs(curr.col - prev.col);
        if (manhattan !== 1) {
          throw new InvalidSolutionDomainError(
            `Non-adjacent step from (${prev.row},${prev.col}) to (${curr.row},${curr.col}).`,
          );
        }
        const edgeKey = `${prev.row},${prev.col}-${curr.row},${curr.col}`;
        if (wallSet.has(edgeKey)) {
          throw new InvalidSolutionDomainError(
            `Zip path crosses wall between (${prev.row},${prev.col}) and (${curr.row},${curr.col}).`,
          );
        }
      }

      const cpNum = checkpointAtCell.get(key);
      if (i === 0 && cpNum !== 1) {
        throw new InvalidSolutionDomainError('Zip path must start at checkpoint 1.');
      }
      if (cpNum !== undefined) {
        if (cpNum !== expectedNextCheckpoint) {
          throw new InvalidSolutionDomainError(
            `Visited checkpoint ${cpNum} out of order (expected ${expectedNextCheckpoint}).`,
          );
        }
        expectedNextCheckpoint++;
      }
    }

    if (expectedNextCheckpoint !== maxCheckpoint + 1) {
      throw new InvalidSolutionDomainError('Not all Zip checkpoints were visited.');
    }

    const lastCell = solution.path[solution.path.length - 1]!;
    const lastCp = checkpointAtCell.get(`${lastCell.row},${lastCell.col}`);
    if (lastCp !== maxCheckpoint) {
      throw new InvalidSolutionDomainError(
        `Zip path must end on final checkpoint ${maxCheckpoint}.`,
      );
    }
  }

  public verifyMiniSudoku(
    board: MiniSudokuBoard,
    solution: MiniSudokuSolution,
  ): void {
    const n = board.size;
    if (n <= 0 || board.boxRows * board.boxCols !== n) {
      throw new InvalidSolutionDomainError('Invalid Mini Sudoku box dimensions.');
    }
    if (solution.grid.length !== n) {
      throw new InvalidSolutionDomainError('Mini Sudoku solution row count mismatch.');
    }

    // Verify rows & givens
    for (let r = 0; r < n; r++) {
      const solRow = solution.grid[r];
      const givenRow = board.grid[r];
      if (!solRow || solRow.length !== n || !givenRow || givenRow.length !== n) {
        throw new InvalidSolutionDomainError(`Row ${r} has invalid length.`);
      }
      const seen = new Set<number>();
      for (let c = 0; c < n; c++) {
        const val = solRow[c]!;
        if (!Number.isInteger(val) || val < 1 || val > n) {
          throw new InvalidSolutionDomainError(
            `Digit ${val} at (${r}, ${c}) is out of range 1..${n}.`,
          );
        }
        const given = givenRow[c];
        if (given !== null && given !== undefined && given !== val) {
          throw new InvalidSolutionDomainError(
            `Given digit ${given} at (${r}, ${c}) was overwritten with ${val}.`,
          );
        }
        if (seen.has(val)) {
          throw new InvalidSolutionDomainError(`Duplicate digit ${val} in row ${r}.`);
        }
        seen.add(val);
      }
    }

    // Verify columns
    for (let c = 0; c < n; c++) {
      const seen = new Set<number>();
      for (let r = 0; r < n; r++) {
        const val = solution.grid[r]![c]!;
        if (seen.has(val)) {
          throw new InvalidSolutionDomainError(`Duplicate digit ${val} in col ${c}.`);
        }
        seen.add(val);
      }
    }

    // Verify sub-boxes
    for (let br = 0; br < n; br += board.boxRows) {
      for (let bc = 0; bc < n; bc += board.boxCols) {
        const seen = new Set<number>();
        for (let dr = 0; dr < board.boxRows; dr++) {
          for (let dc = 0; dc < board.boxCols; dc++) {
            const val = solution.grid[br + dr]![bc + dc]!;
            if (seen.has(val)) {
              throw new InvalidSolutionDomainError(
                `Duplicate digit ${val} in box starting at (${br}, ${bc}).`,
              );
            }
            seen.add(val);
          }
        }
      }
    }
  }
}
