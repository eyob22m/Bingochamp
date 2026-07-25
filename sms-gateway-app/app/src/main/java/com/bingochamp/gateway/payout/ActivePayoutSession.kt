package com.bingochamp.gateway.payout

data class ActivePayoutSession(
    val withdrawalId: String,
    val amount: Double,
    val receiverNumber: String,
    val startedAt: Long
)
