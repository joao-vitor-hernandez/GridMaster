package com.gridmaster.app.application

import com.gridmaster.app.domain.SolutionVerifier
import com.gridmaster.app.domain.model.*
import com.gridmaster.app.domain.solvers.*
import kotlin.math.max
import kotlin.math.roundToInt
import kotlin.random.Random

/**
 * Pixel bounding box of the detected puzzle board on the Android screen,
 * allowing Phase 4's Floating Overlay and Gesture Executor to align 1:1 with cells.
 */
data class ScreenGridGeometry(
    val leftPx: Int,
    val topPx: Int,
    val widthPx: Int,
    val heightPx: Int,
    val rows: Int,
    val cols: Int,
) {
    fun cellCenterPx(coord: CellCoord): Pair<Float, Float> {
        val cellW = widthPx.toFloat() / cols
        val cellH = heightPx.toFloat() / rows
        return Pair(
            leftPx + (coord.col + 0.5f) * cellW,
            topPx + (coord.row + 0.5f) * cellH,
        )
    }
}

data class ExtractedScreenBoard(
    val board: PuzzleBoard,
    val geometry: ScreenGridGeometry,
)

enum class CadenceProfileName {
    FAST_HUMAN,
    NATURAL,
    INSTANT_DEV,
}

data class ScheduledStep(
    val step: SolutionStep,
    val delayBeforeMs: Long,
    val durationMs: Long,
    val cumulativeEndMs: Long,
)

data class ScheduledExecutionPlan(
    val profileName: CadenceProfileName,
    val initialReactionDelayMs: Long,
    val steps: List<ScheduledStep>,
    val estimatedTotalDurationMs: Long,
)

interface BoardExtractorPort {
    suspend fun extractActiveBoard(): ExtractedScreenBoard
}

interface SolutionPresenterPort {
    suspend fun presentGuide(extracted: ExtractedScreenBoard, plan: SolutionPlan)
    suspend fun clearGuide()
}

interface SolutionExecutorPort {
    suspend fun execute(
        extracted: ExtractedScreenBoard,
        plan: SolutionPlan,
        schedule: ScheduledExecutionPlan,
    )
}

class HumanCadenceScheduler(
    private val random: Random = Random.Default,
) {
    data class ProfileConfig(
        val reactionMinMs: Int,
        val reactionMaxMs: Int,
        val tapIntervalMinMs: Int,
        val tapIntervalMaxMs: Int,
        val tapPressMinMs: Int,
        val tapPressMaxMs: Int,
        val swipePerCellMinMs: Int,
        val swipePerCellMaxMs: Int,
    )

    fun schedule(
        steps: List<SolutionStep>,
        profile: CadenceProfileName = CadenceProfileName.FAST_HUMAN,
    ): ScheduledExecutionPlan {
        val cfg = when (profile) {
            CadenceProfileName.FAST_HUMAN -> ProfileConfig(1100, 1650, 105, 185, 35, 65, 32, 48)
            CadenceProfileName.NATURAL -> ProfileConfig(2000, 2900, 210, 360, 45, 90, 55, 85)
            CadenceProfileName.INSTANT_DEV -> ProfileConfig(0, 0, 0, 0, 0, 0, 0, 0)
        }

        val initialReaction = randBetween(cfg.reactionMinMs, cfg.reactionMaxMs).toLong()
        val scheduled = ArrayList<ScheduledStep>(steps.size)
        var elapsed = 0L

        for ((i, step) in steps.withIndex()) {
            val ratio = if (steps.size > 1) i.toDouble() / (steps.size - 1) else 1.0
            val factor = if (cfg.tapIntervalMaxMs == 0) 1.0 else 1.15 - 0.25 * ratio

            val delayBefore = if (i == 0) {
                initialReaction
            } else {
                max(0L, (randBetween(cfg.tapIntervalMinMs, cfg.tapIntervalMaxMs) * factor).roundToInt().toLong())
            }

            val duration = when (step) {
                is SolutionStep.SwipeZipPath ->
                    max(1, step.path.size - 1).toLong() * randBetween(cfg.swipePerCellMinMs, cfg.swipePerCellMaxMs)
                is SolutionStep.MergeSumbreakPair ->
                    2L * randBetween(cfg.swipePerCellMinMs, cfg.swipePerCellMaxMs)
                is SolutionStep.DrawPatchRect -> {
                    val span = (step.patch.bottom - step.patch.top) + (step.patch.right - step.patch.left) + 1
                    max(1, span).toLong() * randBetween(cfg.swipePerCellMinMs, cfg.swipePerCellMaxMs)
                }
                else -> randBetween(cfg.tapPressMinMs, cfg.tapPressMaxMs).toLong()
            }

            elapsed += delayBefore + duration
            scheduled.add(ScheduledStep(step, delayBefore, duration, elapsed))
        }

        return ScheduledExecutionPlan(profile, initialReaction, scheduled, elapsed)
    }

    private fun randBetween(min: Int, max: Int): Int =
        if (max <= min) max(0, min) else random.nextInt(min, max + 1)
}

class SolvePuzzleUseCase(
    private val queensSolver: QueensSolver = QueensSolver(),
    private val tangoSolver: TangoSolver = TangoSolver(),
    private val zipSolver: ZipSolver = ZipSolver(),
    private val miniSudokuSolver: MiniSudokuSolver = MiniSudokuSolver(),
    private val sumbreakSolver: SumbreakSolver = SumbreakSolver(),
    private val patchesSolver: PatchesSolver = PatchesSolver(),
    private val verifier: SolutionVerifier = SolutionVerifier(),
) {
    fun solveBoard(board: PuzzleBoard): SolutionPlan {
        val t0 = System.nanoTime()
        val solution: PuzzleSolution = when (board) {
            is QueensBoard -> queensSolver.solve(board)
            is TangoBoard -> tangoSolver.solve(board)
            is ZipBoard -> zipSolver.solve(board)
            is MiniSudokuBoard -> miniSudokuSolver.solve(board)
            is SumbreakBoard -> sumbreakSolver.solve(board)
            is PatchesBoard -> patchesSolver.solve(board)
        }

        // Mandatory Zero-Error Invariant Check
        verifier.verify(board, solution)

        val steps = buildDeltaSteps(board, solution)
        val elapsedMs = (System.nanoTime() - t0) / 1_000_000.0
        return SolutionPlan(
            puzzleType = board.puzzleType,
            solution = solution,
            steps = steps,
            solveDurationMs = elapsedMs,
        )
    }

    private fun buildDeltaSteps(board: PuzzleBoard, solution: PuzzleSolution): List<SolutionStep> =
        when (board) {
            is QueensBoard -> {
                val fixed = board.fixedQueens.toHashSet()
                (solution as QueensSolution).queens
                    .filter { it !in fixed }
                    .map { SolutionStep.PlaceQueen(it) }
            }
            is TangoBoard -> {
                val sol = solution as TangoSolution
                val list = ArrayList<SolutionStep>()
                for (r in 0 until board.size) {
                    for (c in 0 until board.size) {
                        if (board.grid[r][c] == null) {
                            list.add(SolutionStep.PlaceTangoSymbol(CellCoord(r, c), sol.grid[r][c]))
                        }
                    }
                }
                list
            }
            is ZipBoard -> listOf(SolutionStep.SwipeZipPath((solution as ZipSolution).path))
            is MiniSudokuBoard -> {
                val sol = solution as MiniSudokuSolution
                val list = ArrayList<SolutionStep>()
                for (r in 0 until board.size) {
                    for (c in 0 until board.size) {
                        if (board.grid[r][c] == null) {
                            list.add(SolutionStep.PlaceSudokuDigit(CellCoord(r, c), sol.grid[r][c]))
                        }
                    }
                }
                list
            }
            is SumbreakBoard -> {
                val sol = solution as SumbreakSolution
                val total = sol.moves.size
                sol.moves.mapIndexed { idx, mv ->
                    SolutionStep.MergeSumbreakPair(mv.from, mv.to, mv.resultingValue, idx + 1, total)
                }
            }
            is PatchesBoard -> {
                val clueById = board.clues.associateBy { it.id }
                (solution as PatchesSolution).patches.map { patch ->
                    SolutionStep.DrawPatchRect(patch, clueById.getValue(patch.clueId))
                }
            }
        }
}
