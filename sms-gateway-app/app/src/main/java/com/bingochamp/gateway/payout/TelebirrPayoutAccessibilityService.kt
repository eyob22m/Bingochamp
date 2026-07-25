package com.bingochamp.gateway.payout

import android.accessibilityservice.AccessibilityService
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import com.bingochamp.gateway.prefs.GatewayPreferences

class TelebirrPayoutAccessibilityService : AccessibilityService() {
    private var lastProcessAt = 0L

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event == null) return

        val pkg = event.packageName?.toString().orEmpty()
        if (!TelebirrAccessibilityHelper.isTelebirrPackage(applicationContext, pkg)) return

        val now = System.currentTimeMillis()
        captureTrainingSnapshot()

        val session = PayoutAutomationCoordinator.get() ?: return
        if (session.completed || session.expired()) {
            PayoutAutomationCoordinator.disarm(session.withdrawalId)
            return
        }
        val pinStep = PayoutAutomationCoordinator.get()?.let { s ->
            s.flowSteps.getOrNull(s.currentStepIndex)?.type == TelebirrStepType.ENTER_PIN &&
                s.pinDigitIndex in 1 until s.pin.length
        } ?: false
        val throttleMs = if (pinStep) 40L else 80L
        if (now - lastProcessAt < throttleMs) return
        lastProcessAt = now

        val root = findTelebirrRoot() ?: return
        try {
            TelebirrStepExecutor.process(applicationContext, root, session, now)
            if (session.failed) {
                val step = session.flowSteps.getOrNull(session.currentStepIndex)
                if (step != null) {
                    PayoutAutomationCoordinator.notifyStepFailed(
                        applicationContext,
                        session,
                        step,
                        session.failureReason.ifBlank { "Step did not complete" },
                    )
                }
                PayoutAutomationCoordinator.disarm(session.withdrawalId)
                return
            }
            if (session.completed) {
                PayoutAutomationCoordinator.disarm(session.withdrawalId)
            }
        } finally {
            @Suppress("DEPRECATION")
            root.recycle()
        }
    }

    private fun findTelebirrRoot(): AccessibilityNodeInfo? {
        rootInActiveWindow?.let { root ->
            val pkg = root.packageName?.toString().orEmpty()
            if (TelebirrAccessibilityHelper.isTelebirrPackage(applicationContext, pkg)) {
                return root
            }
            @Suppress("DEPRECATION")
            root.recycle()
        }

        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.LOLLIPOP) {
            windows?.forEach { window ->
                val root = window.root ?: return@forEach
                val pkg = root.packageName?.toString().orEmpty()
                if (TelebirrAccessibilityHelper.isTelebirrPackage(applicationContext, pkg)) {
                    return root
                }
                @Suppress("DEPRECATION")
                root.recycle()
            }
        }
        return null
    }

    private fun captureTrainingSnapshot() {
        val root = findTelebirrRoot() ?: return
        try {
            val labels = TelebirrAccessibilityHelper.collectVisibleLabels(root)
            if (labels.isEmpty()) return
            val prefs = GatewayPreferences(applicationContext)
            prefs.setTelebirrLastScreenLabels(labels.joinToString(", "))
            prefs.setTelebirrLastScreenTitle(labels.first())
        } finally {
            @Suppress("DEPRECATION")
            root.recycle()
        }
    }

    override fun onInterrupt() {
        // no-op
    }
}
