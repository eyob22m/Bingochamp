package com.bingochamp.gateway.payout

import android.content.Context
import com.bingochamp.gateway.prefs.GatewayPreferences
import org.json.JSONArray

object TelebirrFlowStore {
    fun load(context: Context): List<TelebirrFlowStep> {
        val raw = GatewayPreferences(context).getTelebirrFlowStepsJson()
        if (raw.isBlank()) {
            val defaults = TelebirrFlowStep.defaults()
            save(context, defaults)
            return defaults
        }
        return try {
            val arr = JSONArray(raw)
            val steps = mutableListOf<TelebirrFlowStep>()
            for (i in 0 until arr.length()) {
                steps += TelebirrFlowStep.fromJson(arr.getJSONObject(i))
            }
            if (steps.isEmpty()) TelebirrFlowStep.defaults() else steps
        } catch (_: Exception) {
            TelebirrFlowStep.defaults()
        }
    }

    fun save(context: Context, steps: List<TelebirrFlowStep>) {
        val arr = JSONArray()
        steps.forEach { arr.put(it.toJson()) }
        GatewayPreferences(context).setTelebirrFlowStepsJson(arr.toString())
    }

    fun resetDefaults(context: Context): List<TelebirrFlowStep> {
        val defaults = TelebirrFlowStep.defaults()
        save(context, defaults)
        return defaults
    }
}
