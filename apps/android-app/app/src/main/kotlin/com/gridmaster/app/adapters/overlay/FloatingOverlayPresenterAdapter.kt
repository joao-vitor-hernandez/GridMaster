package com.gridmaster.app.adapters.overlay

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.DashPathEffect
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.RectF
import android.os.Build
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import com.gridmaster.app.application.ExtractedScreenBoard
import com.gridmaster.app.application.ScreenGridGeometry
import com.gridmaster.app.application.SolutionPresenterPort
import com.gridmaster.app.domain.model.CellCoord
import com.gridmaster.app.domain.model.PuzzleType
import com.gridmaster.app.domain.model.SolutionPlan
import com.gridmaster.app.domain.model.SolutionStep
import com.gridmaster.app.domain.model.TangoSymbol
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin

/**
 * Draws a 50% translucent, 100% touch-pass-through vector guide aligned 1:1
 * with the detected [ScreenGridGeometry] on top of the active puzzle screen.
 */
class FloatingOverlayPresenterAdapter(
    private val context: Context,
    private val windowManager: WindowManager,
) : SolutionPresenterPort {

    private var overlayView: SolutionGuideCanvasView? = null
    private var activeExtracted: ExtractedScreenBoard? = null
    private var activePlan: SolutionPlan? = null
    private var sumbreakStepIndex: Int = 0

    override suspend fun presentGuide(extracted: ExtractedScreenBoard, plan: SolutionPlan) {
        withContext(Dispatchers.Main.immediate) {
            activeExtracted = extracted
            activePlan = plan
            sumbreakStepIndex = 0
            ensureAttached().render(extracted, plan, sumbreakStepIndex)
        }
    }

    /**
     * Advances the step-by-step arrow in Sumbreak visual guide mode.
     * Returns true if there are remaining steps, false if the end was reached.
     */
    suspend fun advanceSumbreakStep(): Boolean = withContext(Dispatchers.Main.immediate) {
        val extracted = activeExtracted ?: return@withContext false
        val plan = activePlan ?: return@withContext false
        if (plan.puzzleType != PuzzleType.SUMBREAK || plan.steps.isEmpty()) return@withContext false

        if (sumbreakStepIndex + 1 < plan.steps.size) {
            sumbreakStepIndex++
            ensureAttached().render(extracted, plan, sumbreakStepIndex)
            true
        } else {
            clearGuide()
            false
        }
    }

    override suspend fun clearGuide() {
        withContext(Dispatchers.Main.immediate) {
            activeExtracted = null
            activePlan = null
            sumbreakStepIndex = 0
            overlayView?.let { view ->
                runCatching { windowManager.removeView(view) }
            }
            overlayView = null
        }
    }

    private fun ensureAttached(): SolutionGuideCanvasView {
        overlayView?.let { return it }
        val view = SolutionGuideCanvasView(context)
        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT,
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }
        windowManager.addView(view, params)
        overlayView = view
        return view
    }
}

private class SolutionGuideCanvasView(context: Context) : View(context) {

    private var extracted: ExtractedScreenBoard? = null
    private var plan: SolutionPlan? = null
    private var sumbreakIndex: Int = 0

    // 50% translucency (alpha ~ 128) so underlying board cells remain clearly legible
    private val queenFillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(132, 37, 99, 235)
        style = Paint.Style.FILL
    }
    private val queenStrokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(200, 255, 255, 255)
        style = Paint.Style.STROKE
        strokeWidth = 4f
    }
    private val sunPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(145, 245, 158, 11)
        style = Paint.Style.FILL
    }
    private val sunRayPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(165, 245, 158, 11)
        style = Paint.Style.STROKE
        strokeWidth = 4f
        strokeCap = Paint.Cap.ROUND
    }
    private val moonPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(145, 79, 70, 229)
        style = Paint.Style.FILL
    }
    private val zipStrokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(140, 16, 185, 129)
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }
    private val zipNodePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(180, 5, 150, 105)
        style = Paint.Style.FILL
    }
    private val sudokuHaloPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(105, 15, 23, 42)
        style = Paint.Style.FILL
    }
    private val sudokuTextPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(165, 255, 255, 255)
        textAlign = Paint.Align.CENTER
        isFakeBoldText = true
    }
    private val sumbreakArrowPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(165, 14, 165, 233)
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
    }
    private val sumbreakBadgePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(185, 15, 23, 42)
        style = Paint.Style.FILL
    }
    private val sumbreakLabelPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(235, 255, 255, 255)
        textAlign = Paint.Align.CENTER
        isFakeBoldText = true
    }
    private val patchPalette = intArrayOf(
        Color.argb(95, 239, 68, 68),
        Color.argb(95, 59, 130, 246),
        Color.argb(95, 16, 185, 129),
        Color.argb(95, 245, 158, 11),
        Color.argb(95, 168, 85, 247),
        Color.argb(95, 236, 72, 153),
    )
    private val patchBorderPalette = intArrayOf(
        Color.argb(175, 220, 38, 38),
        Color.argb(175, 37, 99, 235),
        Color.argb(175, 5, 150, 105),
        Color.argb(175, 217, 119, 6),
        Color.argb(175, 147, 51, 234),
        Color.argb(175, 219, 39, 119),
    )
    private val patchFillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
    }
    private val patchBorderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = 5f
        pathEffect = DashPathEffect(floatArrayOf(14f, 8f), 0f)
    }

    fun render(extracted: ExtractedScreenBoard, plan: SolutionPlan, sumbreakIdx: Int) {
        this.extracted = extracted
        this.plan = plan
        this.sumbreakIndex = sumbreakIdx
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val ext = extracted ?: return
        val currentPlan = plan ?: return
        val geo = ext.geometry
        val cellW = geo.widthPx.toFloat() / geo.cols
        val cellH = geo.heightPx.toFloat() / geo.rows
        val minCell = min(cellW, cellH)

        when (currentPlan.puzzleType) {
            PuzzleType.QUEENS -> drawQueens(canvas, geo, currentPlan.steps, minCell)
            PuzzleType.TANGO -> drawTango(canvas, geo, currentPlan.steps, minCell)
            PuzzleType.ZIP -> drawZip(canvas, geo, currentPlan.steps, minCell)
            PuzzleType.MINI_SUDOKU -> drawMiniSudoku(canvas, geo, currentPlan.steps, minCell)
            PuzzleType.SUMBREAK -> drawSumbreakStep(canvas, geo, currentPlan.steps, minCell)
            PuzzleType.PATCHES -> drawPatches(canvas, geo, currentPlan.steps, cellW, cellH)
        }
    }

    private fun drawQueens(
        canvas: Canvas,
        geo: ScreenGridGeometry,
        steps: List<SolutionStep>,
        minCell: Float,
    ) {
        val radius = minCell * 0.28f
        for (step in steps) {
            if (step !is SolutionStep.PlaceQueen) continue
            val (cx, cy) = geo.cellCenterPx(step.target)
            canvas.drawCircle(cx, cy, radius, queenFillPaint)
            canvas.drawCircle(cx, cy, radius, queenStrokePaint)

            // Minimal crown silhouette inside badge
            val crownW = radius * 0.85f
            val crownH = radius * 0.55f
            val path = Path().apply {
                moveTo(cx - crownW * 0.6f, cy + crownH * 0.45f)
                lineTo(cx - crownW * 0.7f, cy - crownH * 0.35f)
                lineTo(cx - crownW * 0.25f, cy + crownH * 0.05f)
                lineTo(cx, cy - crownH * 0.55f)
                lineTo(cx + crownW * 0.25f, cy + crownH * 0.05f)
                lineTo(cx + crownW * 0.7f, cy - crownH * 0.35f)
                lineTo(cx + crownW * 0.6f, cy + crownH * 0.45f)
                close()
            }
            canvas.drawPath(path, queenStrokePaint)
        }
    }

    private fun drawTango(
        canvas: Canvas,
        geo: ScreenGridGeometry,
        steps: List<SolutionStep>,
        minCell: Float,
    ) {
        val radius = minCell * 0.22f
        for (step in steps) {
            if (step !is SolutionStep.PlaceTangoSymbol) continue
            val (cx, cy) = geo.cellCenterPx(step.target)
            if (step.symbol == TangoSymbol.SUN) {
                canvas.drawCircle(cx, cy, radius * 0.72f, sunPaint)
                for (i in 0 until 8) {
                    val angle = i * (Math.PI / 4.0)
                    val r0 = radius * 0.92f
                    val r1 = radius * 1.25f
                    canvas.drawLine(
                        cx + (cos(angle) * r0).toFloat(),
                        cy + (sin(angle) * r0).toFloat(),
                        cx + (cos(angle) * r1).toFloat(),
                        cy + (sin(angle) * r1).toFloat(),
                        sunRayPaint,
                    )
                }
            } else {
                // Crescent moon via saved layer or arc path
                val moonPath = Path().apply {
                    addCircle(cx, cy, radius, Path.Direction.CW)
                }
                val cutout = Path().apply {
                    addCircle(cx + radius * 0.45f, cy - radius * 0.25f, radius * 0.85f, Path.Direction.CW)
                }
                moonPath.op(cutout, Path.Op.DIFFERENCE)
                canvas.drawPath(moonPath, moonPaint)
            }
        }
    }

    private fun drawZip(
        canvas: Canvas,
        geo: ScreenGridGeometry,
        steps: List<SolutionStep>,
        minCell: Float,
    ) {
        val swipe = steps.filterIsInstance<SolutionStep.SwipeZipPath>().firstOrNull() ?: return
        if (swipe.path.size < 2) return

        zipStrokePaint.strokeWidth = minCell * 0.22f
        val path = Path()
        val (sx, sy) = geo.cellCenterPx(swipe.path.first())
        path.moveTo(sx, sy)
        for (i in 1 until swipe.path.size) {
            val (px, py) = geo.cellCenterPx(swipe.path[i])
            path.lineTo(px, py)
        }
        canvas.drawPath(path, zipStrokePaint)

        val (ex, ey) = geo.cellCenterPx(swipe.path.last())
        canvas.drawCircle(sx, sy, minCell * 0.16f, zipNodePaint)
        canvas.drawCircle(ex, ey, minCell * 0.16f, zipNodePaint)
    }

    private fun drawMiniSudoku(
        canvas: Canvas,
        geo: ScreenGridGeometry,
        steps: List<SolutionStep>,
        minCell: Float,
    ) {
        sudokuTextPaint.textSize = minCell * 0.48f
        val textOffset = (sudokuTextPaint.descent() + sudokuTextPaint.ascent()) / 2f
        val haloRadius = minCell * 0.30f

        for (step in steps) {
            if (step !is SolutionStep.PlaceSudokuDigit) continue
            val (cx, cy) = geo.cellCenterPx(step.target)
            canvas.drawCircle(cx, cy, haloRadius, sudokuHaloPaint)
            canvas.drawText(step.digit.toString(), cx, cy - textOffset, sudokuTextPaint)
        }
    }

    private fun drawSumbreakStep(
        canvas: Canvas,
        geo: ScreenGridGeometry,
        steps: List<SolutionStep>,
        minCell: Float,
    ) {
        val moves = steps.filterIsInstance<SolutionStep.MergeSumbreakPair>()
        val step = moves.getOrNull(sumbreakIndex) ?: return

        val (x1, y1) = geo.cellCenterPx(step.from)
        val (x2, y2) = geo.cellCenterPx(step.to)
        sumbreakArrowPaint.strokeWidth = minCell * 0.11f

        canvas.drawLine(x1, y1, x2, y2, sumbreakArrowPaint)

        // Arrowhead at destination
        val angle = atan2((y2 - y1).toDouble(), (x2 - x1).toDouble())
        val headLen = minCell * 0.24f
        val a1 = angle + Math.toRadians(148.0)
        val a2 = angle - Math.toRadians(148.0)
        canvas.drawLine(
            x2,
            y2,
            x2 + (cos(a1) * headLen).toFloat(),
            y2 + (sin(a1) * headLen).toFloat(),
            sumbreakArrowPaint,
        )
        canvas.drawLine(
            x2,
            y2,
            x2 + (cos(a2) * headLen).toFloat(),
            y2 + (sin(a2) * headLen).toFloat(),
            sumbreakArrowPaint,
        )

        // Step badge above the board
        val badgeW = minCell * 2.1f
        val badgeH = minCell * 0.52f
        val bx = geo.leftPx + geo.widthPx / 2f
        val by = (geo.topPx - badgeH * 0.9f).coerceAtLeast(badgeH)
        val rect = RectF(bx - badgeW / 2f, by - badgeH / 2f, bx + badgeW / 2f, by + badgeH / 2f)
        canvas.drawRoundRect(rect, badgeH / 2f, badgeH / 2f, sumbreakBadgePaint)

        sumbreakLabelPaint.textSize = badgeH * 0.52f
        val labelOffset = (sumbreakLabelPaint.descent() + sumbreakLabelPaint.ascent()) / 2f
        canvas.drawText(
            "Passo ${step.stepIndex}/${step.totalSteps} -> ${step.resultingValue}",
            bx,
            by - labelOffset,
            sumbreakLabelPaint,
        )
    }

    private fun drawPatches(
        canvas: Canvas,
        geo: ScreenGridGeometry,
        steps: List<SolutionStep>,
        cellW: Float,
        cellH: Float,
    ) {
        val inset = min(cellW, cellH) * 0.08f
        val corner = min(cellW, cellH) * 0.18f
        steps.filterIsInstance<SolutionStep.DrawPatchRect>().forEachIndexed { idx, step ->
            val p = step.patch
            val rect = RectF(
                geo.leftPx + p.left * cellW + inset,
                geo.topPx + p.top * cellH + inset,
                geo.leftPx + (p.right + 1) * cellW - inset,
                geo.topPx + (p.bottom + 1) * cellH - inset,
            )
            val colorIdx = idx % patchPalette.size
            patchFillPaint.color = patchPalette[colorIdx]
            patchBorderPaint.color = patchBorderPalette[colorIdx]
            canvas.drawRoundRect(rect, corner, corner, patchFillPaint)
            canvas.drawRoundRect(rect, corner, corner, patchBorderPaint)
        }
    }
}
