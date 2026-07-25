package com.bingochamp.gateway.prefs

import android.content.Context
import android.net.Uri
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.bingochamp.gateway.payout.ActivePayoutSession
import com.bingochamp.gateway.payout.QueuedPayout

class GatewayPreferences(context: Context) {
    private val appContext = context.applicationContext
    private val prefs by lazy {
        val masterKey = MasterKey.Builder(appContext)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()
        EncryptedSharedPreferences.create(
            appContext,
            FILE_NAME,
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        )
    }

    fun isGatewayEnabled(): Boolean = prefs.getBoolean(KEY_ENABLED, false)

    fun setGatewayEnabled(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_ENABLED, enabled).apply()
    }

    fun getWebhookUrl(): String = prefs.getString(KEY_WEBHOOK_URL, DEFAULT_WEBHOOK) ?: DEFAULT_WEBHOOK

    fun setWebhookUrl(url: String) {
        prefs.edit().putString(KEY_WEBHOOK_URL, url.trim()).apply()
        syncDerivedUrlsFromWebhook()
    }

    fun getHeartbeatUrl(): String {
        val webhook = getWebhookUrl().trim()
        deriveSiblingUrl(webhook, "/inbound", "/heartbeat")
            ?.let { return it }
        deriveSiblingUrl(webhook, "/telebirr", "/heartbeat")
            ?.let { return it }
        val saved = prefs.getString(KEY_HEARTBEAT_URL, "")?.trim().orEmpty()
        if (saved.startsWith("http")) return saved
        return DEFAULT_HEARTBEAT
    }

    fun setHeartbeatUrl(url: String) {
        prefs.edit().putString(KEY_HEARTBEAT_URL, url.trim()).apply()
    }

    fun getSecret(): String = prefs.getString(KEY_SECRET, "") ?: ""

    fun setSecret(secret: String) {
        prefs.edit().putString(KEY_SECRET, secret.trim()).apply()
    }

    fun getDeviceId(): String = prefs.getString(KEY_DEVICE_ID, DEFAULT_DEVICE) ?: DEFAULT_DEVICE

    fun setDeviceId(deviceId: String) {
        prefs.edit().putString(KEY_DEVICE_ID, deviceId.trim()).apply()
    }

    fun getDeviceLabel(): String = prefs.getString(KEY_DEVICE_LABEL, "") ?: ""

    fun setDeviceLabel(label: String) {
        prefs.edit().putString(KEY_DEVICE_LABEL, label.trim()).apply()
    }

    fun getTelebirrSenders(): List<String> = parseList(prefs.getString(KEY_TELEBIRR_SENDERS, DEFAULT_TELEBIRR))

    fun setTelebirrSenders(senders: List<String>) {
        prefs.edit().putString(KEY_TELEBIRR_SENDERS, senders.joinToString(",")).apply()
    }

    fun getCbeSenders(): List<String> = parseList(prefs.getString(KEY_CBE_SENDERS, DEFAULT_CBE))

    fun setCbeSenders(senders: List<String>) {
        prefs.edit().putString(KEY_CBE_SENDERS, senders.joinToString(",")).apply()
    }

    fun isTelebirrEnabled(): Boolean = prefs.getBoolean(KEY_TELEBIRR_ENABLED, true)

    fun setTelebirrEnabled(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_TELEBIRR_ENABLED, enabled).apply()
    }

    fun isCbeEnabled(): Boolean = prefs.getBoolean(KEY_CBE_ENABLED, true)

    fun setCbeEnabled(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_CBE_ENABLED, enabled).apply()
    }

    fun getSimSubscriptionId(): Int = prefs.getInt(KEY_SIM_SUBSCRIPTION_ID, -1)

    fun setSimSubscriptionId(id: Int) {
        prefs.edit().putInt(KEY_SIM_SUBSCRIPTION_ID, id).apply()
    }

    fun getLastDeliverySummary(): String = prefs.getString(KEY_LAST_DELIVERY, "") ?: ""

    fun setLastDeliverySummary(summary: String) {
        prefs.edit().putString(KEY_LAST_DELIVERY, summary).apply()
    }

    fun getDashboardUrl(): String {
        val webhook = getWebhookUrl().trim()
        deriveSiblingUrl(webhook, "/inbound", "/dashboard")
            ?.let { return it }
        deriveSiblingUrl(webhook, "/telebirr", "/dashboard")
            ?.let { return it }
        val saved = prefs.getString(KEY_DASHBOARD_URL, "")?.trim().orEmpty()
        if (saved.startsWith("http")) return stripQuery(saved)
        deriveSiblingUrl(getHeartbeatUrl(), "/heartbeat", "/dashboard")
            ?.let { return it }
        if (webhook.startsWith("http") && webhook.contains("/webhooks/sms")) {
            return webhook.substringBefore("/webhooks/sms").trimEnd('/') + "/webhooks/sms/dashboard"
        }
        return ""
    }

    /** Base URL for SMS gateway API, e.g. https://host/webhooks/sms */
    fun getSmsWebhookBase(): String {
        val dashboard = getDashboardUrl()
        if (dashboard.contains("/dashboard")) {
            return dashboard.substringBefore("/dashboard").trimEnd('/')
        }
        val webhook = getWebhookUrl().trim()
        for (suffix in listOf("/inbound", "/telebirr", "/heartbeat", "/dashboard")) {
            if (webhook.contains(suffix)) {
                return webhook.substringBefore(suffix).trimEnd('/')
            }
        }
        if (webhook.startsWith("http") && webhook.contains("/webhooks/sms")) {
            return webhook.substringBefore("/webhooks/sms").trimEnd('/') + "/webhooks/sms"
        }
        return ""
    }

    fun getAppUpdateUrl(): String {
        val saved = prefs.getString(KEY_UPDATE_CHECK_URL, "")?.trim().orEmpty()
        if (saved.startsWith("http")) return saved
        val base = getSmsWebhookBase()
        return if (base.startsWith("http")) {
            "$base/app/update"
        } else {
            DEFAULT_UPDATE_CHECK_URL
        }
    }

    fun setAppUpdateCheckUrl(url: String) {
        prefs.edit().putString(KEY_UPDATE_CHECK_URL, url.trim()).apply()
    }

    fun getApkDownloadUrl(): String {
        val saved = prefs.getString(KEY_APK_DOWNLOAD_URL, "")?.trim().orEmpty()
        if (saved.startsWith("http")) return saved
        val base = getSmsWebhookBase()
        return if (base.startsWith("http")) {
            "$base/app/apk"
        } else {
            DEFAULT_APK_DOWNLOAD_URL
        }
    }

    fun setApkDownloadUrl(url: String) {
        prefs.edit().putString(KEY_APK_DOWNLOAD_URL, url.trim()).apply()
    }

    /** Fill dashboard/heartbeat/update URLs from webhook when QR did not set them. */
    fun syncDerivedUrlsFromWebhook() {
        val webhook = getWebhookUrl().trim()
        if (!webhook.startsWith("http")) return
        val dashboard = deriveSiblingUrl(webhook, "/inbound", "/dashboard")
            ?: deriveSiblingUrl(webhook, "/telebirr", "/dashboard")
        val heartbeat = deriveSiblingUrl(webhook, "/inbound", "/heartbeat")
            ?: deriveSiblingUrl(webhook, "/telebirr", "/heartbeat")
        val editor = prefs.edit()
        if (dashboard != null) editor.putString(KEY_DASHBOARD_URL, dashboard)
        if (heartbeat != null) editor.putString(KEY_HEARTBEAT_URL, heartbeat)
        val base = when {
            dashboard != null && dashboard.contains("/dashboard") ->
                dashboard.substringBefore("/dashboard").trimEnd('/')
            webhook.contains("/inbound") ->
                webhook.substringBefore("/inbound").trimEnd('/')
            webhook.contains("/telebirr") ->
                webhook.substringBefore("/telebirr").trimEnd('/')
            else -> ""
        }
        if (base.startsWith("http")) {
            editor.putString(KEY_UPDATE_CHECK_URL, "$base/app/update")
            editor.putString(KEY_APK_DOWNLOAD_URL, "$base/app/apk")
        }
        editor.apply()
    }

    /** Replace stale LAN defaults on phones that were never paired. */
    fun migrateUnconfiguredLanDefaults() {
        val secret = getSecret()
        if (secret.isNotBlank()) return
        val webhook = prefs.getString(KEY_WEBHOOK_URL, DEFAULT_WEBHOOK)?.trim().orEmpty()
        if (!looksLikeUnreachableDevUrl(webhook)) return
        applyProductionDefaults()
    }

    fun normalizeProductionWebhookUrls(): Boolean {
        val candidates = listOf(
            getWebhookUrl().trim(),
            getHeartbeatUrl().trim(),
            getDashboardUrl().trim(),
            getAppUpdateUrl().trim(),
            getApkDownloadUrl().trim(),
        ).filter { it.startsWith("http") }
        if (candidates.isEmpty()) return false
        val needsFix = candidates.any { url ->
            val uri = runCatching { Uri.parse(url) }.getOrNull() ?: return@any false
            val host = uri.host?.lowercase().orEmpty()
            looksLikeUnreachableDevUrl(url) ||
                (isProductionHost(host) && (uri.scheme.equals("http", ignoreCase = true) || uri.port == 3001))
        }
        if (!needsFix) return false
        applyProductionDefaults()
        return true
    }

    /** Fix truncated paths like /webhook instead of /webhooks/sms/inbound. */
    fun normalizeMalformedWebhookUrls(): Boolean {
        val candidates = listOf(
            getWebhookUrl().trim(),
            getHeartbeatUrl().trim(),
            getDashboardUrl().trim(),
        ).filter { it.startsWith("http") }
        val malformed = candidates.any { url ->
            isProductionHost(runCatching { Uri.parse(url).host?.lowercase().orEmpty() }.getOrElse { "" }) &&
                !url.contains("/webhooks/sms/")
        }
        if (!malformed) return false
        applyProductionDefaults()
        return true
    }

    private fun applyProductionDefaults() {
        setWebhookUrl(DEFAULT_WEBHOOK)
        setHeartbeatUrl(DEFAULT_HEARTBEAT)
        setDashboardUrl(DEFAULT_DASHBOARD)
        setAppUpdateCheckUrl(DEFAULT_UPDATE_CHECK_URL)
        setApkDownloadUrl(DEFAULT_APK_DOWNLOAD_URL)
    }

    private fun looksLikeUnreachableDevUrl(webhook: String): Boolean {
        return webhook.contains("192.168.") ||
            webhook.contains("localhost") ||
            webhook.contains("127.0.0.1") ||
            webhook == LEGACY_LAN_WEBHOOK ||
            (isProductionHost(
                runCatching { Uri.parse(webhook).host?.lowercase().orEmpty() }.getOrElse { "" },
            ) && (webhook.contains(":3001") || webhook.startsWith("http://")))
    }

    private fun isProductionHost(host: String): Boolean {
        return host == "bingochampgame.lat" || host == "www.bingochampgame.lat"
    }

    private fun deriveSiblingUrl(raw: String, fromPath: String, toPath: String): String? {
        val url = raw.trim()
        if (!url.startsWith("http")) return null
        val bare = stripQuery(url)
        val idx = bare.indexOf(fromPath)
        if (idx < 0) return null
        return bare.substring(0, idx).trimEnd('/') + toPath
    }

    private fun stripQuery(url: String): String {
        val q = url.indexOf('?')
        return if (q >= 0) url.substring(0, q) else url
    }

    fun getActivePayout(): ActivePayoutSession? {
        val id = prefs.getString(KEY_ACTIVE_PAYOUT_ID, "") ?: ""
        if (id.isBlank()) return null
        val receiver = prefs.getString(KEY_ACTIVE_PAYOUT_RECEIVER, "") ?: ""
        val amount = prefs.getFloat(KEY_ACTIVE_PAYOUT_AMOUNT, 0f).toDouble()
        val startedAt = prefs.getLong(KEY_ACTIVE_PAYOUT_STARTED, 0L)
        if (startedAt <= 0L) return null
        return ActivePayoutSession(id, amount, receiver, startedAt)
    }

    fun getActivePayoutId(): String = prefs.getString(KEY_ACTIVE_PAYOUT_ID, "") ?: ""

    fun setActivePayout(withdrawalId: String, amount: Double, receiverNumber: String) {
        prefs.edit()
            .putString(KEY_ACTIVE_PAYOUT_ID, withdrawalId)
            .putFloat(KEY_ACTIVE_PAYOUT_AMOUNT, amount.toFloat())
            .putString(KEY_ACTIVE_PAYOUT_RECEIVER, receiverNumber)
            .putLong(KEY_ACTIVE_PAYOUT_STARTED, System.currentTimeMillis())
            .apply()
    }

    fun clearActivePayout() {
        prefs.edit()
            .remove(KEY_ACTIVE_PAYOUT_ID)
            .remove(KEY_ACTIVE_PAYOUT_AMOUNT)
            .remove(KEY_ACTIVE_PAYOUT_RECEIVER)
            .remove(KEY_ACTIVE_PAYOUT_STARTED)
            .apply()
    }

    fun setQueuedPayout(withdrawalId: String, amount: Double, receiverNumber: String, playerName: String) {
        prefs.edit()
            .putString(KEY_QUEUED_PAYOUT_ID, withdrawalId)
            .putFloat(KEY_QUEUED_PAYOUT_AMOUNT, amount.toFloat())
            .putString(KEY_QUEUED_PAYOUT_RECEIVER, receiverNumber)
            .putString(KEY_QUEUED_PAYOUT_NAME, playerName)
            .apply()
    }

    fun getQueuedPayout(): QueuedPayout? {
        val id = prefs.getString(KEY_QUEUED_PAYOUT_ID, "")?.trim().orEmpty()
        if (id.isBlank()) return null
        val receiver = prefs.getString(KEY_QUEUED_PAYOUT_RECEIVER, "")?.trim().orEmpty()
        val amount = prefs.getFloat(KEY_QUEUED_PAYOUT_AMOUNT, 0f).toDouble()
        val name = prefs.getString(KEY_QUEUED_PAYOUT_NAME, "")?.trim().orEmpty()
        if (receiver.isBlank() || amount <= 0) return null
        return QueuedPayout(id, amount, receiver, name.ifBlank { "Player" })
    }

    fun clearQueuedPayout() {
        prefs.edit()
            .remove(KEY_QUEUED_PAYOUT_ID)
            .remove(KEY_QUEUED_PAYOUT_AMOUNT)
            .remove(KEY_QUEUED_PAYOUT_RECEIVER)
            .remove(KEY_QUEUED_PAYOUT_NAME)
            .apply()
    }

    fun setDashboardUrl(url: String) {
        prefs.edit().putString(KEY_DASHBOARD_URL, url.trim()).apply()
    }

    fun getLastPendingWithdrawalCount(): Int = prefs.getInt(KEY_LAST_WITHDRAWAL_COUNT, 0)

    fun setLastPendingWithdrawalCount(count: Int) {
        prefs.edit().putInt(KEY_LAST_WITHDRAWAL_COUNT, count).apply()
    }

    fun getLastHeartbeatAt(): Long = prefs.getLong(KEY_LAST_HEARTBEAT_AT, 0L)

    fun setLastHeartbeatAt(at: Long) {
        prefs.edit().putLong(KEY_LAST_HEARTBEAT_AT, at).apply()
    }

    fun getLastDashboardSyncAt(): Long = prefs.getLong(KEY_LAST_DASHBOARD_SYNC, 0L)

    fun setLastDashboardSyncAt(at: Long) {
        prefs.edit().putLong(KEY_LAST_DASHBOARD_SYNC, at).apply()
    }

    fun isAutoPayoutEnabled(): Boolean = prefs.getBoolean(KEY_AUTO_PAYOUT_ENABLED, true)

    fun setAutoPayoutEnabled(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_AUTO_PAYOUT_ENABLED, enabled).apply()
    }

    fun isServerAutoPayoutEnabled(): Boolean = prefs.getBoolean(KEY_SERVER_AUTO_PAYOUT_ENABLED, true)

    fun getServerAutoPayoutMaxEtb(): Double =
        prefs.getFloat(KEY_SERVER_AUTO_PAYOUT_MAX, 1000f).toDouble()

    fun setServerAutoPayoutPolicy(enabled: Boolean, maxEtb: Double) {
        prefs.edit()
            .putBoolean(KEY_SERVER_AUTO_PAYOUT_ENABLED, enabled)
            .putFloat(KEY_SERVER_AUTO_PAYOUT_MAX, maxEtb.toFloat())
            .apply()
    }

    fun getLastAutoPayoutAt(): Long = prefs.getLong(KEY_LAST_AUTO_PAYOUT_AT, 0L)

    fun setLastAutoPayoutAt(at: Long) {
        prefs.edit().putLong(KEY_LAST_AUTO_PAYOUT_AT, at).apply()
    }

    fun isHandsFreePayoutEnabled(): Boolean = prefs.getBoolean(KEY_HANDS_FREE_PAYOUT, true)

    fun setHandsFreePayoutEnabled(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_HANDS_FREE_PAYOUT, enabled).apply()
    }

    fun getTelebirrPin(): String = prefs.getString(KEY_TELEBIRR_PIN, "") ?: ""

    fun setTelebirrPin(pin: String) {
        prefs.edit().putString(KEY_TELEBIRR_PIN, pin.trim()).apply()
    }

    fun getTelebirrFlowStepsJson(): String = prefs.getString(KEY_TELEBIRR_FLOW_STEPS, "") ?: ""

    fun setTelebirrFlowStepsJson(json: String) {
        prefs.edit().putString(KEY_TELEBIRR_FLOW_STEPS, json).commit()
    }

    fun getTelebirrPackageId(): String = prefs.getString(KEY_TELEBIRR_PACKAGE_ID, "") ?: ""

    fun setTelebirrPackageId(packageId: String) {
        prefs.edit().putString(KEY_TELEBIRR_PACKAGE_ID, packageId.trim()).apply()
    }

    fun getTelebirrLastScreenLabels(): String = prefs.getString(KEY_TELEBIRR_LAST_SCREEN_LABELS, "") ?: ""

    fun setTelebirrLastScreenLabels(labels: String) {
        prefs.edit().putString(KEY_TELEBIRR_LAST_SCREEN_LABELS, labels.trim()).apply()
    }

    fun getTelebirrLastScreenTitle(): String = prefs.getString(KEY_TELEBIRR_LAST_SCREEN_TITLE, "") ?: ""

    fun setTelebirrLastScreenTitle(title: String) {
        prefs.edit().putString(KEY_TELEBIRR_LAST_SCREEN_TITLE, title.trim()).apply()
    }

    fun hasTelebirrPin(): Boolean = getTelebirrPin().isNotBlank()

    fun isSenderAllowed(sender: String): Boolean {
        val normalized = sender.lowercase()
        val telebirrOk = isTelebirrEnabled() && getTelebirrSenders().any { matchesSender(normalized, it) }
        val cbeOk = isCbeEnabled() && getCbeSenders().any { matchesSender(normalized, it) }
        return telebirrOk || cbeOk
    }

    fun isSimAllowed(subscriptionId: Int?): Boolean {
        val filter = getSimSubscriptionId()
        if (filter < 0) return true
        if (subscriptionId == null) return true
        return subscriptionId == filter
    }

    /** All SIM subscription IDs this device monitors (for multi-SIM heartbeat). */
    fun getMonitoredSimSubscriptionIds(): List<Int> {
        val filter = getSimSubscriptionId()
        if (filter >= 0) return listOf(filter)
        val raw = prefs.getString(KEY_MONITORED_SIM_IDS, "")?.trim().orEmpty()
        if (raw.isNotBlank()) {
            return raw.split(",").mapNotNull { it.trim().toIntOrNull() }.distinct()
        }
        return listOf(-1)
    }

    fun setMonitoredSimSubscriptionIds(ids: List<Int>) {
        val normalized = ids.filter { it >= 0 }.distinct()
        prefs.edit()
            .putString(KEY_MONITORED_SIM_IDS, normalized.joinToString(","))
            .apply()
    }

    private fun matchesSender(normalizedSender: String, entry: String): Boolean {
        val needle = entry.trim().lowercase()
        return needle.isNotEmpty() && (normalizedSender == needle || normalizedSender.contains(needle))
    }

    private fun parseList(raw: String?): List<String> {
        if (raw.isNullOrBlank()) return emptyList()
        return raw
            .split(',', '\n', ';')
            .map { it.trim() }
            .filter { it.isNotEmpty() }
    }

    companion object {
        private const val FILE_NAME = "gateway_secure_prefs"
        private const val KEY_ENABLED = "gateway_enabled"
        private const val KEY_WEBHOOK_URL = "webhook_url"
        private const val KEY_HEARTBEAT_URL = "heartbeat_url"
        private const val KEY_SECRET = "secret"
        private const val KEY_DEVICE_ID = "device_id"
        private const val KEY_DEVICE_LABEL = "device_label"
        private const val KEY_TELEBIRR_SENDERS = "telebirr_senders"
        private const val KEY_CBE_SENDERS = "cbe_senders"
        private const val KEY_TELEBIRR_ENABLED = "telebirr_enabled"
        private const val KEY_CBE_ENABLED = "cbe_enabled"
        private const val KEY_SIM_SUBSCRIPTION_ID = "sim_subscription_id"
        private const val KEY_MONITORED_SIM_IDS = "monitored_sim_ids"
        private const val KEY_LAST_DELIVERY = "last_delivery"
        private const val KEY_DASHBOARD_URL = "dashboard_url"
        private const val KEY_UPDATE_CHECK_URL = "update_check_url"
        private const val KEY_APK_DOWNLOAD_URL = "apk_download_url"
        private const val KEY_LAST_WITHDRAWAL_COUNT = "last_withdrawal_count"
        private const val KEY_LAST_HEARTBEAT_AT = "last_heartbeat_at"
        private const val KEY_LAST_DASHBOARD_SYNC = "last_dashboard_sync"
        private const val KEY_ACTIVE_PAYOUT_ID = "active_payout_id"
        private const val KEY_ACTIVE_PAYOUT_AMOUNT = "active_payout_amount"
        private const val KEY_ACTIVE_PAYOUT_RECEIVER = "active_payout_receiver"
        private const val KEY_ACTIVE_PAYOUT_STARTED = "active_payout_started"
        private const val KEY_AUTO_PAYOUT_ENABLED = "auto_payout_enabled"
        private const val KEY_SERVER_AUTO_PAYOUT_ENABLED = "server_auto_payout_enabled"
        private const val KEY_SERVER_AUTO_PAYOUT_MAX = "server_auto_payout_max"
        private const val KEY_LAST_AUTO_PAYOUT_AT = "last_auto_payout_at"
        private const val KEY_HANDS_FREE_PAYOUT = "hands_free_payout"
        private const val KEY_TELEBIRR_PIN = "telebirr_pin"
        private const val KEY_TELEBIRR_FLOW_STEPS = "telebirr_flow_steps"
        private const val KEY_TELEBIRR_PACKAGE_ID = "telebirr_package_id"
        private const val KEY_TELEBIRR_LAST_SCREEN_LABELS = "telebirr_last_screen_labels"
        private const val KEY_TELEBIRR_LAST_SCREEN_TITLE = "telebirr_last_screen_title"
        private const val KEY_QUEUED_PAYOUT_ID = "queued_payout_id"
        private const val KEY_QUEUED_PAYOUT_AMOUNT = "queued_payout_amount"
        private const val KEY_QUEUED_PAYOUT_RECEIVER = "queued_payout_receiver"
        private const val KEY_QUEUED_PAYOUT_NAME = "queued_payout_name"

        const val PRODUCTION_HOST = "https://bingochampgame.lat"
        const val DEFAULT_WEBHOOK = "$PRODUCTION_HOST/webhooks/sms/inbound"
        const val DEFAULT_HEARTBEAT = "$PRODUCTION_HOST/webhooks/sms/heartbeat"
        const val DEFAULT_DASHBOARD = "$PRODUCTION_HOST/webhooks/sms/dashboard"
        const val DEFAULT_UPDATE_CHECK_URL = "$PRODUCTION_HOST/webhooks/sms/app/update"
        const val DEFAULT_APK_DOWNLOAD_URL = "$PRODUCTION_HOST/webhooks/sms/app/apk"
        const val LEGACY_LAN_WEBHOOK = "http://192.168.1.4:3001/webhooks/sms/inbound"
        const val DEFAULT_DEVICE = "merchant-sim-1"
        const val DEFAULT_TELEBIRR = "127,Telebirr"
        const val DEFAULT_CBE = "CBE,8080"
    }
}
