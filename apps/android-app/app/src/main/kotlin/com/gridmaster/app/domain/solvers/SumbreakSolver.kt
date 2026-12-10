package com.gridmaster.app.domain.solvers

import com.gridmaster.app.domain.error.InvalidBoardError
import com.gridmaster.app.domain.error.UnsolvableBoardError
import com.gridmaster.app.domain.model.CellCoord
import com.gridmaster.app.domain.model.SumbreakBoard
import com.gridmaster.app.domain.model.SumbreakMergeMove
import com.gridmaster.app.domain.model.SumbreakModifierOp
import com.gridmaster.app.domain.model.SumbreakSolution

class SumbreakSolver {

    private data class CandidateMove(
        val from: Int,
        val to: Int,
        val newVal: Int,
        val consumesMod: Boolean,
        val priority: Int,
    )

    fun solve(board: SumbreakBoard): SumbreakSolution {
        val rows = board.rows
        val cols = board.cols
        if (rows < 1 || cols < 1 || rows * cols > 64) {
            throw InvalidBoardError("Invalid Sumbreak dimensions ${rows}x${cols}.")
        }
        if (board.grid.size != rows) {
            throw InvalidBoardError("Sumbreak grid must have $rows rows.")
        }

        val modNone = 0
        val modAdd = 1
        val modMul = 2

        val total = rows * cols
        val values = IntArray(total)
        val modOp = IntArray(total)
        val modAmt = IntArray(total)

        var numberCount = 0
        var modCount = 0

        for (r in 0 until rows) {
            val row = board.grid[r]
            if (row.size != cols) throw InvalidBoardError("Sumbreak row $r must have length $cols.")
            for (c in 0 until cols) {
                val v = row[c] ?: continue
                if (v <= 0) throw InvalidBoardError("Sumbreak tile value must be > 0, got $v.")
                values[r * cols + c] = v
                numberCount++
            }
        }

        for (mod in board.modifiers) {
            if (mod.row !in 0 until rows || mod.col !in 0 until cols) {
                throw InvalidBoardError("Sumbreak modifier out of bounds.")
            }
            if (mod.amount <= 0) throw InvalidBoardError("Sumbreak modifier amount must be > 0.")
            val idx = mod.row * cols + mod.col
            if (values[idx] != 0 || modOp[idx] != modNone) {
                throw InvalidBoardError("Duplicate tile/modifier on (${mod.row}, ${mod.col}).")
            }
            modOp[idx] = if (mod.op == SumbreakModifierOp.ADD) modAdd else modMul
            modAmt[idx] = mod.amount
            modCount++
        }

        if (numberCount == 0) {
            throw InvalidBoardError("Sumbreak board must contain at least one numbered tile.")
        }

        val neighbors = Array(total) { u ->
            val r = u / cols
            val c = u - r * cols
            val list = ArrayList<Int>(4)
            if (r > 0) list.add(u - cols)
            if (r + 1 < rows) list.add(u + cols)
            if (c > 0) list.add(u - 1)
            if (c + 1 < cols) list.add(u + 1)
            list.toIntArray()
        }

        val bfsQueue = IntArray(total)
        val bfsSeen = IntArray(total)
        var bfsStamp = 0

        fun isOccupiedConnected(occupiedTotal: Int): Boolean {
            if (occupiedTotal <= 1) return true
            var start = -1
            for (i in 0 until total) {
                if (values[i] > 0 || modOp[i] != modNone) {
                    start = i
                    break
                }
            }
            if (start == -1) return false

            bfsStamp++
            val stamp = bfsStamp
            var head = 0
            var tail = 0
            bfsSeen[start] = stamp
            bfsQueue[tail++] = start

            while (head < tail) {
                val u = bfsQueue[head++]
                for (v in neighbors[u]) {
                    if (bfsSeen[v] != stamp && (values[v] > 0 || modOp[v] != modNone)) {
                        bfsSeen[v] = stamp
                        bfsQueue[tail++] = v
                    }
                }
            }
            return tail == occupiedTotal
        }

        fun passesMinValueInvariant(remNums: Int, remMods: Int): Boolean {
            if (remMods > 0 || remNums <= 1) return true
            var minVal = Int.MAX_VALUE
            var minCount = 0
            for (i in 0 until total) {
                val v = values[i]
                if (v == 0) continue
                if (v < minVal) {
                    minVal = v
                    minCount = 1
                } else if (v == minVal) {
                    minCount++
                }
            }
            if ((minCount and 1) != 0) return false

            for (u in 0 until total) {
                if (values[u] != minVal) continue
                if (neighbors[u].none { values[it] == minVal }) return false
            }
            return true
        }

        fun encodeState(remMods: Int): String {
            val sb = StringBuilder(total * 3)
            for (i in 0 until total) {
                if (i > 0) sb.append(',')
                sb.append(values[i])
            }
            if (remMods > 0) {
                sb.append('|')
                for (i in 0 until total) sb.append(modOp[i])
            }
            return sb.toString()
        }

        val deadStates = HashSet<String>()
        val moveStack = ArrayList<SumbreakMergeMove>()

        fun dfs(remNums: Int, remMods: Int): SumbreakSolution? {
            val occupied = remNums + remMods
            if (occupied == 1 && remNums == 1) {
                val finalIdx = values.indexOfFirst { it > 0 }
                return SumbreakSolution(
                    moves = moveStack.toList(),
                    finalCell = CellCoord(finalIdx / cols, finalIdx % cols),
                    finalValue = values[finalIdx],
                )
            }

            if (!isOccupiedConnected(occupied)) return null
            if (!passesMinValueInvariant(remNums, remMods)) return null

            val key = encodeState(remMods)
            if (key in deadStates) return null

            val candidates = ArrayList<CandidateMove>()
            for (u in 0 until total) {
                val vu = values[u]
                if (vu == 0) continue
                for (v in neighbors[u]) {
                    val vv = values[v]
                    if (vv > 0) {
                        if (vu == vv) {
                            candidates.add(CandidateMove(u, v, vu + vv, false, vu))
                        }
                    } else if (modOp[v] != modNone) {
                        val nextVal = if (modOp[v] == modAdd) vu + modAmt[v] else vu * modAmt[v]
                        candidates.add(CandidateMove(u, v, nextVal, true, vu))
                    }
                }
            }

            candidates.sortBy { it.priority }

            for (mv in candidates) {
                val prevFrom = values[mv.from]
                val prevTo = values[mv.to]
                val prevMod = modOp[mv.to]

                values[mv.from] = 0
                values[mv.to] = mv.newVal
                if (mv.consumesMod) modOp[mv.to] = modNone

                moveStack.add(
                    SumbreakMergeMove(
                        from = CellCoord(mv.from / cols, mv.from % cols),
                        to = CellCoord(mv.to / cols, mv.to % cols),
                        resultingValue = mv.newVal,
                    ),
                )

                val nextNums = if (mv.consumesMod) remNums else remNums - 1
                val nextMods = if (mv.consumesMod) remMods - 1 else remMods

                val solved = dfs(nextNums, nextMods)
                if (solved != null) return solved

                moveStack.removeAt(moveStack.lastIndex)
                values[mv.from] = prevFrom
                values[mv.to] = prevTo
                modOp[mv.to] = prevMod
            }

            if (deadStates.size < 100_000) {
                deadStates.add(key)
            }
            return null
        }

        return dfs(numberCount, modCount)
            ?: throw UnsolvableBoardError("No valid merge sequence exists for this Sumbreak board.")
    }
}
