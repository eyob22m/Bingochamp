package com.bingochamp.gateway

import android.app.Application
import com.bingochamp.gateway.prefs.GatewayPreferences
import com.bingochamp.gateway.work.HeartbeatWorker
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

class BingoGatewayApp : Application() {
    private val appScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun onCreate() {
        super.onCreate()
        GatewayController.init(this)
        val prefs = GatewayPreferences(this)
        prefs.migrateUnconfiguredLanDefaults()
        prefs.normalizeMalformedWebhookUrls()
        prefs.normalizeProductionWebhookUrls()
        if (prefs.isGatewayEnabled()) {
            GatewayForegroundService.start(this)
            HeartbeatWorker.schedule(this)
            appScope.launch {
                GatewayController.sendHeartbeat()
                GatewayController.runPayoutWatchCycle()
            }
        } else {
            HeartbeatWorker.schedule(this)
        }
    }
}
