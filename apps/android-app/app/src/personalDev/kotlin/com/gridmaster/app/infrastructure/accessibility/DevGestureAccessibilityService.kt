package com.gridmaster.app.infrastructure.accessibility

import android.accessibilityservice.AccessibilityService
import android.view.accessibility.AccessibilityEvent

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

    companion object {
        @Volatile
        var instance: DevGestureAccessibilityService? = null
            private set
    }
}
