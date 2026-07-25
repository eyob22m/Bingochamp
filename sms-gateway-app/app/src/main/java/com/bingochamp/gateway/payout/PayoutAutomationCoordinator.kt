package com.bingochamp.gateway.payout

import java.util.concurrent.atomic.AtomicReference

data class PayoutAutomationSession(
    val withdrawalId: String,
    val receiver: String,
    val amount: Double,
    val receiverName: String,
    val pin: String,
    val flowSteps: List<TelebirrFlowStep>,
    val startedAt: Long = System.currentTimeMillis(),
    var currentStepIndex: Int = 0,
    var pinDigitIndex: Int = 0,
    var completed: Boolean = false,
    var lastStepAt: Long = 0L,
    var pauseUntil: Long = 0L,
    var lastFillAttemptAt: Long = 0L,
    var awaitingVerification: Boolean = false,
    var stepActionStartedAt: Long = 0L,
    var stepRetries: Int = 0,
    var stepStartedAt: Long = 0L,
    var failed: Boolean = false,
    var failureReason: String = "",
) {
    fun expired(): Boolean = System.currentTimeMillis() - startedAt > TIMEOUT_MS

    fun readyForStep(now: Long = System.currentTimeMillis()): Boolean = now >= pauseUntil

    fun pause(ms: Long = NAV_PAUSE_MS) {
        pauseUntil = System.currentTimeMillis() + ms
    }

    fun resetPinEntry() {
        pinDigitIndex = 0
    }

    fun resetStepState() {
        resetPinEntry()
        awaitingVerification = false
        stepActionStartedAt = 0L
        stepRetries = 0
        lastFillAttemptAt = 0L
        stepStartedAt = 0L
        failed = false
        failureReason = ""
    }

    val amountText: String
        get() = if (kotlin.math.abs(amount % 1.0) < 0.001) amount.toInt().toString() else "%.2f".format(amount)

    val normalizedPhone: String
        get() = EthiopianPhone.forTelebirr(receiver)

    companion object {
        const val TIMEOUT_MS = 3 * 60 * 1000L
        const val NAV_PAUSE_MS = 900L
        const val TYPE_PAUSE_MS = 700L
        const val FILL_RETRY_MS = 1500L
        const val PIN_DIGIT_PAUSE_MS = 300L
        const val VERIFY_PAUSE_MS = 900L
        const val EXECUTE_RETRY_PAUSE_MS = 800L
        const val STEP_RETRY_PAUSE_MS = 1200L
        const val STEP_FAIL_BACKOFF_MS = 2500L
        const val STEP_STALL_MS = 18_000L
        const val MAX_STEP_RETRIES = 5

        fun normalizeEthiopianPhone(raw: String): String = EthiopianPhone.forTelebirr(raw)
    }
}

object PayoutAutomationCoordinator {
    private val active = AtomicReference<PayoutAutomationSession?>(null)

    fun arm(session: PayoutAutomationSession) {
        active.set(session)
    }

    fun disarm(withdrawalId: String? = null) {
        val current = active.get() ?: return
        if (withdrawalId == null || current.withdrawalId == withdrawalId) {
            active.compareAndSet(current, null)
        }
    }

    fun get(): PayoutAutomationSession? = active.get()

    fun isArmed(): Boolean = active.get() != null

    fun notifyStepProgress(context: android.content.Context, session: PayoutAutomationSession, step: TelebirrFlowStep) {
        val index = session.flowSteps.indexOfFirst { it.id == step.id && it.title == step.title }
            .takeIf { it >= 0 } ?: session.currentStepIndex
        com.bingochamp.gateway.notify.GatewayNotificationHelper.notifyPayoutStep(
            context,
            index + 1,
            session.flowSteps.count { it.enabled },
            step.title,
        )
    }

    fun notifyStepStuck(context: android.content.Context, session: PayoutAutomationSession, step: TelebirrFlowStep) {
        com.bingochamp.gateway.notify.GatewayNotificationHelper.notifyPayoutStepStuck(
            context,
            step.title,
            session.currentStepIndex + 1,
        )
    }

    fun notifyStepFailed(context: android.content.Context, session: PayoutAutomationSession, step: TelebirrFlowStep, reason: String) {
        com.bingochamp.gateway.notify.GatewayNotificationHelper.notifyPayoutStepFailed(
            context,
            step.title,
            session.currentStepIndex + 1,
            reason,
        )
    }
}
