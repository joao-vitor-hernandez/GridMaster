package com.gridmaster.app.domain

import com.gridmaster.app.domain.error.InvalidSolutionDomainError
import com.gridmaster.app.domain.model.*
import kotlin.math.abs

/**
 * Independent Zero-Error Invariant Verifier in Pure Kotlin.
 * Re-validates every rule of all 6 logic puzzles from scratch before any overlay or gesture runs.
 */
class SolutionVerifier {

    fun verify(board: PuzzleBoard, solution: PuzzleSolution) {
        if (board.puzzleType != solution.puzzleType) {
            throw InvalidSolutionDomainError(
                "Kind mismatch: board is ${board.puzzleType}, solution is ${solution.puzzleType}.",
            )
        }
        when (board) {
            is QueensBoard -> verifyQueens(board, solution as QueensSolution)
            is TangoBoard -> verifyTango(board, solution as TangoSolution)
            is ZipBoard -> verifyZip(board, solution as ZipSolution)
            is MiniSudokuBoard -> verifyMiniSudoku(board, solution as MiniSudokuSolution)
            is SumbreakBoard -> verifySumbreak(board, solution as SumbreakSolution)
            is PatchesBoard -> verifyPatches(board, solution as PatchesSolution)
        }
    }

    fun verifyQueens(board: QueensBoard, solution: QueensSolution) {
        val n = board.size
        if (n <= 0 || board.regions.size != n) {
            throw InvalidSolutionDomainError("Invalid Queens board dimensions.")
        }
        if (solution.queens.size != n) {
            throw InvalidSolutionDomainError("Expected $n queens, got ${solution.queens.size}.")
        }

        val usedRows = HashSet<Int>()
        val usedCols = HashSet<Int>()
        val usedRegions = HashSet<Int>()
        val blockedSet = board.blockedCells.toHashSet()

        for (q in solution.queens) {
            if (q.row !in 0 until n || q.col !in 0 until n) {
                throw InvalidSolutionDomainError("Queen (${q.row}, ${q.col}) out of bounds.")
            }
            if (q in blockedSet) {
                throw InvalidSolutionDomainError("Queen placed on blocked cell (${q.row}, ${q.col}).")
            }
            if (!usedRows.add(q.row)) {
                throw InvalidSolutionDomainError("Duplicate queen in row ${q.row}.")
            }
            if (!usedCols.add(q.col)) {
                throw InvalidSolutionDomainError("Duplicate queen in col ${q.col}.")
            }
            val regId = board.regions.getOrNull(q.row)?.getOrNull(q.col)
                ?: throw InvalidSolutionDomainError("Missing region at (${q.row}, ${q.col}).")
            if (regId !in 0 until n) {
                throw InvalidSolutionDomainError("Invalid region ID $regId.")
            }
            if (!usedRegions.add(regId)) {
                throw InvalidSolutionDomainError("Duplicate queen in region $regId.")
            }
        }

        for (i in solution.queens.indices) {
            val a = solution.queens[i]
            for (j in i + 1 until solution.queens.size) {
                val b = solution.queens[j]
                if (abs(a.row - b.row) <= 1 && abs(a.col - b.col) <= 1) {
                    throw InvalidSolutionDomainError(
                        "Queens at (${a.row},${a.col}) and (${b.row},${b.col}) touch adjacently.",
                    )
                }
            }
        }

        val placedSet = solution.queens.toHashSet()
        for (fixed in board.fixedQueens) {
            if (fixed !in placedSet) {
                throw InvalidSolutionDomainError("Fixed queen at (${fixed.row}, ${fixed.col}) was not preserved.")
            }
        }
    }

    fun verifyTango(board: TangoBoard, solution: TangoSolution) {
        val n = board.size
        if (n <= 0 || n % 2 != 0 || solution.grid.size != n) {
            throw InvalidSolutionDomainError("Invalid Tango board/solution dimensions.")
        }
        val half = n / 2

        for (r in 0 until n) {
            val solRow = solution.grid[r]
            val givenRow = board.grid.getOrNull(r)
            if (solRow.size != n || givenRow == null || givenRow.size != n) {
                throw InvalidSolutionDomainError("Row $r length mismatch.")
            }
            var suns = 0
            var moons = 0
            for (c in 0 until n) {
                val v = solRow[c]
                val given = givenRow[c]
                if (given != null && given != v) {
                    throw InvalidSolutionDomainError("Given Tango symbol at ($r, $c) overwritten.")
                }
                if (v == TangoSymbol.SUN) suns++ else moons++
                if (c >= 2 && solRow[c - 1] == v && solRow[c - 2] == v) {
                    throw InvalidSolutionDomainError("Three consecutive $v horizontally at ($r, $c).")
                }
            }
            if (suns != half || moons != half) {
                throw InvalidSolutionDomainError("Row $r imbalance: $suns SUN vs $moons MOON.")
            }
        }

        for (c in 0 until n) {
            var suns = 0
            var moons = 0
            for (r in 0 until n) {
                val v = solution.grid[r][c]
                if (v == TangoSymbol.SUN) suns++ else moons++
                if (r >= 2 && solution.grid[r - 1][c] == v && solution.grid[r - 2][c] == v) {
                    throw InvalidSolutionDomainError("Three consecutive $v vertically at ($r, $c).")
                }
            }
            if (suns != half || moons != half) {
                throw InvalidSolutionDomainError("Col $c imbalance: $suns SUN vs $moons MOON.")
            }
        }

        for (conn in board.connectors) {
            if (conn.r1 !in 0 until n || conn.c1 !in 0 until n || conn.r2 !in 0 until n || conn.c2 !in 0 until n) {
                throw InvalidSolutionDomainError("Connector out of bounds.")
            }
            if (abs(conn.r1 - conn.r2) + abs(conn.c1 - conn.c2) != 1) {
                throw InvalidSolutionDomainError("Connector cells not adjacent.")
            }
            val a = solution.grid[conn.r1][conn.c1]
            val b = solution.grid[conn.r2][conn.c2]
            if (conn.type == TangoConnectorType.EQUAL && a != b) {
                throw InvalidSolutionDomainError("EQUAL connector violated at (${conn.r1},${conn.c1})-(${conn.r2},${conn.c2}).")
            }
            if (conn.type == TangoConnectorType.OPPOSITE && a == b) {
                throw InvalidSolutionDomainError("OPPOSITE connector violated at (${conn.r1},${conn.c1})-(${conn.r2},${conn.c2}).")
            }
        }
    }

    fun verifyZip(board: ZipBoard, solution: ZipSolution) {
        val total = board.rows * board.cols
        if (board.rows <= 0 || board.cols <= 0 || solution.path.size != total) {
            throw InvalidSolutionDomainError("Zip path length mismatch.")
        }

        val wallSet = HashSet<String>()
        for (w in board.walls) {
            wallSet.add("${w.r1},${w.c1}-${w.r2},${w.c2}")
            wallSet.add("${w.r2},${w.c2}-${w.r1},${w.c1}")
        }

        val cpMap = HashMap<CellCoord, Int>()
        var maxCp = 0
        for (cp in board.checkpoints) {
            cpMap[CellCoord(cp.row, cp.col)] = cp.number
            if (cp.number > maxCp) maxCp = cp.number
        }

        val visited = HashSet<CellCoord>()
        var expectedNextCp = 1

        for (i in solution.path.indices) {
            val curr = solution.path[i]
            if (curr.row !in 0 until board.rows || curr.col !in 0 until board.cols) {
                throw InvalidSolutionDomainError("Zip coordinate out of bounds: $curr.")
            }
            if (!visited.add(curr)) {
                throw InvalidSolutionDomainError("Zip path revisits cell $curr.")
            }
            if (i > 0) {
                val prev = solution.path[i - 1]
                if (abs(curr.row - prev.row) + abs(curr.col - prev.col) != 1) {
                    throw InvalidSolutionDomainError("Non-adjacent Zip step $prev -> $curr.")
                }
                if ("${prev.row},${prev.col}-${curr.row},${curr.col}" in wallSet) {
                    throw InvalidSolutionDomainError("Zip path crosses wall between $prev and $curr.")
                }
            }
            val cpNum = cpMap[curr]
            if (i == 0 && cpNum != 1) {
                throw InvalidSolutionDomainError("Zip path must start on checkpoint 1.")
            }
            if (cpNum != null) {
                if (cpNum != expectedNextCp) {
                    throw InvalidSolutionDomainError("Visited checkpoint $cpNum out of order (expected $expectedNextCp).")
                }
                expectedNextCp++
            }
        }

        if (expectedNextCp != maxCp + 1) {
            throw InvalidSolutionDomainError("Not all Zip checkpoints visited.")
        }
        val lastCp = cpMap[solution.path.last()]
        if (lastCp != maxCp) {
            throw InvalidSolutionDomainError("Zip path must terminate at checkpoint $maxCp.")
        }
    }

    fun verifyMiniSudoku(board: MiniSudokuBoard, solution: MiniSudokuSolution) {
        val n = board.size
        if (n <= 0 || board.boxRows * board.boxCols != n || solution.grid.size != n) {
            throw InvalidSolutionDomainError("Invalid Mini Sudoku dimensions.")
        }

        for (r in 0 until n) {
            val solRow = solution.grid[r]
            val givenRow = board.grid.getOrNull(r)
            if (solRow.size != n || givenRow == null || givenRow.size != n) {
                throw InvalidSolutionDomainError("Row $r length mismatch.")
            }
            val seen = HashSet<Int>()
            for (c in 0 until n) {
                val v = solRow[c]
                if (v !in 1..n) {
                    throw InvalidSolutionDomainError("Digit $v out of range 1..$n at ($r, $c).")
                }
                val given = givenRow[c]
                if (given != null && given != v) {
                    throw InvalidSolutionDomainError("Given digit $given overwritten with $v at ($r, $c).")
                }
                if (!seen.add(v)) {
                    throw InvalidSolutionDomainError("Duplicate digit $v in row $r.")
                }
            }
        }

        for (c in 0 until n) {
            val seen = HashSet<Int>()
            for (r in 0 until n) {
                val v = solution.grid[r][c]
                if (!seen.add(v)) {
                    throw InvalidSolutionDomainError("Duplicate digit $v in col $c.")
                }
            }
        }

        var br = 0
        while (br < n) {
            var bc = 0
            while (bc < n) {
                val seen = HashSet<Int>()
                for (dr in 0 until board.boxRows) {
                    for (dc in 0 until board.boxCols) {
                        val v = solution.grid[br + dr][bc + dc]
                        if (!seen.add(v)) {
                            throw InvalidSolutionDomainError("Duplicate digit $v in box ($br, $bc).")
                        }
                    }
                }
                bc += board.boxCols
            }
            br += board.boxRows
        }
    }

    fun verifySumbreak(board: SumbreakBoard, solution: SumbreakSolution) {
        val rows = board.rows
        val cols = board.cols
        if (rows <= 0 || cols <= 0 || board.grid.size != rows) {
            throw InvalidSolutionDomainError("Invalid Sumbreak dimensions.")
        }

        val simGrid = Array(rows) { r ->
            val src = board.grid[r]
            if (src.size != cols) throw InvalidSolutionDomainError("Sumbreak row $r length mismatch.")
            Array<Int?>(cols) { c -> src[c] }
        }
        val simMods = board.modifiers.associateBy { CellCoord(it.row, it.col) }.toMutableMap()

        for ((idx, mv) in solution.moves.withIndex()) {
            val f = mv.from
            val t = mv.to
            if (f.row !in 0 until rows || f.col !in 0 until cols || t.row !in 0 until rows || t.col !in 0 until cols) {
                throw InvalidSolutionDomainError("Sumbreak move $idx out of bounds.")
            }
            if (abs(f.row - t.row) + abs(f.col - t.col) != 1) {
                throw InvalidSolutionDomainError("Sumbreak move $idx not orthogonally adjacent.")
            }
            val fromVal = simGrid[f.row][f.col]
                ?: throw InvalidSolutionDomainError("Sumbreak move $idx drags from empty cell $f.")

            val toVal = simGrid[t.row][t.col]
            val toMod = simMods[t]

            val computed = when {
                toVal != null -> {
                    if (fromVal != toVal) {
                        throw InvalidSolutionDomainError("Sumbreak move $idx merges unequal values $fromVal and $toVal.")
                    }
                    fromVal + toVal
                }
                toMod != null -> {
                    simMods.remove(t)
                    if (toMod.op == SumbreakModifierOp.ADD) fromVal + toMod.amount else fromVal * toMod.amount
                }
                else -> throw InvalidSolutionDomainError("Sumbreak move $idx drags onto empty cell $t.")
            }

            if (computed != mv.resultingValue) {
                throw InvalidSolutionDomainError("Sumbreak move $idx expected $computed, got ${mv.resultingValue}.")
            }

            simGrid[f.row][f.col] = null
            simGrid[t.row][t.col] = computed
        }

        if (simMods.isNotEmpty()) {
            throw InvalidSolutionDomainError("Unconsumed Sumbreak modifiers remain.")
        }

        var remCount = 0
        var lastCell = CellCoord(-1, -1)
        var lastVal = -1
        for (r in 0 until rows) {
            for (c in 0 until cols) {
                val v = simGrid[r][c]
                if (v != null) {
                    remCount++
                    lastCell = CellCoord(r, c)
                    lastVal = v
                }
            }
        }

        if (remCount != 1 || lastCell != solution.finalCell || lastVal != solution.finalValue) {
            throw InvalidSolutionDomainError("Sumbreak final board outcome mismatch (rem=$remCount, val=$lastVal).")
        }
    }

    fun verifyPatches(board: PatchesBoard, solution: PatchesSolution) {
        val rows = board.rows
        val cols = board.cols
        if (rows <= 0 || cols <= 0 || solution.patches.size != board.clues.size) {
            throw InvalidSolutionDomainError("Invalid Patches solution count or dimensions.")
        }

        val clueById = board.clues.associateBy { it.id }
        val seenIds = HashSet<Int>()
        val coveredBy = IntArray(rows * cols) { -1 }

        for (p in solution.patches) {
            val clue = clueById[p.clueId]
                ?: throw InvalidSolutionDomainError("Unknown clueId ${p.clueId}.")
            if (!seenIds.add(p.clueId)) {
                throw InvalidSolutionDomainError("Duplicate patch for clueId ${p.clueId}.")
            }
            if (p.top < 0 || p.bottom >= rows || p.top > p.bottom || p.left < 0 || p.right >= cols || p.left > p.right) {
                throw InvalidSolutionDomainError("Invalid bounds on patch ${p.clueId}.")
            }
            if (clue.row !in p.top..p.bottom || clue.col !in p.left..p.right) {
                throw InvalidSolutionDomainError("Patch ${p.clueId} does not contain its seed clue.")
            }

            val h = p.bottom - p.top + 1
            val w = p.right - p.left + 1
            val area = h * w
            if (clue.targetArea != null && area != clue.targetArea) {
                throw InvalidSolutionDomainError("Patch ${p.clueId} area $area != ${clue.targetArea}.")
            }
            when (clue.shape) {
                PatchShapeType.SQUARE -> if (w != h) throw InvalidSolutionDomainError("Patch ${p.clueId} not SQUARE.")
                PatchShapeType.VERTICAL_RECT -> if (h <= w) throw InvalidSolutionDomainError("Patch ${p.clueId} not VERTICAL_RECT.")
                PatchShapeType.HORIZONTAL_RECT -> if (w <= h) throw InvalidSolutionDomainError("Patch ${p.clueId} not HORIZONTAL_RECT.")
                PatchShapeType.ANY_RECT -> Unit
            }

            for (r in p.top..p.bottom) {
                for (c in p.left..p.right) {
                    val idx = r * cols + c
                    if (coveredBy[idx] != -1) {
                        throw InvalidSolutionDomainError("Overlapping patches at ($r, $c).")
                    }
                    coveredBy[idx] = p.clueId
                }
            }
        }

        if (coveredBy.any { it == -1 }) {
            throw InvalidSolutionDomainError("Patches solution leaves uncovered cells.")
        }
        for (clue in board.clues) {
            if (coveredBy[clue.row * cols + clue.col] != clue.id) {
                throw InvalidSolutionDomainError("Clue ${clue.id} swallowed by another patch.")
            }
        }
    }
}
