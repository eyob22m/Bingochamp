package com.bingochamp.gateway.payout

/**
 * Ethiopian mobile numbers for TeleBirr: always use local 10-digit 09xxxxxxxx
 * (never +251 in the input field — TeleBirr adds country code separately).
 */
object EthiopianPhone {
    /** Local format for TeleBirr mobile field: 09xxxxxxxx */
    fun forTelebirr(raw: String): String = normalizeLocal(raw)

    fun normalizeLocal(raw: String): String {
        var digits = raw.trim().replace(Regex("[^0-9]"), "")
        if (digits.isEmpty()) return ""

        when {
            digits.startsWith("251") && digits.length >= 12 -> digits = digits.removePrefix("251")
            digits.startsWith("251") && digits.length == 11 -> digits = digits.removePrefix("251")
        }

        return when {
            digits.length == 10 && digits.startsWith("0") -> digits
            digits.length == 9 && digits.first() == '9' -> "0$digits"
            digits.length > 10 -> "0${digits.takeLast(9)}"
            digits.length == 10 && !digits.startsWith("0") -> "0${digits.takeLast(9)}"
            else -> digits
        }
    }

    /** 9-digit national number without leading 0 (for displays that already show +251). */
    fun nationalNine(raw: String): String {
        val local = normalizeLocal(raw)
        return if (local.startsWith("0") && local.length == 10) local.drop(1) else local
    }
}
