package com.gridmaster.app.domain.solvers

import com.gridmaster.app.domain.error.InvalidBoardError
import com.gridmaster.app.domain.error.UnsolvableBoardError
import com.gridmaster.app.domain.model.CellCoord
import com.gridmaster.app.domain.model.ZipBoard
import com.gridmaster.app.domain.model.ZipSolution
import kotlin.math.abs

class ZipSolver {

    fun solve(board: ZipBoard): ZipSolution {
        return search(board, maxSolutions = 1).firstOrNull()
            ?: throw UnsolvableBoardError("No valid Hamiltonian path exists for this Zip board.")
    }

    fun countSolutions(board: ZipBoard, limit: Int = 2): Int =
        search(board, maxSolutions = limit).size

    private fun search(board: ZipBoard, maxSolutions: Int): List<ZipSolution> {
        val rows = board.rows
        val cols = board.cols
        if (rows < 1 || cols < 1 || rows * cols > 144) {
            throw InvalidBoardError("Invalid Zip dimensions ${rows}x${cols}.")
        }
        val total = rows * cols
        if (board.checkpoints.isEmpty()) {
            throw InvalidBoardError("Zip board must contain at least checkpoint 1.")
        }

        val sortedCps = board.checkpoints.sortedBy { it.number }
        val maxCp = sortedCps.size
        val cpAtCell = IntArray(total)
        var startIdx = -1
        var endIdx = -1

        for ((i, cp) in sortedCps.withIndex()) {
            if (cp.number != i + 1) {
                throw InvalidBoardError("Zip checkpoints must be sequential 1..$maxCp.")
            }
            if (cp.row !in 0 until rows || cp.col !in 0 until cols) {
                throw InvalidBoardError("Checkpoint ${cp.number} out of bounds.")
            }
            val idx = cp.row * cols + cp.col
            if (cpAtCell[idx] != 0) {
                throw InvalidBoardError("Duplicate checkpoint at (${cp.row}, ${cp.col}).")
            }
            cpAtCell[idx] = cp.number
            if (cp.number == 1) startIdx = idx
            if (cp.number == maxCp) endIdx = idx
        }

        val blockedEdges = HashSet<Long>()
        fun edgeKey(a: Int, b: Int): Long = (a.toLong() shl 16) or b.toLong()

        for (w in board.walls) {
            if (w.r1 !in 0 until rows || w.c1 !in 0 until cols || w.r2 !in 0 until rows || w.c2 !in 0 until cols) {
                throw InvalidBoardError("Zip wall out of bounds.")
            }
            if (abs(w.r1 - w.r2) + abs(w.c1 - w.c2) != 1) {
                throw InvalidBoardError("Zip wall cells not adjacent.")
            }
            val a = w.r1 * cols + w.c1
            val b = w.r2 * cols + w.c2
            blockedEdges.add(edgeKey(a, b))
            blockedEdges.add(edgeKey(b, a))
        }

        val neighbors = Array(total) { u ->
            val r = u / cols
            val c = u - r * cols
            val list = ArrayList<Int>(4)
            if (r > 0 && edgeKey(u, u - cols) !in blockedEdges) list.add(u - cols)
            if (r + 1 < rows && edgeKey(u, u + cols) !in blockedEdges) list.add(u + cols)
            if (c > 0 && edgeKey(u, u - 1) !in blockedEdges) list.add(u - 1)
            if (c + 1 < cols && edgeKey(u, u + 1) !in blockedEdges) list.add(u + 1)
            list.toIntArray()
        }

        if (total > 1) {
            for (u in 0 until total) {
                val deg = neighbors[u].size
                if (u == startIdx || u == endIdx) {
                    if (deg < 1) return emptyList()
                } else if (deg < 2) {
                    return emptyList()
                }
            }
        }

        val visited = BooleanArray(total)
        val unvisitedDeg = IntArray(total) { neighbors[it].size }
        val pathIndices = IntArray(total)
        val bfsQueue = IntArray(total)
        val bfsStamp = IntArray(total)
        var currentStamp = 0

        fun markVisited(u: Int) {
            visited[u] = true
            for (nb in neighbors[u]) unvisitedDeg[nb]--
        }

        fun unmarkVisited(u: Int) {
            visited[u] = false
            for (nb in neighbors[u]) unvisitedDeg[nb]++
        }

        fun isRemainingConnected(curr: Int, remainingCount: Int): Boolean {
            if (remainingCount <= 1) return true
            currentStamp++
            val stamp = currentStamp
            var head = 0
            var tail = 0

            for (nb in neighbors[curr]) {
                // Must seed from a non-terminal unvisited neighbor when remainingCount > 1
                if (!visited[nb] && nb != endIdx) {
                    bfsStamp[nb] = stamp
                    bfsQueue[tail++] = nb
                    break
                }
            }
            if (tail == 0) return false

            while (head < tail) {
                val u = bfsQueue[head++]
                if (u == endIdx) continue
                for (v in neighbors[u]) {
                    if (!visited[v] && bfsStamp[v] != stamp) {
                        bfsStamp[v] = stamp
                        bfsQueue[tail++] = v
                    }
                }
            }
            return tail == remainingCount
        }

        fun isStepAllowed(v: Int, stepIndex: Int, nextCp: Int): Boolean {
            val cp = cpAtCell[v]
            if (cp != 0 && cp != nextCp) return false
            if (v == endIdx && stepIndex != total - 1) return false
            return true
        }

        val found = ArrayList<ZipSolution>()

        fun dfs(curr: Int, stepCount: Int, nextCp: Int) {
            if (found.size >= maxSolutions) return
            if (stepCount == total) {
                if (curr == endIdx && nextCp == maxCp + 1) {
                    val coords = pathIndices.map { idx -> CellCoord(idx / cols, idx % cols) }
                    found.add(ZipSolution(coords))
                }
                return
            }

            val remaining = total - stepCount
            if (remaining > 1 && unvisitedDeg[endIdx] == 0) return

            val adj = neighbors[curr]
            var forcedNext = -1
            for (v in adj) {
                if (visited[v]) continue
                if (v != endIdx) {
                    val deg = unvisitedDeg[v]
                    if (deg == 0) return
                    if (deg == 1) {
                        if (forcedNext != -1) return
                        forcedNext = v
                    }
                }
            }

            if (!isRemainingConnected(curr, remaining)) return

            if (forcedNext != -1) {
                if (!isStepAllowed(forcedNext, stepCount, nextCp)) return
                pathIndices[stepCount] = forcedNext
                markVisited(forcedNext)
                val advCp = if (cpAtCell[forcedNext] == nextCp) nextCp + 1 else nextCp
                dfs(forcedNext, stepCount + 1, advCp)
                unmarkVisited(forcedNext)
                return
            }

            val candidates = ArrayList<Int>(4)
            for (v in adj) {
                if (!visited[v] && isStepAllowed(v, stepCount, nextCp)) {
                    candidates.add(v)
                }
            }
            candidates.sortBy { unvisitedDeg[it] }

            for (next in candidates) {
                pathIndices[stepCount] = next
                markVisited(next)
                val advCp = if (cpAtCell[next] == nextCp) nextCp + 1 else nextCp
                dfs(next, stepCount + 1, advCp)
                unmarkVisited(next)
                if (found.size >= maxSolutions) return
            }
        }

        pathIndices[0] = startIdx
        markVisited(startIdx)
        dfs(startIdx, 1, 2)
        unmarkVisited(startIdx)

        return found
    }
}
