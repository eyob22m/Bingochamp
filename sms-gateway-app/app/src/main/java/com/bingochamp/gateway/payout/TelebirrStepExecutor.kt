package com.bingochamp.gateway.payout

import android.content.Context
import android.view.accessibility.AccessibilityNodeInfo

/** Runs saved TeleBirr payout steps in order — one step at a time, retry on failure. */
object TelebirrStepExecutor {
    fun process(
        context: Context,
        root: AccessibilityNodeInfo,
        session: PayoutAutomationSession,
        now: Long,
    ) {
        val steps = session.flowSteps
        if (steps.isEmpty() || session.completed || session.failed || !session.readyForStep(now)) return

        while (session.currentStepIndex < steps.size) {
            val step = steps[session.currentStepIndex]
            if (!step.enabled) {
                advanceStep(context, session, step, now)
                continue
            }

            if (session.stepStartedAt == 0L) {
                session.stepStartedAt = now
            }

            if (now - session.stepStartedAt > PayoutAutomationSession.STEP_STALL_MS) {
                recoverStalledStep(context, root, session, step, now)
                return
            }

            if (session.awaitingVerification) {
                if (TelebirrStepVerifier.verifyCurrentStep(root, steps, session)) {
                    advanceStep(context, session, step, now)
                    continue
                }
                scheduleRetry(session, step)
                return
            }

            val actionPerformed = executeStep(context, root, session, steps, step, now)
            if (!actionPerformed) {
                scheduleRetry(session, step)
                return
            }

            if (TelebirrStepVerifier.verifyCurrentStep(root, steps, session)) {
                advanceStep(context, session, step, now)
                continue
            }

            session.awaitingVerification = true
            session.stepActionStartedAt = now
            session.pause(PayoutAutomationSession.VERIFY_PAUSE_MS)
            return
        }

        session.completed = true
    }

    private fun advanceStep(
        context: Context,
        session: PayoutAutomationSession,
        step: TelebirrFlowStep,
        now: Long,
    ) {
        session.currentStepIndex++
        session.resetStepState()
        session.lastStepAt = now
        session.pause(
            when (step.type) {
                TelebirrStepType.ENTER_PIN -> PayoutAutomationSession.NAV_PAUSE_MS
                TelebirrStepType.TAP -> PayoutAutomationSession.NAV_PAUSE_MS
                TelebirrStepType.FILL_PHONE, TelebirrStepType.FILL_AMOUNT ->
                    PayoutAutomationSession.TYPE_PAUSE_MS
                TelebirrStepType.DETECT_DONE -> 0L
            },
        )
        if (step.type == TelebirrStepType.DETECT_DONE) {
            session.completed = true
        } else if (session.currentStepIndex < session.flowSteps.size) {
            val next = session.flowSteps[session.currentStepIndex]
            PayoutAutomationCoordinator.notifyStepProgress(context, session, next)
        }
    }

    private fun scheduleRetry(session: PayoutAutomationSession, step: TelebirrFlowStep) {
        session.awaitingVerification = false
        session.stepActionStartedAt = 0L
        session.stepRetries++
        if (step.type != TelebirrStepType.ENTER_PIN) {
            session.resetPinEntry()
        } else if (session.pinDigitIndex == 0 || session.stepRetries >= PayoutAutomationSession.MAX_STEP_RETRIES) {
            session.resetPinEntry()
        }
        session.lastFillAttemptAt = 0L
        val pauseMs = if (session.stepRetries >= PayoutAutomationSession.MAX_STEP_RETRIES) {
            0L
        } else {
            PayoutAutomationSession.EXECUTE_RETRY_PAUSE_MS
        }
        if (session.stepRetries >= PayoutAutomationSession.MAX_STEP_RETRIES) {
            session.failed = true
            session.failureReason = buildFailureReason(step)
        }
        session.pause(pauseMs)
    }

    private fun recoverStalledStep(
        context: Context,
        root: AccessibilityNodeInfo,
        session: PayoutAutomationSession,
        step: TelebirrFlowStep,
        now: Long,
    ) {
        PayoutAutomationCoordinator.notifyStepStuck(context, session, step)
        session.awaitingVerification = false
        session.stepActionStartedAt = 0L
        if (step.type == TelebirrStepType.ENTER_PIN) {
            TelebirrPinHelper.clearPartialPin(root, session)
        }
        session.failed = true
        session.failureReason = "Timed out waiting for success condition"
        session.pause(0L)
    }

    private fun executeStep(
        context: Context,
        root: AccessibilityNodeInfo,
        session: PayoutAutomationSession,
        steps: List<TelebirrFlowStep>,
        step: TelebirrFlowStep,
        now: Long,
    ): Boolean = when (step.type) {
        TelebirrStepType.ENTER_PIN -> runEnterPin(context, root, session, steps, now)
        TelebirrStepType.TAP -> runTap(root, step)
        TelebirrStepType.FILL_PHONE -> runFillPhone(context, root, session, now)
        TelebirrStepType.FILL_AMOUNT -> runFillAmount(context, root, session, now)
        TelebirrStepType.DETECT_DONE -> runDetectDone(root, step)
    }

    private fun isLoginPinStep(steps: List<TelebirrFlowStep>, index: Int): Boolean {
        for (i in 0 until index) {
            val s = steps[i]
            if (s.enabled && s.type == TelebirrStepType.ENTER_PIN) return false
        }
        return true
    }

    private fun runEnterPin(
        context: Context,
        root: AccessibilityNodeInfo,
        session: PayoutAutomationSession,
        steps: List<TelebirrFlowStep>,
        now: Long,
    ): Boolean {
        val onPinScreen = TelebirrPinHelper.screenShowsPinScreen(root)
        val loginPin = isLoginPinStep(steps, session.currentStepIndex)

        if (loginPin && !onPinScreen) {
            return true
        }

        if (!loginPin && !onPinScreen) return false
        if (session.pin.isBlank()) return true

        if (session.stepRetries >= 2 && session.pinDigitIndex in 1 until session.pin.length) {
            TelebirrPinHelper.clearPartialPin(root, session)
        }

        val beforeIndex = session.pinDigitIndex
        val finished = TelebirrPinHelper.enterPin(context, root, session, session.pin)
        if (finished) {
            session.lastStepAt = now
            return true
        }
        return session.pinDigitIndex > beforeIndex
    }

    private fun runTap(root: AccessibilityNodeInfo, step: TelebirrFlowStep): Boolean {
        val labels = step.labelList()
        if (labels.isEmpty()) return false
        return TelebirrAccessibilityHelper.clickByLabels(root, labels)
    }

    private fun runFillPhone(
        context: Context,
        root: AccessibilityNodeInfo,
        session: PayoutAutomationSession,
        now: Long,
    ): Boolean {
        val field = TelebirrAccessibilityHelper.findPhoneField(root) ?: return false
        val phone = session.normalizedPhone
        if (TelebirrAccessibilityHelper.fieldMatches(field, phone)) return true
        if (now - session.lastFillAttemptAt < PayoutAutomationSession.FILL_RETRY_MS) return false
        session.lastFillAttemptAt = now
        return TelebirrAccessibilityHelper.setText(context, field, phone)
    }

    private fun runFillAmount(
        context: Context,
        root: AccessibilityNodeInfo,
        session: PayoutAutomationSession,
        now: Long,
    ): Boolean {
        val field = TelebirrAccessibilityHelper.findAmountField(root, session.normalizedPhone) ?: return false
        val amount = session.amountText
        if (TelebirrAccessibilityHelper.fieldMatches(field, amount)) return true
        if (now - session.lastFillAttemptAt < PayoutAutomationSession.FILL_RETRY_MS) return false
        session.lastFillAttemptAt = now
        return TelebirrAccessibilityHelper.setText(context, field, amount)
    }

    private fun runDetectDone(root: AccessibilityNodeInfo, step: TelebirrFlowStep): Boolean {
        val custom = step.labelList()
        if (custom.isNotEmpty()) {
            return TelebirrAccessibilityHelper.screenShowsLabels(root, custom)
        }
        return TelebirrAccessibilityHelper.screenShowsFinished(root)
    }

    private fun buildFailureReason(step: TelebirrFlowStep): String {
        val labels = step.labelList()
        return when (step.type) {
            TelebirrStepType.TAP ->
                if (labels.isNotEmpty()) "Could not use button text: ${labels.joinToString(", ")}"
                else "Tap step is missing button text"
            TelebirrStepType.DETECT_DONE ->
                if (labels.isNotEmpty()) "Finished screen text not found: ${labels.joinToString(", ")}"
                else "Finished screen was not detected"
            TelebirrStepType.ENTER_PIN -> "PIN entry did not advance to the next step"
            TelebirrStepType.FILL_PHONE -> "Phone number field was not filled correctly"
            TelebirrStepType.FILL_AMOUNT -> "Amount field was not filled correctly"
        }
    }
}
