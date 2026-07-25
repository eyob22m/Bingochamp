package com.bingochamp.gateway.data

import androidx.room.Entity
import androidx.room.PrimaryKey

@Entity(tableName = "posted_txns")
data class PostedTxnEntity(
    @PrimaryKey val txnKey: String,
    val provider: String,
    val txnId: String,
    val postedAt: Long
)
