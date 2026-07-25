package com.bingochamp.gateway.parse

import android.util.Log

data class ParsedCredit(
    val provider: String,
    val txnId: String,
    val amountEtb: Double,
    val sender: String? = null,
    val senderPhone: String? = null,
    val receivedAt: String? = null,
)

/** Telebirr merchant debit / outbound transfer confirmation (withdrawal payout). */
data class ParsedDebit(
    val provider: String,
    val txnId: String,
    val amountEtb: Double,
    val receiverPhone: String? = null,
    val receiverName: String? = null,
    val transferredAt: String? = null,
)

object SmsParser {
    private const val TAG = "GatewaySms"

    private val telebirrAmounts = listOf(
        Regex("""\([^)]+\)\s+([\d,]+(?:\.\d{1,2})?)\s*ብር"""),
        Regex("""([\d,]+(?:\.\d{1,2})?)\s*ብር\s+በ\s+\d{2}/\d{2}/\d{4}"""),
        Regex("""([\d,]+(?:\.\d{1,2})?)\s*ብር\s+.*?ተቀብለዋል"""),
        Regex("""(?:you have )?received\s+(?:a\s+transfer\s+of\s+)?ETB\s*([\d,]+(?:\.\d{1,2})?)""", RegexOption.IGNORE_CASE),
        Regex("""(?:you have )?received\s+(?:a\s+transfer\s+of\s+)?(?:ETB|Birr|Br\.?)\s*([\d,]+(?:\.\d{1,2})?)""", RegexOption.IGNORE_CASE),
        Regex("""(?:you have )?received\s+(?:ETB\s+)?([\d,]+(?:\.\d{1,2})?)\s+birr\b""", RegexOption.IGNORE_CASE),
        Regex("""(?:you have )?received\s+(?:ETB\s+)?([\d,]+(?:\.\d{1,2})?)""", RegexOption.IGNORE_CASE),
        Regex("""received\s+(?:ETB|Birr|Br\.?)\s*([\d,]+(?:\.\d{1,2})?)""", RegexOption.IGNORE_CASE),
        Regex(
            """([\d,]+(?:\.\d{1,2})?)\s*(?:ETB|Birr|Br\.?)\s+(?:has been|was)\s+(?:received|credited)""",
            RegexOption.IGNORE_CASE
        ),
        Regex("""ETB\s*([\d,]+(?:\.\d{1,2})?)\s+(?:has been|was)\s+received""", RegexOption.IGNORE_CASE),
        Regex("""credited\s+(?:with\s+)?(?:ETB|Birr|Br\.?)\s*([\d,]+(?:\.\d{1,2})?)""", RegexOption.IGNORE_CASE),
        Regex("""amount\s*(?:of|:)?\s*(?:ETB|Birr|Br\.?)\s*([\d,]+(?:\.\d{1,2})?)""", RegexOption.IGNORE_CASE),
        Regex("""(?:ETB|Birr|Br\.?)\s*([\d,]+(?:\.\d{1,2})?)""", RegexOption.IGNORE_CASE),
    )
    private val telebirrTxn = listOf(
        Regex("""የሂሳብ\s+እንቅስቃሴ\s+ቁጥርዎ\s+([A-Z0-9]{4,})"""),
        Regex("""ቁጥርዎ\s+([A-Z0-9]{4,})"""),
        Regex("""(?:your\s+)?transaction\s+number\s+is\s*([A-Z0-9]{4,})""", RegexOption.IGNORE_CASE),
        Regex("""transaction\s+number[:\s]+([A-Z0-9]{4,})""", RegexOption.IGNORE_CASE),
        Regex("""(?:your\s+)?txn\s+id\s+is\s*([A-Z0-9]{4,})""", RegexOption.IGNORE_CASE),
        Regex(
            """(?:txn\s*id|transaction\s*(?:number|id|no\.?)|transaction\s*number)(?:\s+is)?[:\s]+([A-Z0-9]{4,})""",
            RegexOption.IGNORE_CASE
        ),
        Regex("""(?:trx\s*id|receipt\s*(?:no\.?|number)?|receipt\s*#)[:\s]+([A-Z0-9]{4,})""", RegexOption.IGNORE_CASE),
        Regex("""transactioninfo\.ethiotelecom\.et/receipt/([A-Z0-9]{4,})""", RegexOption.IGNORE_CASE),
        Regex("""\b(C[A-Z0-9]{8,24})\b""", RegexOption.IGNORE_CASE),
        Regex("""\b([A-Z]{2}\d{2}[A-Z0-9]{4,8})\b"""),
    )
    private val telebirrSender = listOf(
        Regex("""ከ\s+(.+?)\s*\((?:\+?251|0)?9[\d*]{8,12}\)"""),
        Regex("""ከ\s+((?:\+?251|0)?9[\d*]{8,12})"""),
        Regex("""from\s+(.+?)\s*\((?:\+?251|0)?9[\d*]{8,12}\)""", RegexOption.IGNORE_CASE),
        Regex("""from\s+((?:\+?251|0)?9[\d*]{8,12})""", RegexOption.IGNORE_CASE),
        Regex(
            """from\s+([A-Za-z][A-Za-z0-9 .'-]{1,48}?)(?:\s+on|\s+at|[,.]\s*(?:Your|YOUR|Transaction|TRANSACTION|\d{4}-|\d{2}-))""",
            RegexOption.IGNORE_CASE
        ),
    )

    /**
     * `transferred ETB {amount} to {name} ({phone}) on {date} {time}. Your transaction number is {txnId}.`
     */
    private val telebirrOutboundPrimary = Regex(
        """transferred\s+ETB\s+([\d,]+(?:\.\d{1,2})?)\s+to\s+(.+?)\s*\(((?:\+?251|0)?9[\d*]{8,12})\)\s+on\s+(\d{1,2}/\d{1,2}/\d{4}\s+\d{1,2}:\d{2}(?::\d{2})?).*?(?:your\s+)?transaction\s+number\s+is\s+([A-Z0-9]{4,})""",
        setOf(RegexOption.IGNORE_CASE, RegexOption.DOT_MATCHES_ALL)
    )
    private val telebirrOutboundAmount = Regex(
        """(?:transferred|sent|paid|debited)\s+ETB\s+([\d,]+(?:\.\d{1,2})?)""",
        RegexOption.IGNORE_CASE
    )
    private val telebirrOutboundTxn = listOf(
        Regex("""(?:your\s+)?transaction\s+number\s+is\s+([A-Z0-9]{4,})""", RegexOption.IGNORE_CASE),
        Regex("""(?:txn\s*id|transaction\s*(?:number|id|no\.?))(?:\s+is)?[:\s]+([A-Z0-9]{4,})""", RegexOption.IGNORE_CASE),
        Regex("""transactioninfo\.ethiotelecom\.et/receipt/([A-Z0-9]{4,})""", RegexOption.IGNORE_CASE),
    )
    private val telebirrOutboundPhone = listOf(
        Regex("""\(((?:\+?251|0)?9[\d*]{8,12})\)"""),
        Regex("""\b((?:\+?251|0)?9[\d*]{8,12})\b"""),
        Regex("""\b(09\d{8})\b"""),
        Regex("""\b(2519\d{8})\b"""),
    )
    private val telebirrOutboundAt = Regex(
        """\b(?:on|at)\s+(\d{1,2}/\d{1,2}/\d{4}\s+\d{1,2}:\d{2}(?::\d{2})?)""",
        RegexOption.IGNORE_CASE
    )

    private val cbeAmounts = listOf(
        Regex("""credited\s+with\s+(?:ETB|Birr|Br\.?)\s*([\d,]+(?:\.\d{1,2})?)""", RegexOption.IGNORE_CASE),
        Regex(
            """(?:account|a/c)[^\n]{0,80}?credited\s+(?:with\s+)?(?:ETB|Birr|Br\.?)\s*([\d,]+(?:\.\d{1,2})?)""",
            RegexOption.IGNORE_CASE
        ),
        Regex("""(?:ETB|Birr|Br\.?)\s*([\d,]+(?:\.\d{1,2})?)\s+(?:is\s+)?credited""", RegexOption.IGNORE_CASE),
        Regex("""received\s+(?:ETB|Birr|Br\.?)\s*([\d,]+(?:\.\d{1,2})?)""", RegexOption.IGNORE_CASE),
        Regex("""amount\s*(?:of|:)?\s*(?:ETB|Birr|Br\.?)\s*([\d,]+(?:\.\d{1,2})?)""", RegexOption.IGNORE_CASE),
        Regex("""(?:ETB|Birr|Br\.?)\s*([\d,]+(?:\.\d{1,2})?)""", RegexOption.IGNORE_CASE),
    )
    private val cbeTxn = listOf(
        Regex("""(?:ref(?:erence)?|txn(?:\s*id)?)[:\s\-#]*([A-Z0-9]{6,})""", RegexOption.IGNORE_CASE),
        Regex("""\b(FT\d{5,}[A-Z0-9]*)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b([A-Z]{2}\d{5,}[A-Z0-9]*)\b"""),
    )

    private val telebirrReceivedAt = Regex("""(?:በ|on)\s+(\d{2}/\d{2}/\d{4}\s+\d{2}:\d{2}:\d{2})""", RegexOption.IGNORE_CASE)

    private fun normalizeSmsBody(body: String): String =
        body.replace('\u00a0', ' ')
            .replace(Regex("""[\u200B-\u200D\uFEFF]"""), "")
            .trim()

    fun parse(body: String, telebirrSenders: List<String>, cbeSenders: List<String>, sender: String): ParsedCredit? {
        val normalized = normalizeSmsBody(body)
        if (looksLikeOutbound(normalized)) return null
        val hinted = hintProvider(sender, telebirrSenders, cbeSenders) ?: hintProviderFromBody(normalized)
        if (hinted != "cbe") {
            parseTelebirr(normalized)?.let { return it }
        }
        if (hinted != "telebirr") {
            parseCbe(normalized)?.let { return it }
        }
        return null
    }

    /** Parse Telebirr withdrawal / outbound debit confirmation SMS. */
    fun parseOutbound(body: String): ParsedDebit? {
        val text = normalizeSmsBody(body)
        if (!looksLikeOutbound(text)) return null

        telebirrOutboundPrimary.find(text)?.let { match ->
            val amount = match.groupValues[1].replace(",", "").toDoubleOrNull()
            val txn = normalizeTxnId(match.groupValues[5])
            if (amount != null && amount > 0 && !txn.isNullOrBlank() && txn.length >= 4) {
                return ParsedDebit(
                    provider = "telebirr",
                    txnId = txn,
                    amountEtb = amount,
                    receiverName = match.groupValues[2].trim().replace(Regex("""\s+"""), " "),
                    receiverPhone = normalizePhoneToken(match.groupValues[3]),
                    transferredAt = match.groupValues[4].trim(),
                )
            }
        }

        val amount = telebirrOutboundAmount.find(text)?.groupValues?.get(1)
            ?.replace(",", "")?.toDoubleOrNull()
        var txn: String? = null
        for (pattern in telebirrOutboundTxn) {
            txn = normalizeTxnId(pattern.find(text)?.groupValues?.get(1))
            if (!txn.isNullOrBlank()) break
        }
        if (amount == null || amount <= 0 || txn.isNullOrBlank() || txn.length < 4) return null

        var phone: String? = null
        for (pattern in telebirrOutboundPhone) {
            phone = normalizePhoneToken(pattern.find(text)?.groupValues?.get(1))
            if (!phone.isNullOrBlank()) break
            phone = null
        }
        val transferredAt = telebirrOutboundAt.find(text)?.groupValues?.get(1)?.trim()
        return ParsedDebit("telebirr", txn, amount, phone, transferredAt = transferredAt)
    }

    /** Keep digits and * so masked phones like 2519****6110 survive for server matching. */
    private fun normalizePhoneToken(raw: String?): String? {
        if (raw.isNullOrBlank()) return null
        val token = raw.replace(Regex("""[^\d*]"""), "")
        if (token.replace("*", "").length < 4) return null
        if (token.length < 9) return null
        return token
    }

    fun logUnrecognized(sender: String, body: String) {
        Log.w(TAG, "Unrecognized SMS format from $sender: $body")
    }

    private fun looksLikeOutbound(body: String): Boolean {
        if (Regex("""received\s+ETB""", RegexOption.IGNORE_CASE).containsMatchIn(body)) return false
        return Regex("""(?:transferred|sent|paid|debited)\s+ETB""", RegexOption.IGNORE_CASE).containsMatchIn(body)
    }

    private fun hintProviderFromBody(body: String): String? {
        val lower = body.lowercase()
        return when {
            lower.contains("telebirr") ||
                lower.contains("ethio telecom") ||
                lower.contains("ethiotelecom") ||
                body.contains("transactioninfo.ethiotelecom.et", ignoreCase = true) ||
                body.contains("ቴሌብር") ||
                body.contains("ተቀብለዋል") ||
                body.contains("ኢትዮ ቴሌኮም") ||
                body.contains("የሂሳብ እንቅስቃሴ") -> "telebirr"
            lower.contains("cbe") ||
                lower.contains("commercial bank") ||
                lower.contains("combank") ||
                lower.contains("8080") ||
                Regex("""\bFT\d{5,}""").containsMatchIn(body) ||
                Regex("""account[^\n]{0,40}credited""", RegexOption.IGNORE_CASE).containsMatchIn(body) -> "cbe"
            else -> null
        }
    }

    private fun hintProvider(sender: String, telebirr: List<String>, cbe: List<String>): String? {
        val t = matchesSender(sender, telebirr)
        val c = matchesSender(sender, cbe)
        return when {
            t && !c -> "telebirr"
            c && !t -> "cbe"
            else -> null
        }
    }

    private fun matchesSender(sender: String, allowed: List<String>): Boolean {
        val normalized = sender.lowercase().trim()
        return allowed.any {
            val needle = it.trim().lowercase()
            needle.isNotEmpty() && (normalized == needle || normalized.contains(needle) || needle.contains(normalized))
        }
    }

    private fun normalizeTxnId(raw: String?): String? {
        if (raw.isNullOrBlank()) return null
        return raw.trim().uppercase().replace(Regex("""[^A-Z0-9]+$"""), "")
    }

    private fun parseTelebirr(body: String): ParsedCredit? {
        var amount: Double? = null
        for (pattern in telebirrAmounts) {
            amount = pattern.find(body)?.groupValues?.get(1)?.replace(",", "")?.toDoubleOrNull()
            if (amount != null && amount > 0) break
        }
        var txn: String? = null
        for (pattern in telebirrTxn) {
            txn = normalizeTxnId(pattern.find(body)?.groupValues?.get(1))
            if (!txn.isNullOrBlank()) break
        }
        if (amount == null || txn.isNullOrBlank() || txn.length < 4) return null
        val senderInfo = parseTelebirrSender(body)
        val receivedAt = telebirrReceivedAt.find(body)?.groupValues?.get(1)
        return ParsedCredit("telebirr", txn, amount, senderInfo.first, senderInfo.second, receivedAt)
    }

    private fun parseTelebirrSender(body: String): Pair<String?, String?> {
        for (pattern in telebirrSender) {
            val match = pattern.find(body) ?: continue
            val token = match.groupValues[1].trim().replace(Regex("""\s+"""), " ")
            if (token.isBlank()) continue
            if (Regex("""^(?:\+?251|0)?9[\d*]{8,12}$""", RegexOption.IGNORE_CASE).matches(token.replace(" ", ""))) {
                val phone = token.replace(Regex("""[^\d*]"""), "").replace("*", "")
                return phone to phone
            }
            return token to null
        }
        return null to null
    }

    private fun parseCbe(body: String): ParsedCredit? {
        val lower = body.lowercase()
        if (!lower.contains("cbe") &&
            !lower.contains("commercial bank") &&
            !lower.contains("combank") &&
            !lower.contains("8080") &&
            !Regex("""\bFT\d{5,}""").containsMatchIn(body) &&
            !Regex("""account[^\n]{0,40}credited""", RegexOption.IGNORE_CASE).containsMatchIn(body)
        ) {
            return null
        }
        var amount: Double? = null
        for (pattern in cbeAmounts) {
            amount = pattern.find(body)?.groupValues?.get(1)?.replace(",", "")?.toDoubleOrNull()
            if (amount != null && amount > 0) break
        }
        var txn: String? = null
        for (pattern in cbeTxn) {
            txn = normalizeTxnId(pattern.find(body)?.groupValues?.get(1))
            if (!txn.isNullOrBlank()) break
        }
        if (amount == null || txn.isNullOrBlank()) return null
        return ParsedCredit("cbe", txn, amount)
    }
}
