package com.bingochamp.gateway.payout

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.os.Bundle
import android.view.accessibility.AccessibilityNodeInfo
import com.bingochamp.gateway.prefs.GatewayPreferences

object TelebirrAccessibilityHelper {
    val TELEBIRR_PACKAGES = setOf(
        "cn.tydic.ethiopay",
        "com.ethiotelecom.telebirr",
        "cn.tydic.ethiopia.telebirr",
        "et.telebirr.customer",
    )

    val SEND_MONEY_LABELS = listOf(
        "send money", "send to telebirr", "transfer money", "money transfer",
        "transfer to telebirr", "ገንዘብ ላክ",
    )

    val TO_INDIVIDUAL_LABELS = listOf(
        "to individual", "individual", "send to individual", "to person",
        "send to person", "mobile user", "telebirr user",
    )

    val OK_LABELS = listOf("ok")

    /** Step 7 — confirm send (exact "send", not "send money"). */
    val SEND_BUTTON_LABELS = listOf("send", "ላክ")

    val FINISHED_LABELS = listOf(
        "finished", "done", "success", "successful", "completed", "thank you",
        "transaction successful", "transfer successful",
    )

    val PIN_LABELS = listOf("pin", "password", "enter pin", "enter password", "passcode")

    val PHONE_HINTS = listOf(
        "phone", "mobile", "number", "recipient", "telebirr", "account", "merchant",
        "ቁጥር", "ስልክ",
    )

    val AMOUNT_HINTS = listOf(
        "amount", "etb", "birr", "money", "enter amount", "transfer amount", "መጠን",
        "transfer", "0.00", "enter transfer", "ብር",
    )

    val NAME_HINTS = listOf(
        "name", "recipient name", "receiver", "beneficiary", "display name", "ስም",
    )

    fun flatten(root: AccessibilityNodeInfo?): List<AccessibilityNodeInfo> {
        if (root == null) return emptyList()
        val out = mutableListOf<AccessibilityNodeInfo>()
        val queue = ArrayDeque<AccessibilityNodeInfo>()
        queue.add(root)
        while (queue.isNotEmpty()) {
            val node = queue.removeFirst()
            out += node
            for (i in 0 until node.childCount) {
                node.getChild(i)?.let { queue.add(it) }
            }
        }
        return out
    }

    fun collectVisibleLabels(root: AccessibilityNodeInfo, limit: Int = 24): List<String> {
        val seen = LinkedHashSet<String>()
        for (node in flatten(root)) {
            val text = nodeText(node)
            if (text.isBlank()) continue
            if (text.length < 2) continue
            if (text.length > 60) continue
            seen += text
            if (seen.size >= limit) break
        }
        return seen.toList()
    }

    fun nodeText(node: AccessibilityNodeInfo): String = buildString {
        node.text?.let { append(it).append(' ') }
        node.contentDescription?.let { append(it).append(' ') }
        node.hintText?.let { append(it) }
    }.trim().lowercase()

    fun click(node: AccessibilityNodeInfo): Boolean {
        var cur: AccessibilityNodeInfo? = node
        var depth = 0
        while (cur != null && depth < 8) {
            if (cur.isClickable && cur.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
                return true
            }
            cur = cur.parent
            depth++
        }
        return false
    }

    fun setText(context: Context, node: AccessibilityNodeInfo, text: String): Boolean {
        if (fieldMatches(node, text)) return true

        if (fieldHasRepeatedValue(node, text)) {
            clearField(node)
        }

        node.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
        val args = Bundle()
        args.putCharSequence(
            AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,
            text,
        )
        if (node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args) && fieldMatches(node, text)) {
            return true
        }

        clearField(node)
        val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        clipboard.setPrimaryClip(ClipData.newPlainText("telebirr_field", text))
        node.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
        val pasted = node.performAction(AccessibilityNodeInfo.ACTION_PASTE) && fieldMatches(node, text)
        clipboard.setPrimaryClip(ClipData.newPlainText("telebirr_field", ""))
        return pasted
    }

    fun fieldMatches(node: AccessibilityNodeInfo, expected: String): Boolean {
        val current = node.text?.toString()?.trim().orEmpty()
        if (current.isEmpty()) return false
        if (current == expected) return true
        val digitsCurrent = digitsOnly(current)
        val digitsExpected = digitsOnly(expected)
        if (digitsExpected.isEmpty()) return false
        return digitsCurrent == digitsExpected
    }

    private fun fieldHasRepeatedValue(node: AccessibilityNodeInfo, expected: String): Boolean {
        val digitsCurrent = digitsOnly(node.text?.toString().orEmpty())
        val digitsExpected = digitsOnly(expected)
        if (digitsExpected.isEmpty() || digitsCurrent.length <= digitsExpected.length) return false
        return digitsCurrent.startsWith(digitsExpected + digitsExpected) ||
            digitsCurrent.contains(digitsExpected + digitsExpected)
    }

    private fun digitsOnly(value: String): String = value.replace(Regex("[^0-9.]"), "")

    private fun clearField(node: AccessibilityNodeInfo) {
        node.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
        val clearArgs = Bundle()
        clearArgs.putCharSequence(
            AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,
            "",
        )
        node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, clearArgs)
    }

    fun clickByLabels(root: AccessibilityNodeInfo, labels: List<String>): Boolean {
        if (labels.isEmpty()) return false
        if (clickExactLabel(root, labels)) return true
        if (clickFirstMatching(root, labels)) return true
        for (label in labels) {
            if (clickPartialLabel(root, label)) return true
        }
        return false
    }

    private fun clickPartialLabel(root: AccessibilityNodeInfo, label: String): Boolean {
        val needle = label.trim().lowercase()
        if (needle.isEmpty()) return false
        for (node in flatten(root)) {
            val text = nodeText(node)
            if (text.isBlank()) continue
            if (text == needle || text.contains(needle)) {
                if (click(node)) return true
            }
        }
        return false
    }

    fun isTelebirrPackage(context: Context, packageId: String): Boolean {
        if (packageId.isBlank()) return false
        if (packageId in TELEBIRR_PACKAGES) return true
        val stored = GatewayPreferences(context).getTelebirrPackageId()
        if (stored.isNotBlank() && packageId == stored) return true
        val lower = packageId.lowercase()
        return lower.contains("telebirr") || lower.contains("ethiopay")
    }

    fun clickFirstMatching(root: AccessibilityNodeInfo, labels: List<String>): Boolean {
        for (node in flatten(root)) {
            val text = nodeText(node)
            if (text.isBlank()) continue
            if (labels.any { label -> text == label || text.contains(label) }) {
                if (click(node)) return true
            }
        }
        return false
    }

    /** Prefer exact label match (e.g. OK, Send) to avoid wrong taps. */
    fun clickExactLabel(root: AccessibilityNodeInfo, labels: List<String>): Boolean {
        for (label in labels) {
            if (clickExactText(root, label)) return true
        }
        return false
    }

    fun clickSendMoneyMenu(root: AccessibilityNodeInfo): Boolean =
        clickFirstMatching(root, SEND_MONEY_LABELS)

    fun clickToIndividual(root: AccessibilityNodeInfo): Boolean =
        clickFirstMatching(root, TO_INDIVIDUAL_LABELS)

    fun clickOkButton(root: AccessibilityNodeInfo): Boolean =
        clickExactLabel(root, OK_LABELS)

    fun clickSendButton(root: AccessibilityNodeInfo): Boolean =
        clickExactLabel(root, SEND_BUTTON_LABELS)

    fun screenShowsTransferForm(root: AccessibilityNodeInfo): Boolean {
        if (screenShowsPinKeypad(root)) return false
        return findPhoneField(root) != null || findAmountField(root) != null
    }

    fun screenShowsFinished(root: AccessibilityNodeInfo): Boolean =
        screenShowsLabels(root, FINISHED_LABELS)

    fun screenShowsLabels(root: AccessibilityNodeInfo, labels: List<String>): Boolean {
        if (labels.isEmpty()) return false
        val flat = flatten(root)
        return flat.any { node ->
            val text = nodeText(node)
            labels.any { label -> text.contains(label) }
        }
    }

    fun clickExactText(root: AccessibilityNodeInfo, target: String): Boolean {
        val needle = target.trim().lowercase()
        for (node in flatten(root)) {
            val text = nodeText(node)
            if (text == needle && click(node)) return true
            val desc = node.contentDescription?.toString()?.trim()?.lowercase()
            if (desc == needle && click(node)) return true
        }
        return false
    }

    private fun matchesAny(text: String, hints: List<String>): Boolean =
        hints.any { text.contains(it) }

    private fun isPhoneLikeField(text: String): Boolean =
        matchesAny(text, PHONE_HINTS) && !matchesAny(text, AMOUNT_HINTS)

    private fun isAmountLikeField(text: String): Boolean = matchesAny(text, AMOUNT_HINTS)

    private fun isNameLikeField(text: String): Boolean =
        matchesAny(text, NAME_HINTS) && !matchesAny(text, PHONE_HINTS)

    fun findEditable(root: AccessibilityNodeInfo, matcher: (AccessibilityNodeInfo, String) -> Boolean): AccessibilityNodeInfo? {
        for (node in flatten(root)) {
            if (!isInputNode(node)) continue
            val text = nodeText(node)
            if (matcher(node, text)) return node
        }
        return null
    }

    private fun isInputNode(node: AccessibilityNodeInfo): Boolean {
        if (node.isPassword) return false
        val className = node.className?.toString().orEmpty()
        return node.isEditable || className.contains("EditText", ignoreCase = true)
    }

    fun findPhoneField(root: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        findEditable(root) { _, text -> isPhoneLikeField(text) }?.let { return it }
        val editables = flatten(root).filter { isInputNode(it) }
        return editables.firstOrNull { node ->
            val text = nodeText(node)
            !isAmountLikeField(text) && !isNameLikeField(text)
        }
    }

    fun findAmountField(root: AccessibilityNodeInfo, phoneAlreadyFilled: String? = null): AccessibilityNodeInfo? {
        findEditable(root) { _, text -> isAmountLikeField(text) }?.let { return it }
        val editables = flatten(root).filter { isInputNode(it) }
        val phoneDigits = phoneAlreadyFilled?.replace(Regex("[^0-9]"), "").orEmpty()
        return editables.lastOrNull { node ->
            val text = nodeText(node)
            val current = node.text?.toString()?.replace(Regex("[^0-9]"), "").orEmpty()
            !isPhoneLikeField(text) &&
                (phoneDigits.isEmpty() || current != phoneDigits)
        }
    }

    fun findNameField(root: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        findEditable(root) { _, text -> isNameLikeField(text) }?.let { return it }
        return null
    }

    fun findPinField(root: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        for (node in flatten(root)) {
            if (!node.isEditable) continue
            if (node.isPassword) return node
            val text = nodeText(node)
            if (PIN_LABELS.any { text.contains(it) }) return node
        }
        return null
    }

    fun screenHasSendMenu(root: AccessibilityNodeInfo): Boolean {
        for (node in flatten(root)) {
            val text = nodeText(node)
            if (SEND_MONEY_LABELS.any { text.contains(it) }) return true
        }
        return false
    }

    fun screenShowsPhoneStep(root: AccessibilityNodeInfo): Boolean {
        if (screenShowsPinKeypad(root)) return false
        val flat = flatten(root)
        if (flat.any { isPhoneLikeField(nodeText(it)) && !it.isEditable }) return true
        if (findPhoneField(root) == null) return false
        // Still on phone step until amount labels appear.
        return !flat.any { isAmountLikeField(nodeText(it)) }
    }

    fun screenShowsAmountStep(root: AccessibilityNodeInfo): Boolean {
        if (screenShowsPinKeypad(root)) return false
        val flat = flatten(root)
        if (flat.any { isAmountLikeField(nodeText(it)) && !it.isEditable }) return true
        return findAmountField(root) != null &&
            flat.any { isAmountLikeField(nodeText(it)) || nodeText(it).contains("enter amount") }
    }

    fun screenShowsNameStep(root: AccessibilityNodeInfo): Boolean {
        if (screenShowsPinKeypad(root)) return false
        return findNameField(root) != null ||
            flatten(root).any { isNameLikeField(nodeText(it)) && !it.isEditable }
    }

    fun screenShowsReviewStep(root: AccessibilityNodeInfo): Boolean {
        if (screenShowsPinKeypad(root)) return false
        val flat = flatten(root)
        val hasSummary = flat.any { node ->
            val text = nodeText(node)
            text.contains("summary") || text.contains("review") || text.contains("confirm transfer") ||
                text.contains("transaction detail")
        }
        val hasEditable = flat.any { it.isEditable && !it.isPassword }
        return hasSummary && !hasEditable
    }

    fun screenShowsPinKeypad(root: AccessibilityNodeInfo): Boolean =
        TelebirrPinHelper.screenShowsPinScreen(root)

    /** @deprecated use TelebirrPinHelper */
    fun clickPinKeypadDigit(root: AccessibilityNodeInfo, digit: Char): Boolean =
        TelebirrPinHelper.clickKeypadDigit(root, digit)

    fun enterPinText(context: Context, root: AccessibilityNodeInfo, pin: String): Boolean =
        TelebirrPinHelper.enterFullPin(context, root, pin)
}
