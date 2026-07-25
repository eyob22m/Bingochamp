package com.bingochamp.gateway.network

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.concurrent.TimeUnit

data class WebhookResult(
    val httpCode: Int,
    val responseBody: String,
    val success: Boolean,
    val storedOnServer: Boolean = false,
)

class WebhookClient {
    private val client = OkHttpClient.Builder()
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .writeTimeout(20, TimeUnit.SECONDS)
        .callTimeout(35, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)
        .build()

    fun post(
        webhookUrl: String,
        secret: String,
        message: String,
        sender: String,
        timestamp: Long,
        deviceId: String,
        parsedProvider: String? = null,
        parsedTxnId: String? = null,
        parsedAmountEtb: Double? = null,
    ): WebhookResult {
        val json = JSONObject()
            .put("message", message)
            .put("sender", sender)
            .put("timestamp", timestamp)
            .put("deviceId", deviceId)
        if (!parsedProvider.isNullOrBlank()) json.put("parsedProvider", parsedProvider)
        if (!parsedTxnId.isNullOrBlank()) json.put("parsedTxnId", parsedTxnId)
        if (parsedAmountEtb != null && parsedAmountEtb > 0) json.put("parsedAmountEtb", parsedAmountEtb)

        return postJsonWithRetry(webhookUrl, secret, json, attempts = 3)
    }

    fun postHeartbeat(
        heartbeatUrl: String,
        secret: String,
        payload: JSONObject
    ): WebhookResult {
        return postJsonWithRetry(heartbeatUrl, secret, payload, attempts = 2)
    }

    fun ping(baseUrl: String): WebhookResult {
        val url = baseUrl.trim().trimEnd('/') + "/health"
        return getWithRetry(url, secret = null, attempts = 2)
    }

    fun fetchDashboard(dashboardUrl: String, secret: String, deviceId: String): WebhookResult {
        val url = buildString {
            append(dashboardUrl.trim())
            if (!dashboardUrl.contains("?")) append("?deviceId=").append(deviceId)
            else append("&deviceId=").append(deviceId)
        }
        return getWithRetry(url, secret, attempts = 2)
    }

    fun fetchUrl(url: String): WebhookResult {
        return getWithRetry(url.trim(), secret = null, attempts = 1)
    }

    fun claimPayout(claimUrl: String, secret: String, deviceId: String): WebhookResult {
        val json = JSONObject().put("deviceId", deviceId)
        return postJsonWithRetry(claimUrl, secret, json, attempts = 2)
    }

    fun releasePayout(releaseUrl: String, secret: String, deviceId: String): WebhookResult {
        val json = JSONObject().put("deviceId", deviceId)
        return postJsonWithRetry(releaseUrl, secret, json, attempts = 2)
    }

    private fun postJsonWithRetry(url: String, secret: String, json: JSONObject, attempts: Int): WebhookResult {
        var last = WebhookResult(0, "No attempt", false)
        repeat(attempts.coerceAtLeast(1)) { i ->
            last = postJson(url, secret, json)
            if (last.success || last.httpCode in 400..499) return last
            if (i < attempts - 1) Thread.sleep(400L * (i + 1))
        }
        return last
    }

    private fun getWithRetry(url: String, secret: String?, attempts: Int): WebhookResult {
        var last = WebhookResult(0, "No attempt", false)
        repeat(attempts.coerceAtLeast(1)) { i ->
            last = get(url, secret)
            if (last.success || last.httpCode in 400..499) return last
            if (i < attempts - 1) Thread.sleep(350L * (i + 1))
        }
        return last
    }

    private fun get(url: String, secret: String?): WebhookResult {
        val builder = Request.Builder().url(url).get()
        if (!secret.isNullOrBlank()) builder.header("X-SMS-Gateway-Secret", secret)
        return try {
            client.newCall(builder.build()).execute().use { response ->
                val text = response.body?.string() ?: ""
                WebhookResult(response.code, text, response.isSuccessful)
            }
        } catch (e: Exception) {
            WebhookResult(0, e.message ?: e.javaClass.simpleName, false)
        }
    }

    private fun postJson(url: String, secret: String, json: JSONObject): WebhookResult {
        val body = json.toString().toRequestBody("application/json; charset=utf-8".toMediaType())
        val request = Request.Builder()
            .url(url)
            .post(body)
            .header("X-SMS-Gateway-Secret", secret)
            .header("Content-Type", "application/json")
            .build()

        return try {
            client.newCall(request).execute().use { response ->
                val text = response.body?.string() ?: ""
                val storedOnServer = isStoredOnServer(response.code, text)
                val ok = when {
                    response.code in 200..201 -> true
                    response.code == 202 -> !isIgnoredResponse(text)
                    else -> false
                }
                WebhookResult(response.code, text, ok, storedOnServer)
            }
        } catch (e: Exception) {
            WebhookResult(0, e.message ?: e.javaClass.simpleName, false, false)
        }
    }

    private fun isIgnoredResponse(body: String): Boolean {
        return runCatching {
            val json = JSONObject(body)
            json.optBoolean("ignored", false)
        }.getOrDefault(body.contains("\"ignored\":true", ignoreCase = true))
    }

    private fun isStoredOnServer(httpCode: Int, body: String): Boolean {
        if (httpCode !in 200..201) return false
        return runCatching {
            val json = JSONObject(body)
            json.optBoolean("stored", false) ||
                json.optBoolean("inserted", false) ||
                (json.optBoolean("ok", false) && json.has("txnId") && !json.optBoolean("ignored", false))
        }.getOrDefault(false)
    }
}
