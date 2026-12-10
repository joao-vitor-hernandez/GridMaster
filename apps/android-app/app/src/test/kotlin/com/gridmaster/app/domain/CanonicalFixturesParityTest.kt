package com.gridmaster.app.domain

import com.gridmaster.app.application.CadenceProfileName
import com.gridmaster.app.application.HumanCadenceScheduler
import com.gridmaster.app.application.SolvePuzzleUseCase
import com.gridmaster.app.domain.error.InvalidSolutionDomainError
import com.gridmaster.app.domain.error.UnsolvableBoardError
import com.gridmaster.app.domain.model.*
import com.gridmaster.app.domain.solvers.*
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import org.junit.Assert.*
import org.junit.Test
import java.io.File
import kotlin.random.Random

class CanonicalFixturesParityTest {

    @Serializable
    private data class CanonicalFixtureEnvelope(
        val id: String,
        val description: String = "",
        val expectValid: Boolean,
        val board: PuzzleBoard,
        val expectedSolution: PuzzleSolution? = null,
        val expectedFinalValue: Int? = null,
        val expectedMoveCount: Int? = null,
    )

    private val json = Json { ignoreUnknownKeys = true }
    private val verifier = SolutionVerifier()
    private val useCase = SolvePuzzleUseCase()
    private val queensSolver = QueensSolver()
    private val tangoSolver = TangoSolver()
    private val zipSolver = ZipSolver()
    private val miniSudokuSolver = MiniSudokuSolver()
    private val sumbreakSolver = SumbreakSolver()
    private val patchesSolver = PatchesSolver()

    private fun resolveFixturesRoot(): File {
        val candidates = listOf(
            File("../../test-fixtures/puzzles"),
            File("../../../test-fixtures/puzzles"),
            File("test-fixtures/puzzles"),
        )
        return candidates.firstOrNull { it.exists() && it.isDirectory }
            ?: error("Could not locate shared test-fixtures/puzzles directory from ${File(".").absolutePath}")
    }

    private fun loadCategory(category: String): List<CanonicalFixtureEnvelope> {
        val dir = File(resolveFixturesRoot(), category)
        assertTrue("Missing fixture category $category", dir.isDirectory)
        val files = dir.listFiles { f -> f.extension == "json" }?.sortedBy { it.name }.orEmpty()
        assertTrue("No JSON fixtures found in $category", files.isNotEmpty())
        return files.map { file ->
            json.decodeFromString(CanonicalFixtureEnvelope.serializer(), file.readText(Charsets.UTF_8))
        }
    }

    @Test
    fun `should solve all valid canonical fixtures across all 6 puzzle types and reject all invalid ones`() {
        val categories = listOf("queens", "tango", "zip", "mini-sudoku", "sumbreak", "patches")
        var totalTested = 0

        for (cat in categories) {
            for (fx in loadCategory(cat)) {
                totalTested++
                if (fx.expectValid) {
                    val plan = useCase.solveBoard(fx.board)
                    verifier.verify(fx.board, plan.solution)

                    when (val b = fx.board) {
                        is QueensBoard -> {
                            assertEquals(fx.id, fx.expectedSolution, plan.solution)
                            assertEquals(fx.id, 1, queensSolver.countSolutions(b, 2))
                        }
                        is TangoBoard -> {
                            assertEquals(fx.id, fx.expectedSolution, plan.solution)
                            assertEquals(fx.id, 1, tangoSolver.countSolutions(b, 2))
                        }
                        is ZipBoard -> {
                            assertEquals(fx.id, fx.expectedSolution, plan.solution)
                            assertEquals(fx.id, 1, zipSolver.countSolutions(b, 2))
                        }
                        is MiniSudokuBoard -> {
                            assertEquals(fx.id, fx.expectedSolution, plan.solution)
                            assertEquals(fx.id, 1, miniSudokuSolver.countSolutions(b, 2))
                        }
                        is SumbreakBoard -> {
                            val sol = plan.solution as SumbreakSolution
                            assertEquals(fx.id, fx.expectedFinalValue, sol.finalValue)
                            assertEquals(fx.id, fx.expectedMoveCount, sol.moves.size)
                        }
                        is PatchesBoard -> {
                            assertEquals(fx.id, fx.expectedSolution, plan.solution)
                            assertEquals(fx.id, 1, patchesSolver.countSolutions(b, 2))
                        }
                    }
                } else {
                    assertThrows("Expected ${fx.id} to be unsolvable", UnsolvableBoardError::class.java) {
                        useCase.solveBoard(fx.board)
                    }
                }
            }
        }

        assertEquals("Should verify all 19 canonical shared JSON fixtures", 19, totalTested)
    }

    @Test
    fun `should reject tampered solutions via SolutionVerifier and schedule deterministic humanized cadence`() {
        val queensFx = loadCategory("queens").first { it.expectValid }
        val tampered = QueensSolution(
            queens = listOf(
                CellCoord(0, 0),
                CellCoord(1, 1),
                CellCoord(2, 4),
                CellCoord(3, 2),
                CellCoord(4, 3),
            ),
        )
        assertThrows(InvalidSolutionDomainError::class.java) {
            verifier.verify(queensFx.board, tampered)
        }

        val plan = useCase.solveBoard(queensFx.board)
        val scheduler = HumanCadenceScheduler(Random(42))
        val schedule = scheduler.schedule(plan.steps, CadenceProfileName.FAST_HUMAN)
        assertTrue(schedule.initialReactionDelayMs in 1100..1650)
        assertEquals(plan.steps.size, schedule.steps.size)
        assertTrue(schedule.estimatedTotalDurationMs > 1300L)
    }
}
