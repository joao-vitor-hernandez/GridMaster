/**
 * Domain Layer — Pure Mathematical Entities & Value Objects
 * Zero external runtime dependencies (Clean Architecture Rule #1).
 */

export type PuzzleType =
  | 'queens'
  | 'tango'
  | 'zip'
  | 'mini-sudoku'
  | 'sumbreak'
  | 'patches';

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
// 5. SUMBREAK DOMAIN MODELS
// ============================================================================

export type SumbreakModifierOp = 'ADD' | 'MUL';

export interface SumbreakModifier {
  readonly row: number;
  readonly col: number;
  readonly op: SumbreakModifierOp;
  readonly amount: number;
}

export interface SumbreakBoard {
  readonly kind: 'sumbreak';
  readonly rows: number;
  readonly cols: number;
  /** rows x cols matrix of positive integer tile values or null for empty/modifier cells */
  readonly grid: ReadonlyArray<ReadonlyArray<number | null>>;
  /** Optional wildcard modifier tiles (+N or xN) */
  readonly modifiers?: ReadonlyArray<SumbreakModifier>;
}

export interface SumbreakMergeMove {
  readonly from: CellCoord;
  readonly to: CellCoord;
  readonly resultingValue: number;
}

export interface SumbreakSolution {
  readonly kind: 'sumbreak';
  readonly moves: ReadonlyArray<SumbreakMergeMove>;
  readonly finalCell: CellCoord;
  readonly finalValue: number;
}

// ============================================================================
// 6. PATCHES DOMAIN MODELS
// ============================================================================

export type PatchShapeType =
  | 'SQUARE'
  | 'VERTICAL_RECT'
  | 'HORIZONTAL_RECT'
  | 'ANY_RECT';

export interface PatchClue {
  readonly id: number;
  readonly row: number;
  readonly col: number;
  readonly shape: PatchShapeType;
  /** Exact cell count if numbered (e.g. 3, 4), or null if unnumbered */
  readonly targetArea: number | null;
  /** Optional CSS accent color hint for visual guide styling */
  readonly colorHint?: string;
}

export interface PatchesBoard {
  readonly kind: 'patches';
  readonly rows: number;
  readonly cols: number;
  readonly clues: ReadonlyArray<PatchClue>;
}

export interface PlacedPatch {
  readonly clueId: number;
  readonly top: number;
  readonly left: number;
  readonly bottom: number;
  readonly right: number;
}

export interface PatchesSolution {
  readonly kind: 'patches';
  /** Placed rectangles covering the entire grid, sorted by clueId ascending */
  readonly patches: ReadonlyArray<PlacedPatch>;
}

// ============================================================================
// UNIFIED POLYMORPHIC UNIONS & EXECUTION STEPS
// ============================================================================

export type PuzzleBoard =
  | QueensBoard
  | TangoBoard
  | ZipBoard
  | MiniSudokuBoard
  | SumbreakBoard
  | PatchesBoard;

export type PuzzleSolution =
  | QueensSolution
  | TangoSolution
  | ZipSolution
  | MiniSudokuSolution
  | SumbreakSolution
  | PatchesSolution;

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
    }
  | {
      readonly type: 'MERGE_SUMBREAK_PAIR';
      readonly from: CellCoord;
      readonly to: CellCoord;
      readonly resultingValue: number;
      readonly stepIndex: number;
      readonly totalSteps: number;
    }
  | {
      readonly type: 'DRAW_PATCH_RECT';
      readonly patch: PlacedPatch;
      readonly clue: PatchClue;
    };

export interface SolutionPlan {
  readonly puzzleType: PuzzleType;
  readonly solution: PuzzleSolution;
  /** Delta steps required to complete the board (excludes already pre-filled givens) */
  readonly steps: ReadonlyArray<SolutionStep>;
  readonly solveDurationMs: number;
}
