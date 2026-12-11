package com.gridmaster.app.adapters.executor

import com.gridmaster.app.application.ScreenGridGeometry
import com.gridmaster.app.domain.model.CellCoord
import org.junit.Assert.assertEquals
import org.junit.Test

class GesturePathPlannerTest {

    @Test
    fun `buildZipWaypoints maps grid cells to exact screen center coordinates`() {
        val geo = ScreenGridGeometry(
            leftPx = 100,
            topPx = 300,
            widthPx = 600,
            heightPx = 600,
            rows = 3,
            cols = 3,
        )

        val waypoints = GesturePathPlanner.buildZipWaypoints(
            geo,
            listOf(CellCoord(0, 0), CellCoord(0, 1), CellCoord(1, 1), CellCoord(2, 2)),
        )

        assertEquals(4, waypoints.size)
        assertEquals(200f, waypoints[0].x, 0.01f)
        assertEquals(400f, waypoints[0].y, 0.01f)
        assertEquals(400f, waypoints[1].x, 0.01f)
        assertEquals(400f, waypoints[1].y, 0.01f)
        assertEquals(400f, waypoints[2].x, 0.01f)
        assertEquals(600f, waypoints[2].y, 0.01f)
        assertEquals(600f, waypoints[3].x, 0.01f)
        assertEquals(800f, waypoints[3].y, 0.01f)
    }

    @Test
    fun `buildDragEndpoints maps corner-to-corner Patches drag to cell centers`() {
        val geo = ScreenGridGeometry(
            leftPx = 60,
            topPx = 200,
            widthPx = 600,
            heightPx = 600,
            rows = 6,
            cols = 6,
        )

        val (start, end) = GesturePathPlanner.buildDragEndpoints(
            geo,
            from = CellCoord(1, 2),
            to = CellCoord(3, 4),
        )

        assertEquals(310f, start.x, 0.01f)
        assertEquals(350f, start.y, 0.01f)
        assertEquals(510f, end.x, 0.01f)
        assertEquals(550f, end.y, 0.01f)
    }
}
