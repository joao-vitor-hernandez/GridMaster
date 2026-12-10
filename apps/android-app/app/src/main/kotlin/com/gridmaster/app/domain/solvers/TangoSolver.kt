package com.gridmaster.app.domain.solvers

import com.gridmaster.app.domain.error.InvalidBoardError
import com.gridmaster.app.domain.error.UnsolvableBoardError
import com.gridmaster.app.domain.model.TangoBoard
import com.gridmaster.app.domain.model.TangoConnectorType
import com.gridmaster.app.domain.model.TangoSolution
import com.gridmaster.app.domain.model.TangoSymbol
import kotlin.math.abs

class TangoSolver {

    private data class IndexedConnector(val otherIdx: Int, val equal: Boolean)

    fun solve(board: TangoBoard): TangoSolution {
        return search(board, maxSolutions = 1).firstOrNull()
            ?: throw UnsolvableBoardError("No valid solution exists for this Tango board.")
    }

    fun countSolutions(board: TangoBoard, limit: Int = 2): Int =
        search(board, maxSolutions = limit).size

    private fun search(board: TangoBoard, maxSolutions: Int): List<TangoSolution> {
        val n = board.size
        if (n < 2 || n % 2 != 0 || n > 20) {
            throw InvalidBoardError("Tango size must be an even integer in 2..20, got $n.")
        }
        if (board.grid.size != n) {
            throw InvalidBoardError("Tango grid must have $n rows.")
        }

        val empty = 0
        val sun = 1
        val moon = 2
        val half = n / 2
        val total = n * n
        val initial = IntArray(total)

        for (r in 0 until n) {
            val row = board.grid[r]
            if (row.size != n) throw InvalidBoardError("Tango row $r must have length $n.")
            for (c in 0 until n) {
                initial[r * n + c] = when (row[c]) {
                    TangoSymbol.SUN -> sun
                    TangoSymbol.MOON -> moon
                    null -> empty
                }
            }
        }

        val adjConnectors = Array(total) { ArrayList<IndexedConnector>() }
        for (conn in board.connectors) {
            if (conn.r1 !in 0 until n || conn.c1 !in 0 until n || conn.r2 !in 0 until n || conn.c2 !in 0 until n) {
                throw InvalidBoardError("Tango connector out of bounds.")
            }
            if (abs(conn.r1 - conn.r2) + abs(conn.c1 - conn.c2) != 1) {
                throw InvalidBoardError("Tango connector cells must be orthogonally adjacent.")
            }
            val i1 = conn.r1 * n + conn.c1
            val i2 = conn.r2 * n + conn.c2
            val eq = conn.type == TangoConnectorType.EQUAL
            adjConnectors[i1].add(IndexedConnector(i2, eq))
            adjConnectors[i2].add(IndexedConnector(i1, eq))
        }

        fun opposite(v: Int): Int = if (v == sun) moon else sun

        fun isPlacementConsistent(state: IntArray, idx: Int, value: Int): Boolean {
            val r = idx / n
            val c = idx - r * n

            for (cn in adjConnectors[idx]) {
                val ov = state[cn.otherIdx]
                if (ov != empty) {
                    if (cn.equal && ov != value) return false
                    if (!cn.equal && ov == value) return false
                }
            }

            val rowBase = r * n
            if (c >= 2 && state[rowBase + c - 1] == value && state[rowBase + c - 2] == value) return false
            if (c >= 1 && c + 1 < n && state[rowBase + c - 1] == value && state[rowBase + c + 1] == value) return false
            if (c + 2 < n && state[rowBase + c + 1] == value && state[rowBase + c + 2] == value) return false

            if (r >= 2 && state[(r - 1) * n + c] == value && state[(r - 2) * n + c] == value) return false
            if (r >= 1 && r + 1 < n && state[(r - 1) * n + c] == value && state[(r + 1) * n + c] == value) return false
            if (r + 2 < n && state[(r + 1) * n + c] == value && state[(r + 2) * n + c] == value) return false

            var rowCount = 0
            for (cc in 0 until n) {
                if (cc == c || state[rowBase + cc] == value) rowCount++
            }
            if (rowCount > half) return false

            var colCount = 0
            for (rr in 0 until n) {
                if (rr == r || state[rr * n + c] == value) colCount++
            }
            return colCount <= half
        }

        for (idx in 0 until total) {
            val v = initial[idx]
            if (v != empty) {
                initial[idx] = empty
                val ok = isPlacementConsistent(initial, idx, v)
                initial[idx] = v
                if (!ok) throw UnsolvableBoardError("Initial Tango givens violate rules.")
            }
        }

        fun assign(state: IntArray, idx: Int, value: Int): Boolean {
            val cur = state[idx]
            if (cur != empty) return cur == value
            if (!isPlacementConsistent(state, idx, value)) return false
            state[idx] = value
            return true
        }

        fun propagate(state: IntArray): Boolean {
            var changed = true
            while (changed) {
                changed = false

                for (idx in 0 until total) {
                    val v = state[idx]
                    if (v == empty) continue
                    for (cn in adjConnectors[idx]) {
                        if (state[cn.otherIdx] == empty) {
                            val tv = if (cn.equal) v else opposite(v)
                            if (!assign(state, cn.otherIdx, tv)) return false
                            changed = true
                        }
                    }
                }

                for (r in 0 until n) {
                    val base = r * n
                    var suns = 0
                    var moons = 0
                    for (c in 0 until n) {
                        when (state[base + c]) {
                            sun -> suns++
                            moon -> moons++
                        }
                        if (c + 2 < n) {
                            val a = state[base + c]
                            val b = state[base + c + 1]
                            val d = state[base + c + 2]
                            if (a != empty && a == b && d == empty) {
                                if (!assign(state, base + c + 2, opposite(a))) return false
                                changed = true
                            } else if (b != empty && b == d && a == empty) {
                                if (!assign(state, base + c, opposite(b))) return false
                                changed = true
                            } else if (a != empty && a == d && b == empty) {
                                if (!assign(state, base + c + 1, opposite(a))) return false
                                changed = true
                            }
                        }
                    }
                    if (suns > half || moons > half) return false
                    if (suns == half && moons < half) {
                        for (c in 0 until n) {
                            if (state[base + c] == empty) {
                                if (!assign(state, base + c, moon)) return false
                                changed = true
                            }
                        }
                    } else if (moons == half && suns < half) {
                        for (c in 0 until n) {
                            if (state[base + c] == empty) {
                                if (!assign(state, base + c, sun)) return false
                                changed = true
                            }
                        }
                    } else if (suns == half - 1 || moons == half - 1) {
                        for (c in 0 until n - 1) {
                            val iA = base + c
                            val iB = base + c + 1
                            if (state[iA] == empty && state[iB] == empty &&
                                adjConnectors[iA].any { it.otherIdx == iB && it.equal }
                            ) {
                                val forced = if (suns == half - 1) moon else sun
                                if (!assign(state, iA, forced) || !assign(state, iB, forced)) return false
                                changed = true
                            }
                        }
                    }
                }

                for (c in 0 until n) {
                    var suns = 0
                    var moons = 0
                    for (r in 0 until n) {
                        when (state[r * n + c]) {
                            sun -> suns++
                            moon -> moons++
                        }
                        if (r + 2 < n) {
                            val a = state[r * n + c]
                            val b = state[(r + 1) * n + c]
                            val d = state[(r + 2) * n + c]
                            if (a != empty && a == b && d == empty) {
                                if (!assign(state, (r + 2) * n + c, opposite(a))) return false
                                changed = true
                            } else if (b != empty && b == d && a == empty) {
                                if (!assign(state, r * n + c, opposite(b))) return false
                                changed = true
                            } else if (a != empty && a == d && b == empty) {
                                if (!assign(state, (r + 1) * n + c, opposite(a))) return false
                                changed = true
                            }
                        }
                    }
                    if (suns > half || moons > half) return false
                    if (suns == half && moons < half) {
                        for (r in 0 until n) {
                            if (state[r * n + c] == empty) {
                                if (!assign(state, r * n + c, moon)) return false
                                changed = true
                            }
                        }
                    } else if (moons == half && suns < half) {
                        for (r in 0 until n) {
                            if (state[r * n + c] == empty) {
                                if (!assign(state, r * n + c, sun)) return false
                                changed = true
                            }
                        }
                    } else if (suns == half - 1 || moons == half - 1) {
                        for (r in 0 until n - 1) {
                            val iA = r * n + c
                            val iB = (r + 1) * n + c
                            if (state[iA] == empty && state[iB] == empty &&
                                adjConnectors[iA].any { it.otherIdx == iB && it.equal }
                            ) {
                                val forced = if (suns == half - 1) moon else sun
                                if (!assign(state, iA, forced) || !assign(state, iB, forced)) return false
                                changed = true
                            }
                        }
                    }
                }
            }
            return true
        }

        val found = ArrayList<TangoSolution>()

        fun backtrack(state: IntArray) {
            if (found.size >= maxSolutions) return
            if (!propagate(state)) return

            var bestIdx = -1
            var bestScore = -1
            for (idx in 0 until total) {
                if (state[idx] != empty) continue
                val r = idx / n
                val c = idx - r * n
                var score = adjConnectors[idx].size * 3
                for (k in 0 until n) {
                    if (state[r * n + k] != empty) score++
                    if (state[k * n + c] != empty) score++
                }
                if (score > bestScore) {
                    bestScore = score
                    bestIdx = idx
                }
            }

            if (bestIdx == -1) {
                val grid = (0 until n).map { r ->
                    (0 until n).map { c ->
                        if (state[r * n + c] == sun) TangoSymbol.SUN else TangoSymbol.MOON
                    }
                }
                found.add(TangoSolution(grid))
                return
            }

            for (cand in intArrayOf(sun, moon)) {
                val copy = state.copyOf()
                if (assign(copy, bestIdx, cand)) {
                    backtrack(copy)
                }
                if (found.size >= maxSolutions) return
            }
        }

        backtrack(initial)
        return found
    }
}
