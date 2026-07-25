package com.bingochamp.gateway.payout

enum class TelebirrStepType(val label: String) {
    ENTER_PIN("Enter PIN (keypad)"),
    TAP("Tap button"),
    FILL_PHONE("Fill mobile number"),
    FILL_AMOUNT("Fill amount"),
    DETECT_DONE("Wait for finished screen"),
    ;

    companion object {
        fun fromRaw(raw: String?): TelebirrStepType {
            return entries.firstOrNull { it.name.equals(raw?.trim(), ignoreCase = true) } ?: TAP
        }
    }
}

data class TelebirrFlowStep(
    val id: Int,
    var title: String,
    var type: TelebirrStepType,
    /** Comma-separated button text for TAP / DETECT_DONE steps. */
    var labels: String = "",
    var successLabels: String = "",
    var maxRetries: Int = 5,
    var enabled: Boolean = true,
) {
    fun labelList(): List<String> =
        labels.split(',', ';', '\n')
            .map { it.trim().lowercase() }
            .filter { it.isNotEmpty() }

    fun successLabelList(): List<String> =
        successLabels.split(',', ';', '\n')
            .map { it.trim().lowercase() }
            .filter { it.isNotEmpty() }

    fun toJson(): org.json.JSONObject = org.json.JSONObject()
        .put("id", id)
        .put("title", title)
        .put("type", type.name)
        .put("labels", labels)
        .put("successLabels", successLabels)
        .put("maxRetries", maxRetries)
        .put("enabled", enabled)

    companion object {
        fun fromJson(obj: org.json.JSONObject): TelebirrFlowStep = TelebirrFlowStep(
            id = obj.optInt("id", 0),
            title = obj.optString("title", "Step"),
            type = TelebirrStepType.fromRaw(obj.optString("type")),
            labels = obj.optString("labels", ""),
            successLabels = obj.optString("successLabels", ""),
            maxRetries = obj.optInt("maxRetries", 5).coerceIn(1, 12),
            enabled = obj.optBoolean("enabled", true),
        )

        fun defaults(): List<TelebirrFlowStep> = listOf(
            TelebirrFlowStep(1, "Enter PIN", TelebirrStepType.ENTER_PIN),
            TelebirrFlowStep(2, "Send money", TelebirrStepType.TAP, "send money"),
            TelebirrFlowStep(3, "To individual", TelebirrStepType.TAP, "to individual, individual, send to individual"),
            TelebirrFlowStep(4, "Mobile number", TelebirrStepType.FILL_PHONE),
            TelebirrFlowStep(5, "Amount", TelebirrStepType.FILL_AMOUNT),
            TelebirrFlowStep(6, "OK", TelebirrStepType.TAP, "ok"),
            TelebirrFlowStep(7, "Send", TelebirrStepType.TAP, "send"),
            TelebirrFlowStep(8, "Confirm PIN", TelebirrStepType.ENTER_PIN),
            TelebirrFlowStep(9, "Finished", TelebirrStepType.DETECT_DONE, "finished, success, done, successful, thank you"),
        )
    }
}
