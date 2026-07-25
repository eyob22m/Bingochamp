package com.bingochamp.gateway.payout

import android.view.accessibility.AccessibilityNodeInfo

/** Confirms a configured payout step actually completed before advancing. */
object TelebirrStepVerifier {
    fun verifyCurrentStep(
        root: AccessibilityNodeInfo,
        steps: List<TelebirrFlowStep>,
        session: PayoutAutomationSession,
    ): Boolean {
        val step = steps.getOrNull(session.currentStepIndex) ?: return true
        return when (step.type) {
            TelebirrStepType.ENTER_PIN -> verifyPin(root, steps, session)
            TelebirrStepType.TAP -> verifyTap(root, steps, session, step)
            TelebirrStepType.FILL_PHONE -> verifyPhone(root, session)
            TelebirrStepType.FILL_AMOUNT -> verifyAmount(root, session)
            TelebirrStepType.DETECT_DONE -> verifyDone(root, step)
        }
    }

    private fun verifyPin(
        root: AccessibilityNodeInfo,
        steps: List<TelebirrFlowStep>,
        session: PayoutAutomationSession,
    ): Boolean {
        if (session.pin.isBlank()) return true
        if (session.pinDigitIndex < session.pin.length) return false
        if (!TelebirrPinHelper.screenShowsPinScreen(root)) return true

        val next = nextEnabledStep(steps, session.currentStepIndex)
        return when (next?.type) {
            TelebirrStepType.TAP -> next.labelList().isNotEmpty() &&
                TelebirrAccessibilityHelper.screenShowsLabels(root, next.labelList())
            TelebirrStepType.FILL_PHONE -> TelebirrAccessibilityHelper.findPhoneField(root) != null
            TelebirrStepType.FILL_AMOUNT -> TelebirrAccessibilityHelper.findAmountField(root) != null
            TelebirrStepType.DETECT_DONE -> verifyDone(root, next)
            else -> false
        }
    }

    private fun verifyTap(
        root: AccessibilityNodeInfo,
        steps: List<TelebirrFlowStep>,
        session: PayoutAutomationSession,
        step: TelebirrFlowStep,
    ): Boolean {
        val next = nextEnabledStep(steps, session.currentStepIndex)
        if (next != null) {
            return when (next.type) {
                TelebirrStepType.ENTER_PIN -> TelebirrPinHelper.screenShowsPinScreen(root)
                TelebirrStepType.FILL_PHONE -> TelebirrAccessibilityHelper.findPhoneField(root) != null
                TelebirrStepType.FILL_AMOUNT -> TelebirrAccessibilityHelper.findAmountField(root) != null
                TelebirrStepType.DETECT_DONE -> verifyDone(root, next)
                TelebirrStepType.TAP -> {
                    val nextLabels = next.labelList()
                    (nextLabels.isNotEmpty() && TelebirrAccessibilityHelper.screenShowsLabels(root, nextLabels)) ||
                        tapLabelGone(root, step)
                }
            }
        }
        return tapLabelGone(root, step)
    }

    private fun verifyPhone(root: AccessibilityNodeInfo, session: PayoutAutomationSession): Boolean {
        val field = TelebirrAccessibilityHelper.findPhoneField(root) ?: return false
        return TelebirrAccessibilityHelper.fieldMatches(field, session.normalizedPhone)
    }

    private fun verifyAmount(root: AccessibilityNodeInfo, session: PayoutAutomationSession): Boolean {
        val field = TelebirrAccessibilityHelper.findAmountField(root, session.normalizedPhone) ?: return false
        return TelebirrAccessibilityHelper.fieldMatches(field, session.amountText)
    }

    private fun verifyDone(root: AccessibilityNodeInfo, step: TelebirrFlowStep): Boolean {
        val labels = step.labelList()
        return if (labels.isNotEmpty()) {
            TelebirrAccessibilityHelper.screenShowsLabels(root, labels)
        } else {
            TelebirrAccessibilityHelper.screenShowsFinished(root)
        }
    }

    private fun tapLabelGone(root: AccessibilityNodeInfo, step: TelebirrFlowStep): Boolean {
        val labels = step.labelList()
        if (labels.isEmpty()) return false
        return !TelebirrAccessibilityHelper.screenShowsLabels(root, labels)
    }

    private fun nextEnabledStep(steps: List<TelebirrFlowStep>, currentIndex: Int): TelebirrFlowStep? {
        for (i in currentIndex + 1 until steps.size) {
            if (steps[i].enabled) return steps[i]
        }
        return null
    }
}
