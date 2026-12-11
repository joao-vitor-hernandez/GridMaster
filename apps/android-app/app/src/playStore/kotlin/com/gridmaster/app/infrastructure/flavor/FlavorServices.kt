package com.gridmaster.app.infrastructure.flavor

import android.content.Context
import com.gridmaster.app.application.ExtractedScreenBoard
import com.gridmaster.app.application.ScheduledExecutionPlan
import com.gridmaster.app.application.SolutionExecutorPort
import com.gridmaster.app.domain.model.SolutionPlan

/**
 * Store-compliant ('playStore' flavor) service bridge.
 *
 * ADR-002: Auto-execution and AccessibilityService are physically excluded from
 * this flavor; only the 50% translucent Visual Overlay is available.
 */
object FlavorServices {
    const val isAutoExecuteSupported: Boolean = false

    fun isAutoExecuteReady(context: Context): Boolean = false

    fun openAutoExecuteSettings(context: Context) = Unit

    fun createExecutorPort(): SolutionExecutorPort = object : SolutionExecutorPort {
        override suspend fun execute(
            extracted: ExtractedScreenBoard,
            plan: SolutionPlan,
            schedule: ScheduledExecutionPlan,
        ) {
            // Store-safe build: auto-execution is intentionally disabled.
        }
    }
}
