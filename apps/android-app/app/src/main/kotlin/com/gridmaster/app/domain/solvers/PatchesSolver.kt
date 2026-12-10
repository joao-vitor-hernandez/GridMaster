package com.gridmaster.app.domain.solvers

import com.gridmaster.app.domain.error.InvalidBoardError
import com.gridmaster.app.domain.error.UnsolvableBoardError
import com.gridmaster.app.domain.model.PatchShapeType
import com.gridmaster.app.domain.model.PatchesBoard
import com.gridmaster.app.domain.model.PatchesSolution
import com.gridmaster.app.domain.model.PlacedPatch

class PatchesSolver {

    private class CandidateRect(
        val clueIndex: Int,
        val patch: PlacedPatch,
        val cells: IntArray,
    )

    fun solve(board: PatchesBoard): PatchesSolution {
        return search(board, maxSolutions = 1).firstOrNull()
            ?: throw UnsolvableBoardError("No valid rectangular partition exists for this Patches board.")
    }

    fun countSolutions(board: PatchesBoard, limit: Int = 2): Int =
        search(board, maxSolutions = limit).size

    private fun search(board: PatchesBoard, maxSolutions: Int): List<PatchesSolution> {
        val rows = board.rows
        val cols = board.cols
        val clues = board.clues
        if (rows < 1 || cols < 1 || rows * cols > 144) {
            throw InvalidBoardError("Invalid Patches dimensions ${rows}x${cols}.")
        }
        if (clues.isEmpty()) {
            throw InvalidBoardError("Patches board must contain at least one shape clue.")
        }

        val totalCells = rows * cols
        val clueCount = clues.size
        val clueGrid = IntArray(totalCells)
        val seenIds = HashSet<Int>()

        for (clue in clues) {
            if (clue.row !in 0 until rows || clue.col !in 0 until cols) {
                throw InvalidBoardError("Patch clue ${clue.id} out of bounds.")
            }
            if (!seenIds.add(clue.id)) {
                throw InvalidBoardError("Duplicate Patch clue ID ${clue.id}.")
            }
            if (clue.targetArea != null && clue.targetArea !in 1..totalCells) {
                throw InvalidBoardError("Invalid targetArea ${clue.targetArea} on clue ${clue.id}.")
            }
            val idx = clue.row * cols + clue.col
            if (clueGrid[idx] != 0) {
                throw InvalidBoardError("Multiple Patch clues on (${clue.row}, ${clue.col}).")
            }
            clueGrid[idx] = 1
        }

        val stride = cols + 1
        val prefix = IntArray((rows + 1) * stride)
        for (r in 0 until rows) {
            for (c in 0 until cols) {
                prefix[(r + 1) * stride + (c + 1)] =
                    clueGrid[r * cols + c] +
                        prefix[r * stride + (c + 1)] +
                        prefix[(r + 1) * stride + c] -
                        prefix[r * stride + c]
            }
        }

        fun cluesInRect(top: Int, left: Int, bottom: Int, right: Int): Int =
            prefix[(bottom + 1) * stride + (right + 1)] -
                prefix[top * stride + (right + 1)] -
                prefix[(bottom + 1) * stride + left] +
                prefix[top * stride + left]

        val candidatesByClue = Array(clueCount) { ArrayList<CandidateRect>() }
        val candidatesCoveringCell = Array(totalCells) { ArrayList<CandidateRect>() }

        for (ci in 0 until clueCount) {
            val clue = clues[ci]
            for (top in 0..clue.row) {
                for (bottom in clue.row until rows) {
                    val h = bottom - top + 1
                    for (left in 0..clue.col) {
                        for (right in clue.col until cols) {
                            val w = right - left + 1
                            val area = h * w
                            if (clue.targetArea != null && area != clue.targetArea) continue
                            if (!matchesShape(clue.shape, w, h)) continue
                            if (cluesInRect(top, left, bottom, right) != 1) continue

                            val cells = IntArray(area)
                            var k = 0
                            for (r in top..bottom) {
                                for (c in left..right) {
                                    cells[k++] = r * cols + c
                                }
                            }

                            val cand = CandidateRect(
                                clueIndex = ci,
                                patch = PlacedPatch(clue.id, top, left, bottom, right),
                                cells = cells,
                            )
                            candidatesByClue[ci].add(cand)
                            for (cellIdx in cells) {
                                candidatesCoveringCell[cellIdx].add(cand)
                            }
                        }
                    }
                }
            }
            if (candidatesByClue[ci].isEmpty()) return emptyList()
        }

        val cellCovered = BooleanArray(totalCells)
        val clueSolved = BooleanArray(clueCount)
        val chosenByClue = arrayOfNulls<PlacedPatch>(clueCount)
        var uncoveredCount = totalCells
        var solvedCluesCount = 0

        fun isCompatible(cand: CandidateRect): Boolean {
            if (clueSolved[cand.clueIndex]) return false
            for (cellIdx in cand.cells) {
                if (cellCovered[cellIdx]) return false
            }
            return true
        }

        fun place(cand: CandidateRect) {
            clueSolved[cand.clueIndex] = true
            chosenByClue[cand.clueIndex] = cand.patch
            solvedCluesCount++
            for (cellIdx in cand.cells) cellCovered[cellIdx] = true
            uncoveredCount -= cand.cells.size
        }

        fun unplace(cand: CandidateRect) {
            clueSolved[cand.clueIndex] = false
            chosenByClue[cand.clueIndex] = null
            solvedCluesCount--
            for (cellIdx in cand.cells) cellCovered[cellIdx] = false
            uncoveredCount += cand.cells.size
        }

        val found = ArrayList<PatchesSolution>()

        fun backtrack() {
            if (found.size >= maxSolutions) return
            if (solvedCluesCount == clueCount) {
                if (uncoveredCount == 0) {
                    val patches = chosenByClue.filterNotNull().sortedBy { it.clueId }
                    found.add(PatchesSolution(patches))
                }
                return
            }
            if (uncoveredCount == 0) return

            var bestClueIdx = -1
            var bestClueCount = Int.MAX_VALUE

            for (ci in 0 until clueCount) {
                if (clueSolved[ci]) continue
                var count = 0
                for (cand in candidatesByClue[ci]) {
                    if (isCompatible(cand)) count++
                }
                if (count == 0) return
                if (count < bestClueCount) {
                    bestClueCount = count
                    bestClueIdx = ci
                    if (count == 1) break
                }
            }

            val branchList: List<CandidateRect> = if (bestClueCount == 1) {
                candidatesByClue[bestClueIdx].filter(::isCompatible)
            } else {
                var bestCellIdx = -1
                var bestCellCount = bestClueCount
                for (cellIdx in 0 until totalCells) {
                    if (cellCovered[cellIdx]) continue
                    var count = 0
                    for (cand in candidatesCoveringCell[cellIdx]) {
                        if (isCompatible(cand)) {
                            count++
                            if (count >= bestCellCount) break
                        }
                    }
                    if (count == 0) return
                    if (count < bestCellCount) {
                        bestCellCount = count
                        bestCellIdx = cellIdx
                        if (count == 1) break
                    }
                }
                if (bestCellIdx != -1) {
                    candidatesCoveringCell[bestCellIdx].filter(::isCompatible)
                } else {
                    candidatesByClue[bestClueIdx].filter(::isCompatible)
                }
            }

            for (cand in branchList) {
                place(cand)
                backtrack()
                unplace(cand)
                if (found.size >= maxSolutions) break
            }
        }

        backtrack()
        return found
    }

    private fun matchesShape(shape: PatchShapeType, width: Int, height: Int): Boolean =
        when (shape) {
            PatchShapeType.SQUARE -> width == height
            PatchShapeType.VERTICAL_RECT -> height > width
            PatchShapeType.HORIZONTAL_RECT -> width > height
            PatchShapeType.ANY_RECT -> width >= 1 && height >= 1
        }
}
