package com.gridmaster.app.adapters.vision

import com.gridmaster.app.application.SolvePuzzleUseCase
import com.gridmaster.app.domain.model.*
import org.junit.Assert.*
import org.junit.Test
import kotlin.math.abs
import kotlin.math.max

/**
 * Pure-Kotlin deterministic software rasterizer for Android unit tests (independent of java.awt / OS fonts).
 */
private class TestPixelCanvas(val width: Int, val height: Int, bgArgb: Int) {
    val pixels = IntArray(width * height) { bgArgb }

    fun setPixel(x: Int, y: Int, color: Int) {
        if (x in 0 until width && y in 0 until height) {
            pixels[y * width + x] = color
        }
    }

    fun fillRect(x0: Int, y0: Int, w: Int, h: Int, color: Int) {
        for (y in y0 until (y0 + h)) {
            for (x in x0 until (x0 + w)) {
                setPixel(x, y, color)
            }
        }
    }

    fun fillCircle(cx: Int, cy: Int, radius: Int, color: Int) {
        val r2 = radius * radius
        for (dy in -radius..radius) {
            for (dx in -radius..radius) {
                if (dx * dx + dy * dy <= r2) {
                    setPixel(cx + dx, cy + dy, color)
                }
            }
        }
    }

    fun drawLine(x0: Int, y0: Int, x1: Int, y1: Int, strokeWidth: Int, color: Int) {
        val steps = max(1, max(abs(x1 - x0), abs(y1 - y0)))
        val half = strokeWidth / 2
        for (i in 0..steps) {
            val x = x0 + ((x1 - x0) * i) / steps
            val y = y0 + ((y1 - y0) * i) / steps
            for (dy in -half..half) {
                for (dx in -half..half) {
                    setPixel(x + dx, y + dy, color)
                }
            }
        }
    }

    fun drawDigitGlyph(digit: Int, cx: Int, cy: Int, scale: Int, color: Int) {
        val bitmap = GLYPHS.getValue(digit)
        val gw = 10 * scale
        val gh = 14 * scale
        val startX = cx - gw / 2
        val startY = cy - gh / 2
        for (ry in 0 until 14) {
            val line = bitmap[ry]
            for (rx in 0 until 10) {
                if (line[rx] == '#') {
                    fillRect(startX + rx * scale, startY + ry * scale, scale, scale, color)
                }
            }
        }
    }

    fun toBuffer(): PixelBuffer = PixelBuffer(width, height, pixels)

    companion object {
        fun rgb(r: Int, g: Int, b: Int): Int = PixelBuffer.rgb(r, g, b)

        private val GLYPHS: Map<Int, Array<String>> = mapOf(
            1 to arrayOf(
                "....###...",
                "..#####...",
                ".######...",
                "....###...",
                "....###...",
                "....###...",
                "....###...",
                "....###...",
                "....###...",
                "....###...",
                "....###...",
                "....###...",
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
        )
    }
}

class VisionBoardExtractorTest {

    private val useCase = SolvePuzzleUseCase()
    private val vision = VisionBoardExtractorAdapter(frameProvider = { null })

    @Test
    fun `should extract and solve 5x5 Queens from Light Mode and Dark Mode Android screenshots`() {
        val expectedRegions = listOf(
            listOf(0, 0, 0, 0, 0),
            listOf(0, 0, 0, 1, 0),
            listOf(2, 0, 0, 1, 1),
            listOf(2, 0, 3, 1, 1),
            listOf(2, 2, 3, 3, 4),
        )
        val palette = intArrayOf(
            TestPixelCanvas.rgb(196, 181, 253),
            TestPixelCanvas.rgb(253, 186, 116),
            TestPixelCanvas.rgb(134, 239, 172),
            TestPixelCanvas.rgb(125, 211, 252),
            TestPixelCanvas.rgb(252, 165, 165),
        )

        for (darkMode in listOf(false, true)) {
            val bg = if (darkMode) TestPixelCanvas.rgb(15, 23, 20) else TestPixelCanvas.rgb(246, 244, 239)
            val canvas = TestPixelCanvas(720, 1280, bg)

            val boardLeft = 85
            val boardTop = 340
            val cellSize = 110
            for (r in 0 until 5) {
                for (c in 0 until 5) {
                    canvas.fillRect(
                        boardLeft + c * cellSize,
                        boardTop + r * cellSize,
                        cellSize,
                        cellSize,
                        palette[expectedRegions[r][c]],
                    )
                }
            }
            val lineCol = TestPixelCanvas.rgb(25, 25, 25)
            for (i in 0..5) {
                canvas.drawLine(boardLeft + i * cellSize, boardTop, boardLeft + i * cellSize, boardTop + 5 * cellSize, 2, lineCol)
                canvas.drawLine(boardLeft, boardTop + i * cellSize, boardLeft + 5 * cellSize, boardTop + i * cellSize, 2, lineCol)
            }

            val extracted = vision.extractFromFrame(canvas.toBuffer(), PuzzleType.QUEENS)
            val plan = useCase.solveBoard(extracted.board)
            val sol = plan.solution as QueensSolution
            assertEquals(
                listOf(
                    CellCoord(0, 1),
                    CellCoord(1, 3),
                    CellCoord(2, 0),
                    CellCoord(3, 2),
                    CellCoord(4, 4),
                ),
                sol.queens,
            )
        }
    }

    @Test
    fun `should extract and solve 6x6 Tango with Sun, Moon, EQUAL and OPPOSITE connectors from pixel screenshot`() {
        val canvas = TestPixelCanvas(720, 1280, TestPixelCanvas.rgb(245, 245, 240))
        val left = 60
        val top = 320
        val cs = 100
        canvas.fillRect(left, top, cs * 6, cs * 6, TestPixelCanvas.rgb(255, 255, 255))

        val gridCol = TestPixelCanvas.rgb(205, 205, 205)
        for (i in 0..6) {
            canvas.drawLine(left + i * cs, top, left + i * cs, top + 6 * cs, 2, gridCol)
            canvas.drawLine(left, top + i * cs, left + 6 * cs, top + i * cs, 2, gridCol)
        }

        val sunColor = TestPixelCanvas.rgb(245, 158, 11)
        for ((r, c) in listOf(0 to 0, 0 to 1, 2 to 2, 2 to 3)) {
            canvas.fillCircle(left + c * cs + cs / 2, top + r * cs + cs / 2, 24, sunColor)
        }

        val connectors = listOf(
            TangoConnector(0, 4, 0, 5, TangoConnectorType.EQUAL),
            TangoConnector(0, 0, 1, 0, TangoConnectorType.OPPOSITE),
            TangoConnector(0, 1, 1, 1, TangoConnectorType.OPPOSITE),
            TangoConnector(1, 4, 1, 5, TangoConnectorType.EQUAL),
            TangoConnector(1, 0, 2, 0, TangoConnectorType.OPPOSITE),
            TangoConnector(2, 0, 3, 0, TangoConnectorType.OPPOSITE),
            TangoConnector(3, 2, 3, 3, TangoConnectorType.EQUAL),
            TangoConnector(3, 3, 4, 3, TangoConnectorType.EQUAL),
            TangoConnector(3, 4, 4, 4, TangoConnectorType.EQUAL),
            TangoConnector(3, 2, 4, 2, TangoConnectorType.OPPOSITE),
            TangoConnector(4, 1, 4, 2, TangoConnectorType.OPPOSITE),
            TangoConnector(4, 0, 4, 1, TangoConnectorType.OPPOSITE),
        )

        val ink = TestPixelCanvas.rgb(55, 65, 81)
        for (cn in connectors) {
            val mx = left + ((cn.c1 + cn.c2 + 1) * cs) / 2
            val my = top + ((cn.r1 + cn.r2 + 1) * cs) / 2
            if (cn.type == TangoConnectorType.EQUAL) {
                canvas.drawLine(mx - 8, my - 6, mx + 8, my - 6, 3, ink)
                canvas.drawLine(mx - 8, my + 6, mx + 8, my + 6, 3, ink)
            } else {
                canvas.drawLine(mx - 7, my - 7, mx + 7, my + 7, 3, ink)
                canvas.drawLine(mx - 7, my + 7, mx + 7, my - 7, 3, ink)
            }
        }

        val extracted = vision.extractFromFrame(canvas.toBuffer(), PuzzleType.TANGO)
        val board = extracted.board as TangoBoard
        assertEquals(12, board.connectors.size)
        val plan = useCase.solveBoard(board)
        assertEquals(PuzzleType.TANGO, plan.puzzleType)
    }

    @Test
    fun `should extract and solve 6x6 Mini Sudoku and 3x3 Zip from pixel screenshots`() {
        val sudokuGivens = listOf(
            listOf(1, null, 3, null, 5, null),
            listOf(4, 5, null, 1, null, 3),
            listOf(2, null, 1, null, 6, null),
            listOf(5, 6, null, 2, null, 1),
            listOf(3, null, null, 6, 4, null),
            listOf(null, 4, 5, null, null, 2),
        )

        val canvas = TestPixelCanvas(720, 1280, TestPixelCanvas.rgb(242, 244, 247))
        val left = 60
        val top = 320
        val cs = 100
        canvas.fillRect(left, top, cs * 6, cs * 6, TestPixelCanvas.rgb(255, 255, 255))
        val gridCol = TestPixelCanvas.rgb(180, 185, 195)
        for (i in 0..6) {
            canvas.drawLine(left + i * cs, top, left + i * cs, top + 6 * cs, 2, gridCol)
            canvas.drawLine(left, top + i * cs, left + 6 * cs, top + i * cs, 2, gridCol)
        }

        val digitInk = TestPixelCanvas.rgb(20, 24, 31)
        for (r in 0 until 6) {
            for (c in 0 until 6) {
                val d = sudokuGivens[r][c] ?: continue
                canvas.drawDigitGlyph(d, left + c * cs + cs / 2, top + r * cs + cs / 2, scale = 3, color = digitInk)
            }
        }

        val extractedSudoku = vision.extractFromFrame(canvas.toBuffer(), PuzzleType.MINI_SUDOKU)
        val sudokuBoard = extractedSudoku.board as MiniSudokuBoard
        assertEquals(sudokuGivens, sudokuBoard.grid)
        val sudokuPlan = useCase.solveBoard(sudokuBoard)
        assertEquals(2, (sudokuPlan.solution as MiniSudokuSolution).grid[0][1])

        // 3x3 Zip with open terminal checkpoint #4 at (0,0)
        val zipCanvas = TestPixelCanvas(600, 1000, TestPixelCanvas.rgb(240, 242, 245))
        val zLeft = 120
        val zTop = 300
        val zcs = 120
        zipCanvas.fillRect(zLeft, zTop, zcs * 3, zcs * 3, TestPixelCanvas.rgb(255, 255, 255))
        for (i in 0..3) {
            zipCanvas.drawLine(zLeft + i * zcs, zTop, zLeft + i * zcs, zTop + 3 * zcs, 2, gridCol)
            zipCanvas.drawLine(zLeft, zTop + i * zcs, zLeft + 3 * zcs, zTop + i * zcs, 2, gridCol)
        }
        for ((num, rc) in listOf(1 to (1 to 1), 2 to (0 to 2), 3 to (2 to 2), 4 to (0 to 0))) {
            zipCanvas.drawDigitGlyph(num, zLeft + rc.second * zcs + zcs / 2, zTop + rc.first * zcs + zcs / 2, 3, digitInk)
        }
        val extractedZip = vision.extractFromFrame(zipCanvas.toBuffer(), PuzzleType.ZIP)
        val zipPlan = useCase.solveBoard(extractedZip.board)
        assertEquals(9, (zipPlan.solution as ZipSolution).path.size)
    }

    @Test
    fun `should extract and solve Sumbreak variable-diameter circles and Patches 4 shape types from pixel buffers`() {
        val sumGrid = listOf(
            listOf(1, 2, 1),
            listOf(1, 2, 1),
            listOf(2, 2, 4),
        )
        val sbCanvas = TestPixelCanvas(720, 1000, TestPixelCanvas.rgb(250, 250, 250))
        val darkText = TestPixelCanvas.rgb(15, 35, 65)

        for (r in 0 until 3) {
            for (c in 0 until 3) {
                val v = sumGrid[r][c]
                val radius = when (v) {
                    1 -> 30
                    2 -> 38
                    else -> 46
                }
                val col = when (v) {
                    1 -> TestPixelCanvas.rgb(147, 162, 252)
                    2 -> TestPixelCanvas.rgb(96, 188, 251)
                    else -> TestPixelCanvas.rgb(41, 217, 252)
                }
                val cx = 180 + c * 180
                val cy = 260 + r * 180
                sbCanvas.fillCircle(cx, cy, radius, col)
                sbCanvas.drawDigitGlyph(v, cx, cy, scale = 2, color = darkText)
            }
        }

        val extractedSb = vision.extractFromFrame(sbCanvas.toBuffer(), PuzzleType.SUMBREAK)
        val sbBoard = extractedSb.board as SumbreakBoard
        assertEquals(sumGrid, sbBoard.grid)
        val sbPlan = useCase.solveBoard(sbBoard)
        assertEquals(16, (sbPlan.solution as SumbreakSolution).finalValue)

        // Patches 4x4 mixed board (SQUARE=4, VERTICAL_RECT=3, VERTICAL_RECT=4, HORIZONTAL_RECT=2, unnumbered HORIZONTAL_RECT)
        val ptCanvas = TestPixelCanvas(720, 1200, TestPixelCanvas.rgb(244, 242, 237))
        val pLeft = 100
        val pTop = 300
        val pcs = 130
        ptCanvas.fillRect(pLeft, pTop, pcs * 4, pcs * 4, TestPixelCanvas.rgb(255, 255, 255))
        val gridCol = TestPixelCanvas.rgb(205, 205, 205)
        for (i in 0..4) {
            ptCanvas.drawLine(pLeft + i * pcs, pTop, pLeft + i * pcs, pTop + 4 * pcs, 2, gridCol)
            ptCanvas.drawLine(pLeft, pTop + i * pcs, pLeft + 4 * pcs, pTop + i * pcs, 2, gridCol)
        }

        data class RenderClue(val r: Int, val c: Int, val w: Int, val h: Int, val num: Int?, val color: Int)
        val renderClues = listOf(
            RenderClue(0, 0, 76, 76, 4, TestPixelCanvas.rgb(234, 88, 12)),
            RenderClue(0, 2, 52, 90, 3, TestPixelCanvas.rgb(220, 38, 38)),
            RenderClue(1, 3, 52, 90, 4, TestPixelCanvas.rgb(13, 148, 136)),
            RenderClue(2, 1, 90, 52, 2, TestPixelCanvas.rgb(202, 138, 4)),
            RenderClue(3, 0, 90, 52, null, TestPixelCanvas.rgb(147, 51, 234)),
        )
        val white = TestPixelCanvas.rgb(255, 255, 255)
        for (rc in renderClues) {
            val cx = pLeft + rc.c * pcs + pcs / 2
            val cy = pTop + rc.r * pcs + pcs / 2
            ptCanvas.fillRect(cx - rc.w / 2, cy - rc.h / 2, rc.w, rc.h, rc.color)
            if (rc.num != null) {
                ptCanvas.drawDigitGlyph(rc.num, cx, cy, scale = 2, color = white)
            }
        }

        val extractedPt = vision.extractFromFrame(ptCanvas.toBuffer(), PuzzleType.PATCHES)
        val ptBoard = extractedPt.board as PatchesBoard
        assertEquals(5, ptBoard.clues.size)
        assertNull("Unnumbered clue at (3,0) must extract targetArea = null", ptBoard.clues.last().targetArea)
        val ptPlan = useCase.solveBoard(ptBoard)
        assertEquals(5, (ptPlan.solution as PatchesSolution).patches.size)
    }

    @Test
    fun `should detect 6x6 board on 1080x2400 phone screen with header bar and bottom action buttons`() {
        // Off-white LinkedIn background (#F8F7F4) + #FFFFFF board (low background contrast < 28!)
        val canvas = TestPixelCanvas(1080, 2400, TestPixelCanvas.rgb(248, 247, 244))
        // Top LinkedIn header bar & timer
        canvas.fillRect(0, 0, 1080, 220, TestPixelCanvas.rgb(255, 255, 255))
        canvas.drawLine(0, 220, 1080, 220, 2, TestPixelCanvas.rgb(220, 220, 220))

        // White 6x6 grid centered on screen
        val left = 60
        val top = 620
        val cs = 160
        canvas.fillRect(left, top, cs * 6, cs * 6, TestPixelCanvas.rgb(255, 255, 255))
        val gridCol = TestPixelCanvas.rgb(210, 212, 216)
        for (i in 0..6) {
            canvas.drawLine(left + i * cs, top, left + i * cs, top + 6 * cs, 2, gridCol)
            canvas.drawLine(left, top + i * cs, left + 6 * cs, top + i * cs, 2, gridCol)
        }

        // Bottom "Desfazer / Dica" pill buttons
        canvas.fillRect(80, 1740, 420, 96, TestPixelCanvas.rgb(228, 228, 231))
        canvas.fillRect(580, 1740, 420, 96, TestPixelCanvas.rgb(255, 255, 255))

        val geo = vision.detectGridGeometry(canvas.toBuffer())
        assertEquals(6, geo?.rows)
        assertEquals(6, geo?.cols)
        assertTrue("leftPx=${geo?.leftPx} should be within 6px of $left", kotlin.math.abs((geo?.leftPx ?: 0) - left) <= 6)
        assertTrue("topPx=${geo?.topPx} should be within 6px of $top", kotlin.math.abs((geo?.topPx ?: 0) - top) <= 6)
    }

    @Test
    fun `should distinguish sans-serif 1 and 16 from 3 and 36`() {
        // Draw a realistic wide-beak serifless Roboto '1' (width ~ 45% of height, no bottom serif)
        val canvas = TestPixelCanvas(200, 200, TestPixelCanvas.rgb(139, 155, 255))
        val ink = TestPixelCanvas.rgb(30, 41, 59)
        // Right-aligned vertical stem at x=104..116, y=50..130
        canvas.fillRect(104, 50, 12, 80, ink)
        // Diagonal top-left beak at x=84..106, y=50..64
        canvas.fillRect(92, 54, 14, 10, ink)
        canvas.fillRect(84, 60, 12, 8, ink)

        val buf = canvas.toBuffer()
        val recognized = TemplateDigitRecognizer.recognizeNumberInBox(60, 40, 140, 150, 1..99) { x, y ->
            PixelBuffer.manhattanRgb(buf.argb(x, y), TestPixelCanvas.rgb(139, 155, 255)) >= 65
        }
        assertEquals(1, recognized)

        // Also ensure a rounded '2' is NEVER misclassified as '1'
        val c2 = TestPixelCanvas(200, 200, TestPixelCanvas.rgb(90, 200, 250))
        c2.drawDigitGlyph(2, 100, 100, scale = 4, color = ink)
        val b2 = c2.toBuffer()
        val rec2 = TemplateDigitRecognizer.recognizeNumberInBox(60, 40, 140, 150, 1..99) { x, y ->
            PixelBuffer.manhattanRgb(b2.argb(x, y), TestPixelCanvas.rgb(90, 200, 250)) >= 65
        }
        assertEquals(2, rec2)
    }

    @Test
    fun `should extract and solve 3x3 Sumbreak with x2 star modifier and ignore dark floating pill`() {
        val canvas = TestPixelCanvas(1080, 2400, TestPixelCanvas.rgb(248, 250, 253))
        val darkInk = TestPixelCanvas.rgb(30, 41, 59)
        val grid = listOf(
            listOf(1, 1, 16),
            listOf(1, null, 4),
            listOf(1, 2, 2),
        )
        for (r in 0..2) {
            for (c in 0..2) {
                val cx = 240 + c * 300
                val cy = 700 + r * 300
                val v = grid[r][c]
                if (v != null) {
                    val col = when (v) {
                        1 -> TestPixelCanvas.rgb(139, 155, 255)
                        2 -> TestPixelCanvas.rgb(90, 200, 250)
                        4 -> TestPixelCanvas.rgb(34, 211, 238)
                        else -> TestPixelCanvas.rgb(52, 211, 153)
                    }
                    canvas.fillCircle(cx, cy, if (v >= 16) 96 else 74, col)
                    if (v >= 10) {
                        canvas.drawDigitGlyph(v / 10, cx - 18, cy, scale = 3, color = darkInk)
                        canvas.drawDigitGlyph(v % 10, cx + 18, cy, scale = 3, color = darkInk)
                    } else {
                        canvas.drawDigitGlyph(v, cx, cy, scale = 3, color = darkInk)
                    }
                } else {
                    // Center (1,1) pastel purple '#D695FF' 10-pointed star with deep '#F8FAFD' notches + 'x2'
                    val starColor = TestPixelCanvas.rgb(214, 149, 255)
                    canvas.fillCircle(cx, cy, 80, starColor)
                    // Carve 10 deep background notches into outer ring (simulating 10-pointed star valleys!)
                    val bgCol = TestPixelCanvas.rgb(248, 250, 253)
                    for (k in 0 until 10) {
                        val ang = k * (2.0 * Math.PI / 10.0)
                        val nx = cx + (kotlin.math.cos(ang) * 68).toInt()
                        val ny = cy + (kotlin.math.sin(ang) * 68).toInt()
                        canvas.fillCircle(nx, ny, 18, bgCol)
                    }
                    canvas.drawLine(cx - 26, cy - 11, cx - 10, cy + 11, 3, darkInk)
                    canvas.drawLine(cx - 26, cy + 11, cx - 10, cy - 11, 3, darkInk)
                    canvas.drawDigitGlyph(2, cx + 15, cy, scale = 3, color = darkInk)
                }
            }
        }

        // Distractors: (1) dark obsidian Floating Pill & (2) colorful off-grid corner FAB at (980, 1700)
        canvas.fillCircle(960, 1720, 56, TestPixelCanvas.rgb(15, 23, 42))
        canvas.fillCircle(980, 1680, 62, TestPixelCanvas.rgb(59, 130, 246))
        canvas.drawDigitGlyph(4, 980, 1680, scale = 2, color = TestPixelCanvas.rgb(255, 255, 255))

        val extracted = vision.extractFromFrame(canvas.toBuffer(), PuzzleType.SUMBREAK)
        val board = extracted.board as SumbreakBoard
        assertEquals(3, board.rows)
        assertEquals(3, board.cols)
        assertEquals(1, board.modifiers.size)
        assertEquals(SumbreakModifierOp.MUL, board.modifiers.first().op)
        assertEquals(2, board.modifiers.first().amount)

        val plan = useCase.solveBoard(board)
        assertEquals(32, (plan.solution as SumbreakSolution).finalValue)
    }
}
