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

        // Sample dominant outer page/screen background color near margins
        val bgSamples = listOf(
            frame.argb(w / 2, max(2, h / 25)),
            frame.argb(max(2, w / 30), h / 2),
            frame.argb(min(w - 3, w - w / 30), h / 2),
        )
        val pageBg = bgSamples[1]

        // Scan vertical middle region to find bounding box of non-page-background board area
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
                if (max(step1, step2) >= 22) edgePixels++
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
                if (max(step1, step2) >= 22) edgePixels++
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

    /**
     * Picks the true grid track count (avoiding sub-harmonics like 3 on a 6x6 grid)
     * by requiring high continuous line coverage on every k/divs boundary while penalizing
     * missed gridlines at cell midpoints (k + 0.5)/divs.
     */
    private fun estimatePeriodicDivisions(
        coverage: DoubleArray,
        minDivs: Int,
        maxDivs: Int,
    ): Int? {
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

            // Every internal gridline must span at least ~45% of the board dimension
            if (minLineCoverage < 0.45) continue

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

        return if (bestDiv != -1) bestDiv else null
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

        // 2. Patches check: colored inner shape badges smaller than full cells
        val patchCandidate = runCatching { extractPatches(frame, geo) }.getOrNull()
        if (patchCandidate != null && patchCandidate.clues.size >= 2 &&
            patchCandidate.clues.any { it.shape != PatchShapeType.ANY_RECT || it.targetArea == null }
        ) {
            return PuzzleType.PATCHES
        }

        // 3. Tango check: even grid with Sun/Moon or '=' / 'x' connectors
        if (geo.rows == geo.cols && geo.rows % 2 == 0) {
            val tangoCandidate = runCatching { extractTango(frame, geo) }.getOrNull()
            if (tangoCandidate != null &&
                (tangoCandidate.connectors.isNotEmpty() ||
                    tangoCandidate.grid.flatten().count { it != null } >= 2)
            ) {
                // Distinguish from Mini Sudoku/Zip by checking if digits 1..6 dominate instead
                val sudokuDigits = countRecognizedCellDigits(frame, geo, 1..geo.cols)
                if (sudokuDigits < 4 || tangoCandidate.connectors.isNotEmpty()) {
                    return PuzzleType.TANGO
                }
            }
        }

        // 4. Zip vs Mini Sudoku
        val zipBoard = runCatching { extractZip(frame, geo) }.getOrNull()
        if (zipBoard != null && zipBoard.checkpoints.size >= 2) {
            val nums = zipBoard.checkpoints.map { it.number }.sorted()
            if (nums.first() == 1 && nums == (1..nums.size).toList() &&
                (zipBoard.walls.isNotEmpty() || geo.rows != 6 || nums.last() > 6)
            ) {
                return PuzzleType.ZIP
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
                    val type = classifyTangoConnectorAt(frame, mx, my, (min(cellW, cellH) * 0.16).roundToInt(), bg, verticalBoundary = true)
                    if (type != null) connectors.add(TangoConnector(r, c, r, c + 1, type))
                }
                if (r + 1 < n) {
                    val mx = (geo.leftPx + (c + 0.5) * cellW).roundToInt()
                    val my = (geo.topPx + (r + 1) * cellH).roundToInt()
                    val type = classifyTangoConnectorAt(frame, mx, my, (min(cellW, cellH) * 0.16).roundToInt(), bg, verticalBoundary = false)
                    if (type != null) connectors.add(TangoConnector(r, c, r + 1, c, type))
                }
            }
        }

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
                val bg = sampleCellRingColor(frame, geo, r, c)
                val bx = (geo.leftPx + (c + 1) * cellW).roundToInt()
                val cy = (geo.topPx + (r + 0.5) * cellH).roundToInt()
                val t = measurePerpendicularBarrierThickness(frame, bx, cy, horizontalScan = true, bg = bg, maxHalf = max(6, (cellW * 0.16).toInt()))
                vThickness[r][c] = t
                allSamples.add(t)
            }
        }
        for (r in 0 until rows - 1) {
            for (c in 0 until cols) {
                val bg = sampleCellRingColor(frame, geo, r, c)
                val cx = (geo.leftPx + (c + 0.5) * cellW).roundToInt()
                val by = (geo.topPx + (r + 1) * cellH).roundToInt()
                val t = measurePerpendicularBarrierThickness(frame, cx, by, horizontalScan = false, bg = bg, maxHalf = max(6, (cellH * 0.16).toInt()))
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

        return ZipBoard(rows = rows, cols = cols, checkpoints = checkpoints, walls = walls)
    }

    private fun measurePerpendicularBarrierThickness(
        frame: PixelBuffer,
        cx: Int,
        cy: Int,
        horizontalScan: Boolean,
        bg: Int,
        maxHalf: Int,
    ): Int {
        var run = 0
        var bestRun = 0
        for (d in -maxHalf..maxHalf) {
            val px = (if (horizontalScan) cx + d else cx).coerceIn(0, frame.width - 1)
            val py = (if (horizontalScan) cy else cy + d).coerceIn(0, frame.height - 1)
            if (PixelBuffer.manhattanRgb(frame.argb(px, py), bg) >= 48) {
                run++
                if (run > bestRun) bestRun = run
            } else {
                run = 0
            }
        }
        return bestRun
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
        val x0 = (geo.leftPx + (col + 0.16) * cellW).roundToInt().coerceIn(0, frame.width - 1)
        val x1 = (geo.leftPx + (col + 0.84) * cellW).roundToInt().coerceIn(0, frame.width - 1)
        val y0 = (geo.topPx + (row + 0.16) * cellH).roundToInt().coerceIn(0, frame.height - 1)
        val y1 = (geo.topPx + (row + 0.84) * cellH).roundToInt().coerceIn(0, frame.height - 1)

        // Note: Zip checkpoints often sit inside a solid dark circle badge -> sample badge interior background!
        val cornerBg = sampleCellRingColor(frame, geo, row, col)
        val midSampleBg = frame.argb(
            (geo.leftPx + (col + 0.28) * cellW).roundToInt().coerceIn(0, frame.width - 1),
            (geo.topPx + (row + 0.50) * cellH).roundToInt().coerceIn(0, frame.height - 1),
        )

        // Try direct contrast against cell background first
        val direct = TemplateDigitRecognizer.recognizeNumberInBox(x0, y0, x1, y1, allowedRange) { x, y ->
            PixelBuffer.manhattanRgb(frame.argb(x, y), cornerBg) >= 65
        }
        if (direct != null && PixelBuffer.manhattanRgb(midSampleBg, cornerBg) < 55) {
            return direct
        }

        // If cell contains a dark/colored pill badge (like Zip checkpoint circle), extract high-luma-contrast text inside badge
        if (PixelBuffer.manhattanRgb(midSampleBg, cornerBg) >= 55) {
            val badgeLuma = frame.luma(
                (geo.leftPx + (col + 0.28) * cellW).roundToInt().coerceIn(0, frame.width - 1),
                (geo.topPx + (row + 0.50) * cellH).roundToInt().coerceIn(0, frame.height - 1),
            )
            val gx0 = (geo.leftPx + (col + 0.24) * cellW).roundToInt().coerceIn(0, frame.width - 1)
            val gx1 = (geo.leftPx + (col + 0.76) * cellW).roundToInt().coerceIn(0, frame.width - 1)
            val gy0 = (geo.topPx + (row + 0.24) * cellH).roundToInt().coerceIn(0, frame.height - 1)
            val gy1 = (geo.topPx + (row + 0.76) * cellH).roundToInt().coerceIn(0, frame.height - 1)
            val insideBadge = TemplateDigitRecognizer.recognizeNumberInBox(gx0, gy0, gx1, gy1, allowedRange) { x, y ->
                abs(frame.luma(x, y) - badgeLuma) >= 75 && PixelBuffer.manhattanRgb(frame.argb(x, y), cornerBg) >= 40
            }
            if (insideBadge != null) return insideBadge
        }

        return direct
    }

    // ========================================================================
    // 5. SUMBREAK VISION EXTRACTOR (VARIABLE-DIAMETER COLORED CIRCLE BLOBS)
    // ========================================================================

    fun extractSumbreakFromFrame(frame: PixelBuffer): ExtractedScreenBoard {
        val w = frame.width
        val h = frame.height
        val bg = frame.argb(max(2, w / 20), max(2, h / 20))

        // Connected-component blob scan for colored circular tiles
        val step = if (min(w, h) >= 700) 2 else 1
        val sw = w / step
        val sh = h / step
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
        for (sy in 0 until sh) {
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
                if (bw in 22..(w / 2) && bh in 22..(h / 2) && aspect in 0.78..1.28 && tail >= 35) {
                    val cx = (sumX.toDouble() / tail) * step
                    val cy = (sumY.toDouble() / tail) * step
                    val ringSampleX = (bMinX * step + bw * 0.22).roundToInt().coerceIn(0, w - 1)
                    val ringSampleY = cy.roundToInt().coerceIn(0, h - 1)
                    blobs.add(
                        CircleBlob(
                            minX = bMinX * step,
                            minY = bMinY * step,
                            maxX = min(w - 1, (bMaxX + 1) * step - 1),
                            maxY = min(h - 1, (bMaxY + 1) * step - 1),
                            cx = cx,
                            cy = cy,
                            sampleColor = frame.argb(ringSampleX, ringSampleY),
                        ),
                    )
                }
            }
        }

        if (blobs.isEmpty()) {
            throw InvalidBoardError("Nenhum círculo numerado do Sumbreak encontrado na imagem.")
        }

        val medianDiameter = blobs.map { (it.maxX - it.minX + it.maxY - it.minY) / 2.0 }.sorted()[blobs.size / 2]
        val tol = max(14.0, medianDiameter * 0.45)

        val rowAxis = clusterRegularAxis(blobs.map { it.cy }, tol)
        val colAxis = clusterRegularAxis(blobs.map { it.cx }, tol)
        val rows = rowAxis.size
        val cols = colAxis.size

        val grid = Array(rows) { Array<Int?>(cols) { null } }
        for (blob in blobs) {
            val ri = rowAxis.indices.minByOrNull { abs(rowAxis[it] - blob.cy) } ?: continue
            val ci = colAxis.indices.minByOrNull { abs(colAxis[it] - blob.cx) } ?: continue
            if (abs(rowAxis[ri] - blob.cy) > tol * 1.2 || abs(colAxis[ci] - blob.cx) > tol * 1.2) continue

            val padX = ((blob.maxX - blob.minX) * 0.18).roundToInt()
            val padY = ((blob.maxY - blob.minY) * 0.18).roundToInt()
            val digit = TemplateDigitRecognizer.recognizeNumberInBox(
                blob.minX + padX,
                blob.minY + padY,
                blob.maxX - padX,
                blob.maxY - padY,
                1..99,
            ) { x, y ->
                PixelBuffer.manhattanRgb(frame.argb(x, y), blob.sampleColor) >= 65
            }
            if (digit != null) {
                grid[ri][ci] = digit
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
        )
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

        var minStep = Double.POSITIVE_INFINITY
        for (i in 1 until centers.size) {
            minStep = min(minStep, centers[i] - centers[i - 1])
        }
        if (!minStep.isFinite() || minStep <= tol) return centers

        val axis = ArrayList<Double>()
        axis.add(centers[0])
        for (i in 1 until centers.size) {
            val prev = centers[i - 1]
            val curr = centers[i]
            val ratio = ((curr - prev) / minStep).roundToInt()
            if (ratio in 2..4 && abs((curr - prev) - ratio * minStep) <= tol * 0.8) {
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
                val x0 = (geo.leftPx + (c + 0.10) * cellW).roundToInt().coerceIn(0, frame.width - 1)
                val x1 = (geo.leftPx + (c + 0.90) * cellW).roundToInt().coerceIn(0, frame.width - 1)
                val y0 = (geo.topPx + (r + 0.10) * cellH).roundToInt().coerceIn(0, frame.height - 1)
                val y1 = (geo.topPx + (r + 0.90) * cellH).roundToInt().coerceIn(0, frame.height - 1)

                var bMinX = Int.MAX_VALUE
                var bMaxX = Int.MIN_VALUE
                var bMinY = Int.MAX_VALUE
                var bMaxY = Int.MIN_VALUE
                var coloredCount = 0

                for (y in y0..y1) {
                    for (x in x0..x1) {
                        if (PixelBuffer.manhattanRgb(frame.argb(x, y), cellBg) >= 45) {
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

                val bw = bMaxX - bMinX + 1
                val bh = bMaxY - bMinY + 1
                if (bw < 8 || bh < 8) continue

                // Distinguish '+' cross ANY_RECT from solid rounded rectangles by checking the 4 outer corners
                val cornerSpanX = max(2, (bw * 0.18).toInt())
                val cornerSpanY = max(2, (bh * 0.18).toInt())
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
                            if (PixelBuffer.manhattanRgb(frame.argb(cx, cy), cellBg) >= 45) {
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

                // Sample badge fill color midway between badge top and badge center, then OCR white/contrasting number
                val badgeSampleX = ((bMinX + bMaxX) / 2).coerceIn(0, frame.width - 1)
                val badgeSampleY = (bMinY + bh * 0.22).roundToInt().coerceIn(0, frame.height - 1)
                val badgeColor = frame.argb(badgeSampleX, badgeSampleY)
                val badgeLuma = frame.luma(badgeSampleX, badgeSampleY)

                val ix0 = bMinX + max(2, (bw * 0.18).toInt())
                val ix1 = bMaxX - max(2, (bw * 0.18).toInt())
                val iy0 = bMinY + max(2, (bh * 0.18).toInt())
                val iy1 = bMaxY - max(2, (bh * 0.18).toInt())

                val areaNum = TemplateDigitRecognizer.recognizeNumberInBox(
                    ix0,
                    iy0,
                    ix1,
                    iy1,
                    1..(rows * cols),
                ) { x, y ->
                    abs(frame.luma(x, y) - badgeLuma) >= 75 &&
                        PixelBuffer.manhattanRgb(frame.argb(x, y), cellBg) < 90 ||
                        frame.luma(x, y) >= 225 && badgeLuma <= 185
                }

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

        if (clues.isEmpty()) {
            throw InvalidBoardError("Nenhuma pista geométrica encontrada na imagem do Patches.")
        }
        return PatchesBoard(rows = rows, cols = cols, clues = clues)
    }
}
