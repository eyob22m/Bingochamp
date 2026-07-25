package com.bingochamp.gateway

import android.Manifest
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.telephony.SubscriptionInfo
import android.telephony.SubscriptionManager
import android.view.View
import android.widget.AdapterView
import android.widget.ArrayAdapter
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.lifecycle.lifecycleScope
import androidx.recyclerview.widget.LinearLayoutManager
import com.bingochamp.gateway.databinding.ActivityMainBinding
import com.bingochamp.gateway.notify.GatewayNotificationHelper
import com.bingochamp.gateway.payout.HandsFreePayoutHelper
import com.bingochamp.gateway.payout.TelebirrStepsActivity
import com.bingochamp.gateway.payout.TelebirrPayoutLauncher
import com.bingochamp.gateway.prefs.GatewayPreferences
import com.bingochamp.gateway.ui.DepositsAdapter
import com.bingochamp.gateway.ui.LogsAdapter
import com.bingochamp.gateway.ui.PendingWithdrawalItem
import com.bingochamp.gateway.ui.WithdrawalsAdapter
import com.bingochamp.gateway.update.ApkInstaller
import com.bingochamp.gateway.work.HeartbeatWorker
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import com.google.android.material.button.MaterialButton
import com.google.android.material.tabs.TabLayout
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class MainActivity : AppCompatActivity() {
    private lateinit var binding: ActivityMainBinding
    private lateinit var prefs: GatewayPreferences
    private val logsAdapter = LogsAdapter()
    private lateinit var depositsAdapter: DepositsAdapter
    private lateinit var withdrawalsAdapter: WithdrawalsAdapter
    private var suppressGatewaySwitch = false
    private var suppressProviderSwitches = false
    private var suppressAutoPayoutSwitch = false
    private var suppressHandsFreeSwitch = false
    private var simOptions: List<Pair<String, Int>> = listOf("All SIMs" to -1)
    private var logFilter = "all"
    private var walletTab = 0
    private var currentPanel: Panel = Panel.DASHBOARD
    private var walletAutoRefreshJob: Job? = null
    private var diagnosticsAutoRefreshJob: Job? = null
    private var dashboardResult: GatewayDashboardResult? = null

    private val timeFmt = SimpleDateFormat("MMM d, HH:mm", Locale.getDefault())

    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { results ->
        if (!results.values.all { it }) {
            Toast.makeText(this, "SMS permission is required for the gateway", Toast.LENGTH_LONG).show()
        } else {
            populateSimSpinner()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)

        GatewayNotificationHelper.ensureChannels(this)
        prefs = GatewayPreferences(this)
        prefs.migrateUnconfiguredLanDefaults()
        val fixedUrls = prefs.normalizeMalformedWebhookUrls() || prefs.normalizeProductionWebhookUrls()
        if (fixedUrls) {
            loadForm()
            Toast.makeText(
                this,
                "Fixed server URLs — tap Save, then Sync",
                Toast.LENGTH_LONG,
            ).show()
        }
        depositsAdapter = DepositsAdapter { copyToClipboard("Reference", it) }
        withdrawalsAdapter = WithdrawalsAdapter(
            deviceId = prefs.getDeviceId(),
            onCopyReceiver = { copyToClipboard("Receiver", it) },
            onPay = { item -> startPayout(item) },
            onRelease = { item -> releasePayout(item) },
        )

        binding.logsRecycler.layoutManager = LinearLayoutManager(this)
        binding.logsRecycler.adapter = logsAdapter
        binding.depositsRecycler.layoutManager = LinearLayoutManager(this)
        binding.depositsRecycler.adapter = depositsAdapter
        binding.withdrawalsRecycler.layoutManager = LinearLayoutManager(this)
        binding.withdrawalsRecycler.adapter = withdrawalsAdapter

        setupBottomNav()
        setupLogFilters()
        loadForm()
        populateSimSpinner()
        refreshAll()

        binding.saveButton.setOnClickListener { saveConfig() }
        binding.testButton.setOnClickListener { runTestPost() }
        binding.pingButton.setOnClickListener { runPingServer() }
        binding.updateAppButton.setOnClickListener { checkForGatewayUpdate() }
        binding.diagnosticsRefreshButton.setOnClickListener { refreshDiagnostics() }
        binding.batteryButton.setOnClickListener { openBatterySettings() }
        binding.refreshButton.setOnClickListener { refreshDashboard() }
        binding.enableAccessibilityButton.setOnClickListener { showHandsFreeSetupDialog() }
        binding.editTelebirrStepsButton.setOnClickListener {
            startActivity(Intent(this, TelebirrStepsActivity::class.java))
        }
        binding.scanQrButton.setOnClickListener {
            startActivity(Intent(this, PairScanActivity::class.java))
        }
        binding.openDepositsButton.setOnClickListener { openWalletTab(0) }
        binding.openWithdrawalsButton.setOnClickListener { openWalletTab(1) }
        binding.refreshWithdrawalsNowButton.setOnClickListener { refreshWithdrawals() }
        binding.copyPayoutDetailsButton.setOnClickListener { copyActivePayoutDetails() }
        binding.reopenTelebirrButton.setOnClickListener { reopenActivePayoutInTelebirr() }
        binding.clearLogsButton.setOnClickListener { clearLogs() }
        binding.walletRefresh.setOnRefreshListener { refreshDashboard() }
        binding.walletRefresh.setColorSchemeResources(R.color.bc_primary)
        binding.cancelPayoutButton.setOnClickListener { cancelActivePayout() }

        binding.gatewaySwitch.setOnCheckedChangeListener { _, checked ->
            if (suppressGatewaySwitch) return@setOnCheckedChangeListener
            applyGatewayEnabled(checked)
        }
        binding.settingsGatewaySwitch.setOnCheckedChangeListener { _, checked ->
            if (suppressGatewaySwitch) return@setOnCheckedChangeListener
            applyGatewayEnabled(checked)
        }
        binding.telebirrSwitch.setOnCheckedChangeListener { _, checked ->
            if (!suppressProviderSwitches) prefs.setTelebirrEnabled(checked)
            refreshProviderChips()
        }
        binding.cbeSwitch.setOnCheckedChangeListener { _, checked ->
            if (!suppressProviderSwitches) prefs.setCbeEnabled(checked)
            refreshProviderChips()
        }
        binding.autoPayoutSwitch.setOnCheckedChangeListener { _, checked ->
            if (suppressAutoPayoutSwitch) return@setOnCheckedChangeListener
            prefs.setAutoPayoutEnabled(checked)
            refreshAutoPayoutHint()
            if (checked) {
                lifecycleScope.launch { tryAutoPayoutFromDashboard() }
            }
        }
        binding.handsFreeSwitch.setOnCheckedChangeListener { _, checked ->
            if (suppressHandsFreeSwitch) return@setOnCheckedChangeListener
            prefs.setHandsFreePayoutEnabled(checked)
            refreshHandsFreeStatus()
        }
        binding.simSpinner.onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
            override fun onItemSelected(parent: AdapterView<*>?, view: View?, position: Int, id: Long) {
                val subId = simOptions.getOrNull(position)?.second ?: -1
                prefs.setSimSubscriptionId(subId)
                if (subId < 0) {
                    prefs.setMonitoredSimSubscriptionIds(
                        simOptions.drop(1).map { it.second }.filter { it >= 0 }
                    )
                } else {
                    prefs.setMonitoredSimSubscriptionIds(listOf(subId))
                }
            }
            override fun onNothingSelected(parent: AdapterView<*>?) {}
        }

        requestPermissionsIfNeeded()
    }

    override fun onResume() {
        super.onResume()
        loadForm()
        refreshAll()
        refreshHandsFreeStatus()
        startWalletAutoRefresh()
        lifecycleScope.launch { processQueuedPayoutIfNeeded() }
        lifecycleScope.launch {
            GatewayController.clearStuckActivePayout()
            tryAutoPayoutFromDashboard()
        }
    }

    private suspend fun processQueuedPayoutIfNeeded() {
        val result = GatewayController.resumeQueuedPayout()
        if (result.message == "No queued payout" || result.message == "Queued payout cleared") return
        if (!result.success) {
            Toast.makeText(this@MainActivity, result.message, Toast.LENGTH_LONG).show()
            return
        }
        val launchReq = result.launchRequest ?: return
        val launch = TelebirrPayoutLauncher.launch(
            context = this@MainActivity,
            receiver = launchReq.receiver,
            amount = launchReq.amount,
            receiverName = launchReq.receiverName,
            withdrawalId = launchReq.withdrawalId,
            handsFree = launchReq.handsFree,
            telebirrPin = launchReq.telebirrPin,
        )
        if (launch.launched) {
            GatewayPreferences(this).clearQueuedPayout()
            Toast.makeText(this@MainActivity, launch.message, Toast.LENGTH_LONG).show()
        } else {
            GatewayController.releasePayoutAfterFailedLaunch(launchReq.withdrawalId)
            Toast.makeText(this@MainActivity, launch.message, Toast.LENGTH_LONG).show()
        }
        updateActivePayoutBanner()
        refreshWithdrawals()
    }

    override fun onPause() {
        super.onPause()
        stopWalletAutoRefresh()
        stopDiagnosticsAutoRefresh()
    }

    private fun setupBottomNav() {
        binding.bottomNav.setOnItemSelectedListener { item ->
            when (item.itemId) {
                R.id.nav_withdrawals -> showPanel(Panel.WITHDRAWALS)
                R.id.nav_wallet -> showPanel(Panel.WALLET)
                R.id.nav_activity -> showPanel(Panel.ACTIVITY)
                R.id.nav_settings -> showPanel(Panel.SETTINGS)
                else -> showPanel(Panel.DASHBOARD)
            }
            true
        }
        showPanel(Panel.DASHBOARD)
    }

    /** Show deposits (0) or withdrawals (1) list and advanced withdrawal tools. */
    private fun applyWalletTabUi(tab: Int) {
        walletTab = tab.coerceIn(0, 1)
        binding.depositsSection.visibility = if (walletTab == 0) View.VISIBLE else View.GONE
        binding.withdrawalsSection.visibility = if (walletTab == 1) View.VISIBLE else View.GONE
        binding.withdrawalToolsCard.visibility = View.GONE
        binding.queueTitleText.text = if (walletTab == 1) "Withdrawal queue" else "Deposit queue"
        binding.queueSubtitleText.text = if (walletTab == 1) {
            "Tap Pay to open TeleBirr, send manually, then SMS auto-verifies the payout."
        } else {
            "Incoming payment SMS are verified with high-security matching."
        }
        val session = prefs.getActivePayout()
        if (walletTab == 1 && session != null) {
            binding.activePayoutCard.visibility = View.VISIBLE
            binding.activePayoutText.text =
                "Pay ${session.amount.toInt()} ETB to ${session.receiverNumber} — waiting for TeleBirr SMS"
            binding.withdrawalSummaryText.text =
                "Active payout: ${session.amount.toInt()} ETB to ${session.receiverNumber}. If TeleBirr closed, reopen it below."
        } else {
            binding.activePayoutCard.visibility = View.GONE
            binding.withdrawalSummaryText.text = if (walletTab == 1) {
                "Use Pay in TeleBirr for each withdrawal. Another phone can work in parallel — claims are locked per device."
            } else {
                "Tap a deposit reference to copy it while you verify incoming SMS."
            }
        }
    }

    private fun openWalletTab(tab: Int) {
        val target = if (tab == 1) R.id.nav_withdrawals else R.id.nav_wallet
        if (binding.bottomNav.selectedItemId == target) {
            showPanel(if (tab == 1) Panel.WITHDRAWALS else Panel.WALLET)
        } else {
            binding.bottomNav.selectedItemId = target
        }
    }

    private enum class Panel { DASHBOARD, WALLET, WITHDRAWALS, ACTIVITY, SETTINGS }

    private fun showPanel(panel: Panel) {
        currentPanel = panel
        binding.panelDashboard.visibility = if (panel == Panel.DASHBOARD) View.VISIBLE else View.GONE
        binding.walletRefresh.visibility =
            if (panel == Panel.WALLET || panel == Panel.WITHDRAWALS) View.VISIBLE else View.GONE
        binding.panelActivity.visibility = if (panel == Panel.ACTIVITY) View.VISIBLE else View.GONE
        binding.panelSettings.visibility = if (panel == Panel.SETTINGS) View.VISIBLE else View.GONE
        when (panel) {
            Panel.ACTIVITY -> refreshLogs()
            Panel.WITHDRAWALS -> {
                walletTab = 1
                applyWalletTabUi(1)
                binding.withdrawalsSection.visibility = View.VISIBLE
                binding.depositsSection.visibility = View.GONE
                refreshWithdrawals()
            }
            Panel.WALLET -> {
                walletTab = 0
                applyWalletTabUi(0)
                refreshWithdrawals()
            }
            Panel.SETTINGS -> {
                refreshDiagnostics()
                refreshHandsFreeStatus()
                startDiagnosticsAutoRefresh()
            }
            else -> {}
        }
        if (panel != Panel.SETTINGS) stopDiagnosticsAutoRefresh()
    }

    private fun startWalletAutoRefresh() {
        stopWalletAutoRefresh()
        walletAutoRefreshJob = lifecycleScope.launch {
            while (true) {
                val navId = binding.bottomNav.selectedItemId
                if (navId == R.id.nav_withdrawals || navId == R.id.nav_wallet || navId == R.id.nav_dashboard) {
                    refreshWithdrawals()
                }
                val sleepMs = if (navId == R.id.nav_withdrawals) 5_000L else 10_000L
                delay(sleepMs)
            }
        }
    }

    private fun stopWalletAutoRefresh() {
        walletAutoRefreshJob?.cancel()
        walletAutoRefreshJob = null
    }

    private fun startDiagnosticsAutoRefresh() {
        stopDiagnosticsAutoRefresh()
        diagnosticsAutoRefreshJob = lifecycleScope.launch {
            while (true) {
                delay(20_000)
                if (binding.bottomNav.selectedItemId == R.id.nav_settings) {
                    refreshDiagnostics()
                }
            }
        }
    }

    private fun stopDiagnosticsAutoRefresh() {
        diagnosticsAutoRefreshJob?.cancel()
        diagnosticsAutoRefreshJob = null
    }

    private fun setupLogFilters() {
        val buttons = listOf(
            binding.filterAll to "all",
            binding.filterSent to "sent",
            binding.filterFailed to "failed",
            binding.filterQueued to "queued",
        )
        buttons.forEach { (btn, filter) ->
            btn.setOnClickListener {
                logFilter = filter
                updateFilterButtons(buttons)
                refreshLogs()
            }
        }
        updateFilterButtons(buttons)
    }

    private fun updateFilterButtons(buttons: List<Pair<MaterialButton, String>>) {
        buttons.forEach { (btn, filter) ->
            val active = logFilter == filter
            btn.alpha = if (active) 1f else 0.55f
        }
    }

    private fun refreshAll() {
        refreshUi()
        refreshStats()
        refreshWithdrawals()
        refreshLogs()
        refreshDiagnostics()
        updateMeta()
    }

    private fun updateMeta() {
        val label = prefs.getDeviceLabel().ifBlank { prefs.getDeviceId() }
        binding.deviceMetaText.text = "$label · v${BuildConfig.VERSION_NAME}"
        val heartbeat = prefs.getLastHeartbeatAt()
        val sync = prefs.getLastDashboardSyncAt()
        binding.settingsInfoText.text = buildString {
            append("App v").append(BuildConfig.VERSION_NAME)
            append(" · Device ").append(prefs.getDeviceId())
            if (heartbeat > 0) append("\nLast heartbeat ").append(timeFmt.format(Date(heartbeat)))
            if (sync > 0) append("\nLast sync ").append(timeFmt.format(Date(sync)))
        }
        binding.updateStatusText.text = "Current app v${BuildConfig.VERSION_NAME}"
    }

    private fun loadForm() {
        binding.webhookUrlInput.setText(prefs.getWebhookUrl())
        binding.heartbeatUrlInput.setText(prefs.getHeartbeatUrl())
        binding.secretInput.setText(prefs.getSecret())
        binding.deviceIdInput.setText(prefs.getDeviceId())
        binding.telebirrSendersInput.setText(prefs.getTelebirrSenders().joinToString(", "))
        binding.cbeSendersInput.setText(prefs.getCbeSenders().joinToString(", "))
        suppressGatewaySwitch = true
        binding.gatewaySwitch.isChecked = prefs.isGatewayEnabled()
        binding.settingsGatewaySwitch.isChecked = prefs.isGatewayEnabled()
        suppressGatewaySwitch = false
        suppressProviderSwitches = true
        binding.telebirrSwitch.isChecked = prefs.isTelebirrEnabled()
        binding.cbeSwitch.isChecked = prefs.isCbeEnabled()
        suppressProviderSwitches = false
        suppressAutoPayoutSwitch = true
        binding.autoPayoutSwitch.isChecked = false
        binding.autoPayoutSwitch.visibility = View.GONE
        binding.autoPayoutHintText.visibility = View.GONE
        suppressAutoPayoutSwitch = false
        suppressHandsFreeSwitch = true
        binding.handsFreeSwitch.isChecked = false
        binding.handsFreeSwitch.visibility = View.GONE
        binding.telebirrPinInput.visibility = View.GONE
        suppressHandsFreeSwitch = false
        selectSimInSpinner(prefs.getSimSubscriptionId())
        refreshProviderChips()
        refreshAutoPayoutHint()
        refreshHandsFreeStatus()
    }

    private fun refreshHandsFreeStatus() {
        if (!::binding.isInitialized) return
        binding.handsFreeStatusText.text = HandsFreePayoutHelper.readinessMessage(
            this,
            prefs.isHandsFreePayoutEnabled(),
            prefs.hasTelebirrPin(),
        )
    }

    private fun showHandsFreeSetupDialog() {
        AlertDialog.Builder(this)
            .setTitle("Enable hands-free payouts")
            .setMessage(
                "Android blocks sideloaded apps from accessibility until you allow it.\n\n" +
                    "1. Tap “Open app settings” below\n" +
                    "2. Tap ⋮ (top right) → Allow restricted settings → confirm\n" +
                    "3. Return here → tap “Open accessibility”\n" +
                    "4. Turn on “Bingo Champ payout helper”\n\n" +
                    "On some LG/Samsung phones: App info → three dots menu → Allow restricted settings."
            )
            .setPositiveButton("Open app settings") { _, _ -> openAppSettings() }
            .setNeutralButton("Open accessibility") { _, _ -> openAccessibilitySettings() }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun openAppSettings() {
        startActivity(
            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                data = Uri.fromParts("package", packageName, null)
            },
        )
    }

    private fun openAccessibilitySettings() {
        startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
    }

    private fun refreshAutoPayoutHint() {
        if (!::binding.isInitialized) return
        val localOn = prefs.isAutoPayoutEnabled()
        val serverOn = prefs.isServerAutoPayoutEnabled()
        val max = prefs.getServerAutoPayoutMaxEtb().toInt()
        binding.autoPayoutHintText.text = when {
            !localOn -> "Auto-payout off on this phone."
            !serverOn || max <= 0 -> "Auto-payout disabled in admin settings."
            else -> "Auto-opens TeleBirr for TeleBirr withdrawals up to $max ETB. PIN required each time."
        }
    }

    private fun refreshProviderChips() {
        styleChip(binding.chipTelebirr, prefs.isTelebirrEnabled(), "Telebirr")
        styleChip(binding.chipCbe, prefs.isCbeEnabled(), "CBE")
    }

    private fun styleChip(view: android.widget.TextView, enabled: Boolean, label: String) {
        view.text = if (enabled) "$label ON" else "$label OFF"
        view.setBackgroundResource(
            if (enabled) R.drawable.bg_provider_chip else R.drawable.bg_provider_chip_off
        )
        view.setTextColor(
            ContextCompat.getColor(this, if (enabled) R.color.bc_primary else R.color.bc_muted)
        )
    }

    private fun saveConfig() {
        val url = binding.webhookUrlInput.text?.toString()?.trim().orEmpty()
        if (!url.startsWith("http")) {
            Toast.makeText(this, "Enter a valid webhook URL", Toast.LENGTH_SHORT).show()
            return
        }
        if (!url.contains("/webhooks/sms/")) {
            Toast.makeText(
                this,
                "Use https://bingochampgame.lat/webhooks/sms/inbound or scan pairing QR",
                Toast.LENGTH_LONG,
            ).show()
            return
        }
        prefs.setWebhookUrl(url)
        prefs.setHeartbeatUrl(binding.heartbeatUrlInput.text?.toString()?.trim().orEmpty())
        prefs.setSecret(binding.secretInput.text?.toString().orEmpty())
        prefs.setDeviceId(binding.deviceIdInput.text?.toString().orEmpty())
        prefs.setTelebirrSenders(splitCsv(binding.telebirrSendersInput.text?.toString()))
        prefs.setCbeSenders(splitCsv(binding.cbeSendersInput.text?.toString()))
        prefs.setTelebirrEnabled(binding.telebirrSwitch.isChecked)
        prefs.setCbeEnabled(binding.cbeSwitch.isChecked)
        prefs.setTelebirrPin(binding.telebirrPinInput.text?.toString().orEmpty())
        prefs.setHandsFreePayoutEnabled(binding.handsFreeSwitch.isChecked)
        prefs.syncDerivedUrlsFromWebhook()
        val secretOk = prefs.getSecret().isNotBlank()
        if (secretOk && !prefs.isGatewayEnabled()) {
            applyGatewayEnabled(true)
        } else {
            Toast.makeText(this, "Saved — testing connection…", Toast.LENGTH_SHORT).show()
        }
        verifyGatewayAfterSave()
        refreshUi()
        updateMeta()
        refreshHandsFreeStatus()
    }

    private fun verifyGatewayAfterSave() {
        binding.saveButton.isEnabled = false
        lifecycleScope.launch {
            try {
                HeartbeatWorker.runNow(this@MainActivity)
                val result = GatewayController.verifyGatewaySetup()
                val message = when {
                    result.syncError != null ->
                        "Saved but sync failed: ${result.syncError}"
                    !result.heartbeatOk ->
                        "Saved but heartbeat failed — re-scan pairing QR for the secret"
                    !result.pingOk ->
                        "Saved but server unreachable: ${result.pingMessage}"
                    result.pendingWithdrawals > 0 && !result.autoPayoutReady ->
                        "Connected · ${result.pendingWithdrawals} withdrawals · blocked: ${result.autoPayoutBlockReason}"
                    result.pendingWithdrawals > 0 ->
                        "Connected · ${result.pendingWithdrawals} withdrawals · auto-payout ready"
                    else -> "Connected · gateway live"
                }
                Toast.makeText(this@MainActivity, message, Toast.LENGTH_LONG).show()
                if (result.syncError != null || !result.heartbeatOk) {
                    GatewayNotificationHelper.notifySyncFailed(this@MainActivity, message)
                }
                refreshAll()
            } catch (e: Exception) {
                Toast.makeText(
                    this@MainActivity,
                    e.message ?: "Connection test failed",
                    Toast.LENGTH_LONG,
                ).show()
            } finally {
                binding.saveButton.isEnabled = true
            }
        }
    }

    private fun refreshDashboard() {
        binding.refreshButton.isEnabled = false
        lifecycleScope.launch {
            try {
                val result = GatewayController.syncDashboardFull()
                if (result.syncError != null) {
                    Toast.makeText(this@MainActivity, result.syncError, Toast.LENGTH_LONG).show()
                } else {
                    dashboardResult = result
                    applyDashboardResult(result)
                    Toast.makeText(this@MainActivity, "Synced with server", Toast.LENGTH_SHORT).show()
                }
            } catch (e: Exception) {
                Toast.makeText(this@MainActivity, e.message ?: "Sync failed", Toast.LENGTH_LONG).show()
            } finally {
                binding.refreshButton.isEnabled = true
                binding.walletRefresh.isRefreshing = false
                refreshStats()
                updateMeta()
            }
        }
    }

    private fun refreshWithdrawals() {
        lifecycleScope.launch {
            try {
                val result = GatewayController.syncDashboardFull()
                if (result.syncError != null) {
                    // Keep previous list — silent wipe was the main "empty withdrawals" bug.
                    if (currentPanel == Panel.WITHDRAWALS || currentPanel == Panel.WALLET) {
                        binding.emptyWithdrawalsText.text = result.syncError
                        binding.emptyWithdrawalsText.visibility = View.VISIBLE
                        if (currentPanel == Panel.WITHDRAWALS) {
                            Toast.makeText(this@MainActivity, result.syncError, Toast.LENGTH_LONG).show()
                        }
                    }
                    return@launch
                }
                dashboardResult = result
                binding.emptyWithdrawalsText.text = "No pending withdrawals"
                applyDashboardResult(result)
                tryAutoPayoutFromDashboard(result)
            } catch (e: Exception) {
                if (currentPanel == Panel.WITHDRAWALS || currentPanel == Panel.WALLET) {
                    val msg = e.message ?: "Sync failed"
                    binding.emptyWithdrawalsText.text = msg
                    if (withdrawalsAdapter.itemCount == 0) {
                        binding.emptyWithdrawalsText.visibility = View.VISIBLE
                    }
                }
            }
        }
    }

    private fun applyDashboardResult(result: GatewayDashboardResult) {
        depositsAdapter.submitList(result.deposits.toList())
        withdrawalsAdapter.submitList(result.withdrawals.toList()) {
            // NestedScrollView + wrap_content RecyclerView needs a remeasure after DiffUtil.
            binding.withdrawalsRecycler.requestLayout()
            binding.depositsRecycler.requestLayout()
        }

        binding.emptyDepositsText.visibility =
            if (result.deposits.isEmpty()) View.VISIBLE else View.GONE
        binding.emptyWithdrawalsText.visibility =
            if (result.withdrawals.isEmpty()) View.VISIBLE else View.GONE

        val depositTotal = result.deposits.sumOf { it.amount }.toInt()
        val withdrawTotal = result.withdrawals.sumOf { it.amount }.toInt()
        binding.walletDepositTotal.text = if (result.deposits.isEmpty()) {
            "0 ETB"
        } else {
            "$depositTotal ETB · ${result.deposits.size}"
        }
        binding.walletWithdrawTotal.text = if (result.withdrawals.isEmpty()) {
            "0 ETB"
        } else {
            "$withdrawTotal ETB · ${result.withdrawals.size}"
        }

        binding.statPendingWithdrawals.text = result.withdrawals.size.toString()
        binding.statDashboardDeposits.text = result.deposits.size.toString()
        binding.statPendingDeposits.text =
            (result.deposits.size + result.withdrawals.size).toString()
        binding.statTransfersToday.text = result.transfersToday.toString()
        binding.statWithdrawalsVerifiedToday.text = result.withdrawalsVerifiedToday.toString()

        binding.openDepositsButton.text = "Deposits ${result.deposits.size}"
        binding.openWithdrawalsButton.text = "Withdrawals ${result.withdrawals.size}"

        val syncAt = prefs.getLastDashboardSyncAt()
        binding.lastSyncText.text = if (syncAt > 0) {
            "Last synced ${timeFmt.format(Date(syncAt))}"
        } else {
            "Tap Sync to pull server stats"
        }
        // Keep the visible list while sync runs — never snap Withdrawals → Deposits.
        val tab = when (currentPanel) {
            Panel.WITHDRAWALS -> 1
            Panel.WALLET -> walletTab
            else -> walletTab
        }
        applyWalletTabUi(tab)
    }

    private fun updateActivePayoutBanner() {
        val tab = when (currentPanel) {
            Panel.WITHDRAWALS -> 1
            else -> walletTab
        }
        applyWalletTabUi(tab)
        if (walletTab == 1) {
            refreshAutoPayoutHint()
        }
    }

    private suspend fun tryAutoPayoutFromDashboard(result: GatewayDashboardResult? = dashboardResult) {
        // Manual withdrawals only — no auto-claim.
    }

    private fun startPayout(item: PendingWithdrawalItem) {
        lifecycleScope.launch {
            try {
                val payout = GatewayController.startPayout(item)
                if (!payout.success) {
                    Toast.makeText(this@MainActivity, payout.message, Toast.LENGTH_LONG).show()
                    return@launch
                }

                val launchReq = payout.launchRequest
                if (launchReq != null) {
                    val launch = TelebirrPayoutLauncher.launch(
                        context = this@MainActivity,
                        receiver = launchReq.receiver,
                        amount = launchReq.amount,
                        receiverName = launchReq.receiverName,
                        withdrawalId = launchReq.withdrawalId,
                        handsFree = launchReq.handsFree,
                        telebirrPin = launchReq.telebirrPin,
                    )
                    if (!launch.launched) {
                        GatewayController.releasePayoutAfterFailedLaunch(launchReq.withdrawalId)
                        Toast.makeText(this@MainActivity, launch.message, Toast.LENGTH_LONG).show()
                        updateActivePayoutBanner()
                        refreshWithdrawals()
                        return@launch
                    }
                    Toast.makeText(this@MainActivity, launch.message, Toast.LENGTH_LONG).show()
                } else {
                    Toast.makeText(this@MainActivity, payout.message, Toast.LENGTH_LONG).show()
                }

                updateActivePayoutBanner()
                refreshWithdrawals()
            } catch (e: Exception) {
                Toast.makeText(this@MainActivity, e.message ?: "Payout failed", Toast.LENGTH_LONG).show()
            }
        }
    }

    private fun releasePayout(item: PendingWithdrawalItem) {
        lifecycleScope.launch {
            try {
                val result = GatewayController.releasePayoutClaim(item.id)
                Toast.makeText(this@MainActivity, result.message, Toast.LENGTH_SHORT).show()
                updateActivePayoutBanner()
                refreshWithdrawals()
            } catch (e: Exception) {
                Toast.makeText(this@MainActivity, e.message ?: "Cancel failed", Toast.LENGTH_LONG).show()
            }
        }
    }

    private fun cancelActivePayout() {
        releasePayout(
            PendingWithdrawalItem(
                id = prefs.getActivePayoutId(),
                playerName = "Player",
                amount = 0.0,
                method = "",
                receiverNumber = null,
                createdAt = 0L,
            )
        )
    }

    private fun copyActivePayoutDetails() {
        val session = prefs.getActivePayout()
        if (session == null) {
            Toast.makeText(this, "No active payout", Toast.LENGTH_SHORT).show()
            return
        }
        copyToClipboard(
            "Active payout",
            "Phone: ${session.receiverNumber}\nAmount: ${session.amount.toInt()} ETB\nWithdrawal: ${session.withdrawalId}"
        )
    }

    private fun reopenActivePayoutInTelebirr() {
        val session = prefs.getActivePayout()
        if (session == null) {
            Toast.makeText(this, "No active payout", Toast.LENGTH_SHORT).show()
            return
        }
        val automationOn = prefs.hasTelebirrPin() &&
            HandsFreePayoutHelper.isAccessibilityEnabled(this) &&
            prefs.isHandsFreePayoutEnabled()
        val launch = TelebirrPayoutLauncher.launch(
            context = this,
            receiver = session.receiverNumber,
            amount = session.amount,
            receiverName = "Player",
            withdrawalId = session.withdrawalId,
            handsFree = automationOn,
            telebirrPin = if (automationOn) prefs.getTelebirrPin() else "",
        )
        Toast.makeText(this, launch.message, Toast.LENGTH_LONG).show()
    }

    private fun refreshStats() {
        lifecycleScope.launch {
            val daily = GatewayController.getDailyStats()
            binding.statSentToday.text = daily.sentToday.toString()
            binding.statSuccessRate.text = "${daily.successRate}%"
        }
    }

    private fun runTestPost() {
        saveConfig()
        binding.testButton.isEnabled = false
        lifecycleScope.launch {
            try {
                val entry = GatewayController.sendTestPost()
                Toast.makeText(
                    this@MainActivity,
                    if (entry.status == "sent") "Test POST OK" else "Test failed: ${entry.detail}",
                    Toast.LENGTH_LONG
                ).show()
            } catch (e: Exception) {
                Toast.makeText(this@MainActivity, e.message ?: "Test failed", Toast.LENGTH_LONG).show()
            } finally {
                binding.testButton.isEnabled = true
                refreshLogs()
                refreshUi()
                refreshStats()
            }
        }
    }

    private fun runPingServer() {
        saveConfig()
        binding.pingButton.isEnabled = false
        lifecycleScope.launch {
            try {
                Toast.makeText(this@MainActivity, GatewayController.pingServer(), Toast.LENGTH_LONG).show()
            } catch (e: Exception) {
                Toast.makeText(this@MainActivity, e.message ?: "Ping failed", Toast.LENGTH_LONG).show()
            } finally {
                binding.pingButton.isEnabled = true
            }
        }
    }

    private fun checkForGatewayUpdate() {
        saveConfig()
        binding.updateAppButton.isEnabled = false
        binding.updateStatusText.text = "Checking for update…"
        lifecycleScope.launch {
            try {
                val info = GatewayController.checkForAppUpdate()
                val downloadUrl = resolveGatewayApkUrl(info)
                binding.updateStatusText.text = buildString {
                    append("Current v").append(BuildConfig.VERSION_NAME)
                    if (info != null) {
                        append(" · Latest v").append(info.versionName)
                        when {
                            !info.ready -> append(" · APK not published yet")
                            info.updateAvailable -> append(" · Update available — downloading")
                            else -> append(" · Re-installing published build")
                        }
                    } else {
                        append(" · Downloading from server")
                    }
                }
                if (info != null && !info.ready) {
                    Toast.makeText(this@MainActivity, "APK not published on server yet", Toast.LENGTH_LONG).show()
                    return@launch
                }
                val install = withContext(Dispatchers.IO) {
                    ApkInstaller.downloadApk(this@MainActivity, downloadUrl)
                }
                binding.updateStatusText.text = install.message
                if (install.needsUnknownSources) {
                    Toast.makeText(this@MainActivity, install.message, Toast.LENGTH_LONG).show()
                    ApkInstaller.openUnknownSourcesSettings(this@MainActivity)
                } else if (install.success) {
                    val launch = ApkInstaller.launchInstaller(
                        this@MainActivity,
                        install.apkPath.orEmpty(),
                    )
                    binding.updateStatusText.text = launch.message
                    Toast.makeText(this@MainActivity, launch.message, Toast.LENGTH_LONG).show()
                } else {
                    // Fallback: open browser download if in-app install fails
                    openApkDownload(downloadUrl)
                    Toast.makeText(
                        this@MainActivity,
                        "${install.message} — opened browser download",
                        Toast.LENGTH_LONG
                    ).show()
                }
            } catch (e: Exception) {
                openApkDownload(PRODUCTION_GATEWAY_APK_URL)
                binding.updateStatusText.text = e.message ?: "Update failed"
                Toast.makeText(
                    this@MainActivity,
                    e.message ?: "Opening APK download",
                    Toast.LENGTH_LONG
                ).show()
            } finally {
                binding.updateAppButton.isEnabled = true
            }
        }
    }

    private fun resolveGatewayApkUrl(info: AppUpdateInfo?): String {
        val fromPrefs = prefs.getApkDownloadUrl().trim()
        if (fromPrefs.startsWith("http")) return fromPrefs
        val fromApi = info?.downloadUrl?.trim().orEmpty()
        if (fromApi.startsWith("https://")) return fromApi
        return PRODUCTION_GATEWAY_APK_URL
    }

    private fun openApkDownload(url: String) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
        } catch (_: Exception) {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(PRODUCTION_GATEWAY_APK_URL)))
        }
    }

    private fun clearLogs() {
        lifecycleScope.launch {
            GatewayController.clearDeliveryLogs()
            refreshLogs()
            Toast.makeText(this@MainActivity, "Activity log cleared", Toast.LENGTH_SHORT).show()
        }
    }

    private fun refreshDiagnostics() {
        lifecycleScope.launch {
            try {
                val d = GatewayController.collectDiagnostics()
                binding.diagnosticsApiLatencyText.text =
                    "API latency: ${d.apiLatencyMs?.let { "${it}ms" } ?: "offline"}"
                binding.diagnosticsQueueText.text =
                    "Queue: ${d.queueSize} pending · oldest ${formatAge(d.oldestQueueAgeSec)}"
                binding.diagnosticsRetryText.text = buildString {
                    append("Retries: max ").append(d.maxRetryAttempts)
                    d.nextRetryInSec?.let { append(" · next in ").append(formatAge(it)) }
                }
                binding.diagnosticsSyncText.text = buildString {
                    append("Heartbeat: ")
                    append(d.lastHeartbeatSec?.let { formatAge(it) + " ago" } ?: "never")
                    append(" · Sync: ")
                    append(d.lastSyncSec?.let { formatAge(it) + " ago" } ?: "never")
                }
                binding.diagnosticsPayoutText.text =
                    "Claim timeout: ${d.activePayoutRemainingSec?.let { "${formatAge(it)} left" } ?: "no active payout"}"
            } catch (_: Exception) {
                binding.diagnosticsApiLatencyText.text = "Diagnostics unavailable."
            }
        }
    }

    private fun formatAge(totalSec: Int): String {
        val sec = totalSec.coerceAtLeast(0)
        val min = sec / 60
        val rem = sec % 60
        return if (min > 0) "${min}m ${rem}s" else "${rem}s"
    }

    private fun applyGatewayEnabled(enabled: Boolean) {
        prefs.setGatewayEnabled(enabled)
        suppressGatewaySwitch = true
        binding.gatewaySwitch.isChecked = enabled
        binding.settingsGatewaySwitch.isChecked = enabled
        suppressGatewaySwitch = false
        if (enabled) {
            GatewayForegroundService.start(this)
            HeartbeatWorker.schedule(this)
            HeartbeatWorker.runNow(this)
            lifecycleScope.launch { GatewayController.runPayoutWatchCycle() }
        } else {
            GatewayForegroundService.stop(this)
        }
        refreshUi()
    }

    private fun refreshUi() {
        val enabled = prefs.isGatewayEnabled()
        val secretOk = prefs.getSecret().isNotBlank()
        val urlOk = prefs.getWebhookUrl().startsWith("http")
        val active = enabled && secretOk && urlOk
        val heartbeatAt = prefs.getLastHeartbeatAt()
        val heartbeatAgeSec = if (heartbeatAt > 0) ((System.currentTimeMillis() - heartbeatAt) / 1000L).toInt() else -1
        val heartbeatFresh = heartbeatAgeSec in 0..180

        binding.statusText.text = when {
            !enabled -> "Gateway paused"
            !secretOk || !urlOk -> "Setup incomplete"
            else -> "Live — forwarding SMS"
        }
        binding.lastDeliveryText.text = prefs.getLastDeliverySummary().ifBlank {
            "Waiting for incoming payment SMS"
        }

        val healthBg = when {
            !enabled -> R.color.bc_health_warn_bg
            !secretOk || !urlOk -> R.color.bc_health_bad_bg
            heartbeatFresh -> R.color.bc_health_ok_bg
            heartbeatAt > 0 -> R.color.bc_health_warn_bg
            else -> R.color.bc_health_warn_bg
        }
        binding.healthBanner.setBackgroundResource(R.drawable.bg_health_banner)
        binding.healthBanner.setBackgroundColor(ContextCompat.getColor(this, healthBg))
        binding.healthBanner.text = when {
            !enabled -> "Paused — turn Gateway ON in Settings (top switch) or Home tab"
            !secretOk || !urlOk -> "Setup incomplete — scan pairing QR or enter webhook + secret"
            heartbeatFresh -> "Healthy · heartbeat ${formatAge(heartbeatAgeSec)} ago · queue auto-retry on"
            heartbeatAt > 0 -> "Heartbeat stale (${formatAge(heartbeatAgeSec)} ago) — check network / battery"
            else -> "Waiting for first heartbeat — keep app open after enabling"
        }
        binding.settingsGatewayStatusText.text = when {
            !enabled -> "Gateway is OFF — toggle above to forward SMS and run auto payouts."
            !secretOk || !urlOk -> "Enter webhook URL + secret below, then tap Save."
            else -> "Gateway is ON — auto-deposit active · manual withdrawals ready."
        }

        val dot = GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(
                ContextCompat.getColor(
                    this@MainActivity,
                    when {
                        active && heartbeatFresh -> R.color.bc_success
                        active -> R.color.bc_accent
                        enabled -> R.color.bc_accent
                        else -> R.color.bc_muted
                    }
                )
            )
        }
        binding.statusDot.background = dot
        refreshProviderChips()
    }

    private fun refreshLogs() {
        lifecycleScope.launch {
            val logs = GatewayController.getRecentLogs(logFilter)
            logsAdapter.submitList(logs)
            binding.emptyLogsText.visibility =
                if (logs.isEmpty()) View.VISIBLE else View.GONE
        }
    }

    private fun copyToClipboard(label: String, value: String) {
        val cm = getSystemService(CLIPBOARD_SERVICE) as ClipboardManager
        cm.setPrimaryClip(ClipData.newPlainText(label, value))
        Toast.makeText(this, "$label copied", Toast.LENGTH_SHORT).show()
    }

    private fun populateSimSpinner() {
        simOptions = listOf("All SIMs" to -1) + readSimSubscriptions()
        binding.simSpinner.adapter = ArrayAdapter(
            this,
            android.R.layout.simple_spinner_dropdown_item,
            simOptions.map { it.first }
        )
        selectSimInSpinner(prefs.getSimSubscriptionId())
    }

    private fun selectSimInSpinner(subscriptionId: Int) {
        binding.simSpinner.setSelection(
            simOptions.indexOfFirst { it.second == subscriptionId }.coerceAtLeast(0)
        )
    }

    @Suppress("DEPRECATION")
    private fun readSimSubscriptions(): List<Pair<String, Int>> {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.LOLLIPOP_MR1) return emptyList()
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.READ_PHONE_STATE)
            != PackageManager.PERMISSION_GRANTED
        ) return emptyList()
        val manager = getSystemService(TELEPHONY_SUBSCRIPTION_SERVICE) as? SubscriptionManager ?: return emptyList()
        val infos: List<SubscriptionInfo> = try {
            manager.activeSubscriptionInfoList ?: emptyList()
        } catch (_: SecurityException) {
            emptyList()
        }
        return infos.map { info ->
            val label = info.displayName?.toString()?.ifBlank { null }
                ?: "SIM ${info.simSlotIndex + 1}"
            "$label (sub ${info.subscriptionId})" to info.subscriptionId
        }
    }

    private fun requestPermissionsIfNeeded() {
        val needed = mutableListOf<String>()
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECEIVE_SMS) != PackageManager.PERMISSION_GRANTED) {
            needed += Manifest.permission.RECEIVE_SMS
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.READ_SMS) != PackageManager.PERMISSION_GRANTED) {
            needed += Manifest.permission.READ_SMS
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.READ_PHONE_STATE) != PackageManager.PERMISSION_GRANTED) {
            needed += Manifest.permission.READ_PHONE_STATE
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            needed += Manifest.permission.POST_NOTIFICATIONS
        }
        if (needed.isNotEmpty()) permissionLauncher.launch(needed.toTypedArray())
    }

    private fun openBatterySettings() {
        val pm = getSystemService(POWER_SERVICE) as PowerManager
        if (!pm.isIgnoringBatteryOptimizations(packageName)) {
            startActivity(
                Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                    data = Uri.parse("package:$packageName")
                }
            )
        } else {
            Toast.makeText(this, "Battery optimization already disabled", Toast.LENGTH_SHORT).show()
        }
    }

    private fun splitCsv(raw: String?): List<String> {
        if (raw.isNullOrBlank()) return emptyList()
        return raw.split(",").map { it.trim() }.filter { it.isNotEmpty() }
    }

    companion object {
        const val EXTRA_PROCESS_QUEUED_PAYOUT = "process_queued_payout"
        private const val PRODUCTION_GATEWAY_APK_URL =
            "https://bingochampgame.lat/admin/bingo-champ-gateway.apk"
    }
}
