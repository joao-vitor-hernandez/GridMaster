package com.gridmaster.app.infrastructure.accessibility

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.graphics.Path
import android.view.accessibility.AccessibilityEvent
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume

/**
 * Exclusive to 'personalDev' flavor (src/personalDev/).
 * Dispatches humanized tap and swipe GestureDescriptions in Phase 4.
 * Physically excluded from 'playStore' (.aab) builds per ADR-002.
 */
class DevGestureAccessibilityService : AccessibilityService() {
    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) = Unit

    override fun onInterrupt() = Unit

    override fun onDestroy() {
        if (instance === this) {
            instance = null
        }
        super.onDestroy()
    }

    /**
     * Dispatches a single continuous stroke [path] over [durationMs] and suspends
     * deterministically until the Android input subsystem reports completion or cancellation.
     */
    suspend fun dispatchStroke(path: Path, durationMs: Long): Boolean =
        suspendCancellableCoroutine { cont ->
            val safeDuration = durationMs.coerceAtLeast(16L)
            val stroke = GestureDescription.StrokeDescription(path, 0L, safeDuration)
            val gesture = GestureDescription.Builder()
                .addStroke(stroke)
                .build()

            val dispatched = dispatchGesture(
                gesture,
                object : GestureResultCallback() {
                    override fun onCompleted(gestureDescription: GestureDescription?) {
                        if (cont.isActive) cont.resume(true)
                    }

                    override fun onCancelled(gestureDescription: GestureDescription?) {
                        if (cont.isActive) cont.resume(false)
                    }
                },
                null,
            )

            if (!dispatched && cont.isActive) {
                cont.resume(false)
            }
        }

    companion object {
        @Volatile
        var instance: DevGestureAccessibilityService? = null
            private set
    }
}
