package com.gridmaster.app.adapters.vision

/**
 * Lightweight, zero-dependency on-device digit recognizer (0..9 and multi-digit 1..99).
 *
 * Normalizes any foreground binary glyph mask onto a canonical 10x14 grid and matches
 * against anti-aliased sans-serif reference bitmaps combined with topological hole signatures
 * so digits like 1, 2, 3, 4, 5, 6, 7, 8, 9 classify cleanly in < 0.05 ms without ML bloat.
 */
object TemplateDigitRecognizer {

    private const val NORM_W = 10
    private const val NORM_H = 14

    // Canonical 10x14 sans-serif reference glyphs for digits 0..9
    private val TEMPLATES: Map<Int, Array<String>> = mapOf(
        0 to arrayOf(
            "..######..",
            ".########.",
            "###....###",
            "##......##",
            "##......##",
            "##......##",
            "##......##",
            "##......##",
            "##......##",
            "##......##",
            "##......##",
            "###....###",
            ".########.",
            "..######..",
        ),
        1 to arrayOf(
            ".....####.",
            "...######.",
            ".########.",
            ".....####.",
            ".....####.",
            ".....####.",
            ".....####.",
            ".....####.",
            ".....####.",
            ".....####.",
            ".....####.",
            ".....####.",
            ".#########",
            ".#########",
        ),
        2 to arrayOf(
            ".########.",
            "##########",
            "##......##",
            "........##",
            ".......###",
            "......###.",
            ".....###..",
            "....###...",
            "...###....",
            "..###.....",
            ".###......",
            "###.......",
            "##########",
            "##########",
        ),
        3 to arrayOf(
            ".########.",
            "##########",
            "##......##",
            "........##",
            ".......###",
            "...######.",
            "...######.",
            ".......###",
            "........##",
            "........##",
            "........##",
            "##......##",
            "##########",
            ".########.",
        ),
        4 to arrayOf(
            "......###.",
            ".....####.",
            "....#####.",
            "...###.##.",
            "..###..##.",
            ".###...##.",
            "###....##.",
            "###....##.",
            "##########",
            "##########",
            ".......##.",
            ".......##.",
            ".......##.",
            ".......##.",
        ),
        5 to arrayOf(
            "##########",
            "##########",
            "##........",
            "##........",
            "##........",
            "#########.",
            "##########",
            "........##",
            "........##",
            "........##",
            "........##",
            "##......##",
            "##########",
            ".########.",
        ),
        6 to arrayOf(
            "..#######.",
            ".#########",
            "###.......",
            "##........",
            "##........",
            "#########.",
            "##########",
            "###.....##",
            "##......##",
            "##......##",
            "##......##",
            "###....###",
            ".########.",
            "..######..",
        ),
        7 to arrayOf(
            "##########",
            "##########",
            ".......###",
            "......###.",
            "......###.",
            ".....###..",
            "....###...",
            "....###...",
            "...###....",
            "...###....",
            "..###.....",
            "..###.....",
            "..###.....",
            "..###.....",
        ),
        8 to arrayOf(
            "..######..",
            ".########.",
            "##......##",
            "##......##",
            "###....###",
            ".########.",
            "..######..",
            ".########.",
            "###....###",
            "##......##",
            "##......##",
            "##......##",
            ".########.",
            "..######..",
        ),
        9 to arrayOf(
            "..######..",
            ".########.",
            "###....###",
            "##......##",
            "##......##",
            "##......##",
            "###....###",
            ".#########",
            "..########",
            "........##",
            "........##",
            ".......###",
            ".########.",
            ".#######..",
        ),
    )

    // Alternate straight-stem '1' without bottom serif (Inter/Roboto: right-aligned trunk at x=5..9)
    private val ALT_ONE: Array<String> = arrayOf(
        "....######",
        "..########",
        "##########",
        ".....#####",
        ".....#####",
        ".....#####",
        ".....#####",
        ".....#####",
        ".....#####",
        ".....#####",
        ".....#####",
        ".....#####",
        ".....#####",
        ".....#####",
    )

    private val COMPILED_TEMPLATES: List<Pair<Int, BooleanArray>> = buildList {
        for ((digit, rows) in TEMPLATES) {
            add(digit to compileTemplate(rows))
        }
        add(1 to compileTemplate(ALT_ONE))
    }

    private fun compileTemplate(rows: Array<String>): BooleanArray {
        val arr = BooleanArray(NORM_W * NORM_H)
        for (y in 0 until NORM_H) {
            val line = rows[y]
            for (x in 0 until NORM_W) {
                arr[y * NORM_W + x] = line[x] == '#'
            }
        }
        return arr
    }

    /**
     * Recognizes a positive integer (1..99) inside the rectangular ROI [x0..x1] x [y0..y1]
     * given a predicate [isForeground] identifying ink pixels. Returns null if no glyph is present.
     */
    fun recognizeNumberInBox(
        x0: Int,
        y0: Int,
        x1: Int,
        y1: Int,
        allowedRange: IntRange = 1..99,
        isForeground: (x: Int, y: Int) -> Boolean,
    ): Int? {
        if (x1 <= x0 + 2 || y1 <= y0 + 4) return null

        // 1. Tight bounding box around foreground ink
        var minX = Int.MAX_VALUE
        var minY = Int.MAX_VALUE
        var maxX = Int.MIN_VALUE
        var maxY = Int.MIN_VALUE
        var inkCount = 0

        for (y in y0..y1) {
            for (x in x0..x1) {
                if (isForeground(x, y)) {
                    inkCount++
                    if (x < minX) minX = x
                    if (x > maxX) maxX = x
                    if (y < minY) minY = y
                    if (y > maxY) maxY = y
                }
            }
        }

        val roiArea = (x1 - x0 + 1) * (y1 - y0 + 1)
        if (inkCount < 8 || inkCount > roiArea * 0.78) return null

        val bw = maxX - minX + 1
        val bh = maxY - minY + 1
        if (bh < 5) return null

        // 2. Check if bounding box contains 2 side-by-side digits separated by a vertical blank column
        if (bw > bh * 0.85 && allowedRange.last >= 10) {
            val splitX = findVerticalSplitColumn(minX, maxX, minY, maxY, isForeground)
            if (splitX != -1) {
                val leftDigit = recognizeSingleGlyph(minX, minY, splitX - 1, maxY, 1..9, isForeground)
                val rightDigit = recognizeSingleGlyph(splitX + 1, minY, maxX, maxY, 0..9, isForeground)
                if (leftDigit != null && rightDigit != null) {
                    val combined = leftDigit * 10 + rightDigit
                    if (combined in allowedRange) return combined
                }
            }
        }

        val singleRange = maxOf(0, allowedRange.first)..minOf(9, allowedRange.last)
        if (singleRange.isEmpty()) return null
        val single = recognizeSingleGlyph(minX, minY, maxX, maxY, singleRange, isForeground)
        return single?.takeIf { it in allowedRange }
    }

    private fun findVerticalSplitColumn(
        minX: Int,
        maxX: Int,
        minY: Int,
        maxY: Int,
        isForeground: (Int, Int) -> Boolean,
    ): Int {
        val margin = maxOf(2, (maxX - minX + 1) / 4)
        for (x in (minX + margin)..(maxX - margin)) {
            var colInk = 0
            for (y in minY..maxY) {
                if (isForeground(x, y)) colInk++
            }
            if (colInk == 0) return x
        }
        return -1
    }

    private fun recognizeSingleGlyph(
        minX: Int,
        minY: Int,
        maxX: Int,
        maxY: Int,
        allowedDigits: IntRange,
        isForeground: (Int, Int) -> Boolean,
    ): Int? {
        var gx0 = Int.MAX_VALUE
        var gy0 = Int.MAX_VALUE
        var gx1 = Int.MIN_VALUE
        var gy1 = Int.MIN_VALUE
        var count = 0

        for (y in minY..maxY) {
            for (x in minX..maxX) {
                if (isForeground(x, y)) {
                    count++
                    if (x < gx0) gx0 = x
                    if (x > gx1) gx1 = x
                    if (y < gy0) gy0 = y
                    if (y > gy1) gy1 = y
                }
            }
        }
        if (count < 5) return null

        val gw = gx1 - gx0 + 1
        val gh = gy1 - gy0 + 1
        if (gh < 5) return null

        // Very narrow vertical stroke aspect ratio -> unambiguously '1'
        if (1 in allowedDigits && gw.toFloat() / gh.toFloat() <= 0.36f) {
            return 1
        }

        // Resample onto canonical NORM_W x NORM_H boolean grid
        val norm = BooleanArray(NORM_W * NORM_H)
        for (ny in 0 until NORM_H) {
            val sy0 = gy0 + (ny * gh) / NORM_H
            val sy1 = maxOf(sy0, gy0 + ((ny + 1) * gh) / NORM_H - 1)
            for (nx in 0 until NORM_W) {
                val sx0 = gx0 + (nx * gw) / NORM_W
                val sx1 = maxOf(sx0, gx0 + ((nx + 1) * gw) / NORM_W - 1)
                var hits = 0
                var total = 0
                for (sy in sy0..sy1) {
                    for (sx in sx0..sx1) {
                        total++
                        if (isForeground(sx, sy)) hits++
                    }
                }
                norm[ny * NORM_W + nx] = hits * 2 >= total
            }
        }

        val holes = countEnclosedBackgroundHoles(norm)

        var bestDigit: Int? = null
        var bestScore = Double.NEGATIVE_INFINITY

        for ((digit, tmpl) in COMPILED_TEMPLATES) {
            if (digit !in allowedDigits) continue

            var intersection = 0
            var union = 0
            for (i in norm.indices) {
                val a = norm[i]
                val b = tmpl[i]
                if (a && b) intersection++
                if (a || b) union++
            }
            val iou = if (union > 0) intersection.toDouble() / union.toDouble() else 0.0

            // Topological hole bonus prevents confusing 8 (2 holes) with 3 (0 holes) or 6/9/0 (1 hole) with 5
            val expectedHoles = when (digit) {
                8 -> 2
                0, 6, 9 -> 1
                4 -> holes.coerceIn(0, 1) // open-top vs closed-top '4'
                else -> 0
            }
            val holeAdjustment = if (holes == expectedHoles) 0.14 else -0.10

            // Sans-serif '1' structural check: strong right trunk + empty mid/diagonal-left (ny = 4..11, nx = 0..3)
            var extraBonus = 0.0
            if (digit == 1 || digit == 3) {
                var midLeftBodyInk = 0
                for (ny in 4..11) {
                    for (nx in 0..3) {
                        if (norm[ny * NORM_W + nx]) midLeftBodyInk++
                    }
                }
                var veryBottomLeftInk = 0
                for (ny in 12 until NORM_H) {
                    for (nx in 0..2) {
                        if (norm[ny * NORM_W + nx]) veryBottomLeftInk++
                    }
                }
                var centerMiddleBarInk = 0
                for (ny in 5..8) {
                    for (nx in 2..5) {
                        if (norm[ny * NORM_W + nx]) centerMiddleBarInk++
                    }
                }
                val hasContinuousRightTrunk = (1..12).count { ny ->
                    (5 until NORM_W).any { nx -> norm[ny * NORM_W + nx] }
                } >= 10
                val looksLikeOne = hasContinuousRightTrunk && midLeftBodyInk == 0 && (veryBottomLeftInk == 0 || centerMiddleBarInk <= 1)
                if (looksLikeOne && digit == 1) extraBonus = 0.16
                if (looksLikeOne && digit == 3 && veryBottomLeftInk <= 1) extraBonus = -0.16
            }

            val score = iou + holeAdjustment + extraBonus

            if (score > bestScore) {
                bestScore = score
                bestDigit = digit
            }
        }

        return if (bestScore >= 0.32) bestDigit else null
    }

    /**
     * Counts enclosed interior background holes in the 10x14 normalized glyph
     * by flood-filling exterior background from a 1-pixel padded border.
     */
    private fun countEnclosedBackgroundHoles(norm: BooleanArray): Int {
        val pw = NORM_W + 2
        val ph = NORM_H + 2
        val fg = BooleanArray(pw * ph)
        for (y in 0 until NORM_H) {
            for (x in 0 until NORM_W) {
                fg[(y + 1) * pw + (x + 1)] = norm[y * NORM_W + x]
            }
        }

        val visited = BooleanArray(pw * ph)
        val queue = IntArray(pw * ph)

        fun flood(startIdx: Int) {
            var head = 0
            var tail = 0
            visited[startIdx] = true
            queue[tail++] = startIdx
            while (head < tail) {
                val u = queue[head++]
                val ux = u % pw
                val uy = u / pw
                if (ux > 0) {
                    val v = u - 1
                    if (!fg[v] && !visited[v]) { visited[v] = true; queue[tail++] = v }
                }
                if (ux + 1 < pw) {
                    val v = u + 1
                    if (!fg[v] && !visited[v]) { visited[v] = true; queue[tail++] = v }
                }
                if (uy > 0) {
                    val v = u - pw
                    if (!fg[v] && !visited[v]) { visited[v] = true; queue[tail++] = v }
                }
                if (uy + 1 < ph) {
                    val v = u + pw
                    if (!fg[v] && !visited[v]) { visited[v] = true; queue[tail++] = v }
                }
            }
        }

        // Flood exterior background from (0, 0)
        flood(0)

        // Count remaining unvisited background components of size >= 2 pixels
        var holeCount = 0
        for (idx in 0 until pw * ph) {
            if (!fg[idx] && !visited[idx]) {
                var head = 0
                var tail = 0
                visited[idx] = true
                queue[tail++] = idx
                while (head < tail) {
                    val u = queue[head++]
                    val ux = u % pw
                    val uy = u / pw
                    val nbs = intArrayOf(
                        if (ux > 0) u - 1 else -1,
                        if (ux + 1 < pw) u + 1 else -1,
                        if (uy > 0) u - pw else -1,
                        if (uy + 1 < ph) u + pw else -1,
                    )
                    for (v in nbs) {
                        if (v >= 0 && !fg[v] && !visited[v]) {
                            visited[v] = true
                            queue[tail++] = v
                        }
                    }
                }
                if (tail >= 2) holeCount++
            }
        }
        return holeCount
    }
}
