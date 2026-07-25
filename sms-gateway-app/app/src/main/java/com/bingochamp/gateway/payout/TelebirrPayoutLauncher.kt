package com.bingochamp.gateway.payout

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import com.bingochamp.gateway.prefs.GatewayPreferences

data class TelebirrLaunchResult(
    val launched: Boolean,
    val clipboardCopied: Boolean,
    val message: String
)

object TelebirrPayoutLauncher {
    /** Known TeleBirr package IDs — newest SuperApp first. */
    private val TELEBIRR_PACKAGES = listOf(
        "cn.tydic.ethiopay",
        "com.ethiotelecom.telebirr",
        "cn.tydic.ethiopia.telebirr",
        "et.telebirr.customer",
    )

    fun launch(
        context: Context,
        receiver: String,
        amount: Double,
        receiverName: String?,
        withdrawalId: String? = null,
        handsFree: Boolean = false,
        telebirrPin: String = "",
    ): TelebirrLaunchResult {
        val normalizedReceiver = EthiopianPhone.forTelebirr(receiver)
        if (normalizedReceiver.isBlank()) {
            return TelebirrLaunchResult(false, false, "Receiver number missing")
        }

        val amountLabel = "${amount.toInt()} ETB"
        val nameLabel = receiverName?.trim().orEmpty().ifBlank { "Player" }

        val handsFreeReady = handsFree &&
            telebirrPin.isNotBlank() &&
            HandsFreePayoutHelper.isAccessibilityEnabled(context)

        if (!handsFreeReady) {
            copyToClipboard(context, normalizedReceiver, nameLabel, amountLabel)
        }

        if (handsFreeReady && !withdrawalId.isNullOrBlank()) {
            val flowSteps = TelebirrFlowStore.load(context).map { it.copy() }
            val session = PayoutAutomationSession(
                withdrawalId = withdrawalId,
                receiver = normalizedReceiver,
                amount = amount,
                receiverName = nameLabel,
                pin = telebirrPin,
                flowSteps = flowSteps,
            )
            PayoutAutomationCoordinator.arm(session)
            flowSteps.firstOrNull { it.enabled }?.let { first ->
                PayoutAutomationCoordinator.notifyStepProgress(context, session, first)
            }
        }

        val pkg = findTelebirrPackage(context)
        if (pkg == null) {
            if (handsFreeReady) {
                PayoutAutomationCoordinator.disarm(withdrawalId)
            }
            return TelebirrLaunchResult(
                launched = false,
                clipboardCopied = true,
                message = "TeleBirr not detected — install TeleBirr, then try again. Payout details copied.",
            )
        }

        GatewayPreferences(context).setTelebirrPackageId(pkg)
        val launchContext = if (context is Activity) context else context.applicationContext
        val newTask = launchContext !is Activity

        if (tryLaunchPackage(launchContext, pkg, newTask)) {
            return successResult(handsFreeReady, amountLabel, nameLabel, normalizedReceiver)
        }

        for (deepLink in telebirrDeepLinks(pkg)) {
            if (tryLaunchDeepLink(launchContext, deepLink, newTask)) {
                return successResult(handsFreeReady, amountLabel, nameLabel, normalizedReceiver)
            }
        }

        if (handsFreeReady) {
            PayoutAutomationCoordinator.disarm(withdrawalId)
        }

        return TelebirrLaunchResult(
            launched = false,
            clipboardCopied = true,
            message = "Could not open TeleBirr — payout details copied. Send $amountLabel to $nameLabel manually.",
        )
    }

    private fun successResult(
        handsFreeReady: Boolean,
        amountLabel: String,
        nameLabel: String,
        normalizedReceiver: String,
    ): TelebirrLaunchResult {
        val message = if (handsFreeReady) {
            "TeleBirr opened — hands-free filling phone, amount, and PIN for $amountLabel."
        } else {
            "TeleBirr opened — phone, name, and amount copied. Send $amountLabel to $nameLabel ($normalizedReceiver)."
        }
        return TelebirrLaunchResult(launched = true, clipboardCopied = !handsFreeReady, message = message)
    }

    private fun tryLaunchPackage(context: Context, pkg: String, newTask: Boolean): Boolean {
        val launchIntent = context.packageManager.getLaunchIntentForPackage(pkg) ?: return false
        if (newTask) launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return runCatching {
            context.startActivity(launchIntent)
            true
        }.getOrDefault(false)
    }

    private fun telebirrDeepLinks(pkg: String): List<String> = listOf(
        "intent://telebirr#Intent;package=$pkg;scheme=telebirr;end",
        "intent://telebirr#Intent;package=$pkg;end",
        "telebirr://",
        "ethiopay://",
    )

    private fun tryLaunchDeepLink(context: Context, url: String, newTask: Boolean): Boolean {
        val intent = runCatching {
            if (url.startsWith("intent:")) {
                Intent.parseUri(url, Intent.URI_INTENT_SCHEME)
            } else {
                Intent(Intent.ACTION_VIEW, Uri.parse(url))
            }
        }.getOrNull() ?: return false
        if (newTask) intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return runCatching {
            context.startActivity(intent)
            true
        }.getOrDefault(false)
    }

    private fun findTelebirrPackage(context: Context): String? {
        val pm = context.packageManager
        for (pkg in TELEBIRR_PACKAGES) {
            if (pm.getLaunchIntentForPackage(pkg) != null) return pkg
        }
        return discoverTelebirrPackage(pm)
    }

    private fun discoverTelebirrPackage(pm: PackageManager): String? {
        val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        val apps = pm.queryIntentActivities(intent, PackageManager.MATCH_DEFAULT_ONLY)
        for (resolve in apps) {
            val pkg = resolve.activityInfo.packageName.lowercase()
            val label = runCatching { resolve.loadLabel(pm).toString().lowercase() }.getOrDefault("")
            if (
                pkg.contains("telebirr") ||
                pkg.contains("ethiopay") ||
                label.contains("telebirr")
            ) {
                return resolve.activityInfo.packageName
            }
        }
        return null
    }

    private fun copyToClipboard(context: Context, receiver: String, receiverName: String, amountLabel: String) {
        val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        clipboard.setPrimaryClip(
            ClipData.newPlainText(
                "TeleBirr payout",
                "Phone: $receiver\nName: $receiverName\nAmount: $amountLabel"
            )
        )
    }
}
