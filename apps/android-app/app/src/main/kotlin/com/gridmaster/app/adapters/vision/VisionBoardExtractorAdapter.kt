package com.gridmaster.app.adapters.vision

import com.gridmaster.app.application.BoardExtractorPort
import com.gridmaster.app.application.ExtractedScreenBoard
import com.gridmaster.app.application.ScreenGridGeometry
import com.gridmaster.app.domain.error.InvalidBoardError
import com.gridmaster.app.domain.model.*
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * On-Device Computer Vision Hexagonal Adapter.
 *
 * Reconstructs canonical [PuzzleBoard] instances and exact [ScreenGridGeometry] directly from
 * an in-memory [PixelBuffer] (supporting both Light Mode and Dark Mode across Queens, Tango,
 * Zip, Mini Sudoku, Sumbreak, and Patches — 100% locally with zero network transfer).
 */
class VisionBoardExtractorAdapter(
    private val frameProvider: suspend () -> PixelBuffer?,
    private val puzzleTypeHintProvider: () -> PuzzleType? = { null },
) : BoardExtractorPort {

    override suspend fun extractActiveBoard(): ExtractedScreenBoard {
        val frame = frameProvider()
            ?: throw InvalidBoardError("Nenhum frame de tela disponível na captura MediaProjection.")
        return extractFromFrame(frame, puzzleTypeHintProvider())
    }

    fun extractFromFrame(
        frame: PixelBuffer,
        puzzleTypeHint: PuzzleType? = null,
    ): ExtractedScreenBoard {
        // Sumbreak boards have floating colored circles without gridlines -> dedicated blob locator
        if (puzzleTypeHint == PuzzleType.SUMBREAK) {
            return extractSumbreakFromFrame(frame)
        }

        val gridGeo = detectGridGeometry(frame)
            ?: return if (puzzleTypeHint == null) {
                extractSumbreakFromFrame(frame)
            } else {
                throw InvalidBoardError("Não foi possível localizar o retângulo da grade na tela.")
            }

        val resolvedType = puzzleTypeHint ?: classifyGridPuzzleType(frame, gridGeo)
        logDebug("extractFromFrame: resolvedType=$resolvedType, geo=$gridGeo")

        val board: PuzzleBoard = when (resolvedType) {
            PuzzleType.QUEENS -> extractQueens(frame, gridGeo)
            PuzzleType.TANGO -> extractTango(frame, gridGeo)
            PuzzleType.ZIP -> extractZip(frame, gridGeo)
            PuzzleType.MINI_SUDOKU -> extractMiniSudoku(frame, gridGeo)
            PuzzleType.PATCHES -> extractPatches(frame, gridGeo)
            PuzzleType.SUMBREAK -> return extractSumbreakFromFrame(frame)
        }

        return ExtractedScreenBoard(board = board, geometry = gridGeo)
    }

    // ========================================================================
    // STAGE 1: GRID BOUNDING BOX & TRACK COUNT DETECTION (LIGHT & DARK MODE)
    // ========================================================================

    fun detectGridGeometry(frame: PixelBuffer): ScreenGridGeometry? {
        val w = frame.width
        val h = frame.height
        if (w < 80 || h < 80) return null

        // Fast path: clean bounding-box contrast against outer page background
        detectByBackgroundContrast(frame)?.let { candidate ->
            val cellW = candidate.widthPx.toDouble() / candidate.cols
            val cellH = candidate.heightPx.toDouble() / candidate.rows
            if (abs(cellW - cellH) <= max(cellW, cellH) * 0.25) {
                logDebug("detectGridGeometry(contrast): $candidate")
                return candidate
            }
        }

        // Real-device fallback: ignore headers/timers/buttons/card-padding by locking onto
        // continuous vertical & horizontal gridlines in the central screen band.
        return detectByGridlineProjection(frame).also {
            logDebug("detectGridGeometry(projection): $it")
        }
    }

    private fun detectByBackgroundContrast(frame: PixelBuffer): ScreenGridGeometry? {
        val w = frame.width
        val h = frame.height
        val pageBg = frame.argb(max(2, w / 30), h / 2)

        val ySearchStart = (h * 0.04).toInt()
        val ySearchEnd = (h * 0.94).toInt()
        val xSearchStart = (w * 0.02).toInt()
        val xSearchEnd = (w * 0.98).toInt()

        var minX = Int.MAX_VALUE
        var maxX = Int.MIN_VALUE
        var minY = Int.MAX_VALUE
        var maxY = Int.MIN_VALUE

        for (y in ySearchStart..ySearchEnd) {
            var rowDiffPixels = 0
            var rowFirst = -1
            var rowLast = -1
            for (x in xSearchStart..xSearchEnd) {
                if (PixelBuffer.manhattanRgb(frame.argb(x, y), pageBg) >= 28) {
                    rowDiffPixels++
                    if (rowFirst == -1) rowFirst = x
                    rowLast = x
                }
            }
            if (rowDiffPixels >= w * 0.35) {
                if (y < minY) minY = y
                if (y > maxY) maxY = y
                if (rowFirst < minX) minX = rowFirst
                if (rowLast > maxX) maxX = rowLast
            }
        }

        if (minX >= maxX - 60 || minY >= maxY - 60) return null
        return refineBoxToGrid(frame, minX, maxX, minY, maxY)
    }

    private fun detectByGridlineProjection(frame: PixelBuffer): ScreenGridGeometry? {
        val w = frame.width
        val h = frame.height
        val yProbeStart = (h * 0.22).toInt()
        val yProbeEnd = (h * 0.72).toInt()
        val yProbeSpan = max(1, yProbeEnd - yProbeStart)

        // 1. Find vertical lines spanning the central portrait band
        val xStart = (w * 0.02).toInt()
        val xEnd = (w * 0.98).toInt()
        val vCov = DoubleArray(w)
        for (x in xStart until xEnd) {
            var edges = 0
            for (y in yProbeStart until yProbeEnd) {
                val step1 = PixelBuffer.manhattanRgb(frame.argb(x, y), frame.argb(x - 1, y))
                val step2 = PixelBuffer.manhattanRgb(frame.argb(x + 1, y), frame.argb(x - 1, y))
                if (max(step1, step2) >= 14) edges++
            }
            vCov[x] = edges.toDouble() / yProbeSpan
        }

        // Collect local vertical line peaks so outer card borders/padding don't fool grid alignment
        val leftPeaks = collectLocalPeaks(vCov, xStart, w / 2, minVal = 0.22, limit = 8)
        val rightPeaks = collectLocalPeaks(vCov, w / 2, xEnd - 1, minVal = 0.22, limit = 8)

        var bestMinX = -1
        var bestMaxX = -1
        var bestCols = -1
        var bestXScore = Double.NEGATIVE_INFINITY

        for (lx in leftPeaks) {
            for (rx in rightPeaks) {
                val spanW = rx - lx + 1
                if (spanW < w * 0.45) continue
                val xLocalCov = DoubleArray(spanW) { dx -> vCov[lx + dx] }
                val candidate = estimatePeriodicDivisionsWithScore(xLocalCov, minDivs = 4, maxDivs = 10)
                if (candidate != null) {
                    val (cDivs, cScore) = candidate
                    // Prefer wider spans when scores are comparable so we don't pick a sub-grid
                    val totalScore = cScore + (spanW.toDouble() / w) * 0.8
                    if (totalScore > bestXScore) {
                        bestXScore = totalScore
                        bestMinX = lx
                        bestMaxX = rx
                        bestCols = cDivs
                    }
                }
            }
        }

        if (bestMinX == -1 || bestCols == -1) {
            logDebug("detectByGridlineProjection: no X match (leftPeaks=$leftPeaks, rightPeaks=$rightPeaks)")
            return null
        }
        val minX = bestMinX
        val maxX = bestMaxX
        val boxW = maxX - minX + 1
        val cols = bestCols
        val cellSize = boxW.toDouble() / cols

        // 2. Compute horizontal gridline coverage strictly inside [minX + 6 .. maxX - 6]
        val yScanStart = (h * 0.10).toInt()
        val yScanEnd = (h * 0.88).toInt()
        val xSpan = max(1, boxW - 12)
        val hCov = DoubleArray(h)
        for (y in yScanStart until yScanEnd) {
            var edges = 0
            for (x in (minX + 6)..(maxX - 6)) {
                val step1 = PixelBuffer.manhattanRgb(frame.argb(x, y), frame.argb(x, y - 1))
                val step2 = PixelBuffer.manhattanRgb(frame.argb(x, y + 1), frame.argb(x, y - 1))
                if (max(step1, step2) >= 14) edges++
            }
            hCov[y] = edges.toDouble() / xSpan
        }

        // 3. Slide a square-cell template of `cols` rows to lock exact topY (ignoring headers/buttons)
        val rows = cols
        val expectedH = (rows * cellSize).roundToInt()
        var bestTop = -1
        var bestScore = Double.NEGATIVE_INFINITY
        val maxTop = yScanEnd - expectedH - 2
        if (maxTop <= yScanStart) return null

        for (topY in yScanStart..maxTop step 2) {
            var lineScore = 0.0
            var minLine = Double.POSITIVE_INFINITY
            for (k in 0..rows) {
                val ly = (topY + k * cellSize).roundToInt().coerceIn(yScanStart, yScanEnd - 1)
                var localMax = 0.0
                for (off in -3..3) {
                    val v = hCov[(ly + off).coerceIn(yScanStart, yScanEnd - 1)]
                    if (v > localMax) localMax = v
                }
                lineScore += localMax
                if (localMax < minLine) minLine = localMax
            }
            if (minLine > 0.20 && lineScore > bestScore) {
                bestScore = lineScore
                bestTop = topY
            }
        }

        if (bestTop == -1) {
            logDebug("detectByGridlineProjection: no Y match (minX=$minX, maxX=$maxX, cols=$cols, expectedH=$expectedH)")
            return null
        }
        return ScreenGridGeometry(
            leftPx = minX,
            topPx = bestTop,
            widthPx = boxW,
            heightPx = expectedH,
            rows = rows,
            cols = cols,
        )
    }

    private fun refineBoxToGrid(
        frame: PixelBuffer,
        minX: Int,
        maxX: Int,
        minY: Int,
        maxY: Int,
    ): ScreenGridGeometry? {
        // Refine to tightest square-ish grid boundary via 1D line-continuity coverage
        val boxW = maxX - minX + 1
        val boxH = maxY - minY + 1

        // Measure vertical gridline continuity: fraction of board height showing a horizontal color step at dx
        val xCoverage = DoubleArray(boxW)
        val ySpan = max(1, boxH - 8)
        for (dx in 2 until boxW - 2) {
            val x = minX + dx
            var edgePixels = 0
            for (y in (minY + 4)..(maxY - 4)) {
                val step1 = PixelBuffer.manhattanRgb(frame.argb(x, y), frame.argb(x - 1, y))
                val step2 = PixelBuffer.manhattanRgb(frame.argb(x + 1, y), frame.argb(x - 1, y))
                if (max(step1, step2) >= 18) edgePixels++
            }
            xCoverage[dx] = edgePixels.toDouble() / ySpan
        }

        // Measure horizontal gridline continuity: fraction of board width showing a vertical color step at dy
        val yCoverage = DoubleArray(boxH)
        val xSpan = max(1, boxW - 8)
        for (dy in 2 until boxH - 2) {
            val y = minY + dy
            var edgePixels = 0
            for (x in (minX + 4)..(maxX - 4)) {
                val step1 = PixelBuffer.manhattanRgb(frame.argb(x, y), frame.argb(x, y - 1))
                val step2 = PixelBuffer.manhattanRgb(frame.argb(x, y + 1), frame.argb(x, y - 1))
                if (max(step1, step2) >= 18) edgePixels++
            }
            yCoverage[dy] = edgePixels.toDouble() / xSpan
        }

        val cols = estimatePeriodicDivisions(xCoverage, minDivs = 3, maxDivs = 12) ?: return null
        val rows = estimatePeriodicDivisions(yCoverage, minDivs = 3, maxDivs = 12) ?: cols

        return ScreenGridGeometry(
            leftPx = minX,
            topPx = minY,
            widthPx = boxW,
            heightPx = boxH,
            rows = rows,
            cols = cols,
        )
    }

    private fun collectLocalPeaks(
        arr: DoubleArray,
        from: Int,
        to: Int,
        minVal: Double,
        limit: Int,
    ): List<Int> {
        val peaks = ArrayList<Pair<Int, Double>>()
        for (x in max(2, from)..min(arr.size - 3, to)) {
            val v = arr[x]
            if (v < minVal) continue
            var isPeak = true
            for (off in -5..5) {
                val nx = (x + off).coerceIn(0, arr.size - 1)
                if (arr[nx] > v || (arr[nx] == v && nx < x)) {
                    isPeak = false
                    break
                }
            }
            if (isPeak) peaks.add(x to v)
        }
        return peaks.sortedByDescending { it.second }.take(limit).map { it.first }
    }

    /**
     * Picks the true grid track count (avoiding sub-harmonics like 3 on a 6x6 grid)
     * by requiring high continuous line coverage on every k/divs boundary while penalizing
     * missed gridlines at cell midpoints (k + 0.5)/divs.
     */
    private fun estimatePeriodicDivisions(
        coverage: DoubleArray,
        minDivs: Int,
        maxDivs: Int,
    ): Int? = estimatePeriodicDivisionsWithScore(coverage, minDivs, maxDivs)?.first

    private fun estimatePeriodicDivisionsWithScore(
        coverage: DoubleArray,
        minDivs: Int,
        maxDivs: Int,
    ): Pair<Int, Double>? {
        val span = coverage.size
        if (span < 60) return null

        fun peakNear(pos: Double, radius: Int = 4): Double {
            val center = pos.roundToInt()
            var localMax = 0.0
            for (offset in -radius..radius) {
                val idx = (center + offset).coerceIn(0, span - 1)
                if (coverage[idx] > localMax) localMax = coverage[idx]
            }
            return localMax
        }

        var bestDiv = -1
        var bestScore = Double.NEGATIVE_INFINITY

        for (divs in minDivs..maxDivs) {
            val step = span.toDouble() / divs
            if (step < 18.0) continue

            var lineSum = 0.0
            var minLineCoverage = Double.POSITIVE_INFINITY
            for (k in 1 until divs) {
                val pk = peakNear(k * step)
                lineSum += pk
                if (pk < minLineCoverage) minLineCoverage = pk
            }

            // Every internal gridline must span at least ~25% (supports dashed Patches borders)
            if (minLineCoverage < 0.25) continue

            var midSum = 0.0
            for (k in 0 until divs) {
                midSum += peakNear((k + 0.5) * step)
            }

            val avgLine = lineSum / (divs - 1)
            val avgMid = midSum / divs
            // If avgMid is high (e.g. divs=3 on a 6x6 grid has real gridlines at midpoints!), penalize heavily!
            val score = avgLine * 2.0 + minLineCoverage - avgMid * 1.8
            if (score > bestScore) {
                bestScore = score
                bestDiv = divs
            }
        }

        return if (bestDiv != -1) bestDiv to bestScore else null
    }

    private fun classifyGridPuzzleType(
        frame: PixelBuffer,
        geo: ScreenGridGeometry,
    ): PuzzleType {
        // 1. Queens check: if cell ring backgrounds partition into >= 4 distinct saturated colors covering all cells
        if (geo.rows == geo.cols) {
            val ringColors = ArrayList<Int>()
            for (r in 0 until geo.rows) {
                for (c in 0 until geo.cols) {
                    ringColors.add(sampleCellRingColor(frame, geo, r, c))
                }
            }
            val clusters = clusterColors(ringColors, threshold = 32.0)
            if (clusters.second == geo.rows && geo.rows >= 4) {
                return PuzzleType.QUEENS
            }
        }

        // 2. Tango check (before Patches so Sun/Moon icons aren't mistaken for unnumbered Patches badges)
        if (geo.rows == geo.cols && geo.rows % 2 == 0) {
            val tangoCandidate = runCatching { extractTango(frame, geo) }.getOrNull()
            if (tangoCandidate != null && tangoCandidate.connectors.isNotEmpty()) {
                return PuzzleType.TANGO
            }
        }

        // 3. Zip check (before Patches so Zip's dark 1..K circles & pixel-art cells aren't mistaken for Patches clues)
        val zipBoard = runCatching { extractZip(frame, geo) }.getOrNull()
        if (zipBoard != null && zipBoard.checkpoints.size >= 2) {
            val nums = zipBoard.checkpoints.map { it.number }.sorted()
            if (nums.first() == 1 && nums == (1..nums.size).toList() &&
                (zipBoard.walls.isNotEmpty() ||
                    geo.rows != 6 ||
                    nums.last() > 6 ||
                    hasFilledBadgeInCell(frame, geo, zipBoard.checkpoints.first().row, zipBoard.checkpoints.first().col))
            ) {
                return PuzzleType.ZIP
            }
        }

        // 4. Patches check: colored inner shape badges smaller than full cells
        val patchCandidate = runCatching { extractPatches(frame, geo) }.getOrNull()
        if (patchCandidate != null && patchCandidate.clues.size >= 2 &&
            patchCandidate.clues.any { it.shape != PatchShapeType.ANY_RECT || it.targetArea == null }
        ) {
            return PuzzleType.PATCHES
        }

        // 5. Tango fallback (boards with Sun/Moon symbols and no connectors)
        if (geo.rows == geo.cols && geo.rows % 2 == 0) {
            val tangoCandidate = runCatching { extractTango(frame, geo) }.getOrNull()
            if (tangoCandidate != null && tangoCandidate.grid.flatten().count { it != null } >= 2) {
                val sudokuDigits = countRecognizedCellDigits(frame, geo, 1..geo.cols)
                if (sudokuDigits < 4) {
                    return PuzzleType.TANGO
                }
            }
        }

        return PuzzleType.MINI_SUDOKU
    }

    // ========================================================================
    // 1. QUEENS VISION EXTRACTOR
    // ========================================================================

    fun extractQueens(frame: PixelBuffer, geo: ScreenGridGeometry): QueensBoard {
        if (geo.rows != geo.cols) {
            throw InvalidBoardError("Queens vision grid must be square, got ${geo.rows}x${geo.cols}.")
        }
        val n = geo.rows
        val cellColors = ArrayList<Int>(n * n)
        for (r in 0 until n) {
            for (c in 0 until n) {
                cellColors.add(sampleCellRingColor(frame, geo, r, c))
            }
        }

        // Adaptively cluster into exact N colored regions
        var chosenMapping: IntArray? = null
        for (thresh in listOf(28.0, 18.0, 42.0, 58.0, 12.0, 75.0)) {
            val (assignment, clusterCount) = clusterColors(cellColors, thresh)
            if (clusterCount == n) {
                chosenMapping = assignment
                break
            }
        }

        if (chosenMapping == null) {
            val (fallback, count) = clusterColors(cellColors, 30.0)
            if (count != n) {
                throw InvalidBoardError("Queens vision detected $count color regions instead of $n.")
            }
            chosenMapping = fallback
        }

        val regions = (0 until n).map { r ->
            (0 until n).map { c -> chosenMapping[r * n + c] }
        }
        return QueensBoard(size = n, regions = regions)
    }

    private fun sampleCellRingColor(
        frame: PixelBuffer,
        geo: ScreenGridGeometry,
        row: Int,
        col: Int,
    ): Int {
        val cellW = geo.widthPx.toDouble() / geo.cols
        val cellH = geo.heightPx.toDouble() / geo.rows
        val x0 = geo.leftPx + col * cellW
        val y0 = geo.topPx + row * cellH

        // Sample 4 corner-inset points (22% and 78%) avoiding center icons & outer gridlines
        val offsets = doubleArrayOf(0.22, 0.78)
        var rSum = 0
        var gSum = 0
        var bSum = 0
        var count = 0
        for (ox in offsets) {
            for (oy in offsets) {
                val px = (x0 + cellW * ox).roundToInt().coerceIn(0, frame.width - 1)
                val py = (y0 + cellH * oy).roundToInt().coerceIn(0, frame.height - 1)
                rSum += frame.red(px, py)
                gSum += frame.green(px, py)
                bSum += frame.blue(px, py)
                count++
            }
        }
        return PixelBuffer.rgb(rSum / count, gSum / count, bSum / count)
    }

    private fun clusterColors(colors: List<Int>, threshold: Double): Pair<IntArray, Int> {
        val centroids = ArrayList<Int>()
        val assignment = IntArray(colors.size)
        for ((i, col) in colors.withIndex()) {
            var bestId = -1
            var bestDist = threshold
            for ((cid, cent) in centroids.withIndex()) {
                val d = PixelBuffer.colorDistance(col, cent)
                if (d <= bestDist) {
                    bestDist = d
                    bestId = cid
                }
            }
            if (bestId == -1) {
                bestId = centroids.size
                centroids.add(col)
            }
            assignment[i] = bestId
        }
        return assignment to centroids.size
    }

    // ========================================================================
    // 2. TANGO VISION EXTRACTOR (SUN, MOON, '=' EQUAL & 'x' OPPOSITE)
    // ========================================================================

    fun extractTango(frame: PixelBuffer, geo: ScreenGridGeometry): TangoBoard {
        if (geo.rows != geo.cols || geo.rows % 2 != 0) {
            throw InvalidBoardError("Tango vision grid must be even square, got ${geo.rows}x${geo.cols}.")
        }
        val n = geo.rows
        val cellW = geo.widthPx.toDouble() / n
        val cellH = geo.heightPx.toDouble() / n

        val grid = (0 until n).map { r ->
            (0 until n).map { c ->
                val bg = sampleCellRingColor(frame, geo, r, c)
                val cx0 = (geo.leftPx + (c + 0.24) * cellW).roundToInt()
                val cx1 = (geo.leftPx + (c + 0.76) * cellW).roundToInt()
                val cy0 = (geo.topPx + (r + 0.24) * cellH).roundToInt()
                val cy1 = (geo.topPx + (r + 0.76) * cellH).roundToInt()

                var fgCount = 0
                var warmCount = 0
                var total = 0
                for (y in cy0..cy1) {
                    for (x in cx0..cx1) {
                        total++
                        val px = frame.argb(x.coerceIn(0, frame.width - 1), y.coerceIn(0, frame.height - 1))
                        if (PixelBuffer.manhattanRgb(px, bg) >= 48) {
                            fgCount++
                            val red = (px ushr 16) and 0xFF
                            val blue = px and 0xFF
                            if (red - blue >= 35) warmCount++
                        }
                    }
                }

                if (total == 0 || fgCount < total * 0.06) {
                    null
                } else if (warmCount * 2 >= fgCount) {
                    TangoSymbol.SUN
                } else {
                    TangoSymbol.MOON
                }
            }
        }

        // Detect '=' (EQUAL) and 'x' (OPPOSITE) connectors on orthogonal cell boundaries
        val connectors = ArrayList<TangoConnector>()
        for (r in 0 until n) {
            for (c in 0 until n) {
                val bg = sampleCellRingColor(frame, geo, r, c)
                if (c + 1 < n) {
                    val mx = (geo.leftPx + (c + 1) * cellW).roundToInt()
                    val my = (geo.topPx + (r + 0.5) * cellH).roundToInt()
                    val type = classifyTangoConnectorAt(frame, mx, my, min(max(7, (min(cellW, cellH) * 0.11).roundToInt()), 18), bg, verticalBoundary = true)
                    if (type != null) connectors.add(TangoConnector(r, c, r, c + 1, type))
                }
                if (r + 1 < n) {
                    val mx = (geo.leftPx + (c + 0.5) * cellW).roundToInt()
                    val my = (geo.topPx + (r + 1) * cellH).roundToInt()
                    val type = classifyTangoConnectorAt(frame, mx, my, min(max(7, (min(cellW, cellH) * 0.11).roundToInt()), 18), bg, verticalBoundary = false)
                    if (type != null) connectors.add(TangoConnector(r, c, r + 1, c, type))
                }
            }
        }

        logDebug("extractTango: size=$n, grid=$grid, connectors=$connectors")
        return TangoBoard(size = n, grid = grid, connectors = connectors)
    }

    /**
     * Distinguishes '=' (EQUAL) vs 'x' (OPPOSITE) on a shared cell border:
     * - Filters out both the cell background and the gridline itself via a reference sample along the border.
     * - Evaluates quadrant glyph pixels (|dx| >= 2, |dy| >= 2), which is 100% invariant to vertical vs horizontal gridlines:
     *   * In '=', |dy| stays constant across |dx| (horizontal parallel bars -> linear slope d|y|/d|x| ~ 0.0).
     *   * In 'x', |dy| grows linearly with |dx| along the 45-degree arms (linear slope d|y|/d|x| ~ +0.9).
     */
    private fun classifyTangoConnectorAt(
        frame: PixelBuffer,
        mx: Int,
        my: Int,
        halfBox: Int,
        cellBg: Int,
        verticalBoundary: Boolean,
    ): TangoConnectorType? {
        val r = max(5, halfBox)
        // Find actual gridline color across a +-3px perpendicular window away from the midpoint
        var gridRef = cellBg
        var bestGridContrast = -1
        for (offset in -3..3) {
            val sx = (if (verticalBoundary) mx + offset else mx - r * 2).coerceIn(0, frame.width - 1)
            val sy = (if (verticalBoundary) my - r * 2 else my + offset).coerceIn(0, frame.height - 1)
            val sample = frame.argb(sx, sy)
            val contrast = PixelBuffer.manhattanRgb(sample, cellBg)
            if (contrast > bestGridContrast) {
                bestGridContrast = contrast
                gridRef = sample
            }
        }

        fun isGlyphInk(x: Int, y: Int): Boolean {
            val cx = x.coerceIn(0, frame.width - 1)
            val cy = y.coerceIn(0, frame.height - 1)
            val px = frame.argb(cx, cy)
            return PixelBuffer.manhattanRgb(px, cellBg) >= 65 &&
                PixelBuffer.manhattanRgb(px, gridRef) >= 50
        }

        val xs = ArrayList<Double>()
        val ys = ArrayList<Double>()
        var innerDiagInk = 0
        var qTL = 0
        var qTR = 0
        var qBL = 0
        var qBR = 0

        for (dy in -r..r) {
            for (dx in -r..r) {
                val adx = abs(dx)
                val ady = abs(dy)
                if (adx < 2 || ady < 2) continue
                if (verticalBoundary && adx <= 2) continue
                if (!verticalBoundary && ady <= 2) continue
                if (isGlyphInk(mx + dx, my + dy)) {
                    xs.add(adx.toDouble())
                    ys.add(ady.toDouble())
                    if (adx <= 3 && ady <= 3) innerDiagInk++
                    if (dx < 0 && dy < 0) qTL++
                    else if (dx > 0 && dy < 0) qTR++
                    else if (dx < 0 && dy > 0) qBL++
                    else if (dx > 0 && dy > 0) qBR++
                }
            }
        }

        // Both '=' and 'x' span all 4 quadrants around the shared border midpoint
        if (xs.size < 8 || qTL < 2 || qTR < 2 || qBL < 2 || qBR < 2) return null

        val meanX = xs.average()
        val meanY = ys.average()
        var varX = 0.0
        var covXY = 0.0
        for (i in xs.indices) {
            val dxm = xs[i] - meanX
            varX += dxm * dxm
            covXY += dxm * (ys[i] - meanY)
        }

        if (varX < 1e-3) {
            return if (innerDiagInk >= 4) TangoConnectorType.OPPOSITE else TangoConnectorType.EQUAL
        }

        val slope = covXY / varX
        return if (slope < 0.42) {
            TangoConnectorType.EQUAL
        } else {
            TangoConnectorType.OPPOSITE
        }
    }

    // ========================================================================
    // 3. ZIP VISION EXTRACTOR (CHECKPOINTS 1..K + THICK WALLS)
    // ========================================================================

    fun extractZip(frame: PixelBuffer, geo: ScreenGridGeometry): ZipBoard {
        val rows = geo.rows
        val cols = geo.cols
        val cellW = geo.widthPx.toDouble() / cols
        val cellH = geo.heightPx.toDouble() / rows
        val maxCpPossible = rows * cols

        val checkpoints = ArrayList<ZipCheckpoint>()
        for (r in 0 until rows) {
            for (c in 0 until cols) {
                val num = recognizeDigitInCell(frame, geo, r, c, 1..maxCpPossible)
                if (num != null) {
                    checkpoints.add(ZipCheckpoint(number = num, row = r, col = c))
                }
            }
        }
        checkpoints.sortBy { it.number }

        // Measure boundary wall thickness across all internal edges and compare to 75th-percentile baseline
        val vThickness = Array(rows) { IntArray(max(0, cols - 1)) }
        val hThickness = Array(max(0, rows - 1)) { IntArray(cols) }
        val allSamples = ArrayList<Int>()

        for (r in 0 until rows) {
            for (c in 0 until cols - 1) {
                val bgLeft = sampleCellRingColor(frame, geo, r, c)
                val bgRight = sampleCellRingColor(frame, geo, r, c + 1)
                val bx = (geo.leftPx + (c + 1) * cellW).roundToInt()
                val cy = (geo.topPx + (r + 0.5) * cellH).roundToInt()
                val t = measurePerpendicularBarrierThickness(
                    frame = frame,
                    cx = bx,
                    cy = cy,
                    horizontalScan = true,
                    bgA = bgLeft,
                    bgB = bgRight,
                    maxHalf = max(6, (cellW * 0.14).toInt()),
                )
                vThickness[r][c] = t
                allSamples.add(t)
            }
        }
        for (r in 0 until rows - 1) {
            for (c in 0 until cols) {
                val bgTop = sampleCellRingColor(frame, geo, r, c)
                val bgBottom = sampleCellRingColor(frame, geo, r + 1, c)
                val cx = (geo.leftPx + (c + 0.5) * cellW).roundToInt()
                val by = (geo.topPx + (r + 1) * cellH).roundToInt()
                val t = measurePerpendicularBarrierThickness(
                    frame = frame,
                    cx = cx,
                    cy = by,
                    horizontalScan = false,
                    bgA = bgTop,
                    bgB = bgBottom,
                    maxHalf = max(6, (cellH * 0.14).toInt()),
                )
                hThickness[r][c] = t
                allSamples.add(t)
            }
        }

        allSamples.sort()
        val p75 = if (allSamples.isEmpty()) 1 else allSamples[(allSamples.size * 0.75).toInt().coerceAtMost(allSamples.lastIndex)]
        val wallThresh = max(4, p75 + 2)

        val walls = ArrayList<ZipWall>()
        for (r in 0 until rows) {
            for (c in 0 until cols - 1) {
                if (vThickness[r][c] >= wallThresh) {
                    walls.add(ZipWall(r, c, r, c + 1))
                }
            }
        }
        for (r in 0 until rows - 1) {
            for (c in 0 until cols) {
                if (hThickness[r][c] >= wallThresh) {
                    walls.add(ZipWall(r, c, r + 1, c))
                }
            }
        }

        logDebug("extractZip: ${rows}x${cols}, cps=${checkpoints.map { "${it.number}@(${it.row},${it.col})" }}, walls=${walls.map { "(${it.r1},${it.c1})-(${it.r2},${it.c2})" }}")
        return ZipBoard(rows = rows, cols = cols, checkpoints = checkpoints, walls = walls)
    }

    /**
     * Measures the thickness of an explicit wall barrier centered on the border between two cells.
     * Requires barrier pixels to contrast with BOTH adjacent cell backgrounds ([bgA] and [bgB]),
     * so colored pixel-art cells or checkpoint-1 highlight cells never trigger phantom walls!
     */
    private fun measurePerpendicularBarrierThickness(
        frame: PixelBuffer,
        cx: Int,
        cy: Int,
        horizontalScan: Boolean,
        bgA: Int,
        bgB: Int,
        maxHalf: Int,
    ): Int {
        var run = 0
        var bestRun = 0
        var runCrossesCenter = false
        for (d in -maxHalf..maxHalf) {
            val px = (if (horizontalScan) cx + d else cx).coerceIn(0, frame.width - 1)
            val py = (if (horizontalScan) cy else cy + d).coerceIn(0, frame.height - 1)
            val col = frame.argb(px, py)
            if (PixelBuffer.manhattanRgb(col, bgA) >= 55 &&
                PixelBuffer.manhattanRgb(col, bgB) >= 55
            ) {
                run++
                if (abs(d) <= 2) runCrossesCenter = true
                if (runCrossesCenter && run > bestRun) bestRun = run
            } else {
                run = 0
                runCrossesCenter = false
            }
        }
        // Reject runs that span the entire probe window (not a localized border line)
        return if (bestRun >= maxHalf * 2) 0 else bestRun
    }

    private fun hasFilledBadgeInCell(
        frame: PixelBuffer,
        geo: ScreenGridGeometry,
        row: Int,
        col: Int,
    ): Boolean {
        val cellW = geo.widthPx.toDouble() / geo.cols
        val cellH = geo.heightPx.toDouble() / geo.rows
        val cornerBg = sampleCellRingColor(frame, geo, row, col)
        val probeX = (geo.leftPx + (col + 0.50) * cellW).roundToInt().coerceIn(0, frame.width - 1)
        val probeY = (geo.topPx + (row + 0.28) * cellH).roundToInt().coerceIn(0, frame.height - 1)
        return PixelBuffer.manhattanRgb(frame.argb(probeX, probeY), cornerBg) >= 55
    }

    // ========================================================================
    // 4. MINI SUDOKU VISION EXTRACTOR
    // ========================================================================

    fun extractMiniSudoku(frame: PixelBuffer, geo: ScreenGridGeometry): MiniSudokuBoard {
        if (geo.rows != geo.cols) {
            throw InvalidBoardError("Mini Sudoku vision grid must be square.")
        }
        val n = geo.rows
        val boxRows = if (n == 6) 2 else kotlin.math.sqrt(n.toDouble()).toInt()
        val boxCols = n / boxRows

        val grid = (0 until n).map { r ->
            (0 until n).map { c ->
                recognizeDigitInCell(frame, geo, r, c, 1..n)
            }
        }
        return MiniSudokuBoard(size = n, boxRows = boxRows, boxCols = boxCols, grid = grid)
    }

    private fun countRecognizedCellDigits(
        frame: PixelBuffer,
        geo: ScreenGridGeometry,
        range: IntRange,
    ): Int {
        var count = 0
        for (r in 0 until geo.rows) {
            for (c in 0 until geo.cols) {
                if (recognizeDigitInCell(frame, geo, r, c, range) != null) count++
            }
        }
        return count
    }

    private fun recognizeDigitInCell(
        frame: PixelBuffer,
        geo: ScreenGridGeometry,
        row: Int,
        col: Int,
        allowedRange: IntRange,
    ): Int? {
        val cellW = geo.widthPx.toDouble() / geo.cols
        val cellH = geo.heightPx.toDouble() / geo.rows
        val x0 = (geo.leftPx + (col + 0.15) * cellW).roundToInt().coerceIn(0, frame.width - 1)
        val x1 = (geo.leftPx + (col + 0.85) * cellW).roundToInt().coerceIn(0, frame.width - 1)
        val y0 = (geo.topPx + (row + 0.15) * cellH).roundToInt().coerceIn(0, frame.height - 1)
        val y1 = (geo.topPx + (row + 0.85) * cellH).roundToInt().coerceIn(0, frame.height - 1)

        // Pick dominant cell background from outer inset corners (immune to single-side walls & center circle badges)
        val cornerSamples = listOf(
            (geo.leftPx + (col + 0.14) * cellW).roundToInt() to (geo.topPx + (row + 0.14) * cellH).roundToInt(),
            (geo.leftPx + (col + 0.86) * cellW).roundToInt() to (geo.topPx + (row + 0.14) * cellH).roundToInt(),
            (geo.leftPx + (col + 0.14) * cellW).roundToInt() to (geo.topPx + (row + 0.86) * cellH).roundToInt(),
            (geo.leftPx + (col + 0.86) * cellW).roundToInt() to (geo.topPx + (row + 0.86) * cellH).roundToInt(),
        ).map { (sx, sy) ->
            frame.argb(sx.coerceIn(0, frame.width - 1), sy.coerceIn(0, frame.height - 1))
        }
        val cornerBg = cornerSamples.maxByOrNull { s ->
            cornerSamples.count { other -> PixelBuffer.manhattanRgb(s, other) <= 24 }
        } ?: sampleCellRingColor(frame, geo, row, col)

        // Measure foreground bounding box against cell background
        var bMinX = Int.MAX_VALUE
        var bMaxX = Int.MIN_VALUE
        var bMinY = Int.MAX_VALUE
        var bMaxY = Int.MIN_VALUE
        var fgCount = 0
        for (y in y0..y1) {
            for (x in x0..x1) {
                if (PixelBuffer.manhattanRgb(frame.argb(x, y), cornerBg) >= 55) {
                    fgCount++
                    if (x < bMinX) bMinX = x
                    if (x > bMaxX) bMaxX = x
                    if (y < bMinY) bMinY = y
                    if (y > bMaxY) bMaxY = y
                }
            }
        }
        if (fgCount < 8 || bMinX >= bMaxX || bMinY >= bMaxY) return null

        val bw = bMaxX - bMinX + 1
        val bh = bMaxY - bMinY + 1
        val boxArea = max(1, bw * bh)

        // Detect solid circular/pill checkpoint badge (e.g. Zip dark circle with white text inside):
        // A filled badge covers >= 55% of its bounding box AND its upper-ring sample contrasts with cornerBg.
        val badgeProbeX = ((bMinX + bMaxX) / 2).coerceIn(0, frame.width - 1)
        val badgeProbeY = (bMinY + bh * 0.20).roundToInt().coerceIn(0, frame.height - 1)
        val badgeColor = frame.argb(badgeProbeX, badgeProbeY)
        val badgeLuma = frame.luma(badgeProbeX, badgeProbeY)

        val isFilledBadge = bw >= cellW * 0.40 &&
            bh >= cellH * 0.40 &&
            fgCount >= boxArea * 0.52 &&
            PixelBuffer.manhattanRgb(badgeColor, cornerBg) >= 55

        if (isFilledBadge) {
            // Inset 28% horizontally & 24% vertically so we stay strictly inside the circle (never touching cellBg corners!)
            // Do NOT require px != cornerBg, because white digits inside a black circle match a white cell background!
            val ix0 = bMinX + max(2, (bw * 0.28).toInt())
            val ix1 = bMaxX - max(2, (bw * 0.28).toInt())
            val iy0 = bMinY + max(2, (bh * 0.24).toInt())
            val iy1 = bMaxY - max(2, (bh * 0.24).toInt())
            return TemplateDigitRecognizer.recognizeNumberInBox(ix0, iy0, ix1, iy1, allowedRange) { x, y ->
                val px = frame.argb(x, y)
                abs(frame.luma(x, y) - badgeLuma) >= 65 ||
                    PixelBuffer.manhattanRgb(px, badgeColor) >= 75
            }
        }

        // Plain un-badged digit directly on cell background (Mini Sudoku)
        return TemplateDigitRecognizer.recognizeNumberInBox(x0, y0, x1, y1, allowedRange) { x, y ->
            PixelBuffer.manhattanRgb(frame.argb(x, y), cornerBg) >= 65
        }
    }

    // ========================================================================
    // 5. SUMBREAK VISION EXTRACTOR (VARIABLE-DIAMETER COLORED CIRCLE BLOBS)
    // ========================================================================

    fun extractSumbreakFromFrame(frame: PixelBuffer): ExtractedScreenBoard {
        val w = frame.width
        val h = frame.height
        val yMinScan = (h * 0.14).toInt()
        val yMaxScan = (h * 0.80).toInt()
        // Estimate the dominant card background inside the central board area (mode of 15 samples)
        val bgSamples = ArrayList<Int>(15)
        for (ry in listOf(0.24, 0.38, 0.52, 0.64, 0.72)) {
            for (rx in listOf(0.14, 0.50, 0.86)) {
                bgSamples.add(frame.argb((w * rx).toInt(), (h * ry).toInt()))
            }
        }
        val bg = bgSamples.maxByOrNull { s ->
            bgSamples.count { other -> PixelBuffer.manhattanRgb(s, other) <= 18 }
        } ?: bgSamples.first()

        // Connected-component blob scan for colored circular tiles inside the board band
        val step = if (min(w, h) >= 700) 2 else 1
        val sw = w / step
        val sh = h / step
        val syStart = (yMinScan / step).coerceIn(0, sh - 1)
        val syEnd = (yMaxScan / step).coerceIn(syStart, sh - 1)
        val visited = BooleanArray(sw * sh)
        val queue = IntArray(sw * sh)

        data class CircleBlob(
            val minX: Int,
            val minY: Int,
            val maxX: Int,
            val maxY: Int,
            val cx: Double,
            val cy: Double,
            val sampleColor: Int,
        )

        val blobs = ArrayList<CircleBlob>()
        for (sy in syStart..syEnd) {
            for (sx in 0 until sw) {
                val startIdx = sy * sw + sx
                if (visited[startIdx]) continue
                val px = frame.argb(sx * step, sy * step)
                if (PixelBuffer.manhattanRgb(px, bg) < 42) {
                    visited[startIdx] = true
                    continue
                }

                var head = 0
                var tail = 0
                visited[startIdx] = true
                queue[tail++] = startIdx

                var bMinX = sx
                var bMaxX = sx
                var bMinY = sy
                var bMaxY = sy
                var sumX = 0L
                var sumY = 0L

                while (head < tail) {
                    val u = queue[head++]
                    val ux = u % sw
                    val uy = u / sw
                    sumX += ux
                    sumY += uy
                    if (ux < bMinX) bMinX = ux
                    if (ux > bMaxX) bMaxX = ux
                    if (uy < bMinY) bMinY = uy
                    if (uy > bMaxY) bMaxY = uy

                    val nbs = intArrayOf(
                        if (ux > 0) u - 1 else -1,
                        if (ux + 1 < sw) u + 1 else -1,
                        if (uy > 0) u - sw else -1,
                        if (uy + 1 < sh) u + sw else -1,
                    )
                    for (v in nbs) {
                        if (v >= 0 && !visited[v]) {
                            val vx = (v % sw) * step
                            val vy = (v / sw) * step
                            if (PixelBuffer.manhattanRgb(frame.argb(vx, vy), bg) >= 42) {
                                visited[v] = true
                                queue[tail++] = v
                            }
                        }
                    }
                }

                val bw = (bMaxX - bMinX + 1) * step
                val bh = (bMaxY - bMinY + 1) * step
                val aspect = bw.toDouble() / max(1, bh)
                val minDia = if (w >= 900) 36 else 22
                val maxDia = w / 3
                if (bw in minDia..maxDia && bh in minDia..maxDia && aspect in 0.78..1.28 && tail >= 35) {
                    val cx = (sumX.toDouble() / tail) * step
                    val cy = (sumY.toDouble() / tail) * step
                    val bx0Px = bMinX * step
                    val by0Px = bMinY * step
                    val ringSamples = listOf(
                        bx0Px + (bw * 0.24).roundToInt() to cy.roundToInt(),
                        bx0Px + (bw * 0.76).roundToInt() to cy.roundToInt(),
                        cx.roundToInt() to by0Px + (bh * 0.20).roundToInt(),
                        cx.roundToInt() to by0Px + (bh * 0.80).roundToInt(),
                    ).map { (rx, ry) ->
                        frame.argb(rx.coerceIn(0, w - 1), ry.coerceIn(0, h - 1))
                    }
                    // Pick median non-page-background fill color across the 4 ring probes
                    val fillSample = ringSamples.maxByOrNull { s ->
                        PixelBuffer.manhattanRgb(s, bg)
                    } ?: ringSamples.first()
                    val rCh = (fillSample ushr 16) and 0xFF
                    val gCh = (fillSample ushr 8) and 0xFF
                    val bCh = fillSample and 0xFF
                    val fillLuma = (rCh * 299 + gCh * 587 + bCh * 114) / 1000
                    val fillSat = maxOf(rCh, gCh, bCh) - minOf(rCh, gCh, bCh)
                    // Sumbreak tiles & stars are vibrant/pastel colored shapes (excludes dark floating pill / neutral UI buttons)
                    if (fillLuma >= 60 && fillSat >= 24) {
                        blobs.add(
                            CircleBlob(
                                minX = bx0Px,
                                minY = by0Px,
                                maxX = min(w - 1, (bMaxX + 1) * step - 1),
                                maxY = min(h - 1, (bMaxY + 1) * step - 1),
                                cx = cx,
                                cy = cy,
                                sampleColor = fillSample,
                            ),
                        )
                    }
                }
            }
        }

        if (blobs.isEmpty()) {
            throw InvalidBoardError("Nenhum círculo numerado do Sumbreak encontrado na imagem.")
        }

        // Remove tiny UI icon outliers relative to the median puzzle tile diameter
        val rawMedianDia = blobs.map { (it.maxX - it.minX + it.maxY - it.minY) / 2.0 }.sorted()[blobs.size / 2]
        val filteredBlobs = blobs.filter {
            val dia = (it.maxX - it.minX + it.maxY - it.minY) / 2.0
            dia in (rawMedianDia * 0.48)..(rawMedianDia * 1.95)
        }

        // Separate numbered tiles from modifier stars ('x2', '+2', etc.)
        val numberedBlobs = ArrayList<Pair<CircleBlob, Int>>()
        val modifierBlobs = ArrayList<Pair<CircleBlob, Pair<SumbreakModifierOp, Int>>>()

        for (blob in filteredBlobs) {
            val padX = ((blob.maxX - blob.minX) * 0.22).roundToInt()
            val padY = ((blob.maxY - blob.minY) * 0.22).roundToInt()
            val bx0 = blob.minX + padX
            val by0 = blob.minY + padY
            val bx1 = blob.maxX - padX
            val by1 = blob.maxY - padY

            // Require ink to contrast with BOTH the tile/star fill color AND the board background
            // (so background notches of a 10-pointed star are never mistaken for foreground glyph ink!)
            val isTileGlyphInk: (Int, Int) -> Boolean = { x, y ->
                val px = frame.argb(x.coerceIn(0, w - 1), y.coerceIn(0, h - 1))
                PixelBuffer.manhattanRgb(px, blob.sampleColor) >= 60 &&
                    PixelBuffer.manhattanRgb(px, bg) >= 60
            }

            // 1. Check strict topological 'xN' / '+N' modifier before 2-digit OCR
            val strictMod = parseModifierGlyph(frame, bx0, by0, bx1, by1, blob.sampleColor, bg, strictOperatorShape = true)
            if (strictMod != null) {
                modifierBlobs.add(blob to strictMod)
                continue
            }

            val digit = TemplateDigitRecognizer.recognizeNumberInBox(
                bx0,
                by0,
                bx1,
                by1,
                1..99,
                isTileGlyphInk,
            )
            if (digit != null) {
                numberedBlobs.add(blob to digit)
            } else {
                val relaxedMod = parseModifierGlyph(frame, bx0, by0, bx1, by1, blob.sampleColor, bg, strictOperatorShape = false)
                if (relaxedMod != null) {
                    modifierBlobs.add(blob to relaxedMod)
                } else {
                    logDebug("extractSumbreakFromFrame: unrecognized blob (${blob.minX},${blob.minY})-(${blob.maxX},${blob.maxY}) color=${Integer.toHexString(blob.sampleColor)}")
                }
            }
        }

        logDebug("extractSumbreakFromFrame: rawBlobs=${blobs.size}, numberedBlobs=${numberedBlobs.size}, mods=${modifierBlobs.size}, bg=${Integer.toHexString(bg)}")
        if (numberedBlobs.isEmpty()) {
            throw InvalidBoardError("Nenhum círculo numerado do Sumbreak encontrado na imagem.")
        }

        val candidateBlobs = numberedBlobs.map { it.first } + modifierBlobs.map { it.first }
        val medianDiameter = candidateBlobs.map { (it.maxX - it.minX + it.maxY - it.minY) / 2.0 }.sorted()[candidateBlobs.size / 2]
        val tol = max(14.0, medianDiameter * 0.45)

        // Filter out off-grid UI elements (e.g. corner FABs/avatars) that share NEITHER row nor column with any other tile
        val coherentSet = if (candidateBlobs.size >= 4) {
            candidateBlobs.filter { b ->
                candidateBlobs.any { other ->
                    other !== b && (abs(other.cx - b.cx) <= tol || abs(other.cy - b.cy) <= tol)
                }
            }.toHashSet()
        } else {
            candidateBlobs.toHashSet()
        }

        val cleanNumbered = numberedBlobs.filter { it.first in coherentSet }
        val cleanModifiers = modifierBlobs.filter { it.first in coherentSet }
        val allValidBlobs = cleanNumbered.map { it.first } + cleanModifiers.map { it.first }
        if (cleanNumbered.isEmpty()) {
            throw InvalidBoardError("Nenhum círculo numerado alinhado do Sumbreak encontrado.")
        }

        val rowAxis = clusterRegularAxis(allValidBlobs.map { it.cy }, tol)
        val colAxis = clusterRegularAxis(allValidBlobs.map { it.cx }, tol)
        val rows = rowAxis.size
        val cols = colAxis.size

        val grid = Array(rows) { Array<Int?>(cols) { null } }
        for ((blob, digit) in cleanNumbered) {
            val ri = rowAxis.indices.minByOrNull { abs(rowAxis[it] - blob.cy) } ?: continue
            val ci = colAxis.indices.minByOrNull { abs(colAxis[it] - blob.cx) } ?: continue
            if (abs(rowAxis[ri] - blob.cy) > tol * 1.2 || abs(colAxis[ci] - blob.cx) > tol * 1.2) continue
            grid[ri][ci] = digit
        }

        val modifiers = ArrayList<SumbreakModifier>()
        for ((blob, opAmt) in cleanModifiers) {
            val ri = rowAxis.indices.minByOrNull { abs(rowAxis[it] - blob.cy) } ?: continue
            val ci = colAxis.indices.minByOrNull { abs(colAxis[it] - blob.cx) } ?: continue
            if (abs(rowAxis[ri] - blob.cy) > tol * 1.2 || abs(colAxis[ci] - blob.cx) > tol * 1.2) continue
            if (grid[ri][ci] == null) {
                modifiers.add(SumbreakModifier(ri, ci, opAmt.first, opAmt.second))
            }
        }

        val pitchX = if (cols > 1) (colAxis.last() - colAxis.first()) / (cols - 1) else medianDiameter * 1.4
        val pitchY = if (rows > 1) (rowAxis.last() - rowAxis.first()) / (rows - 1) else medianDiameter * 1.4
        val geo = ScreenGridGeometry(
            leftPx = (colAxis.first() - pitchX / 2.0).roundToInt().coerceAtLeast(0),
            topPx = (rowAxis.first() - pitchY / 2.0).roundToInt().coerceAtLeast(0),
            widthPx = (pitchX * cols).roundToInt().coerceAtLeast(1),
            heightPx = (pitchY * rows).roundToInt().coerceAtLeast(1),
            rows = rows,
            cols = cols,
        )

        val board = SumbreakBoard(
            rows = rows,
            cols = cols,
            grid = grid.map { it.toList() },
            modifiers = modifiers,
        )
        logDebug("extractSumbreakFromFrame: board=${rows}x${cols}, grid=${board.grid}, mods=$modifiers")
        return ExtractedScreenBoard(board, geo)
    }

    private fun clusterRegularAxis(coords: List<Double>, tol: Double): List<Double> {
        val sorted = coords.sorted()
        val clusters = ArrayList<MutableList<Double>>()
        for (v in sorted) {
            val last = clusters.lastOrNull()
            if (last == null || abs(v - last.average()) > tol) {
                clusters.add(mutableListOf(v))
            } else {
                last.add(v)
            }
        }
        val centers = clusters.map { it.average() }
        if (centers.size < 2) return centers

        val steps = (1 until centers.size).map { centers[it] - centers[it - 1] }.sorted()
        val baseStep = steps[steps.size / 2]
        if (!baseStep.isFinite() || baseStep <= tol) return centers

        val axis = ArrayList<Double>()
        axis.add(centers[0])
        for (i in 1 until centers.size) {
            val prev = centers[i - 1]
            val curr = centers[i]
            val ratio = ((curr - prev) / baseStep).roundToInt()
            if (ratio in 2..4 && abs((curr - prev) - ratio * baseStep) <= tol * 0.8) {
                for (s in 1 until ratio) {
                    axis.add(prev + s * ((curr - prev) / ratio))
                }
            }
            axis.add(curr)
        }
        return axis
    }

    // ========================================================================
    // 6. PATCHES VISION EXTRACTOR (4 SHAPE TYPES + OPTIONAL NUMBER)
    // ========================================================================

    fun extractPatches(frame: PixelBuffer, geo: ScreenGridGeometry): PatchesBoard {
        val rows = geo.rows
        val cols = geo.cols
        val cellW = geo.widthPx.toDouble() / cols
        val cellH = geo.heightPx.toDouble() / rows
        val clues = ArrayList<PatchClue>()
        var nextId = 0

        for (r in 0 until rows) {
            for (c in 0 until cols) {
                val cellBg = frame.argb(
                    (geo.leftPx + (c + 0.08) * cellW).roundToInt().coerceIn(0, frame.width - 1),
                    (geo.topPx + (r + 0.08) * cellH).roundToInt().coerceIn(0, frame.height - 1),
                )
                val x0 = (geo.leftPx + (c + 0.12) * cellW).roundToInt().coerceIn(0, frame.width - 1)
                val x1 = (geo.leftPx + (c + 0.88) * cellW).roundToInt().coerceIn(0, frame.width - 1)
                val y0 = (geo.topPx + (r + 0.12) * cellH).roundToInt().coerceIn(0, frame.height - 1)
                val y1 = (geo.topPx + (r + 0.88) * cellH).roundToInt().coerceIn(0, frame.height - 1)

                var bMinX = Int.MAX_VALUE
                var bMaxX = Int.MIN_VALUE
                var bMinY = Int.MAX_VALUE
                var bMaxY = Int.MIN_VALUE
                var coloredCount = 0

                for (y in y0..y1) {
                    for (x in x0..x1) {
                        if (PixelBuffer.manhattanRgb(frame.argb(x, y), cellBg) >= 55) {
                            coloredCount++
                            if (x < bMinX) bMinX = x
                            if (x > bMaxX) bMaxX = x
                            if (y < bMinY) bMinY = y
                            if (y > bMaxY) bMaxY = y
                        }
                    }
                }

                val cellArea = max(1, (x1 - x0 + 1) * (y1 - y0 + 1))
                if (coloredCount < cellArea * 0.12) continue // Empty non-clue cell!

                val roughW = bMaxX - bMinX + 1
                val roughH = bMaxY - bMinY + 1
                if (roughW < 8 || roughH < 8) continue

                // Sample dominant fill color inside the badge (top-middle avoids center white digit)
                val badgeSampleX = ((bMinX + bMaxX) / 2).coerceIn(0, frame.width - 1)
                val badgeSampleY = (bMinY + roughH * 0.22).roundToInt().coerceIn(0, frame.height - 1)
                val badgeColor = frame.argb(badgeSampleX, badgeSampleY)
                val badgeLuma = frame.luma(badgeSampleX, badgeSampleY)

                // Recompute tight bounding box matching actual badge color (excludes drop shadows!)
                var sMinX = bMaxX
                var sMaxX = bMinX
                var sMinY = bMaxY
                var sMaxY = bMinY
                var solidMatchCount = 0
                for (y in bMinY..bMaxY) {
                    for (x in bMinX..bMaxX) {
                        val px = frame.argb(x, y)
                        if (PixelBuffer.manhattanRgb(px, badgeColor) <= 65 &&
                            PixelBuffer.manhattanRgb(px, cellBg) >= 48
                        ) {
                            solidMatchCount++
                            if (x < sMinX) sMinX = x
                            if (x > sMaxX) sMaxX = x
                            if (y < sMinY) sMinY = y
                            if (y > sMaxY) sMaxY = y
                        }
                    }
                }
                if (solidMatchCount >= 16 && sMaxX > sMinX + 6 && sMaxY > sMinY + 6) {
                    bMinX = sMinX
                    bMaxX = sMaxX
                    bMinY = sMinY
                    bMaxY = sMaxY
                }

                val bw = bMaxX - bMinX + 1
                val bh = bMaxY - bMinY + 1

                // Distinguish '+' cross ANY_RECT from solid rounded rectangles by checking the 4 outer corners
                val cornerSpanX = max(2, (bw * 0.16).toInt())
                val cornerSpanY = max(2, (bh * 0.16).toInt())
                var cornerFilled = 0
                var cornerTotal = 0
                val cornerBoxes = listOf(
                    bMinX..(bMinX + cornerSpanX) to bMinY..(bMinY + cornerSpanY),
                    (bMaxX - cornerSpanX)..bMaxX to bMinY..(bMinY + cornerSpanY),
                    bMinX..(bMinX + cornerSpanX) to (bMaxY - cornerSpanY)..bMaxY,
                    (bMaxX - cornerSpanX)..bMaxX to (bMaxY - cornerSpanY)..bMaxY,
                )
                for ((xr, yr) in cornerBoxes) {
                    for (cy in yr) {
                        for (cx in xr) {
                            cornerTotal++
                            if (PixelBuffer.manhattanRgb(frame.argb(cx, cy), cellBg) >= 55) {
                                cornerFilled++
                            }
                        }
                    }
                }

                val cornerRatio = cornerFilled.toDouble() / max(1, cornerTotal)
                val shape = if (cornerRatio < 0.36) {
                    PatchShapeType.ANY_RECT
                } else {
                    val ratio = bw.toDouble() / bh.toDouble()
                    when {
                        ratio >= 1.18 -> PatchShapeType.HORIZONTAL_RECT
                        ratio <= 0.85 -> PatchShapeType.VERTICAL_RECT
                        else -> PatchShapeType.SQUARE
                    }
                }

                // Deeply inset OCR box avoids dashed border / corner notches inside '+' crosses
                val ix0 = bMinX + max(2, (bw * 0.28).toInt())
                val ix1 = bMaxX - max(2, (bw * 0.28).toInt())
                val iy0 = bMinY + max(2, (bh * 0.24).toInt())
                val iy1 = bMaxY - max(2, (bh * 0.24).toInt())

                val areaNum = TemplateDigitRecognizer.recognizeNumberInBox(
                    ix0,
                    iy0,
                    ix1,
                    iy1,
                    1..(rows * cols),
                ) { x, y ->
                    val px = frame.argb(x, y)
                    val luma = frame.luma(x, y)
                    val isWhiteGlyph = luma >= 225 && PixelBuffer.manhattanRgb(px, badgeColor) >= 32
                    val isDarkGlyph = badgeLuma > 190 &&
                        abs(luma - badgeLuma) >= 75 &&
                        PixelBuffer.manhattanRgb(px, cellBg) >= 48
                    isWhiteGlyph || isDarkGlyph
                }

                logDebug("extractPatches clue ($r,$c): bw=$bw bh=$bh ratio=${"%.2f".format(bw.toDouble()/bh)} corner=${"%.2f".format(cornerRatio)} shape=$shape area=$areaNum")

                clues.add(
                    PatchClue(
                        id = nextId++,
                        row = r,
                        col = c,
                        shape = shape,
                        targetArea = areaNum,
                        colorArgb = badgeColor,
                    ),
                )
            }
        }

        logDebug("extractPatches: ${rows}x${cols}, clues=${clues.map { "(${it.row},${it.col}:${it.shape.name}=${it.targetArea})" }}")
        if (clues.isEmpty()) {
            throw InvalidBoardError("Nenhuma pista geométrica encontrada na imagem do Patches.")
        }
        return PatchesBoard(rows = rows, cols = cols, clues = clues)
    }

    private fun parseModifierGlyph(
        frame: PixelBuffer,
        bx0: Int,
        by0: Int,
        bx1: Int,
        by1: Int,
        bgColor: Int,
        boardBgColor: Int,
        strictOperatorShape: Boolean,
    ): Pair<SumbreakModifierOp, Int>? {
        if (bx1 <= bx0 + 8 || by1 <= by0 + 4) return null
        fun isInk(x: Int, y: Int): Boolean {
            val px = frame.argb(x.coerceIn(0, frame.width - 1), y.coerceIn(0, frame.height - 1))
            return PixelBuffer.manhattanRgb(px, bgColor) >= 60 &&
                PixelBuffer.manhattanRgb(px, boardBgColor) >= 60
        }

        // 1. Find tight ink bounding box inside [bx0..bx1] x [by0..by1]
        var inkMinX = Int.MAX_VALUE
        var inkMaxX = Int.MIN_VALUE
        var inkMinY = Int.MAX_VALUE
        var inkMaxY = Int.MIN_VALUE
        for (y in by0..by1) {
            for (x in bx0..bx1) {
                if (isInk(x, y)) {
                    if (x < inkMinX) inkMinX = x
                    if (x > inkMaxX) inkMaxX = x
                    if (y < inkMinY) inkMinY = y
                    if (y > inkMaxY) inkMaxY = y
                }
            }
        }
        val inkW = inkMaxX - inkMinX + 1
        val inkH = inkMaxY - inkMinY + 1
        if (inkW < 10 || inkH < 5 || inkW < inkH * 0.65) return null

        // 2. Search vertical valley column(s) between left symbol ('x'/'+') and right digit
        val leftMargin = max(3, inkW / 5)
        val rightMargin = max(3, inkW / 4)
        val xStart = inkMinX + leftMargin
        val xEnd = inkMaxX - rightMargin
        if (xStart > xEnd) return null

        val candidateSplits = (xStart..xEnd).map { x ->
            var colInk = 0
            for (y in inkMinY..inkMaxY) {
                if (isInk(x, y)) colInk++
            }
            x to colInk
        }.filter { it.second <= max(2, inkH / 8) }
            .sortedBy { it.second }

        for ((x, _) in candidateSplits) {
            val op = if (strictOperatorShape) {
                detectStrictOperatorTopology(inkMinX, x - 1, inkMinY, inkMaxY, ::isInk) ?: continue
            } else {
                classifyModifierOperator(inkMinX, inkMinY, x - 1, inkMaxY, ::isInk)
            }
            val allowedAmt = if (op == SumbreakModifierOp.MUL) 2..9 else 1..9
            val amt = TemplateDigitRecognizer.recognizeNumberInBox(x + 1, inkMinY, inkMaxX, inkMaxY, allowedAmt, ::isInk)
            if (amt != null) return op to amt
        }
        return null
    }

    /**
     * Verifies whether a left sub-glyph has the exact 10x14 topological geometry of 'x' or '+'
     * (and NOT any digit 1..9 such as '1' in '16' or '3' in '32').
     */
    private fun detectStrictOperatorTopology(
        x0: Int,
        x1: Int,
        y0: Int,
        y1: Int,
        isInk: (Int, Int) -> Boolean,
    ): SumbreakModifierOp? {
        var gx0 = Int.MAX_VALUE
        var gx1 = Int.MIN_VALUE
        var gy0 = Int.MAX_VALUE
        var gy1 = Int.MIN_VALUE
        for (y in y0..y1) {
            for (x in x0..x1) {
                if (isInk(x, y)) {
                    if (x < gx0) gx0 = x
                    if (x > gx1) gx1 = x
                    if (y < gy0) gy0 = y
                    if (y > gy1) gy1 = y
                }
            }
        }
        val gw = gx1 - gx0 + 1
        val gh = gy1 - gy0 + 1
        if (gw < 4 || gh < 4) return null
        val aspect = gw.toDouble() / gh
        if (aspect !in 0.55..1.55) return null

        // Resample onto 10x10 square operator grid
        val n = 10
        val grid = BooleanArray(n * n)
        for (ny in 0 until n) {
            val sy0 = gy0 + (ny * gh) / n
            val sy1 = max(sy0, gy0 + ((ny + 1) * gh) / n - 1)
            for (nx in 0 until n) {
                val sx0 = gx0 + (nx * gw) / n
                val sx1 = max(sx0, gx0 + ((nx + 1) * gw) / n - 1)
                var hits = 0
                var tot = 0
                for (sy in sy0..sy1) {
                    for (sx in sx0..sx1) {
                        tot++
                        if (isInk(sx, sy)) hits++
                    }
                }
                grid[ny * n + nx] = hits * 2 >= tot
            }
        }

        fun boxInk(xRange: IntRange, yRange: IntRange): Int {
            var c = 0
            for (ny in yRange) for (nx in xRange) if (grid[ny * n + nx]) c++
            return c
        }

        val center = boxInk(3..6, 3..6)
        if (center < 3) return null

        val cTL = boxInk(0..2, 0..2)
        val cTR = boxInk(7..9, 0..2)
        val cBL = boxInk(0..2, 7..9)
        val cBR = boxInk(7..9, 7..9)
        val topValley = boxInk(4..5, 0..1)
        val botValley = boxInk(4..5, 8..9)

        // 'x': all 4 outer corners filled, center filled, top-middle & bottom-middle V-valleys empty!
        if (cTL >= 1 && cTR >= 1 && cBL >= 1 && cBR >= 1 && topValley == 0 && botValley == 0) {
            return SumbreakModifierOp.MUL
        }

        // '+': all 4 outer corners empty, center + all 4 cardinal arms filled!
        val armTop = boxInk(4..5, 0..2)
        val armBot = boxInk(4..5, 7..9)
        val armLeft = boxInk(0..2, 4..5)
        val armRight = boxInk(7..9, 4..5)
        if (cTL == 0 && cTR == 0 && cBL == 0 && cBR == 0 &&
            armTop >= 1 && armBot >= 1 && armLeft >= 1 && armRight >= 1
        ) {
            return SumbreakModifierOp.ADD
        }

        return null
    }

    private fun classifyModifierOperator(
        x0: Int,
        y0: Int,
        x1: Int,
        y1: Int,
        isInk: (Int, Int) -> Boolean,
    ): SumbreakModifierOp {
        var gx0 = Int.MAX_VALUE
        var gx1 = Int.MIN_VALUE
        var gy0 = Int.MAX_VALUE
        var gy1 = Int.MIN_VALUE
        for (y in y0..y1) {
            for (x in x0..x1) {
                if (isInk(x, y)) {
                    if (x < gx0) gx0 = x
                    if (x > gx1) gx1 = x
                    if (y < gy0) gy0 = y
                    if (y > gy1) gy1 = y
                }
            }
        }
        if (gx0 >= gx1 || gy0 >= gy1) return SumbreakModifierOp.MUL
        var cornerInk = 0
        var axisInk = 0
        val cx = (gx0 + gx1) / 2
        val cy = (gy0 + gy1) / 2
        val rx = max(1, (gx1 - gx0) / 4)
        val ry = max(1, (gy1 - gy0) / 4)
        for (y in gy0..gy1) {
            for (x in gx0..gx1) {
                if (!isInk(x, y)) continue
                val nearAxis = abs(x - cx) <= 1 || abs(y - cy) <= 1
                val nearCorner = abs(x - cx) >= rx && abs(y - cy) >= ry
                if (nearCorner) cornerInk++
                if (nearAxis) axisInk++
            }
        }
        return if (cornerInk > axisInk * 0.45) SumbreakModifierOp.MUL else SumbreakModifierOp.ADD
    }

    private fun logDebug(msg: String) {
        runCatching { android.util.Log.i("GridMaster", msg) }
    }
}
