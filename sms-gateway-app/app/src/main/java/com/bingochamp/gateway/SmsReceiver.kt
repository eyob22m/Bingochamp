package com.bingochamp.gateway

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Telephony
import com.bingochamp.gateway.prefs.GatewayPreferences

class SmsReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return

        val messages = Telephony.Sms.Intents.getMessagesFromIntent(intent) ?: return
        if (messages.isEmpty()) return

        val sender = messages.firstOrNull()?.originatingAddress ?: return
        val body = messages.joinToString(separator = "") { it.messageBody ?: "" }
        val timestamp = messages.firstOrNull()?.timestampMillis ?: System.currentTimeMillis()
        val subscriptionId = readSubscriptionId(intent)

        GatewayController.onSmsReceived(sender, body, timestamp, subscriptionId)

        if (GatewayPreferences(context).isGatewayEnabled()) {
            GatewayForegroundService.start(context)
        }
    }

    private fun readSubscriptionId(intent: Intent): Int? {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.LOLLIPOP_MR1) return null
        val subIndex = intent.getIntExtra("android.telephony.extra.SUBSCRIPTION_INDEX", -1)
        if (subIndex >= 0) return subIndex
        val subscription = intent.getIntExtra("subscription", -1)
        if (subscription >= 0) return subscription
        return null
    }
}
