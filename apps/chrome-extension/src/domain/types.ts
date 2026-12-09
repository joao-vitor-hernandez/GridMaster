/**
 * Domain Layer — Pure Mathematical Entities & Value Objects
 * Zero external runtime dependencies (Clean Architecture Rule #1).
 */

export type PuzzleType = 'queens' | 'tango' | 'zip' | 'mini-sudoku';

export interface CellCoord {
  readonly row: number;
  readonly col: number;
}

// ============================================================================
// 1. QUEENS DOMAIN MODELS
// ============================================================================

export interface QueensBoard {
  readonly kind: 'queens';
  readonly size: number;
  /** N x N matrix of integer region IDs (0 .. size - 1) */
  readonly regions: ReadonlyArray<ReadonlyArray<number>>;
  /** Optional pre-placed queens on the board */
  readonly fixedQueens?: ReadonlyArray<CellCoord>;
  /** Optional pre-marked X / blocked cells */
  readonly blockedCells?: ReadonlyArray<CellCoord>;
}

export interface QueensSolution {
  readonly kind: 'queens';
  /** Ordered list of N coordinates (sorted by row 0 .. size - 1) */
  readonly queens: ReadonlyArray<CellCoord>;
}

// ============================================================================
// 2. TANGO DOMAIN MODELS
// ============================================================================

export type TangoSymbol = 'SUN' | 'MOON';
export type TangoConnectorType = 'EQUAL' | 'OPPOSITE';

export interface TangoConnector {
  readonly r1: number;
  readonly c1: number;
  readonly r2: number;
  readonly c2: number;
  readonly type: TangoConnectorType;
}

export interface TangoBoard {
  readonly kind: 'tango';
  /** Even dimension N (typically 6) */
  readonly size: number;
  /** N x N matrix of initial symbols or null for empty cells */
  readonly grid: ReadonlyArray<ReadonlyArray<TangoSymbol | null>>;
  /** Orthogonal relational constraints ('=' EQUAL or 'x' OPPOSITE) */
  readonly connectors: ReadonlyArray<TangoConnector>;
}

export interface TangoSolution {
  readonly kind: 'tango';
  readonly grid: ReadonlyArray<ReadonlyArray<TangoSymbol>>;
}

// ============================================================================
// 3. ZIP DOMAIN MODELS
// ============================================================================

export interface ZipCheckpoint {
  /** 1-based sequential checkpoint number (1 .. K) */
  readonly number: number;
  readonly row: number;
  readonly col: number;
}

export interface ZipWall {
  readonly r1: number;
  readonly c1: number;
  readonly r2: number;
  readonly c2: number;
}

export interface ZipBoard {
  readonly kind: 'zip';
  readonly rows: number;
  readonly cols: number;
  readonly checkpoints: ReadonlyArray<ZipCheckpoint>;
  readonly walls: ReadonlyArray<ZipWall>;
}

export interface ZipSolution {
  readonly kind: 'zip';
  /** Ordered Hamiltonian path of length rows * cols from checkpoint 1 to checkpoint K */
  readonly path: ReadonlyArray<CellCoord>;
}

// ============================================================================
// 4. MINI SUDOKU DOMAIN MODELS
// ============================================================================

export interface MiniSudokuBoard {
  readonly kind: 'mini-sudoku';
  /** Standard LinkedIn Mini Sudoku is 6 (with 2x3 boxes) */
  readonly size: number;
  readonly boxRows: number;
  readonly boxCols: number;
  /** N x N matrix of given digits (1 .. size) or null for empty cells */
  readonly grid: ReadonlyArray<ReadonlyArray<number | null>>;
}

export interface MiniSudokuSolution {
  readonly kind: 'mini-sudoku';
  readonly grid: ReadonlyArray<ReadonlyArray<number>>;
}

// ============================================================================
// UNIFIED POLYMORPHIC UNIONS & EXECUTION STEPS
// ============================================================================

export type PuzzleBoard = QueensBoard | TangoBoard | ZipBoard | MiniSudokuBoard;
export type PuzzleSolution =
  | QueensSolution
  | TangoSolution
  | ZipSolution
  | MiniSudokuSolution;

export type SolutionStep =
  | { readonly type: 'PLACE_QUEEN'; readonly target: CellCoord }
  | {
      readonly type: 'PLACE_TANGO_SYMBOL';
      readonly target: CellCoord;
      readonly symbol: TangoSymbol;
    }
  | { readonly type: 'SWIPE_ZIP_PATH'; readonly path: ReadonlyArray<CellCoord> }
  | {
      readonly type: 'PLACE_SUDOKU_DIGIT';
      readonly target: CellCoord;
      readonly digit: number;
    };

export interface SolutionPlan {
  readonly puzzleType: PuzzleType;
  readonly solution: PuzzleSolution;
  /** Delta steps required to complete the board (excludes already pre-filled givens) */
  readonly steps: ReadonlyArray<SolutionStep>;
  readonly solveDurationMs: number;
}
