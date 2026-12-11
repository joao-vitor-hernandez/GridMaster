package com.gridmaster.app.infrastructure.flavor

import android.content.Context
import android.content.Intent
import android.provider.Settings
import com.gridmaster.app.adapters.executor.AccessibilityGestureExecutorAdapter
import com.gridmaster.app.application.SolutionExecutorPort
import com.gridmaster.app.infrastructure.accessibility.DevGestureAccessibilityService

/**
 * Personal development ('personalDev' flavor) service bridge.
 *
 * ADR-002: Exposes AccessibilityService status, settings shortcut, and
 * [AccessibilityGestureExecutorAdapter] exclusively in the sideloadable .apk flavor.
 */
object FlavorServices {
    const val isAutoExecuteSupported: Boolean = true

    fun isAutoExecuteReady(context: Context): Boolean =
        DevGestureAccessibilityService.instance != null

    fun openAutoExecuteSettings(context: Context) {
        val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
    }

    fun createExecutorPort(): SolutionExecutorPort = AccessibilityGestureExecutorAdapter()
}
