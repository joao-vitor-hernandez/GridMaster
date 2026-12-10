package com.gridmaster.app.domain.solvers

import com.gridmaster.app.domain.error.InvalidBoardError
import com.gridmaster.app.domain.error.UnsolvableBoardError
import com.gridmaster.app.domain.model.CellCoord
import com.gridmaster.app.domain.model.QueensBoard
import com.gridmaster.app.domain.model.QueensSolution

class QueensSolver {

    fun solve(board: QueensBoard): QueensSolution {
        return search(board, maxSolutions = 1).firstOrNull()
            ?: throw UnsolvableBoardError("No valid solution exists for this Queens board.")
    }

    fun countSolutions(board: QueensBoard, limit: Int = 2): Int =
        search(board, maxSolutions = limit).size

    private fun search(board: QueensBoard, maxSolutions: Int): List<QueensSolution> {
        val n = board.size
        if (n !in 1..26) {
            throw InvalidBoardError("Queens board size must be in 1..26, got $n.")
        }
        if (board.regions.size != n) {
            throw InvalidBoardError("Queens regions matrix must have $n rows.")
        }

        val regionCells = Array(n) { ArrayList<Int>() }
        for (r in 0 until n) {
            val row = board.regions[r]
            if (row.size != n) throw InvalidBoardError("Queens row $r must have length $n.")
            for (c in 0 until n) {
                val reg = row[c]
                if (reg !in 0 until n) {
                    throw InvalidBoardError("Invalid region ID $reg at ($r, $c).")
                }
                regionCells[reg].add(r * n + c)
            }
        }
        for (reg in 0 until n) {
            if (regionCells[reg].isEmpty()) {
                throw InvalidBoardError("Region $reg has zero cells.")
            }
        }

        val blockedCount = IntArray(n * n)
        for (blk in board.blockedCells) {
            if (blk.row !in 0 until n || blk.col !in 0 until n) {
                throw InvalidBoardError("Blocked cell (${blk.row}, ${blk.col}) out of bounds.")
            }
            blockedCount[blk.row * n + blk.col]++
        }

        var usedRowsMask = 0
        var usedColsMask = 0
        var solvedRegionsMask = 0
        val placedColByRow = IntArray(n) { -1 }

        fun toggleKingNeighborhood(r: Int, c: Int, delta: Int) {
            val rMin = maxOf(0, r - 1)
            val rMax = minOf(n - 1, r + 1)
            val cMin = maxOf(0, c - 1)
            val cMax = minOf(n - 1, c + 1)
            for (nr in rMin..rMax) {
                val base = nr * n
                for (nc in cMin..cMax) {
                    blockedCount[base + nc] += delta
                }
            }
        }

        fun canPlace(r: Int, c: Int): Boolean {
            if ((usedRowsMask and (1 shl r)) != 0) return false
            if ((usedColsMask and (1 shl c)) != 0) return false
            return blockedCount[r * n + c] == 0
        }

        for (fixed in board.fixedQueens) {
            val r = fixed.row
            val c = fixed.col
            if (r !in 0 until n || c !in 0 until n) {
                throw InvalidBoardError("Fixed queen ($r, $c) out of bounds.")
            }
            val reg = board.regions[r][c]
            if ((solvedRegionsMask and (1 shl reg)) != 0 || !canPlace(r, c)) {
                throw InvalidBoardError("Conflicting fixed queen at ($r, $c).")
            }
            usedRowsMask = usedRowsMask or (1 shl r)
            usedColsMask = usedColsMask or (1 shl c)
            solvedRegionsMask = solvedRegionsMask or (1 shl reg)
            placedColByRow[r] = c
            toggleKingNeighborhood(r, c, 1)
        }

        val allMask = (1 shl n) - 1
        val found = ArrayList<QueensSolution>()

        fun backtrack() {
            if (found.size >= maxSolutions) return
            if (solvedRegionsMask == allMask) {
                val queens = (0 until n).map { r -> CellCoord(r, placedColByRow[r]) }
                found.add(QueensSolution(queens))
                return
            }

            var bestReg = -1
            var bestCount = Int.MAX_VALUE

            for (reg in 0 until n) {
                if ((solvedRegionsMask and (1 shl reg)) != 0) continue
                val cells = regionCells[reg]
                var validCount = 0
                for (idx in cells) {
                    val r = idx / n
                    val c = idx - r * n
                    if (canPlace(r, c)) validCount++
                }
                if (validCount == 0) return
                if (validCount < bestCount) {
                    bestCount = validCount
                    bestReg = reg
                    if (validCount == 1) break
                }
            }

            solvedRegionsMask = solvedRegionsMask or (1 shl bestReg)
            for (idx in regionCells[bestReg]) {
                val r = idx / n
                val c = idx - r * n
                if (!canPlace(r, c)) continue

                usedRowsMask = usedRowsMask or (1 shl r)
                usedColsMask = usedColsMask or (1 shl c)
                placedColByRow[r] = c
                toggleKingNeighborhood(r, c, 1)

                backtrack()

                toggleKingNeighborhood(r, c, -1)
                placedColByRow[r] = -1
                usedRowsMask = usedRowsMask and (1 shl r).inv()
                usedColsMask = usedColsMask and (1 shl c).inv()

                if (found.size >= maxSolutions) break
            }
            solvedRegionsMask = solvedRegionsMask and (1 shl bestReg).inv()
        }

        backtrack()
        return found
    }
}
