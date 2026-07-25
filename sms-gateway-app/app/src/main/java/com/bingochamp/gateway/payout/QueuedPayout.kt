package com.bingochamp.gateway.payout

data class QueuedPayout(
    val withdrawalId: String,
    val amount: Double,
    val receiverNumber: String,
    val playerName: String,
)
