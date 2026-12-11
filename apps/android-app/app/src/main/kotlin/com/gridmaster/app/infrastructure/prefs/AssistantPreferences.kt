package com.gridmaster.app.infrastructure.prefs

import android.content.Context
import com.gridmaster.app.application.CadenceProfileName
import com.gridmaster.app.infrastructure.flavor.FlavorServices

enum class ExecutionMode {
    VISUAL_GUIDE,
    AUTO_EXECUTE,
}

/**
 * Lightweight local preferences for execution mode and humanized cadence.
 */
object AssistantPreferences {
    private const val PREFS_NAME = "gridmaster_prefs"
    private const val KEY_MODE = "execution_mode"
    private const val KEY_CADENCE = "cadence_profile"

    fun getExecutionMode(context: Context): ExecutionMode {
        if (!FlavorServices.isAutoExecuteSupported) return ExecutionMode.VISUAL_GUIDE
        val raw = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString(KEY_MODE, ExecutionMode.VISUAL_GUIDE.name)
        return runCatching { ExecutionMode.valueOf(raw ?: ExecutionMode.VISUAL_GUIDE.name) }
            .getOrDefault(ExecutionMode.VISUAL_GUIDE)
    }

    fun setExecutionMode(context: Context, mode: ExecutionMode) {
        val safeMode = if (!FlavorServices.isAutoExecuteSupported) {
            ExecutionMode.VISUAL_GUIDE
        } else {
            mode
        }
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_MODE, safeMode.name)
            .apply()
    }

    fun getCadence(context: Context): CadenceProfileName {
        val raw = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString(KEY_CADENCE, CadenceProfileName.FAST_HUMAN.name)
        return runCatching { CadenceProfileName.valueOf(raw ?: CadenceProfileName.FAST_HUMAN.name) }
            .getOrDefault(CadenceProfileName.FAST_HUMAN)
    }

    fun setCadence(context: Context, cadence: CadenceProfileName) {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_CADENCE, cadence.name)
            .apply()
    }
}
