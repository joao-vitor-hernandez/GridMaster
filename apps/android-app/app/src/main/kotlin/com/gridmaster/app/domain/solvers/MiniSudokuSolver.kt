package com.gridmaster.app.domain.solvers

import com.gridmaster.app.domain.error.InvalidBoardError
import com.gridmaster.app.domain.error.UnsolvableBoardError
import com.gridmaster.app.domain.model.MiniSudokuBoard
import com.gridmaster.app.domain.model.MiniSudokuSolution

class MiniSudokuSolver {

    fun solve(board: MiniSudokuBoard): MiniSudokuSolution {
        return search(board, maxSolutions = 1).firstOrNull()
            ?: throw UnsolvableBoardError("No valid solution exists for this Mini Sudoku board.")
    }

    fun countSolutions(board: MiniSudokuBoard, limit: Int = 2): Int =
        search(board, maxSolutions = limit).size

    private fun search(board: MiniSudokuBoard, maxSolutions: Int): List<MiniSudokuSolution> {
        val n = board.size
        val boxRows = board.boxRows
        val boxCols = board.boxCols
        if (n !in 1..16 || boxRows < 1 || boxCols < 1 || boxRows * boxCols != n ||
            n % boxRows != 0 || n % boxCols != 0
        ) {
            throw InvalidBoardError("Invalid Mini Sudoku dimensions: size=$n, box=${boxRows}x${boxCols}.")
        }
        if (board.grid.size != n) {
            throw InvalidBoardError("Mini Sudoku grid must have $n rows.")
        }

        val boxesPerRow = n / boxCols
        fun boxIndex(r: Int, c: Int): Int = (r / boxRows) * boxesPerRow + (c / boxCols)

        val rowMask = IntArray(n)
        val colMask = IntArray(n)
        val boxMask = IntArray(n)
        val state = IntArray(n * n)
        val emptyList = ArrayList<Int>()

        for (r in 0 until n) {
            val row = board.grid[r]
            if (row.size != n) throw InvalidBoardError("Mini Sudoku row $r must have length $n.")
            for (c in 0 until n) {
                val v = row[c]
                val idx = r * n + c
                if (v == null) {
                    emptyList.add(idx)
                    continue
                }
                if (v !in 1..n) {
                    throw InvalidBoardError("Mini Sudoku digit $v out of range 1..$n.")
                }
                val bit = 1 shl v
                val b = boxIndex(r, c)
                if ((rowMask[r] and bit) != 0 || (colMask[c] and bit) != 0 || (boxMask[b] and bit) != 0) {
                    throw UnsolvableBoardError("Conflicting given digit $v at ($r, $c).")
                }
                rowMask[r] = rowMask[r] or bit
                colMask[c] = colMask[c] or bit
                boxMask[b] = boxMask[b] or bit
                state[idx] = v
            }
        }

        val emptyCells = emptyList.toIntArray()
        val fullDigitMask = ((1 shl n) - 1) shl 1
        val found = ArrayList<MiniSudokuSolution>()

        fun backtrack(filledCount: Int) {
            if (found.size >= maxSolutions) return
            if (filledCount == emptyCells.size) {
                val grid = (0 until n).map { r ->
                    (0 until n).map { c -> state[r * n + c] }
                }
                found.add(MiniSudokuSolution(grid))
                return
            }

            var bestPos = -1
            var bestMask = 0
            var bestBits = 99

            for (i in filledCount until emptyCells.size) {
                val idx = emptyCells[i]
                val r = idx / n
                val c = idx - r * n
                val b = boxIndex(r, c)
                val avail = fullDigitMask and (rowMask[r] or colMask[c] or boxMask[b]).inv()
                if (avail == 0) return
                val count = Integer.bitCount(avail)
                if (count < bestBits) {
                    bestBits = count
                    bestMask = avail
                    bestPos = i
                    if (count == 1) break
                }
            }

            val chosenIdx = emptyCells[bestPos]
            emptyCells[bestPos] = emptyCells[filledCount]
            emptyCells[filledCount] = chosenIdx

            val r = chosenIdx / n
            val c = chosenIdx - r * n
            val b = boxIndex(r, c)

            var mask = bestMask
            while (mask != 0) {
                val lowBit = mask and -mask
                mask = mask xor lowBit
                val digit = Integer.numberOfTrailingZeros(lowBit)

                state[chosenIdx] = digit
                rowMask[r] = rowMask[r] or lowBit
                colMask[c] = colMask[c] or lowBit
                boxMask[b] = boxMask[b] or lowBit

                backtrack(filledCount + 1)

                rowMask[r] = rowMask[r] and lowBit.inv()
                colMask[c] = colMask[c] and lowBit.inv()
                boxMask[b] = boxMask[b] and lowBit.inv()
                state[chosenIdx] = 0

                if (found.size >= maxSolutions) break
            }

            emptyCells[filledCount] = emptyCells[bestPos]
            emptyCells[bestPos] = chosenIdx
        }

        backtrack(0)
        return found
    }
}
