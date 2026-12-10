@file:OptIn(kotlinx.serialization.ExperimentalSerializationApi::class)

package com.gridmaster.app.domain.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonClassDiscriminator

enum class PuzzleType(val wireName: String, val displayName: String) {
    QUEENS("queens", "Queens"),
    TANGO("tango", "Tango"),
    ZIP("zip", "Zip"),
    MINI_SUDOKU("mini-sudoku", "Mini Sudoku"),
    SUMBREAK("sumbreak", "Sumbreak"),
    PATCHES("patches", "Patches"),
}

@Serializable
data class CellCoord(
    val row: Int,
    val col: Int,
)

@Serializable
@JsonClassDiscriminator("kind")
sealed interface PuzzleBoard {
    val puzzleType: PuzzleType
}

@Serializable
@JsonClassDiscriminator("kind")
sealed interface PuzzleSolution {
    val puzzleType: PuzzleType
}

// ============================================================================
// 1. QUEENS
// ============================================================================

@Serializable
@SerialName("queens")
data class QueensBoard(
    val size: Int,
    val regions: List<List<Int>>,
    val fixedQueens: List<CellCoord> = emptyList(),
    val blockedCells: List<CellCoord> = emptyList(),
) : PuzzleBoard {
    override val puzzleType: PuzzleType get() = PuzzleType.QUEENS
}

@Serializable
@SerialName("queens")
data class QueensSolution(
    val queens: List<CellCoord>,
) : PuzzleSolution {
    override val puzzleType: PuzzleType get() = PuzzleType.QUEENS
}

// ============================================================================
// 2. TANGO
// ============================================================================

@Serializable
enum class TangoSymbol {
    SUN,
    MOON,
}

@Serializable
enum class TangoConnectorType {
    EQUAL,
    OPPOSITE,
}

@Serializable
data class TangoConnector(
    val r1: Int,
    val c1: Int,
    val r2: Int,
    val c2: Int,
    val type: TangoConnectorType,
)

@Serializable
@SerialName("tango")
data class TangoBoard(
    val size: Int,
    val grid: List<List<TangoSymbol?>>,
    val connectors: List<TangoConnector> = emptyList(),
) : PuzzleBoard {
    override val puzzleType: PuzzleType get() = PuzzleType.TANGO
}

@Serializable
@SerialName("tango")
data class TangoSolution(
    val grid: List<List<TangoSymbol>>,
) : PuzzleSolution {
    override val puzzleType: PuzzleType get() = PuzzleType.TANGO
}

// ============================================================================
// 3. ZIP
// ============================================================================

@Serializable
data class ZipCheckpoint(
    val number: Int,
    val row: Int,
    val col: Int,
)

@Serializable
data class ZipWall(
    val r1: Int,
    val c1: Int,
    val r2: Int,
    val c2: Int,
)

@Serializable
@SerialName("zip")
data class ZipBoard(
    val rows: Int,
    val cols: Int,
    val checkpoints: List<ZipCheckpoint>,
    val walls: List<ZipWall> = emptyList(),
) : PuzzleBoard {
    override val puzzleType: PuzzleType get() = PuzzleType.ZIP
}

@Serializable
@SerialName("zip")
data class ZipSolution(
    val path: List<CellCoord>,
) : PuzzleSolution {
    override val puzzleType: PuzzleType get() = PuzzleType.ZIP
}

// ============================================================================
// 4. MINI SUDOKU
// ============================================================================

@Serializable
@SerialName("mini-sudoku")
data class MiniSudokuBoard(
    val size: Int,
    val boxRows: Int,
    val boxCols: Int,
    val grid: List<List<Int?>>,
) : PuzzleBoard {
    override val puzzleType: PuzzleType get() = PuzzleType.MINI_SUDOKU
}

@Serializable
@SerialName("mini-sudoku")
data class MiniSudokuSolution(
    val grid: List<List<Int>>,
) : PuzzleSolution {
    override val puzzleType: PuzzleType get() = PuzzleType.MINI_SUDOKU
}

// ============================================================================
// 5. SUMBREAK
// ============================================================================

@Serializable
enum class SumbreakModifierOp {
    ADD,
    MUL,
}

@Serializable
data class SumbreakModifier(
    val row: Int,
    val col: Int,
    val op: SumbreakModifierOp,
    val amount: Int,
)

@Serializable
@SerialName("sumbreak")
data class SumbreakBoard(
    val rows: Int,
    val cols: Int,
    val grid: List<List<Int?>>,
    val modifiers: List<SumbreakModifier> = emptyList(),
) : PuzzleBoard {
    override val puzzleType: PuzzleType get() = PuzzleType.SUMBREAK
}

@Serializable
data class SumbreakMergeMove(
    val from: CellCoord,
    val to: CellCoord,
    val resultingValue: Int,
)

@Serializable
@SerialName("sumbreak")
data class SumbreakSolution(
    val moves: List<SumbreakMergeMove>,
    val finalCell: CellCoord,
    val finalValue: Int,
) : PuzzleSolution {
    override val puzzleType: PuzzleType get() = PuzzleType.SUMBREAK
}

// ============================================================================
// 6. PATCHES
// ============================================================================

@Serializable
enum class PatchShapeType {
    SQUARE,
    VERTICAL_RECT,
    HORIZONTAL_RECT,
    ANY_RECT,
}

@Serializable
data class PatchClue(
    val id: Int,
    val row: Int,
    val col: Int,
    val shape: PatchShapeType,
    val targetArea: Int? = null,
    val colorArgb: Int? = null,
)

@Serializable
@SerialName("patches")
data class PatchesBoard(
    val rows: Int,
    val cols: Int,
    val clues: List<PatchClue>,
) : PuzzleBoard {
    override val puzzleType: PuzzleType get() = PuzzleType.PATCHES
}

@Serializable
data class PlacedPatch(
    val clueId: Int,
    val top: Int,
    val left: Int,
    val bottom: Int,
    val right: Int,
)

@Serializable
@SerialName("patches")
data class PatchesSolution(
    val patches: List<PlacedPatch>,
) : PuzzleSolution {
    override val puzzleType: PuzzleType get() = PuzzleType.PATCHES
}

// ============================================================================
// EXECUTION STEPS & PLAN
// ============================================================================

sealed interface SolutionStep {
    data class PlaceQueen(val target: CellCoord) : SolutionStep
    data class PlaceTangoSymbol(val target: CellCoord, val symbol: TangoSymbol) : SolutionStep
    data class SwipeZipPath(val path: List<CellCoord>) : SolutionStep
    data class PlaceSudokuDigit(val target: CellCoord, val digit: Int) : SolutionStep
    data class MergeSumbreakPair(
        val from: CellCoord,
        val to: CellCoord,
        val resultingValue: Int,
        val stepIndex: Int,
        val totalSteps: Int,
    ) : SolutionStep
    data class DrawPatchRect(val patch: PlacedPatch, val clue: PatchClue) : SolutionStep
}

data class SolutionPlan(
    val puzzleType: PuzzleType,
    val solution: PuzzleSolution,
    val steps: List<SolutionStep>,
    val solveDurationMs: Double,
)
