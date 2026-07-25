package com.bingochamp.gateway.payout

import android.content.Context
import android.graphics.Rect
import android.view.accessibility.AccessibilityNodeInfo
import kotlin.math.abs

/** PIN entry for TeleBirr SuperApp — exact digit taps only, no loose matching. */
object TelebirrPinHelper {
    val PIN_SCREEN_LABELS = listOf(
        "pin", "password", "passcode", "enter pin", "enter password", "enter your pin",
        "input pin", "security", "verify", "login", "log in", "unlock",
    )

    private val DELETE_LABELS = listOf(
        "delete", "backspace", "clear", "remove", "del", "⌫",
    )

    fun screenShowsPinScreen(root: AccessibilityNodeInfo): Boolean {
        if (findPasswordField(root) != null) return true
        val flat = TelebirrAccessibilityHelper.flatten(root)
        if (flat.any { node -> PIN_SCREEN_LABELS.any { nodeText(node).contains(it) } }) return true
        if (countLabeledKeypadDigits(flat) >= 4) return true
        if (findSingleCharPinFields(root).size >= 4) return true
        return keypadButtons(root).size >= 10
    }

    /**
     * Enter exactly one PIN digit per call. [session.pinDigitIndex] tracks position in [pin].
     */
    fun enterPin(
        context: Context,
        root: AccessibilityNodeInfo,
        session: PayoutAutomationSession,
        pin: String,
    ): Boolean {
        if (pin.isBlank()) return true
        if (session.pinDigitIndex >= pin.length) return true

        if (session.pinDigitIndex == 0 && enterFullPin(context, root, pin)) {
            session.pinDigitIndex = pin.length
            return true
        }

        val singleFields = findSingleCharPinFields(root)
        if (singleFields.size >= pin.length && session.pinDigitIndex < singleFields.size) {
            val ch = pin[session.pinDigitIndex].toString()
            if (TelebirrAccessibilityHelper.setText(context, singleFields[session.pinDigitIndex], ch)) {
                session.pinDigitIndex++
                return session.pinDigitIndex >= pin.length
            }
        }

        val digit = pin[session.pinDigitIndex]
        if (!clickKeypadDigit(root, digit)) {
            return false
        }

        session.pinDigitIndex++
        return session.pinDigitIndex >= pin.length
    }

    fun enterFullPin(context: Context, root: AccessibilityNodeInfo, pin: String): Boolean {
        findPasswordField(root)?.let { field ->
            if (TelebirrAccessibilityHelper.setText(context, field, pin)) return true
        }
        for (node in TelebirrAccessibilityHelper.flatten(root)) {
            if (!node.isEditable) continue
            val text = nodeText(node)
            if (PIN_SCREEN_LABELS.any { text.contains(it) }) {
                if (TelebirrAccessibilityHelper.setText(context, node, pin)) return true
            }
        }
        return false
    }

    /** Clear wrong partial PIN before retrying from the start. */
    fun clearPartialPin(root: AccessibilityNodeInfo, session: PayoutAutomationSession) {
        session.pinDigitIndex = 0
        repeat(8) {
            if (!tapDeleteKey(root)) return
            Thread.sleep(120)
        }
    }

    fun syncPinDigitIndex(root: AccessibilityNodeInfo, session: PayoutAutomationSession, pin: String) {
        val filled = countFilledPinSlots(root)
        if (filled in 1..pin.length && filled > session.pinDigitIndex) {
            session.pinDigitIndex = filled
        }
    }

    private fun countFilledPinSlots(root: AccessibilityNodeInfo): Int {
        findPasswordField(root)?.let { field ->
            val text = field.text?.toString().orEmpty()
            if (text.isNotEmpty()) return text.length
        }
        val single = findSingleCharPinFields(root)
        if (single.isNotEmpty()) {
            return single.count { node -> node.text?.toString()?.trim().orEmpty().isNotEmpty() }
        }
        return 0
    }

    fun findPasswordField(root: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        for (node in TelebirrAccessibilityHelper.flatten(root)) {
            if (node.isPassword) return node
        }
        for (node in TelebirrAccessibilityHelper.flatten(root)) {
            if (!node.isEditable) continue
            val text = nodeText(node)
            if (PIN_SCREEN_LABELS.any { text.contains(it) }) return node
        }
        return null
    }

    fun findSingleCharPinFields(root: AccessibilityNodeInfo): List<AccessibilityNodeInfo> {
        val fields = TelebirrAccessibilityHelper.flatten(root)
            .filter { node ->
                if (!node.isEditable) return@filter false
                val cls = node.className?.toString().orEmpty()
                cls.contains("EditText", ignoreCase = true) ||
                    node.isPassword ||
                    node.maxTextLength == 1
            }
            .sortedWith(compareBy({ nodeBounds(it).top }, { nodeBounds(it).left }))
        if (fields.size in 4..8) return fields
        return emptyList()
    }

    fun clickKeypadDigit(root: AccessibilityNodeInfo, digit: Char): Boolean {
        val label = digit.toString()
        val layout = buildKeypadLayout(root)
        layout[digit]?.let { if (clickDigitNode(it)) return true }

        for (node in TelebirrAccessibilityHelper.flatten(root)) {
            if (!isExactDigitNode(node, label)) continue
            if (clickDigitNode(node)) return true
        }

        for (node in TelebirrAccessibilityHelper.flatten(root)) {
            val id = node.viewIdResourceName?.lowercase().orEmpty()
            if (id.matches(Regex(".*(?:key|btn|num|digit)[_\\-]?$label$"))) {
                if (clickDigitNode(node)) return true
            }
        }

        return false
    }

    private fun isExactDigitNode(node: AccessibilityNodeInfo, label: String): Boolean {
        val text = node.text?.toString()?.trim().orEmpty()
        val desc = node.contentDescription?.toString()?.trim().orEmpty()
        if (text == label || desc == label) return true
        if (text.equals("number $label", ignoreCase = true)) return true
        if (desc.equals("number $label", ignoreCase = true)) return true
        if (text.equals("digit $label", ignoreCase = true)) return true
        if (desc.equals("digit $label", ignoreCase = true)) return true
        return false
    }

    private fun buildKeypadLayout(root: AccessibilityNodeInfo): Map<Char, AccessibilityNodeInfo> {
        val labeled = mutableMapOf<Char, AccessibilityNodeInfo>()
        for (node in TelebirrAccessibilityHelper.flatten(root)) {
            val text = node.text?.toString()?.trim().orEmpty()
            val desc = node.contentDescription?.toString()?.trim().orEmpty()
            val digit = parseSingleDigit(text) ?: parseSingleDigit(desc)
            if (digit != null && isInKeypadZone(node, root)) {
                labeled.putIfAbsent(digit, node)
            }
        }
        if (labeled.size >= 10) return labeled

        val buttons = keypadButtons(root)
        if (buttons.size < 10) return labeled

        val rows = groupIntoRows(buttons)
        if (rows.size < 3) return labeled

        val padRows = rows.takeLast(4)
        if (padRows.size >= 3 && padRows[0].size == 3 && padRows[1].size == 3 && padRows[2].size == 3) {
            labeled.putIfAbsent('1', padRows[0][0])
            labeled.putIfAbsent('2', padRows[0][1])
            labeled.putIfAbsent('3', padRows[0][2])
            labeled.putIfAbsent('4', padRows[1][0])
            labeled.putIfAbsent('5', padRows[1][1])
            labeled.putIfAbsent('6', padRows[1][2])
            labeled.putIfAbsent('7', padRows[2][0])
            labeled.putIfAbsent('8', padRows[2][1])
            labeled.putIfAbsent('9', padRows[2][2])
            if (padRows.size >= 4) {
                val bottom = padRows[3]
                val zero = when (bottom.size) {
                    1 -> bottom[0]
                    3 -> bottom[1]
                    else -> bottom.minByOrNull { abs(nodeBounds(it).centerX() - nodeBounds(padRows[2][1]).centerX()) }
                }
                if (zero != null) labeled.putIfAbsent('0', zero)
            }
        }
        return labeled
    }

    private fun parseSingleDigit(value: String): Char? {
        if (value.length != 1) return null
        val ch = value[0]
        return if (ch.isDigit()) ch else null
    }

    private fun keypadButtons(root: AccessibilityNodeInfo): List<AccessibilityNodeInfo> {
        return TelebirrAccessibilityHelper.flatten(root)
            .filter { node -> isKeypadButton(node, root) }
            .sortedWith(compareBy({ nodeBounds(it).top }, { nodeBounds(it).left }))
    }

    private fun isKeypadButton(node: AccessibilityNodeInfo, root: AccessibilityNodeInfo): Boolean {
        if (!isInKeypadZone(node, root)) return false
        val rect = nodeBounds(node)
        if (rect.width() < 28 || rect.height() < 28) return false
        if (rect.width() > nodeBounds(root).width() / 2) return false
        if (!node.isClickable && node.parent?.isClickable != true) return false
        val cls = node.className?.toString()?.lowercase().orEmpty()
        return node.isClickable ||
            cls.contains("button") ||
            isExactDigitNode(node, "0") ||
            ('1'..'9').any { isExactDigitNode(node, it.toString()) }
    }

    private fun isInKeypadZone(node: AccessibilityNodeInfo, root: AccessibilityNodeInfo): Boolean {
        val window = nodeBounds(root)
        val rect = nodeBounds(node)
        return rect.centerY() >= window.top + window.height() * 0.40f
    }

    private fun groupIntoRows(nodes: List<AccessibilityNodeInfo>): List<List<AccessibilityNodeInfo>> {
        if (nodes.isEmpty()) return emptyList()
        val rowTol = (nodeBounds(nodes.first()).height() * 0.55).toInt().coerceAtLeast(24)
        val rows = mutableListOf<MutableList<AccessibilityNodeInfo>>()
        for (node in nodes) {
            val y = nodeBounds(node).centerY()
            val last = rows.lastOrNull()
            if (last == null || abs(nodeBounds(last.first()).centerY() - y) > rowTol) {
                rows.add(mutableListOf(node))
            } else {
                last.add(node)
            }
        }
        rows.forEach { row -> row.sortBy { nodeBounds(it).left } }
        return rows
    }

    private fun tapDeleteKey(root: AccessibilityNodeInfo): Boolean {
        return TelebirrAccessibilityHelper.clickByLabels(root, DELETE_LABELS)
    }

    private fun clickDigitNode(node: AccessibilityNodeInfo): Boolean {
        if (TelebirrAccessibilityHelper.click(node)) return true
        val parent = node.parent ?: return false
        return TelebirrAccessibilityHelper.click(parent)
    }

    private fun countLabeledKeypadDigits(flat: List<AccessibilityNodeInfo>): Int {
        var count = 0
        for (d in '0'..'9') {
            val label = d.toString()
            if (flat.any { isExactDigitNode(it, label) && (it.isClickable || it.parent?.isClickable == true) }) {
                count++
            }
        }
        return count
    }

    private fun nodeBounds(node: AccessibilityNodeInfo): Rect {
        val rect = Rect()
        node.getBoundsInScreen(rect)
        return rect
    }

    private fun nodeText(node: AccessibilityNodeInfo): String =
        TelebirrAccessibilityHelper.nodeText(node)
}
