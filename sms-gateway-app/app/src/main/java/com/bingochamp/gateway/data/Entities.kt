package com.bingochamp.gateway.data

import androidx.room.Entity
import androidx.room.PrimaryKey

@Entity(tableName = "delivery_logs")
data class DeliveryLogEntity(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    val createdAt: Long,
    val sender: String,
    val provider: String?,
    val txnId: String?,
    val amountEtb: Double?,
    val httpCode: Int?,
    val status: String,
    val detail: String,
    val bodyPreview: String
)

@Entity(tableName = "pending_posts")
data class PendingPostEntity(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    val createdAt: Long,
    val message: String,
    val sender: String,
    val timestamp: Long,
    val attempts: Int = 0,
    val nextRetryAt: Long = 0,
    val parsedProvider: String? = null,
    val parsedTxnId: String? = null,
    val parsedAmountEtb: Double? = null,
)
