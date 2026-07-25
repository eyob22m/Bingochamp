package com.bingochamp.gateway

import android.os.Bundle
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import com.bingochamp.gateway.prefs.GatewayPreferences
import com.google.zxing.integration.android.IntentIntegrator
import org.json.JSONObject

class PairScanActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val integrator = IntentIntegrator(this)
        integrator.setDesiredBarcodeFormats(IntentIntegrator.QR_CODE)
        integrator.setPrompt("Scan pairing QR from Bingo Champ admin")
        integrator.setBeepEnabled(false)
        integrator.setOrientationLocked(false)
        integrator.initiateScan()
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: android.content.Intent?) {
        val result = IntentIntegrator.parseActivityResult(requestCode, resultCode, data)
        if (result?.contents != null) {
            applyPairing(result.contents)
        } else {
            Toast.makeText(this, "Scan cancelled", Toast.LENGTH_SHORT).show()
        }
        finish()
        super.onActivityResult(requestCode, resultCode, data)
    }

    private fun applyPairing(raw: String) {
        try {
            val json = JSONObject(raw)
            val prefs = GatewayPreferences(this)
            json.optString("webhookUrl").takeIf { it.startsWith("http") }?.let { prefs.setWebhookUrl(it) }
            json.optString("heartbeatUrl").takeIf { it.startsWith("http") }?.let { prefs.setHeartbeatUrl(it) }
            json.optString("dashboardUrl").takeIf { it.startsWith("http") }?.let { prefs.setDashboardUrl(it) }
            json.optString("updateCheckUrl").takeIf { it.startsWith("http") }?.let { prefs.setAppUpdateCheckUrl(it) }
            json.optString("apkDownloadUrl").takeIf { it.startsWith("http") }?.let { prefs.setApkDownloadUrl(it) }
            json.optString("secret").takeIf { it.isNotBlank() }?.let { prefs.setSecret(it) }
            json.optString("deviceId").takeIf { it.isNotBlank() }?.let { prefs.setDeviceId(it) }
            json.optString("deviceLabel").takeIf { it.isNotBlank() }?.let { prefs.setDeviceLabel(it) }
            if (json.has("telebirrSenders")) {
                val arr = json.optJSONArray("telebirrSenders")
                if (arr != null) {
                    val list = (0 until arr.length()).map { arr.getString(it) }
                    prefs.setTelebirrSenders(list)
                }
            }
            if (json.has("cbeSenders")) {
                val arr = json.optJSONArray("cbeSenders")
                if (arr != null) {
                    val list = (0 until arr.length()).map { arr.getString(it) }
                    prefs.setCbeSenders(list)
                }
            }
            if (json.has("telebirrEnabled")) prefs.setTelebirrEnabled(json.optBoolean("telebirrEnabled", true))
            if (json.has("cbeEnabled")) prefs.setCbeEnabled(json.optBoolean("cbeEnabled", true))
            if (json.has("simSubscriptionId")) prefs.setSimSubscriptionId(json.optInt("simSubscriptionId", -1))
            prefs.syncDerivedUrlsFromWebhook()
            prefs.setGatewayEnabled(true)
            prefs.setTelebirrEnabled(true)
            prefs.setCbeEnabled(true)
            Toast.makeText(this, "Paired — gateway enabled", Toast.LENGTH_LONG).show()
        } catch (e: Exception) {
            Toast.makeText(this, "Invalid QR: ${e.message}", Toast.LENGTH_LONG).show()
        }
    }
}
