package com.bingochamp.gateway

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.bingochamp.gateway.prefs.GatewayPreferences
import com.bingochamp.gateway.work.HeartbeatWorker

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED) return
        val prefs = GatewayPreferences(context)
        if (prefs.isGatewayEnabled()) {
            GatewayForegroundService.start(context)
            HeartbeatWorker.schedule(context)
        }
    }
}
