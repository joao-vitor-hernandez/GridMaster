package com.gridmaster.app.adapters.executor

import android.graphics.Path
import com.gridmaster.app.application.ExtractedScreenBoard
import com.gridmaster.app.application.ScheduledExecutionPlan
import com.gridmaster.app.application.ScreenGridGeometry
import com.gridmaster.app.application.SolutionExecutorPort
import com.gridmaster.app.domain.model.CellCoord
import com.gridmaster.app.domain.model.SolutionPlan
import com.gridmaster.app.domain.model.SolutionStep
import com.gridmaster.app.domain.model.TangoSymbol
import com.gridmaster.app.infrastructure.accessibility.DevGestureAccessibilityService
import kotlinx.coroutines.delay

/**
 * Pure gesture-path builder extracted for deterministic unit testing without Android OS runtime.
 */
object GesturePathPlanner {
    data class PointF(val x: Float, val y: Float)

    fun buildZipWaypoints(geometry: ScreenGridGeometry, path: List<CellCoord>): List<PointF> =
        path.map { coord ->
            val (x, y) = geometry.cellCenterPx(coord)
            PointF(x, y)
        }

    fun buildDragEndpoints(
        geometry: ScreenGridGeometry,
        from: CellCoord,
        to: CellCoord,
    ): Pair<PointF, PointF> {
        val (x1, y1) = geometry.cellCenterPx(from)
        val (x2, y2) = geometry.cellCenterPx(to)
        return PointF(x1, y1) to PointF(x2, y2)
    }
}

/**
 * Exclusive to 'personalDev' flavor.
 * Executes verified [SolutionPlan] steps via [DevGestureAccessibilityService] following
 * the humanized timings computed by [HumanCadenceScheduler].
 */
class AccessibilityGestureExecutorAdapter(
    private val serviceProvider: () -> DevGestureAccessibilityService? = { DevGestureAccessibilityService.instance },
) : SolutionExecutorPort {

    override suspend fun execute(
        extracted: ExtractedScreenBoard,
        plan: SolutionPlan,
        schedule: ScheduledExecutionPlan,
    ) {
        val service = serviceProvider()
            ?: throw IllegalStateException("Serviço de Acessibilidade do GridMaster não está ativo.")

        val geo = extracted.geometry
        for (scheduled in schedule.steps) {
            if (scheduled.delayBeforeMs > 0L) {
                delay(scheduled.delayBeforeMs)
            }

            when (val step = scheduled.step) {
                is SolutionStep.PlaceQueen -> {
                    val (x, y) = geo.cellCenterPx(step.target)
                    // LinkedIn Queens cycles empty -> X -> Queen on successive taps
                    service.dispatchStroke(tapPath(x, y), scheduled.durationMs.coerceAtLeast(35L))
                    delay(95L)
                    service.dispatchStroke(tapPath(x, y), scheduled.durationMs.coerceAtLeast(35L))
                }
                is SolutionStep.PlaceTangoSymbol -> {
                    val (x, y) = geo.cellCenterPx(step.target)
                    // LinkedIn Tango cycles empty -> Sun (1 tap) -> Moon (2 taps)
                    val taps = if (step.symbol == TangoSymbol.SUN) 1 else 2
                    repeat(taps) { idx ->
                        if (idx > 0) delay(95L)
                        service.dispatchStroke(tapPath(x, y), scheduled.durationMs.coerceAtLeast(35L))
                    }
                }
                is SolutionStep.SwipeZipPath -> {
                    val waypoints = GesturePathPlanner.buildZipWaypoints(geo, step.path)
                    if (waypoints.isNotEmpty()) {
                        val path = Path().apply {
                            moveTo(waypoints.first().x, waypoints.first().y)
                            for (i in 1 until waypoints.size) {
                                lineTo(waypoints[i].x, waypoints[i].y)
                            }
                        }
                        service.dispatchStroke(path, scheduled.durationMs.coerceAtLeast(180L))
                    }
                }
                is SolutionStep.MergeSumbreakPair -> {
                    val (start, end) = GesturePathPlanner.buildDragEndpoints(geo, step.from, step.to)
                    val path = Path().apply {
                        moveTo(start.x, start.y)
                        lineTo(end.x, end.y)
                    }
                    service.dispatchStroke(path, scheduled.durationMs.coerceAtLeast(90L))
                }
                is SolutionStep.DrawPatchRect -> {
                    val (start, end) = GesturePathPlanner.buildDragEndpoints(
                        geo,
                        CellCoord(step.patch.top, step.patch.left),
                        CellCoord(step.patch.bottom, step.patch.right),
                    )
                    val path = Path().apply {
                        moveTo(start.x, start.y)
                        lineTo(end.x, end.y)
                    }
                    service.dispatchStroke(path, scheduled.durationMs.coerceAtLeast(120L))
                }
                is SolutionStep.PlaceSudokuDigit -> {
                    // Mini Sudoku uses an external keypad below the grid; handled via Visual Overlay fallback.
                }
            }
        }
    }

    private fun tapPath(x: Float, y: Float): Path = Path().apply {
        moveTo(x, y)
    }
}
