package com.bingochamp.gateway.payout

import android.content.ComponentName
import android.content.Context
import android.provider.Settings
import android.text.TextUtils

object HandsFreePayoutHelper {
    fun isAccessibilityEnabled(context: Context): Boolean {
        val enabled = Settings.Secure.getString(
            context.contentResolver,
            Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES,
        ) ?: return false
        val expected = ComponentName(
            context.packageName,
            TelebirrPayoutAccessibilityService::class.java.name,
        ).flattenToString()
        return parseServices(enabled).any { it.equals(expected, ignoreCase = true) }
    }

    fun readinessMessage(context: Context, handsFreeEnabled: Boolean, pinSet: Boolean): String {
        if (!handsFreeEnabled) return "Hands-free off — enable below and save."
        if (!pinSet) return "Enter TeleBirr PIN in Settings and tap Save."
        if (!isAccessibilityEnabled(context)) {
            return "Sideloaded app — open app settings, allow restricted settings, then enable accessibility."
        }
        return "Hands-free ready — edit payout steps below if TeleBirr labels differ on your phone."
    }

    fun canRun(context: Context, handsFreeEnabled: Boolean, pinSet: Boolean): Boolean {
        return handsFreeEnabled && pinSet && isAccessibilityEnabled(context)
    }

    private fun parseServices(raw: String): List<String> =
        raw.split(':').map { it.trim() }.filter { it.isNotEmpty() && !TextUtils.isEmpty(it) }
}
