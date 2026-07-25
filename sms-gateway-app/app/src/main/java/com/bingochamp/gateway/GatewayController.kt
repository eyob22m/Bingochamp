package com.bingochamp.gateway

import android.content.Context
import android.net.Uri
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.ProcessLifecycleOwner
import com.bingochamp.gateway.BuildConfig
import com.bingochamp.gateway.data.AppDatabase
import com.bingochamp.gateway.data.DeliveryLogEntity
import com.bingochamp.gateway.data.PendingPostEntity
import com.bingochamp.gateway.data.PostedTxnEntity
import com.bingochamp.gateway.network.WebhookClient
import com.bingochamp.gateway.parse.SmsParser
import com.bingochamp.gateway.prefs.GatewayPreferences
import com.bingochamp.gateway.notify.GatewayNotificationHelper
import com.bingochamp.gateway.payout.EthiopianPhone
import com.bingochamp.gateway.payout.HandsFreePayoutHelper
import com.bingochamp.gateway.payout.PayoutAutomationCoordinator
import com.bingochamp.gateway.payout.TelebirrPayoutLauncher
import com.bingochamp.gateway.ui.PendingDepositItem
import com.bingochamp.gateway.ui.PendingWithdrawalItem
import com.bingochamp.gateway.work.RetryPostsWorker
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.min
import kotlin.system.measureTimeMillis

data class GatewayDashboardResult(
    val deposits: List<PendingDepositItem>,
    val withdrawals: List<PendingWithdrawalItem>,
    val pendingDepositCount: Int = 0,
    val pendingWithdrawalCount: Int = 0,
    val transfersToday: Int = 0,
    val withdrawalsVerifiedToday: Int = 0,
    val serverTime: Long = 0,
    val autoPayoutEnabled: Boolean = false,
    val autoPayoutMaxEtb: Double = 0.0,
    val syncError: String? = null,
)

data class GatewayDailyStats(
    val sentToday: Int,
    val failedToday: Int,
    val queueSize: Int,
    val successRate: Int,
)

data class PayoutStartResult(
    val success: Boolean,
    val message: String,
    val launchRequest: PayoutLaunchRequest? = null,
)

data class PayoutLaunchRequest(
    val receiver: String,
    val amount: Double,
    val receiverName: String,
    val withdrawalId: String,
    val handsFree: Boolean,
    val telebirrPin: String,
)

data class GatewayDiagnostics(
    val apiLatencyMs: Long?,
    val queueSize: Int,
    val maxRetryAttempts: Int,
    val oldestQueueAgeSec: Int,
    val nextRetryInSec: Int?,
    val lastHeartbeatSec: Int?,
    val lastSyncSec: Int?,
    val activePayoutRemainingSec: Int?,
)

data class AppUpdateInfo(
    val ready: Boolean,
    val versionCode: Int,
    val versionName: String,
    val downloadUrl: String,
    val updateAvailable: Boolean,
)

data class GatewayVerifyResult(
    val pingOk: Boolean,
    val pingMessage: String,
    val heartbeatOk: Boolean,
    val syncError: String?,
    val pendingWithdrawals: Int,
    val autoPayoutReady: Boolean,
    val autoPayoutBlockReason: String?,
)

object GatewayController {
    private const val PAYOUT_CLAIM_TIMEOUT_MS = 10 * 60 * 1000L
    private const val AUTO_PAYOUT_COOLDOWN_MS = 20_000L
    private const val SYNC_ERROR_NOTIFY_COOLDOWN_MS = 5 * 60 * 1000L
    private const val MAX_QUEUE_ATTEMPTS = 12
    private const val MAX_QUEUE_AGE_MS = 24 * 60 * 60 * 1000L
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private lateinit var appContext: Context
    private val webhook = WebhookClient()
    private var lastSyncErrorNotifyAt = 0L

    fun init(context: Context) {
        appContext = context.applicationContext
    }

    fun onSmsReceived(sender: String, body: String, timestamp: Long, subscriptionId: Int? = null) {
        if (!::appContext.isInitialized) return
        scope.launch {
            handleIncoming(sender, body, timestamp, subscriptionId, fromQueue = false)
        }
    }

    suspend fun pingServer(): String = withContext(Dispatchers.IO) {
        if (!::appContext.isInitialized) return@withContext "App not initialized"
        val prefs = GatewayPreferences(appContext)
        val base = resolveServerBase(prefs.getWebhookUrl())
        if (!base.startsWith("http")) return@withContext "Webhook URL missing"
        return@withContext try {
            val result = webhook.ping(base)
            if (result.success) "Server reachable (HTTP ${result.httpCode})"
            else "Server responded HTTP ${result.httpCode}"
        } catch (e: Exception) {
            networkErrorDetail(e)
        }
    }

    suspend fun sendTestPost(): DeliveryLogEntity {
        val sample =
            "Dear Customer, you have received ETB 10.00 from Test User. Transaction number: TEST12345. Thank you for using telebirr."
        return handleIncoming("127", sample, System.currentTimeMillis(), null, fromQueue = false, force = true)
    }

    suspend fun sendHeartbeat(): Boolean = withContext(Dispatchers.IO) {
        if (!::appContext.isInitialized) return@withContext false
        val prefs = GatewayPreferences(appContext)
        val heartbeatUrl = prefs.getHeartbeatUrl()
        val secret = prefs.getSecret()
        if (heartbeatUrl.isBlank() || secret.isBlank()) return@withContext false

        val db = AppDatabase.get(appContext)
        val pending = db.pendingPostDao().count()
        val payload = JSONObject()
            .put("deviceId", prefs.getDeviceId())
            .put("deviceLabel", prefs.getDeviceLabel().ifBlank { prefs.getDeviceId() })
            .put("appVersion", BuildConfig.VERSION_NAME)
            .put("simSubscriptionId", prefs.getSimSubscriptionId())
            .put("simSubscriptionIds", org.json.JSONArray(prefs.getMonitoredSimSubscriptionIds()))
            .put("gatewayEnabled", prefs.isGatewayEnabled())
            .put("pendingQueue", pending)
            .put("telebirrEnabled", prefs.isTelebirrEnabled())
            .put("cbeEnabled", prefs.isCbeEnabled())

        val result = webhook.postHeartbeat(heartbeatUrl, secret, payload)
        if (result.success) {
            prefs.setLastHeartbeatAt(System.currentTimeMillis())
            runPayoutWatchCycle()
        }
        return@withContext result.success
    }

    /** Sync withdrawal queue — manual payouts only (no auto-claim). */
    suspend fun runPayoutWatchCycle(): Boolean = withContext(Dispatchers.IO) {
        if (!::appContext.isInitialized) return@withContext false
        val dash = syncDashboardFull()
        return@withContext dash.syncError == null
    }

    suspend fun verifyGatewaySetup(): GatewayVerifyResult = withContext(Dispatchers.IO) {
        if (!::appContext.isInitialized) {
            return@withContext GatewayVerifyResult(
                pingOk = false,
                pingMessage = "App not initialized",
                heartbeatOk = false,
                syncError = "App not ready",
                pendingWithdrawals = 0,
                autoPayoutReady = false,
                autoPayoutBlockReason = "App not ready",
            )
        }
        val prefs = GatewayPreferences(appContext)
        prefs.normalizeMalformedWebhookUrls()
        prefs.normalizeProductionWebhookUrls()
        prefs.syncDerivedUrlsFromWebhook()

        val pingMessage = pingServer()
        val pingOk = pingMessage.contains("reachable", ignoreCase = true)
        val heartbeatOk = sendHeartbeat()
        val dash = syncDashboardFull()
        val blockReason = if (dash.syncError == null) {
            expireStaleActivePayout(GatewayPreferences(appContext))
            getAutoPayoutBlockReason(dash.withdrawals)
        } else {
            dash.syncError
        }
        val autoReady = dash.syncError == null && blockReason == null
        return@withContext GatewayVerifyResult(
            pingOk = pingOk,
            pingMessage = pingMessage,
            heartbeatOk = heartbeatOk,
            syncError = dash.syncError,
            pendingWithdrawals = dash.pendingWithdrawalCount,
            autoPayoutReady = autoReady,
            autoPayoutBlockReason = blockReason,
        )
    }

    /** Open TeleBirr for a payout that was claimed while the app was in the background. */
    suspend fun resumeQueuedPayout(): PayoutStartResult = withContext(Dispatchers.IO) {
        if (!::appContext.isInitialized) {
            return@withContext PayoutStartResult(false, "App not initialized")
        }
        val prefs = GatewayPreferences(appContext)
        val queued = prefs.getQueuedPayout() ?: return@withContext PayoutStartResult(true, "No queued payout")
        val active = prefs.getActivePayout()
        if (active == null || active.withdrawalId != queued.withdrawalId) {
            prefs.clearQueuedPayout()
            return@withContext PayoutStartResult(true, "Queued payout cleared")
        }
        val automationOn = prefs.hasTelebirrPin() &&
            HandsFreePayoutHelper.isAccessibilityEnabled(appContext) &&
            prefs.isHandsFreePayoutEnabled()
        return@withContext PayoutStartResult(
            success = true,
            message = "Opening TeleBirr…",
            launchRequest = PayoutLaunchRequest(
                receiver = queued.receiverNumber,
                amount = queued.amount,
                receiverName = queued.playerName,
                withdrawalId = queued.withdrawalId,
                handsFree = automationOn,
                telebirrPin = if (automationOn) prefs.getTelebirrPin() else "",
            ),
        )
    }

    suspend fun releasePayoutAfterFailedLaunch(withdrawalId: String): PayoutStartResult =
        withContext(Dispatchers.IO) {
            if (!::appContext.isInitialized) {
                return@withContext PayoutStartResult(false, "App not initialized")
            }
            val prefs = GatewayPreferences(appContext)
            val base = prefs.getSmsWebhookBase()
            val secret = prefs.getSecret()
            val deviceId = prefs.getDeviceId()
            if (base.startsWith("http") && secret.isNotBlank()) {
                webhook.releasePayout("$base/payout-release/${withdrawalId.trim()}", secret, deviceId)
            }
            if (prefs.getActivePayoutId() == withdrawalId) {
                prefs.clearActivePayout()
                PayoutAutomationCoordinator.disarm(withdrawalId)
            }
            prefs.clearQueuedPayout()
            PayoutStartResult(true, "Payout claim released")
        }

    fun getAutoPayoutBlockReason(withdrawals: List<PendingWithdrawalItem>): String? {
        if (!::appContext.isInitialized) return "App not ready"
        val prefs = GatewayPreferences(appContext)
        if (!prefs.isGatewayEnabled()) return "Gateway is OFF — turn on in Settings"
        if (!prefs.isAutoPayoutEnabled()) return "Auto-payout off on this phone"
        if (!prefs.isServerAutoPayoutEnabled() || prefs.getServerAutoPayoutMaxEtb() <= 0) {
            return "Auto-payout disabled in admin settings"
        }
        if (!prefs.isTelebirrEnabled()) return "TeleBirr forwarding disabled"
        val active = prefs.getActivePayout()
        if (active != null) {
            val remaining = PAYOUT_CLAIM_TIMEOUT_MS - (System.currentTimeMillis() - active.startedAt)
            if (remaining <= 0) return "Stale payout clearing — try again in a few seconds"
            return "Finish active payout first (${active.amount.toInt()} ETB → ${active.receiverNumber})"
        }
        val maxEtb = prefs.getServerAutoPayoutMaxEtb()
        val eligible = withdrawals.any {
            it.status.equals("pending", ignoreCase = true) &&
                it.method.contains("telebirr", ignoreCase = true) &&
                !it.receiverNumber.isNullOrBlank() &&
                it.amount > 0 && it.amount <= maxEtb
        }
        if (!eligible) {
            val pendingCount = withdrawals.count { it.status.equals("pending", ignoreCase = true) }
            return if (pendingCount == 0) {
                "No pending TeleBirr withdrawals"
            } else {
                "No eligible withdrawals under $maxEtb ETB with receiver numbers"
            }
        }
        if (!prefs.hasTelebirrPin()) return "TeleBirr PIN not saved"
        if (!HandsFreePayoutHelper.isAccessibilityEnabled(appContext)) {
            return "Accessibility helper not enabled"
        }
        return null
    }

    private fun notifySyncErrorThrottled(message: String) {
        val now = System.currentTimeMillis()
        if (now - lastSyncErrorNotifyAt < SYNC_ERROR_NOTIFY_COOLDOWN_MS) return
        lastSyncErrorNotifyAt = now
        GatewayNotificationHelper.notifySyncFailed(appContext, message)
    }

    private fun isAppInForeground(): Boolean {
        return try {
            ProcessLifecycleOwner.get().lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)
        } catch (_: Exception) {
            false
        }
    }

    suspend fun syncDashboard(): List<PendingWithdrawalItem> =
        syncDashboardFull().withdrawals

    suspend fun syncDashboardFull(): GatewayDashboardResult = withContext(Dispatchers.IO) {
        if (!::appContext.isInitialized) {
            return@withContext GatewayDashboardResult(emptyList(), emptyList(), syncError = "App not ready")
        }
        val prefs = GatewayPreferences(appContext)
        prefs.normalizeMalformedWebhookUrls()
        prefs.normalizeProductionWebhookUrls()
        prefs.syncDerivedUrlsFromWebhook()
        val dashboardUrl = prefs.getDashboardUrl()
        val secret = prefs.getSecret()
        if (!dashboardUrl.startsWith("http")) {
            return@withContext GatewayDashboardResult(
                emptyList(),
                emptyList(),
                syncError = "Dashboard URL missing — set webhook URL and Save",
            )
        }
        if (secret.isBlank()) {
            return@withContext GatewayDashboardResult(
                emptyList(),
                emptyList(),
                syncError = "Gateway secret missing — paste secret and Save",
            )
        }

        return@withContext try {
            val result = webhook.fetchDashboard(dashboardUrl, secret, prefs.getDeviceId())
            if (!result.success) {
                return@withContext GatewayDashboardResult(
                    emptyList(),
                    emptyList(),
                    syncError = formatDashboardSyncError(result, dashboardUrl),
                )
            }
            val json = JSONObject(result.responseBody)
            val count = json.optInt("pendingWithdrawalCount", 0)
            val previous = prefs.getLastPendingWithdrawalCount()
            if (count > previous) {
                GatewayNotificationHelper.notifyNewWithdrawals(appContext, count - previous)
            }
            prefs.setLastPendingWithdrawalCount(count)
            prefs.setLastDashboardSyncAt(System.currentTimeMillis())

            val deposits = mutableListOf<PendingDepositItem>()
            val depositArr = json.optJSONArray("pendingDeposits")
            if (depositArr != null) {
                for (i in 0 until depositArr.length()) {
                    val item = depositArr.getJSONObject(i)
                    deposits += PendingDepositItem(
                        id = item.optString("id"),
                        playerName = item.optString("playerName"),
                        playerId = item.optString("playerId"),
                        amount = item.optDouble("amount"),
                        method = item.optString("method", "TeleBirr"),
                        createdAt = item.optLong("createdAt", System.currentTimeMillis()),
                        verificationStatus = item.optString("verificationStatus", "pending"),
                        transactionReference = item.optString("transactionReference").ifBlank { null },
                    )
                }
            }

            val withdrawals = mutableListOf<PendingWithdrawalItem>()
            val arr = json.optJSONArray("pendingWithdrawals")
            if (arr != null) {
                for (i in 0 until arr.length()) {
                    val item = arr.optJSONObject(i) ?: continue
                    val id = item.optString("id").trim()
                    if (id.isEmpty()) continue
                    val amount = when {
                        item.has("amount") && !item.isNull("amount") -> item.optDouble("amount")
                        else -> 0.0
                    }
                    withdrawals += PendingWithdrawalItem(
                        id = id,
                        playerName = item.optString("playerName").ifBlank {
                            item.optString("playerId").ifBlank { "Player" }
                        },
                        amount = amount,
                        method = item.optString("method", "TeleBirr").ifBlank { "TeleBirr" },
                        receiverNumber = item.optString("receiverNumber").ifBlank { null },
                        createdAt = item.optLong("createdAt", System.currentTimeMillis()),
                        status = item.optString("status", "pending").ifBlank { "pending" },
                        claimedByDeviceId = item.optString("claimedByDeviceId").ifBlank { null },
                    )
                }
            }
            // Prefer array length; fall back to count field if array missing but count > 0
            if (withdrawals.isEmpty() && json.optInt("pendingWithdrawalCount", 0) > 0 && arr == null) {
                return@withContext GatewayDashboardResult(
                    emptyList(),
                    emptyList(),
                    syncError = "Server has pending withdrawals but response format is unexpected — update gateway app",
                )
            }
            val autoPayoutEnabled = json.optBoolean("autoPayoutEnabled", false)
            val autoPayoutMaxEtb = json.optDouble("autoPayoutMaxEtb", 0.0)
            prefs.setServerAutoPayoutPolicy(autoPayoutEnabled, autoPayoutMaxEtb)
            GatewayDashboardResult(
                deposits = deposits,
                withdrawals = withdrawals,
                pendingDepositCount = json.optInt("pendingDepositCount", deposits.size),
                pendingWithdrawalCount = json.optInt("pendingWithdrawalCount", withdrawals.size),
                transfersToday = json.optInt("transfersToday", 0),
                withdrawalsVerifiedToday = json.optInt("withdrawalsVerifiedToday", 0),
                serverTime = json.optLong("serverTime", System.currentTimeMillis()),
                autoPayoutEnabled = json.optBoolean("autoPayoutEnabled", false),
                autoPayoutMaxEtb = json.optDouble("autoPayoutMaxEtb", 0.0),
            )
        } catch (e: Exception) {
            GatewayDashboardResult(
                emptyList(),
                emptyList(),
                syncError = e.message ?: "Sync failed",
            )
        }
    }

    suspend fun startPayout(item: PendingWithdrawalItem): PayoutStartResult = withContext(Dispatchers.IO) {
        if (!::appContext.isInitialized) {
            return@withContext PayoutStartResult(false, "App not initialized")
        }
        val prefs = GatewayPreferences(appContext)
        expireStaleActivePayout(prefs)
        val active = prefs.getActivePayout()
        if (active != null && active.withdrawalId != item.id) {
            return@withContext PayoutStartResult(
                false,
                "Finish or cancel active payout first (${active.amount.toInt()} ETB → ${active.receiverNumber})"
            )
        }
        val base = prefs.getSmsWebhookBase()
        val secret = prefs.getSecret()
        val deviceId = prefs.getDeviceId()
        if (!base.startsWith("http") || secret.isBlank()) {
            return@withContext PayoutStartResult(false, "Gateway URL or secret missing")
        }
        val receiver = EthiopianPhone.forTelebirr(item.receiverNumber?.trim().orEmpty())
        if (receiver.isBlank()) {
            return@withContext PayoutStartResult(false, "Receiver number missing")
        }

        val claimUrl = "$base/payout-claim/${item.id}"
        val claim = webhook.claimPayout(claimUrl, secret, deviceId)
        if (!claim.success) {
            val error = try {
                JSONObject(claim.responseBody).optString("error").ifBlank { claim.responseBody }
            } catch (_: Exception) {
                claim.responseBody.ifBlank { "HTTP ${claim.httpCode}" }
            }
            return@withContext PayoutStartResult(false, error)
        }

        prefs.setActivePayout(item.id, item.amount, receiver)
        val automationOn = prefs.hasTelebirrPin() &&
            HandsFreePayoutHelper.isAccessibilityEnabled(appContext) &&
            prefs.isHandsFreePayoutEnabled()

        if (!isAppInForeground()) {
            prefs.setQueuedPayout(item.id, item.amount, receiver, item.playerName)
            GatewayNotificationHelper.notifyPayoutReady(
                appContext,
                item.amount,
                receiver,
                item.playerName,
            )
            return@withContext PayoutStartResult(
                true,
                "Payout claimed — return to app to open TeleBirr (${item.amount.toInt()} ETB)",
                launchRequest = PayoutLaunchRequest(
                    receiver = receiver,
                    amount = item.amount,
                    receiverName = item.playerName,
                    withdrawalId = item.id,
                    handsFree = automationOn,
                    telebirrPin = if (automationOn) prefs.getTelebirrPin() else "",
                ),
            )
        }

        return@withContext PayoutStartResult(
            success = true,
            message = "Opening TeleBirr…",
            launchRequest = PayoutLaunchRequest(
                receiver = receiver,
                amount = item.amount,
                receiverName = item.playerName,
                withdrawalId = item.id,
                handsFree = automationOn,
                telebirrPin = if (automationOn) prefs.getTelebirrPin() else "",
            ),
        )
    }

    /** Auto-claim and open TeleBirr for the next eligible pending withdrawal. */
    suspend fun maybeAutoStartNextPayout(
        withdrawals: List<PendingWithdrawalItem>,
        bypassCooldown: Boolean = false,
    ): PayoutStartResult? = withContext(Dispatchers.IO) {
        if (!::appContext.isInitialized) return@withContext null
        val prefs = GatewayPreferences(appContext)
        if (!prefs.isGatewayEnabled() || !prefs.isAutoPayoutEnabled()) return@withContext null
        if (!prefs.isServerAutoPayoutEnabled() || prefs.getServerAutoPayoutMaxEtb() <= 0) return@withContext null
        if (!prefs.isTelebirrEnabled()) return@withContext null

        expireStaleActivePayout(prefs)
        if (prefs.getActivePayout() != null) return@withContext null

        if (!bypassCooldown) {
            val last = prefs.getLastAutoPayoutAt()
            if (last > 0 && System.currentTimeMillis() - last < AUTO_PAYOUT_COOLDOWN_MS) return@withContext null
        }

        val maxEtb = prefs.getServerAutoPayoutMaxEtb()
        val candidate = withdrawals
            .asSequence()
            .filter { it.status.equals("pending", ignoreCase = true) }
            .filter { it.method.contains("telebirr", ignoreCase = true) }
            .filter { !it.receiverNumber.isNullOrBlank() }
            .filter { it.amount > 0 && it.amount <= maxEtb }
            .minByOrNull { it.createdAt }
            ?: return@withContext null

        val result = startPayout(candidate)
        if (result.success) {
            prefs.setLastAutoPayoutAt(System.currentTimeMillis())
            GatewayNotificationHelper.notifyAutoPayoutStarted(
                appContext,
                candidate.amount,
                candidate.receiverNumber,
            )
        }
        return@withContext result
    }

    suspend fun releasePayoutClaim(withdrawalId: String): PayoutStartResult = withContext(Dispatchers.IO) {
        if (!::appContext.isInitialized) {
            return@withContext PayoutStartResult(false, "App not initialized")
        }
        val prefs = GatewayPreferences(appContext)
        val base = prefs.getSmsWebhookBase()
        val secret = prefs.getSecret()
        val deviceId = prefs.getDeviceId()
        if (!base.startsWith("http") || secret.isBlank()) {
            return@withContext PayoutStartResult(false, "Gateway URL or secret missing")
        }
        val releaseUrl = "$base/payout-release/${withdrawalId.trim()}"
        val release = webhook.releasePayout(releaseUrl, secret, deviceId)
        if (!release.success) {
            val error = try {
                JSONObject(release.responseBody).optString("error").ifBlank { release.responseBody }
            } catch (_: Exception) {
                release.responseBody.ifBlank { "HTTP ${release.httpCode}" }
            }
            return@withContext PayoutStartResult(false, "Cancel failed: $error")
        }
        if (prefs.getActivePayoutId() == withdrawalId) {
            prefs.clearActivePayout()
            PayoutAutomationCoordinator.disarm(withdrawalId)
        }
        return@withContext PayoutStartResult(true, "Payout cancelled")
    }

    /** Force-clear a stuck local payout lock (server has no matching claim). */
    suspend fun clearStuckActivePayout(): PayoutStartResult = withContext(Dispatchers.IO) {
        if (!::appContext.isInitialized) {
            return@withContext PayoutStartResult(false, "App not initialized")
        }
        val prefs = GatewayPreferences(appContext)
        val session = prefs.getActivePayout()
            ?: return@withContext PayoutStartResult(true, "No active payout")
        expireStaleActivePayout(prefs)
        if (prefs.getActivePayout() == null) {
            return@withContext PayoutStartResult(true, "Stale payout cleared — auto-payout can continue")
        }
        val release = releasePayoutClaim(session.withdrawalId)
        if (!release.success) {
            prefs.clearActivePayout()
            PayoutAutomationCoordinator.disarm(session.withdrawalId)
            prefs.clearQueuedPayout()
            return@withContext PayoutStartResult(true, "Local payout lock cleared")
        }
        return@withContext release
    }

    suspend fun releaseActivePayout(): PayoutStartResult {
        if (!::appContext.isInitialized) {
            return PayoutStartResult(false, "App not initialized")
        }
        val prefs = GatewayPreferences(appContext)
        val session = prefs.getActivePayout()
            ?: return PayoutStartResult(true, "No active payout")
        return releasePayoutClaim(session.withdrawalId)
    }

    suspend fun checkForAppUpdate(): AppUpdateInfo? = withContext(Dispatchers.IO) {
        if (!::appContext.isInitialized) return@withContext null
        val prefs = GatewayPreferences(appContext)
        val updateUrl = prefs.getAppUpdateUrl()
        if (!updateUrl.startsWith("http")) return@withContext null

        return@withContext try {
            val result = webhook.fetchUrl(updateUrl)
            if (!result.success) return@withContext null
            val json = JSONObject(result.responseBody)
            val versionCode = json.optInt("versionCode", BuildConfig.VERSION_CODE)
            AppUpdateInfo(
                ready = json.optBoolean("ready", false),
                versionCode = versionCode,
                versionName = json.optString("versionName", BuildConfig.VERSION_NAME),
                downloadUrl = json.optString("downloadUrl"),
                updateAvailable = versionCode > BuildConfig.VERSION_CODE,
            )
        } catch (_: Exception) {
            null
        }
    }

    suspend fun getDailyStats(): GatewayDailyStats {
        if (!::appContext.isInitialized) {
            return GatewayDailyStats(0, 0, 0, 0)
        }
        val startOfDay = startOfTodayMs()
        val db = AppDatabase.get(appContext)
        val sent = db.deliveryLogDao().countSentSince(startOfDay)
        val failed = db.deliveryLogDao().countFailedSince(startOfDay)
        val queue = db.pendingPostDao().count()
        val total = sent + failed
        val rate = if (total > 0) ((sent.toDouble() / total) * 100).toInt() else 100
        return GatewayDailyStats(sent, failed, queue, rate)
    }

    suspend fun clearDeliveryLogs() {
        if (!::appContext.isInitialized) return
        AppDatabase.get(appContext).deliveryLogDao().clearAll()
    }

    suspend fun collectDiagnostics(): GatewayDiagnostics = withContext(Dispatchers.IO) {
        if (!::appContext.isInitialized) {
            return@withContext GatewayDiagnostics(null, 0, 0, 0, null, null, null, null)
        }
        val prefs = GatewayPreferences(appContext)
        val db = AppDatabase.get(appContext)
        val queueDao = db.pendingPostDao()
        val now = System.currentTimeMillis()

        val queueSize = queueDao.count()
        val maxAttempts = queueDao.maxAttempts()
        val oldestQueuedAt = queueDao.oldestCreatedAt()
        val nextRetryAt = queueDao.nextRetryAt()
        val heartbeatAt = prefs.getLastHeartbeatAt().takeIf { it > 0 }
        val syncAt = prefs.getLastDashboardSyncAt().takeIf { it > 0 }
        val activePayout = prefs.getActivePayout()

        val oldestAgeSec = oldestQueuedAt?.let { ((now - it).coerceAtLeast(0) / 1000L).toInt() } ?: 0
        val nextRetryInSec = nextRetryAt?.let { ((it - now).coerceAtLeast(0) / 1000L).toInt() }
        val heartbeatSec = heartbeatAt?.let { ((now - it).coerceAtLeast(0) / 1000L).toInt() }
        val syncSec = syncAt?.let { ((now - it).coerceAtLeast(0) / 1000L).toInt() }
        val payoutRemainingSec = activePayout?.let {
            val elapsed = now - it.startedAt
            ((PAYOUT_CLAIM_TIMEOUT_MS - elapsed).coerceAtLeast(0) / 1000L).toInt()
        }

        var latencyMs: Long? = null
        val base = resolveServerBase(prefs.getWebhookUrl())
        if (base.startsWith("http")) {
            try {
                val elapsed = measureTimeMillis { webhook.ping(base) }
                latencyMs = elapsed
            } catch (_: Exception) {
                latencyMs = null
            }
        }

        return@withContext GatewayDiagnostics(
            apiLatencyMs = latencyMs,
            queueSize = queueSize,
            maxRetryAttempts = maxAttempts,
            oldestQueueAgeSec = oldestAgeSec,
            nextRetryInSec = nextRetryInSec,
            lastHeartbeatSec = heartbeatSec,
            lastSyncSec = syncSec,
            activePayoutRemainingSec = payoutRemainingSec,
        )
    }

    suspend fun getRecentLogs(filter: String, limit: Int = 50): List<DeliveryLogEntity> {
        if (!::appContext.isInitialized) return emptyList()
        return AppDatabase.get(appContext).deliveryLogDao().recentFiltered(filter, limit)
    }

    private fun startOfTodayMs(): Long {
        val cal = java.util.Calendar.getInstance()
        cal.set(java.util.Calendar.HOUR_OF_DAY, 0)
        cal.set(java.util.Calendar.MINUTE, 0)
        cal.set(java.util.Calendar.SECOND, 0)
        cal.set(java.util.Calendar.MILLISECOND, 0)
        return cal.timeInMillis
    }

    suspend fun countSentToday(): Int {
        if (!::appContext.isInitialized) return 0
        return AppDatabase.get(appContext).deliveryLogDao().countSentSince(startOfTodayMs())
    }

    suspend fun processPendingQueue(maxItems: Int = 20): Int {
        if (!::appContext.isInitialized) return 0
        val prefs = GatewayPreferences(appContext)
        expireStaleActivePayout(prefs)
        val db = AppDatabase.get(appContext)
        val due = db.pendingPostDao().due(System.currentTimeMillis(), maxItems)
        var processed = 0
        for (item in due) {
            val age = System.currentTimeMillis() - item.createdAt
            if (item.attempts >= MAX_QUEUE_ATTEMPTS || age > MAX_QUEUE_AGE_MS) {
                db.pendingPostDao().delete(item.id)
                logFailure(
                    item.sender,
                    item.message,
                    null,
                    null,
                    null,
                    "dropped",
                    "Queue item expired after ${item.attempts} attempts"
                )
                continue
            }
            handleIncoming(
                sender = item.sender,
                body = item.message,
                timestamp = item.timestamp,
                subscriptionId = null,
                fromQueue = true,
                pendingId = item.id,
                pendingAttempts = item.attempts
            )
            processed++
        }
        return processed
    }

    private suspend fun expireStaleActivePayout(prefs: GatewayPreferences) {
        val session = prefs.getActivePayout() ?: return
        val age = System.currentTimeMillis() - session.startedAt
        if (age < PAYOUT_CLAIM_TIMEOUT_MS) return
        try {
            val result = releasePayoutClaim(session.withdrawalId)
            if (!result.success) {
                // Server may already have released — clear local lock anyway.
                prefs.clearActivePayout()
                PayoutAutomationCoordinator.disarm(session.withdrawalId)
                prefs.clearQueuedPayout()
            }
        } catch (_: Exception) {
            prefs.clearActivePayout()
            PayoutAutomationCoordinator.disarm(session.withdrawalId)
            prefs.clearQueuedPayout()
        }
    }

    private suspend fun handleIncoming(
        sender: String,
        body: String,
        timestamp: Long,
        subscriptionId: Int?,
        fromQueue: Boolean,
        pendingId: Long? = null,
        pendingAttempts: Int = 0,
        force: Boolean = false
    ): DeliveryLogEntity {
        val prefs = GatewayPreferences(appContext)
        if (!force && !prefs.isGatewayEnabled()) {
            return logFailure(sender, body, null, null, null, "skipped", "Gateway disabled")
        }
        if (!force && !prefs.isSimAllowed(subscriptionId)) {
            return logFailure(sender, body, null, null, null, "ignored", "SIM filter — wrong subscription")
        }
        if (!force && !prefs.isSenderAllowed(sender)) {
            return logFailure(sender, body, null, null, null, "ignored", "Sender not in allow list")
        }

        val parsed = SmsParser.parse(body, prefs.getTelebirrSenders(), prefs.getCbeSenders(), sender)
        val outbound = if (parsed == null) SmsParser.parseOutbound(body) else null
        if (!force && parsed == null && outbound == null) {
            SmsParser.logUnrecognized(sender, body)
        }
        if (!force && parsed != null) {
            if (parsed.provider == "telebirr" && !prefs.isTelebirrEnabled()) {
                return logFailure(sender, body, parsed, null, null, "ignored", "Telebirr forwarding disabled")
            }
            if (parsed.provider == "cbe" && !prefs.isCbeEnabled()) {
                return logFailure(sender, body, parsed, null, null, "ignored", "CBE forwarding disabled")
            }
        }

        val webhookUrl = prefs.getWebhookUrl()
        val secret = prefs.getSecret()
        if (webhookUrl.isBlank()) {
            return logFailure(sender, body, parsed, null, null, "failed", "Webhook URL missing")
        }
        if (secret.isBlank()) {
            return logFailure(sender, body, parsed, null, null, "failed", "Gateway secret missing")
        }

        if (!force && parsed != null) {
            val txnKey = "${parsed.provider}:${parsed.txnId}"
            val db = AppDatabase.get(appContext)
            if (db.postedTxnDao().exists(txnKey) > 0) {
                return logFailure(sender, body, parsed, null, null, "duplicate", "Txn already posted: ${parsed.txnId}")
            }
        }
        if (!force && outbound != null) {
            val txnKey = "payout:${outbound.provider}:${outbound.txnId}"
            val db = AppDatabase.get(appContext)
            if (db.postedTxnDao().exists(txnKey) > 0) {
                return logFailure(
                    sender,
                    body,
                    null,
                    null,
                    null,
                    "duplicate",
                    "Payout txn already posted: ${outbound.txnId}"
                )
            }
        }

        val notifyAmount = parsed?.amountEtb ?: outbound?.amountEtb
        val notifyTxn = parsed?.txnId ?: outbound?.txnId

        return try {
            val result = webhook.post(
                webhookUrl,
                secret,
                body,
                sender,
                timestamp,
                prefs.getDeviceId(),
                parsedProvider = parsed?.provider ?: outbound?.provider,
                parsedTxnId = parsed?.txnId ?: outbound?.txnId,
                parsedAmountEtb = parsed?.amountEtb ?: outbound?.amountEtb,
            )
            if (isWithdrawalPayoutResponse(result.responseBody)) {
                pendingId?.let { AppDatabase.get(appContext).pendingPostDao().delete(it) }
                maybeNotifyFromResponse(result.responseBody, notifyAmount, notifyTxn)
                val matched = runCatching {
                    JSONObject(result.responseBody).optBoolean("matched")
                }.getOrDefault(false)
                if (matched && outbound != null) {
                    val txnKey = "payout:${outbound.provider}:${outbound.txnId}"
                    AppDatabase.get(appContext).postedTxnDao().insert(
                        PostedTxnEntity(txnKey, outbound.provider, outbound.txnId, System.currentTimeMillis())
                    )
                }
                val status = if (matched) "sent" else "ignored"
                val detail = runCatching {
                    JSONObject(result.responseBody).optString("reason").ifBlank { null }
                }.getOrNull()
                return if (matched) {
                    val entry = logSuccess(sender, body, parsed, result.httpCode, result.responseBody)
                    prefs.setLastDeliverySummary(formatSummary(entry))
                    entry
                } else {
                    logFailure(
                        sender,
                        body,
                        parsed,
                        result.httpCode,
                        notifyAmount,
                        status,
                        detail ?: "Transaction not found. Verify phone/amount or wait for SMS."
                    )
                }
            }
            if (result.success && result.storedOnServer) {
                pendingId?.let { AppDatabase.get(appContext).pendingPostDao().delete(it) }
                if (parsed != null) {
                    val txnKey = "${parsed.provider}:${parsed.txnId}"
                    AppDatabase.get(appContext).postedTxnDao().insert(
                        PostedTxnEntity(txnKey, parsed.provider, parsed.txnId, System.currentTimeMillis())
                    )
                }
                val entry = logSuccess(sender, body, parsed, result.httpCode, result.responseBody)
                prefs.setLastDeliverySummary(formatSummary(entry))
                maybeNotifyFromResponse(result.responseBody, notifyAmount, notifyTxn)
                if (entry.status == "sent") {
                    GatewayNotificationHelper.notifyDeliverySuccess(
                        appContext,
                        entry.txnId,
                        entry.amountEtb,
                        entry.provider
                    )
                }
                entry
            } else if (result.success && !result.storedOnServer) {
                val detail = "Server ignored SMS: ${result.responseBody.take(120)}"
                if (!fromQueue && pendingId == null) {
                    enqueuePending(sender, body, timestamp, parsed)
                } else if (pendingId != null) {
                    scheduleRetry(pendingId, pendingAttempts)
                }
                GatewayNotificationHelper.notifyDeliveryFailed(appContext, detail)
                logFailure(
                    sender,
                    body,
                    parsed,
                    result.httpCode,
                    null,
                    if (fromQueue) "queued" else "failed",
                    detail
                )
            } else {
                val detail = "HTTP ${result.httpCode}: ${result.responseBody.take(120)}"
                if (!fromQueue && pendingId == null) {
                    enqueuePending(sender, body, timestamp, parsed)
                } else if (pendingId != null) {
                    scheduleRetry(pendingId, pendingAttempts)
                }
                GatewayNotificationHelper.notifyDeliveryFailed(appContext, detail)
                logFailure(
                    sender,
                    body,
                    parsed,
                    result.httpCode,
                    null,
                    if (fromQueue) "queued" else "failed",
                    detail
                )
            }
        } catch (e: Exception) {
            if (!fromQueue && pendingId == null) {
                enqueuePending(sender, body, timestamp, parsed)
            } else if (pendingId != null) {
                scheduleRetry(pendingId, pendingAttempts)
            }
            val detail = networkErrorDetail(e)
            GatewayNotificationHelper.notifyDeliveryFailed(appContext, detail)
            logFailure(sender, body, parsed, null, null, "failed", detail)
        }
    }

    private fun isWithdrawalPayoutResponse(responseBody: String): Boolean {
        return runCatching {
            JSONObject(responseBody).optString("type") == "withdrawal_payout"
        }.getOrDefault(false)
    }

    private fun maybeNotifyFromResponse(responseBody: String, amount: Double?, txnId: String?) {
        try {
            val json = JSONObject(responseBody)
            if (json.optString("type") == "withdrawal_payout") {
                if (json.optBoolean("matched")) {
                    val prefs = GatewayPreferences(appContext)
                    val withdrawalId = json.optString("withdrawalId")
                    if (withdrawalId.isNotBlank() && prefs.getActivePayoutId() == withdrawalId) {
                        prefs.clearActivePayout()
                        PayoutAutomationCoordinator.disarm(withdrawalId)
                    }
                    GatewayNotificationHelper.notifyWithdrawalVerified(appContext, amount, txnId)
                    scope.launch {
                        val dash = syncDashboardFull()
                        maybeAutoStartNextPayout(dash.withdrawals, bypassCooldown = true)
                    }
                } else {
                    val reason = json.optString(
                        "reason",
                        "Transaction not found. Verify phone/amount or wait for SMS."
                    )
                    GatewayNotificationHelper.notifyWithdrawalNotFound(appContext, reason)
                }
            }
        } catch (_: Exception) {
            // ignore non-json responses
        }
    }

    private fun syncDashboardInBackground() {
        scope.launch {
            val dash = syncDashboardFull()
            maybeAutoStartNextPayout(dash.withdrawals)
        }
    }

    private fun resolveServerBase(webhookUrl: String): String {
        val trimmed = webhookUrl.trim()
        if (!trimmed.startsWith("http")) return ""
        if (trimmed.contains("bingochampgame.lat", ignoreCase = true)) {
            return GatewayPreferences.PRODUCTION_HOST
        }
        val beforeWebhooks = trimmed.substringBefore("/webhooks/")
        if (beforeWebhooks != trimmed && beforeWebhooks.isNotBlank()) return beforeWebhooks
        val host = runCatching { Uri.parse(trimmed).host }.getOrNull()
        val scheme = runCatching { Uri.parse(trimmed).scheme }.getOrNull()
        return if (!host.isNullOrBlank() && !scheme.isNullOrBlank()) "$scheme://$host" else trimmed
    }

    private fun formatDashboardSyncError(result: com.bingochamp.gateway.network.WebhookResult, dashboardUrl: String): String {
        val body = result.responseBody.trim()
        when (result.httpCode) {
            0 -> {
                val detail = body.take(120).ifBlank { "connection failed" }
                val hint = when {
                    dashboardUrl.contains(":3001") ->
                        "Port 3001 is not reachable — use https://bingochampgame.lat"
                    dashboardUrl.contains("192.168.") || dashboardUrl.contains("localhost") ->
                        "LAN URL unreachable — scan pairing QR from admin"
                    body.contains("SSL", ignoreCase = true) || body.contains("certificate", ignoreCase = true) ->
                        "SSL error on phone — try mobile data or update Android"
                    else -> "Check mobile data/Wi‑Fi, then tap Ping server in Settings"
                }
                return "Sync failed: cannot reach $dashboardUrl ($detail). $hint"
            }
            401 -> return "Sync failed: wrong gateway secret — scan pairing QR from admin again"
            404 -> return "Sync failed: dashboard URL not found — tap Save after fixing webhook URL or re-pair"
            503 -> {
                val msg = body.take(120).ifBlank { "server not configured" }
                return "Sync failed: $msg"
            }
        }
        if (body.startsWith("<!") || body.startsWith("<html", ignoreCase = true)) {
            return "Sync failed: got a web page instead of API — use https://bingochampgame.lat/webhooks/sms/…"
        }
        val detail = body.take(120).ifBlank { "HTTP ${result.httpCode}" }
        return "Sync failed: $detail"
    }

    private fun networkErrorDetail(e: Exception): String {
        return when (e) {
            is java.net.UnknownHostException ->
                "Cannot resolve server — check webhook URL host"
            is java.net.ConnectException ->
                "Cannot connect — use https://bingochampgame.lat (not :3001) or same Wi‑Fi for LAN dev"
            is java.net.SocketTimeoutException ->
                "Timed out — check URL and network connection"
            else -> e.message?.takeIf { it.isNotBlank() } ?: e.javaClass.simpleName
        }
    }

    private suspend fun enqueuePending(
        sender: String,
        body: String,
        timestamp: Long,
        parsed: com.bingochamp.gateway.parse.ParsedCredit? = null,
    ) {
        AppDatabase.get(appContext).pendingPostDao().insert(
            PendingPostEntity(
                createdAt = System.currentTimeMillis(),
                message = body,
                sender = sender,
                timestamp = timestamp,
                attempts = 0,
                nextRetryAt = System.currentTimeMillis() + 30_000,
                parsedProvider = parsed?.provider,
                parsedTxnId = parsed?.txnId,
                parsedAmountEtb = parsed?.amountEtb,
            )
        )
        RetryPostsWorker.schedule(appContext)
    }

    private suspend fun scheduleRetry(pendingId: Long, currentAttempts: Int) {
        val dao = AppDatabase.get(appContext).pendingPostDao()
        val attempts = currentAttempts + 1
        val delayMs = min(600_000L, 30_000L * attempts)
        dao.updateRetry(pendingId, attempts, System.currentTimeMillis() + delayMs)
        RetryPostsWorker.schedule(appContext, delayMs)
    }

    private suspend fun logSuccess(
        sender: String,
        body: String,
        parsed: com.bingochamp.gateway.parse.ParsedCredit?,
        httpCode: Int,
        response: String
    ): DeliveryLogEntity {
        val entry = DeliveryLogEntity(
            createdAt = System.currentTimeMillis(),
            sender = sender,
            provider = parsed?.provider,
            txnId = parsed?.txnId,
            amountEtb = parsed?.amountEtb,
            httpCode = httpCode,
            status = "sent",
            detail = response.take(160),
            bodyPreview = body.take(80)
        )
        val dao = AppDatabase.get(appContext).deliveryLogDao()
        dao.insert(entry)
        dao.trim(100)
        return entry
    }

    private suspend fun logFailure(
        sender: String,
        body: String,
        parsed: com.bingochamp.gateway.parse.ParsedCredit?,
        httpCode: Int?,
        amount: Double?,
        status: String,
        detail: String
    ): DeliveryLogEntity {
        val entry = DeliveryLogEntity(
            createdAt = System.currentTimeMillis(),
            sender = sender,
            provider = parsed?.provider,
            txnId = parsed?.txnId,
            amountEtb = parsed?.amountEtb ?: amount,
            httpCode = httpCode,
            status = status,
            detail = detail,
            bodyPreview = body.take(80)
        )
        val dao = AppDatabase.get(appContext).deliveryLogDao()
        dao.insert(entry)
        dao.trim(100)
        return entry
    }

    private fun formatSummary(entry: DeliveryLogEntity): String {
        val time = SimpleDateFormat("HH:mm:ss", Locale.getDefault()).format(Date(entry.createdAt))
        val txn = entry.txnId ?: "—"
        return "$time · ${entry.provider ?: "?"} · $txn · HTTP ${entry.httpCode}"
    }
}
