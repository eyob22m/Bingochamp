package com.bingochamp.gateway.notify

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import com.bingochamp.gateway.MainActivity
import com.bingochamp.gateway.R

object GatewayNotificationHelper {
    private const val CHANNEL_DELIVERY = "gateway_delivery"
    private const val CHANNEL_WITHDRAWAL = "gateway_withdrawal"
    private const val CHANNEL_ALERT = "gateway_alert"

    fun ensureChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(
            NotificationChannel(
                CHANNEL_DELIVERY,
                "SMS deliveries",
                NotificationManager.IMPORTANCE_DEFAULT
            ).apply { description = "Successful and failed SMS forwards" }
        )
        manager.createNotificationChannel(
            NotificationChannel(
                CHANNEL_WITHDRAWAL,
                "Withdrawal queue",
                NotificationManager.IMPORTANCE_HIGH
            ).apply { description = "Pending player withdrawal payouts" }
        )
        manager.createNotificationChannel(
            NotificationChannel(
                CHANNEL_ALERT,
                "Gateway alerts",
                NotificationManager.IMPORTANCE_HIGH
            ).apply { description = "Connection and verification alerts" }
        )
    }

    fun notifyDeliverySuccess(context: Context, txnId: String?, amount: Double?, provider: String?) {
        ensureChannels(context)
        val title = "SMS forwarded"
        val body = buildString {
            append(provider?.uppercase() ?: "SMS")
            txnId?.let { append(" · ").append(it) }
            amount?.let { append(" · ").append(it).append(" ETB") }
        }
        show(context, CHANNEL_DELIVERY, 2001, title, body)
    }

    fun notifyDeliveryFailed(context: Context, detail: String) {
        ensureChannels(context)
        show(context, CHANNEL_ALERT, 2002, "SMS forward failed", detail.take(120))
    }

    fun notifyNewWithdrawals(context: Context, count: Int) {
        if (count <= 0) return
        ensureChannels(context)
        val title = if (count == 1) "Withdrawal awaiting payout" else "$count withdrawals awaiting payout"
        show(context, CHANNEL_WITHDRAWAL, 2003, title, "Open gateway to view receiver numbers and amounts.")
    }

    fun notifyWithdrawalVerified(context: Context, amount: Double?, txnId: String?) {
        ensureChannels(context)
        val body = buildString {
            append("Payout verified")
            amount?.let { append(" · ").append(it).append(" ETB") }
            txnId?.let { append(" · Txn ").append(it) }
        }
        show(context, CHANNEL_WITHDRAWAL, 2004, "Withdrawal verified", body)
    }

    fun notifyWithdrawalNotFound(context: Context, detail: String? = null) {
        ensureChannels(context)
        val body = detail?.take(160)
            ?: "Transaction not found. Verify phone/amount or wait for SMS."
        show(context, CHANNEL_ALERT, 2005, "Payout not matched", body)
    }

    fun notifyAutoPayoutStarted(context: Context, amount: Double, receiverNumber: String?) {
        ensureChannels(context)
        val body = buildString {
            append("Auto-opened TeleBirr for ").append(amount.toInt()).append(" ETB")
            receiverNumber?.let { append(" → ").append(it) }
            append(". Hands-free fill active.")
        }
        show(context, CHANNEL_WITHDRAWAL, 2005, "Auto payout started", body)
    }

    fun notifyAutoPayoutFailed(context: Context, detail: String) {
        ensureChannels(context)
        show(context, CHANNEL_ALERT, 2006, "Auto payout failed", detail.take(160))
    }

    fun notifyPayoutStep(context: Context, stepNumber: Int, totalSteps: Int, stepTitle: String) {
        ensureChannels(context)
        show(
            context,
            CHANNEL_WITHDRAWAL,
            2009,
            "Payout step $stepNumber/$totalSteps",
            stepTitle,
        )
    }

    fun notifyPayoutStepStuck(context: Context, stepTitle: String, stepNumber: Int) {
        ensureChannels(context)
        show(
            context,
            CHANNEL_ALERT,
            2010,
            "Skipped stuck step $stepNumber",
            "$stepTitle — edit labels in TeleBirr payout steps if this repeats.",
        )
    }

    fun notifyPayoutStepFailed(context: Context, stepTitle: String, stepNumber: Int, reason: String) {
        ensureChannels(context)
        show(
            context,
            CHANNEL_ALERT,
            2011,
            "Payout stopped at step $stepNumber",
            "$stepTitle — ${reason.take(140)}",
        )
    }

    fun notifySyncFailed(context: Context, detail: String) {
        ensureChannels(context)
        show(context, CHANNEL_ALERT, 2007, "Gateway sync failed", detail.take(200))
    }

    fun notifyPayoutReady(context: Context, amount: Double, receiverNumber: String?, playerName: String?) {
        ensureChannels(context)
        val body = buildString {
            append("Tap to open TeleBirr for ").append(amount.toInt()).append(" ETB")
            receiverNumber?.let { append(" → ").append(it) }
            playerName?.let { append(" (").append(it).append(")") }
        }
        val open = PendingIntent.getActivity(
            context,
            2008,
            Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                putExtra(MainActivity.EXTRA_PROCESS_QUEUED_PAYOUT, true)
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val notification = NotificationCompat.Builder(context, CHANNEL_WITHDRAWAL)
            .setSmallIcon(R.drawable.ic_launcher_foreground)
            .setContentTitle("Payout ready — open TeleBirr")
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setContentIntent(open)
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .build()
        context.getSystemService(NotificationManager::class.java).notify(2008, notification)
    }

    private fun show(context: Context, channel: String, id: Int, title: String, body: String) {
        val open = PendingIntent.getActivity(
            context,
            id,
            Intent(context, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val notification = NotificationCompat.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_launcher_foreground)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setContentIntent(open)
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .build()
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.notify(id, notification)
    }
}
